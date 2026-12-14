import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { example, exampleKey as key, plan } from './alt-fit.mjs';
import { corpus } from './bench.mjs';

const tables = x => x.addressesByLookupTableAddress;
const ix = x => x.instructions[0];
const withData = (n, x = example()) => {
  ix(x).data = Buffer.alloc(n).toString('base64');
  return x;
};

// Independent length oracle. Build the wire fields as buffers with zero placeholders
// for fixed-width values. No optimizer, mask arithmetic or byte-savings formula.
function oracle({ payer, instructions, addressesByLookupTableAddress: map }) {
  const fields = [];
  function length(n) {
    do {
      fields.push((n & 127) | (n >= 128 ? 128 : 0));
      n >>>= 7;
    } while (n);
  }
  const pinned = new Set([payer]), signed = new Set([payer]), writable = new Set([payer]);
  const all = new Set([payer]);
  for (const inst of instructions) {
    all.add(inst.programId);
    pinned.add(inst.programId);
    for (const a of inst.accounts) {
      all.add(a.pubkey);
      if (a.isSigner) { pinned.add(a.pubkey); signed.add(a.pubkey); }
      if (a.isWritable) writable.add(a.pubkey);
    }
  }
  length(signed.size);
  fields.push(...Buffer.alloc(signed.size * 64), 128, signed.size, 0, 0);
  const prefix = Buffer.from(fields);
  fields.length = 0;
  fields.push(...Buffer.alloc(32));
  length(instructions.length);
  for (const inst of instructions) {
    fields.push(0);
    length(inst.accounts.length);
    fields.push(...Buffer.alloc(inst.accounts.length));
    const data = Buffer.from(inst.data, 'base64');
    length(data.length);
    fields.push(...data);
  }
  const body = Buffer.from(fields);
  return order => {
    const keys = new Set(all);
    const refs = [];
    let n = 0;
    for (const address of order) {
      const rw = [], ro = [];
      map[address].forEach((k, index) => {
        if (!pinned.has(k) && keys.delete(k)) (writable.has(k) ? rw : ro).push(index);
      });
      if (rw.length || ro.length) {
        n++;
        refs.push(...Buffer.alloc(32), rw.length, ...rw, ro.length, ...ro);
      }
    }
    return Buffer.concat([prefix, Buffer.from([keys.size]), Buffer.alloc(keys.size * 32),
      body, Buffer.from([n, ...refs])]).length;
  };
}

test('demo crosses the packet limit only with the best pair', () => {
  const r = plan(example());
  assert.deepEqual([r.inline.bytes, r.supplied.bytes, r.greedy.bytes, r.optimal.bytes], [1346,1262,1256,1228]);
  assert.deepEqual(r.optimal.lookups, [
    { address: key(91), writableIndexes: [0,2], readonlyIndexes: [1] },
    { address: key(92), writableIndexes: [0], readonlyIndexes: [1,2] }
  ]);
});

test('single transfer shape costs 217 bytes in v0', () => {
  const x = withData(12);
  ix(x).programId = '11111111111111111111111111111111';
  ix(x).accounts = [{ pubkey: x.payer, isSigner: true, isWritable: true }, ix(x).accounts[0]];
  assert.equal(plan(x).inline.bytes, 217);
  assert.equal(plan(x).optimal.bytes, 217);
});

test('single-address table adds three bytes and is dropped', () => {
  const x = example();
  x.addressesByLookupTableAddress = { [key(93)]: [key(1),key(2),key(3),key(3)] };
  const r = plan(x);
  assert.equal(r.supplied.bytes - r.inline.bytes, 3);
  assert.deepEqual(r.optimal, r.inline);
});

