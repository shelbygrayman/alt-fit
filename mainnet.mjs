// A bounded, read-only benchmark. Fetch public block data only.
import {unpack} from './replay.mjs';
import {createHash} from 'node:crypto';
import {writeFileSync, appendFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';

const first = 481451300;
const target = 1000;
const endpoints = ['https://solana-rpc.publicnode.com','https://api.mainnet.solana.com'];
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

function accumulator(limit) {
  const rows=[], seen=new Set(), slots=[];
  const exclusions={otherVersion:0,failedOrMissingMeta:0,noLookups:0,duplicate:0,unsupported:0};
  function add({slot,block}) {
    if(rows.length===limit) return;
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
  }
  function finish(){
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
  return {add,finish,rows};
}

export function collect(blocks, limit=target){
  const a=accumulator(limit);
  for (const block of blocks) a.add(block);
  return a.finish();
}

async function fromProviders(method,params){
  const errors=[];
  for (let attempt=0; attempt<2; attempt++) {
    for (const endpoint of endpoints) {
      try {
        const result=await rpc(endpoint,method,params);
        if(result && (method==='getBlocks' ? result.length : result.transactions)) {
          return {endpoint,result};
        }
        errors.push('no data');
      } catch(e) {
        errors.push(e.name==='TimeoutError'?'timeout':e.message);
      }
      await delay(1500);
    }
    if (!attempt) await delay(8000);
  }
  throw Error('RPC unavailable at '+params[0]+' ('+errors.join(', ')+')');
}

async function sample(){
  const {result:slots}=await fromProviders('getBlocks',[first,first+95,{commitment:'finalized'}]);
  const sources=new Set(), batch=accumulator(target);
  let previous;
  for(const slot of slots){
    await delay(1500);
    const {result:block,endpoint}=await fromProviders('getBlock',[slot,{commitment:'finalized',encoding:'base64',
      transactionDetails:'full',rewards:false,maxSupportedTransactionVersion:1}]);
    sources.add(endpoint);
    if (previous && block.previousBlockhash!==previous) throw Error('noncontiguous block history');
    previous=block.blockhash;
    batch.add({slot,block});
    console.log('Slot',slot,'eligible',batch.rows.length);
    if (batch.rows.length===target) break;
  }
  return {...batch.finish(),endpoint:[...sources]};
}

async function run(){
  const report=await sample();
  const details={...report.summary,endpoint:report.endpoint,exclusions:report.exclusions};
  const complete=report?.summary.count===target;
  const heading=complete?'Mainnet replay complete':'Mainnet sample incomplete';
  const summary='## '+heading+'\n\n    '+JSON.stringify(details,null,2).replaceAll('\n','\n    ')+'\n';
  console.log(summary);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY,summary);
  if (report) writeFileSync('mainnet-results.json',JSON.stringify(report,null,2)+'\n');
  if (!complete) {
    console.warn('::warning::Incomplete sample. Do not cite as a 1000 transaction benchmark.');
    process.exitCode=1;
  }
}
if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url) await run();
