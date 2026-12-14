import {test} from 'node:test';
import assert from 'node:assert/strict';
import {example, exampleKey} from './alt-fit.mjs';
import {corpus} from './bench.mjs';
import {fitKit} from './kit.mjs';

function asKit(x) {
  return {
    version:0,
    feePayer:{address:x.payer},
    lifetimeConstraint:{blockhash: exampleKey(230), lastValidBlockHeight:123n},
    instructions:x.instructions.map(ix => ({
      programAddress:ix.programId,
      data:Buffer.from(ix.data,'base64'),
      accounts:ix.accounts.map(a=>({address:a.pubkey, role:Number(a.isWritable) + 2*Number(a.isSigner)}))
    }))
  };
}
test('Kit adapter assigns original table indices without changing the source',()=>{
  const x=example(), original=asKit(x);
  const {message,report}=fitKit(original,x.addressesByLookupTableAddress);
  assert.equal(report.optimal.bytes,1228);
  assert.deepEqual(original,asKit(x));
  assert.equal(message.lifetimeConstraint,original.lifetimeConstraint);
  assert.deepEqual(message.instructions[0].accounts.slice(0,6).map(a=>a.addressIndex),[0,1,0,1,2,2]);
  assert.throws(()=>fitKit(message,{}),/before compression/);
  assert.throws(()=>fitKit({...original,version:1},{}),/v0/);
});
test('Kit adapter preserves payer, signers, programs and repeated references',()=>{
  const src=asKit(example());
  const accounts=src.instructions[0].accounts;
  const signer={address:accounts[0].address,role:2,signer:{address:accounts[0].address}};
  src.instructions.push({programAddress:accounts[1].address,accounts:[signer,accounts[4]]});
  const {message:m}=fitKit(src,example().addressesByLookupTableAddress);
  assert.equal(m.feePayer,src.feePayer);
  assert.equal(m.instructions[1].accounts[0],signer);
  assert.equal(m.instructions[0].accounts[0],accounts[0]);
  assert.equal(m.instructions[0].accounts[1],accounts[1]);
  assert.deepEqual(m.instructions[0].accounts[4],m.instructions[1].accounts[1]);
  accounts[0].role=4;
  assert.throws(()=>fitKit(src,{}),/AccountRole/);
});

// The offline CLI and test suite have no dependencies. Enable the SDK comparison explicitly.
if(process.env.CHECK_KIT==='1') test('Solana Kit encoder agrees on 1,000 generated cases and demo',async()=>{
  const {getTransactionMessageSize, compileTransaction, getTransactionEncoder} = await import('@solana/kit');
  const encode=getTransactionEncoder();
  for (const {input} of [{input:example()},...corpus(1000)]) {
    const {message,report}=fitKit(asKit(input),input.addressesByLookupTableAddress);
    assert.equal(getTransactionMessageSize(message),report.optimal.bytes);
    assert.equal(encode.encode(compileTransaction(message)).length,report.optimal.bytes);
  }
});
