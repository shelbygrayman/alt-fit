import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {corpus} from './bench.mjs';
import {plan,exampleKey} from './alt-fit.mjs';
import {fixture,inspectV1} from './v1.mjs';

test('both boundaries are inclusive but only 4096 controls the CLI',()=>{
  for(const n of [4095,4096,4097,8191,8192,8193]){
    const b=fixture(n), text=b.toString('base64');
    const r=inspectV1({result:{transaction:[text,'base64']}});
    assert.deepEqual(r,inspectV1(b));
    assert.equal(r.current.fitsSize,n<=4096);
    assert.equal(r.proposedSIMD0742.fitsSize,n<=8192);
    assert.equal(r.bytes,n);
    assert.equal(r.instructions[0].data,n-183);
    const run=spawnSync(process.execPath,[fileURLToPath(new URL('./v1.mjs',import.meta.url)),'-'],
      {input:text,encoding:'utf8'});
    assert.equal(run.status,n<=4096?0:1);
    assert.deepEqual(JSON.parse(run.stdout),r);
  }
});

test('reject malformed lengths, config bits, keys, encodings and wrong versions',()=>{
  for(const [index,value] of [[0,128],[1,0],[2,1],[3,2],[4,1],[4,32],[40,65],
    [41,1],[114,2],[115,44],[116,0],[118,2]]){
    const b=fixture(4096);
    b[index]=value;
    assert.throws(()=>inspectV1(b));
  }
  for(const bad of [fixture(4096).subarray(0,4095),new Uint8Array([129]),'!',
    ['AAAA','base58'],{transaction:null},Buffer.concat([fixture(4096),Buffer.alloc(1)])]){
    assert.throws(()=>inspectV1(bad));
  }
});

test('multiple instruction headers precede the payloads',()=>{
  const b=fixture(250);
  b[40]=2;
  b.set([1,1,40,0,1,1,22,0],114);
  b[122]=1;
  b[163]=0;
  const r=inspectV1(b);
  assert.deepEqual(r.instructions.map(ix=>ix.data),[40,22]);
  assert.equal(r.sizes.accountIndices,2);
});

test('1000 synthetic v1 sizes agree with independent component counts',()=>{
  for(let i=0;i<1000;i++){
    const n=183+(i*7919)%8300;
    const bytes=fixture(n);
    const r=inspectV1(bytes);
    assert.equal(r.bytes,n);
    assert.equal(r.current.remaining,4096-n);
    assert.equal(r.proposedSIMD0742.remaining,8192-n);
  }
});

if(process.env.CHECK_V1==='1') test('independent Solana Kit v1 encoding across 1000 input shapes',async()=>{
  const kit=await import('@solana/kit');
  const encoder=kit.getTransactionEncoder();
  const rows=[];
  for(const {input} of corpus(1000)){
    const v0=plan(input);
    const m={
      version:1, feePayer:{address:input.payer},
      lifetimeConstraint:{blockhash:exampleKey(230),lastValidBlockHeight:123n},
      instructions:input.instructions.map(ix=>({
        programAddress:ix.programId, data:new Uint8Array(Buffer.from(ix.data,'base64')),
        accounts:ix.accounts.map(a=>({address:a.pubkey,role:Number(a.isSigner)*2+Number(a.isWritable)}))
      }))
    };
    const message=kit.setTransactionMessageConfig({computeUnitLimit:200000,loadedAccountsDataSizeLimit:65536},m);
    const wire=encoder.encode(kit.compileTransaction(message));
    const v1=inspectV1(wire);
    assert.equal(v1.bytes,kit.getTransactionMessageSize(message));
    assert.equal(v1.sizes.config,8);
    assert.equal(v1.keys,v0.accounts);
    assert.equal(v1.sizes.signatures,v0.signatureBytes-1);
    assert.equal(v1.sizes.instructionData,m.instructions[0].data.length);
    assert.equal(v1.sizes.accountIndices,m.instructions[0].accounts.length);
    rows.push([v0.optimal.bytes,v1.bytes]);
  }
  const summary={cases:rows.length,v0Fits:rows.filter(([x])=>x<=1232).length,
    v1Fits:rows.filter(([,x])=>x<=4096).length, v1Max:Math.max(...rows.map(r=>r[1])),
    digest:createHash('sha256').update(JSON.stringify(rows)).digest('hex')};
  assert.equal(summary.digest,'b433568877e875e439fcf4c3f7cf909035f425c60a82b30dcf4c6321cb024783');
  console.log(JSON.stringify(summary));
});
