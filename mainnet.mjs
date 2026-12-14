// A bounded, read-only benchmark. Fetch public block data only.
import {unpack} from './replay.mjs';
import {createHash} from 'node:crypto';
import {writeFileSync, appendFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';

const first = 415000000;
const target = 1000;
const endpoints = ['https://api.mainnet.solana.com','https://solana-rpc.publicnode.com'];
const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');

async function rpc(endpoint,method,params) {
  const response = await fetch(endpoint, {
    method:'POST', headers:{'Content-Type':'application/json'},
    body:JSON.stringify({jsonrpc:'2.0',id:1,method,params}),signal:AbortSignal.timeout(30000)
  });
  if (!response.ok) throw Error('HTTP '+response.status);
  const obj = await response.json();
  if (obj.error) throw Error('RPC '+obj.error.code);
  return obj.result;
}

export function collect(blocks, limit=target) {
  const rows=[], seen=new Set(), slots=[];
  const exclusions={otherVersion:0,failedOrMissingMeta:0,noLookups:0,duplicate:0,unsupported:0};
  for (const {slot,block} of blocks) {
    slots.push({slot,blockhash:block.blockhash});
    for (const tx of block.transactions) {
      if (tx.version !== 0) {exclusions.otherVersion++;continue}
      if (tx.meta?.err !== null) {exclusions.failedOrMissingMeta++;continue}
      const loaded=tx.meta.loadedAddresses;
      if (!loaded) throw Error('RPC omitted loaded addresses');
      if (!(loaded.writable.length+loaded.readonly.length)) {exclusions.noLookups++;continue}
      let decoded;
      try {decoded=unpack(tx)}
      catch(e){
        if (/outside supported v0 scope|unreferenced static account|more than 20 non-dominated|expected 1–64 instructions/.test(e.message)) {
          exclusions.unsupported++;
          continue;
        }
        throw e;
      }
      const {signature,result:r,sha256,bytes}=decoded;
      if(seen.has(signature)){exclusions.duplicate++;continue}
      seen.add(signature);
      rows.push({slot,signature,sha256,wire:bytes,inline:r.inline.bytes,
        greedy:r.greedy.bytes,optimal:r.optimal.bytes,tables:r.supplied.lookups.length,
        selected:r.optimal.lookups.length});
      if(rows.length===limit) break;
    }
    if(rows.length===limit) break;
  }
  const summary={
    count:rows.length, target:limit, firstSlot:slots[0]?.slot, lastSlot:slots.at(-1)?.slot,
    blocks:slots.length, matched:rows.length,
    inlineOverLimit:rows.filter(r=>r.inline>1232).length,
    smallerThanWire:rows.filter(r=>r.optimal<r.wire).length,
    smallerThanGreedy:rows.filter(r=>r.optimal<r.greedy).length,
    totalSaved:rows.reduce((sum,r)=>sum+r.wire-r.optimal,0),
    maxSaved:Math.max(0,...rows.map(r=>r.wire-r.optimal)),
    digest:hash(rows)
  };
  return {summary,slots,exclusions,rows};
}

async function sample(endpoint) {
  const slots=await rpc(endpoint,'getBlocks',[first,first+23,{commitment:'finalized'}]);
  if (!slots.length || slots[0]!==first) throw Error('start block unavailable');
  const blocks=[];
  let report;
  for(const slot of slots){
    await delay(1400);
    const block=await rpc(endpoint,'getBlock',[slot,{commitment:'finalized',encoding:'base64',
      transactionDetails:'full',rewards:false,maxSupportedTransactionVersion:0}]);
    if (!block?.transactions) throw Error('block unavailable');
    if (blocks.length && block.previousBlockhash!==blocks.at(-1).block.blockhash) throw Error('noncontiguous block history');
    blocks.push({slot,block});
    report=collect(blocks);
    console.log('Slot',slot,'eligible',report.summary.count);
    if (report.summary.count===target) break;
  }
  return report;
}

async function run(){
  const failures=[];
  let report;
  for (const endpoint of endpoints) {
    try {
      report=await sample(endpoint);
      report.endpoint=endpoint;
      break;
    } catch(e) {
      if (!/^(RPC |HTTP |fetch failed|start block unavailable|block unavailable|The operation was aborted|RPC omitted loaded)/.test(e.message) && e.name!=='TimeoutError') throw e;
      failures.push([endpoint,e.message]);
    }
  }
  const details=report ? {...report.summary,endpoint:report.endpoint,exclusions:report.exclusions} : {failures};
  const complete=report?.summary.count===target;
  const heading=complete?'Mainnet replay complete':'Mainnet sample incomplete';
  const summary='## '+heading+'\n\n    '+JSON.stringify(details,null,2).replaceAll('\n','\n    ')+'\n';
  console.log(summary);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY,summary);
  if (report) writeFileSync('mainnet-results.json',JSON.stringify(report,null,2)+'\n');
  if (!complete) {
    console.warn('::warning::Incomplete sample. Do not cite as a 1000 transaction benchmark.');
    if(!process.env.GITHUB_ACTIONS) process.exitCode=1;
  }
}
if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url) await run();
