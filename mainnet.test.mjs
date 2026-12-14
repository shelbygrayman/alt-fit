import {test} from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign} from 'node:crypto';
import {collect} from './mainnet.mjs';
import {exampleKey} from './alt-fit.mjs';

// Signed synthetic packet: payer, one program and one resolved writable lookup.
function sample() {
  const {publicKey,privateKey}=generateKeyPairSync('ed25519');
  const msg=Buffer.concat([
    Buffer.from([128,1,0,1,2]),publicKey.export({format:'der',type:'spki'}).subarray(-32),
    Buffer.alloc(64),Buffer.from([1,1,1,2,0,1]),Buffer.alloc(32,7),Buffer.from([1,10,0])
  ]);
  const bytes=Buffer.concat([Buffer.from([1]),sign(null,msg,privateKey),msg]);
  return {version:0,transaction:[bytes.toString('base64'),'base64'],
    meta:{err:null,loadedAddresses:{writable:[exampleKey(3)],readonly:[]}}};
}

function block(slot,...transactions){
  return {slot,block:{blockhash:'fixture'+slot,transactions}};
}

test('mainnet sampler counts each signature once and stops at the requested count',()=>{
  const a=sample(), b=sample(), c=sample();
  const blocks=[block(100,a,a),block(101,a,b,c),block(102,c)];
  const {rows,summary,exclusions}=collect(blocks,2);
  assert.equal(exclusions.duplicate,2);
  assert.deepEqual(rows.map(r=>r.slot),[100,101]);
  assert.equal(summary.count,2);
  assert.equal(summary.blocks,2);
  assert.equal(summary.totalSaved,6);
  assert.equal(summary.digest,collect(blocks,2).summary.digest);
  assert.equal(collect(blocks).summary.count,3);
});

test('mainnet sampler separates ineligible transactions and rejects missing lookup data',()=>{
  const blocks=[block(101,{version:'legacy'},{version:1},{version:0,meta:{err:{}}},
    {version:0,meta:{err:null,loadedAddresses:{writable:[],readonly:[]}}},sample())];
  const {summary,exclusions}=collect(blocks);
  assert.equal(summary.count,1);
  assert.deepEqual(exclusions,{otherVersion:2,failedOrMissingMeta:1,noLookups:1,duplicate:0,unsupported:0});
  assert.throws(()=>collect([block(102,{version:0,meta:{err:null}})]),/omitted/);
});

test('a signature failure stops the benchmark',()=>{
  const a=sample(), b=Buffer.from(a.transaction[0],'base64');
  b[1]^=1;
  a.transaction[0]=b.toString('base64');
  assert.throws(()=>collect([block(103,a)]),/signature mismatch/);
});