test('merges roles across instructions, keeps signers and invoked programs static', () => {
  const x = example();
  x.instructions.push({ programId: key(3), data: '', accounts: [
    { pubkey: key(4), isWritable: true, isSigner: false },
    { pubkey: key(5), isWritable: false, isSigner: true }
  ]});
  const r = plan(x);
  assert.equal(r.signatureBytes, 129);
  assert.equal(r.optimal.loaded, 4);
  assert.deepEqual(r.optimal.lookups.find(t => t.address === key(91)).writableIndexes, [1,2]);
  assert.equal(r.optimal.bytes, oracle(x)(r.optimal.lookups.map(t => t.address)));
});

test('uses the first duplicate and allows table index 255', () => {
  const x = example();
  x.addressesByLookupTableAddress = { [key(93)]: [key(3), ...Array(254).fill(key(3)), key(4)] };
  const [t] = plan(x).optimal.lookups;
  assert.deepEqual([t.writableIndexes,t.readonlyIndexes], [[0],[255]]);
});

test('short vectors widen at 128 and 16384 bytes', () => {
  for (const n of [0,127,128,16383,16384,65535]) {
    const x = withData(n);
    assert.equal(plan(x).inline.bytes, oracle(x)([]));
  }
  const x = example();
  ix(x).accounts = Array(128).fill(ix(x).accounts[0]);
  assert.equal(plan(x).inline.bytes, oracle(x)([]));
});

test('packet limit is inclusive', () => {
  assert.equal(plan(withData(188)).optimal.headroom, 0);
  assert.equal(plan(withData(188)).optimal.fits, true);
  assert.equal(plan(withData(189)).optimal.fits, false);
});

test('invalid keys, flags, data, versions and oversized tables fail', () => {
  for (const mutate of [
    x => { x.version = 1; }, x => { x.payer = '1'.repeat(33); },
    x => { ix(x).data = '???'; }, x => { ix(x).accounts[0].isSigner = 'false'; },
    x => { tables(x)[key(90)] = Array(257).fill(key(4)); },
    x => { ix(x).accounts = Array.from({length: 63}, (_, i) => ({pubkey:key(i+3), isSigner:false, isWritable:true})); },
    x => { ix(x).accounts.forEach(a => a.isSigner = true); }
  ]) {
    const x = example();
    mutate(x);
    assert.throws(() => plan(x), TypeError);
  }
});

test('prunes duplicate candidates but refuses more than 20 independent options', () => {
  const x = example();
  for (let i = 0; i < 30; i++) tables(x)[key(100+i)] = [key(3),key(4)];
  assert.equal(plan(x).optimal.bytes, 1228);
  for (let i = 0; i < 21; i++) tables(x)[key(100+i)] = [key(32),key(3+i)];
  assert.throws(() => plan(x), /20 non-dominated/);
});

test('file-independent CLI and CI status codes', () => {
  const cli = (...args) => spawnSync(process.execPath, [fileURLToPath(new URL('./alt-fit.mjs', import.meta.url)), ...args],
    { input: JSON.stringify(withData(189)), encoding: 'utf8' });
  assert.equal(cli('--demo').status, 0);
  assert.deepEqual(JSON.parse(cli('--example').stdout), example());
  const over = cli('-', '--json');
  assert.equal(over.status, 1);
  assert.equal(JSON.parse(over.stdout).optimal.headroom, -1);
  assert.equal(cli('--bad').status, 2);
});

test('every benchmark plan matches the smallest wire layout across all subsets', () => {
  let subsets = 0;
  for (const [i, { input }] of corpus(1000).entries()) {
    const measure = oracle(input);
    const keys = Object.keys(tables(input));
    let min = Infinity;
    for (let j = 0; j < 2 ** keys.length; j++) {
      min = Math.min(min, measure(keys.filter((_, k) => j & (1 << k))));
      subsets++;
    }
    const r = plan(input);
    for (const name of ['inline','supplied','greedy','optimal']) {
      assert.equal(r[name].bytes, measure(r[name].lookups.map(t => t.address)), name + ' case ' + i);
    }
    assert.equal(r.optimal.bytes, min, 'case ' + i);
  }
  console.log('Subsets checked:', subsets);
});
