import assert from 'node:assert/strict';
import { verify, createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { plan } from './alt-fit.mjs';

const alphabet = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
function base58(buf) {
  let zeros = 0, result = '';
  while (buf[zeros] === 0) zeros++;
  for (let n = BigInt('0x' + buf.toString('hex')); n; n /= 58n) result = alphabet[Number(n % 58n)] + result;
  return '1'.repeat(zeros) + result;
}

// Decode the signed transaction separately from the RPC metadata.
export function unpack(raw) {
  assert.equal(raw.version, 0);
  assert.equal(raw.meta.err, null);
  assert.equal(raw.transaction[1], 'base64');
  const bytes = Buffer.from(raw.transaction[0], 'base64');
  let offset = 0;
  function take(n) {
    assert.ok(offset + n <= bytes.length, 'truncated transaction');
    offset += n;
    return bytes.subarray(offset - n, offset);
  }
  function byte() { return take(1)[0]; }
  function length() {
    let size = 0;
    for (let shift = 0; shift <= 14; shift += 7) {
      const b = byte();
      size |= (b & 127) << shift;
      if (b < 128) {
        assert.ok(size <= 65535 && (!shift || b > 0), 'invalid short vector');
        return size;
      }
    }
    throw Error('bad length');
  }
  const list = read => Array.from({length: length()}, () => read());
  const signatures = list(() => take(64));
  const message = bytes.subarray(offset);
  assert.equal(byte(), 128);
  const required = byte(), roSigned = byte(), roUnsigned = byte();
  assert.equal(required, signatures.length);
  const fixed = list(() => take(32));
  for (const [i, sig] of signatures.entries()) {
    const key = Buffer.concat([Buffer.from('302a300506032b6570032100','hex'), fixed[i]]);
    assert.ok(verify(null, message, {key, format:'der', type:'spki'}, sig), 'signature mismatch');
  }
  take(32);
  const instructions = list(() => ({
    program: byte(), refs: list(byte), data: take(length()).toString('base64')
  }));
  const refs = list(() => ({
    table: base58(take(32)), writable: list(byte), readonly: list(byte)
  }));
  assert.equal(offset, bytes.length, 'trailing data');
  const loaded = raw.meta.loadedAddresses ?? {writable:[], readonly:[]};
  const keys = [...fixed.map(base58), ...loaded.writable, ...loaded.readonly];
  assert.equal(new Set(keys).size, keys.length, 'duplicate account');
  const payer = keys[0];
  const tables = {};
  for (const r of refs) {
    assert.ok(!Object.hasOwn(tables, r.table));
    // Unseen slots cannot be candidates. A pinned key preserves the original indices.
    tables[r.table] = Array(1 + Math.max(...r.writable, ...r.readonly)).fill(payer);
  }
  for (const role of ['writable','readonly']) {
    let pos = 0;
    for (const r of refs) {
      for (const index of r[role]) {
        assert.equal(tables[r.table][index], payer);
        tables[r.table][index] = loaded[role][pos++];
      }
    }
    assert.equal(pos, loaded[role].length);
  }
  const account = i => ({
    pubkey: keys[i], isSigner: i < required,
    isWritable: i < required ? i < required - roSigned :
      i < fixed.length ? i < fixed.length - roUnsigned : i < fixed.length + loaded.writable.length
  });
  const input = { payer, version: 0, addressesByLookupTableAddress: tables,
    instructions: instructions.map(ix => ({
      programId: keys[ix.program], data: ix.data, accounts: ix.refs.map(account)
    })) };
  const result = plan(input);
  assert.equal(result.accounts, keys.length, 'unreferenced static account');
  assert.equal(result.supplied.bytes, bytes.length, 'wire length mismatch');
  return { input, result, signature: base58(signatures[0]), bytes: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex') };
}

const revision = '71ba8bd960b2a7c74a5f9cec69f2ed597dedc1ca';
const archive = 'https://raw.githubusercontent.com/jowency-me/solana-tx-parser/' + revision + '/testdata/transactions/';
const ids = ['1', '21', '7', '8', 'frlmh_1', 'frlmh_2', 'nina_1', 'unknown_2', 'unrecognized_1', 'with_ata_1', 'with_ata_3'];
const jupiter = 'JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4';

async function replay(dir) {
  const records = [], excluded = [];
  const seen = new Set();
  for (const id of ids) {
    const name = 'jupiter_route_' + id + '.json';
    let sample;
    if (dir) sample = JSON.parse(readFileSync(join(dir, name)));
    else {
      const response = await fetch(archive + name, { signal: AbortSignal.timeout(15000) });
      if (!response.ok) throw Error(name + ' HTTP ' + response.status);
      sample = await response.json();
    }
    const { raw, signature } = sample;
    assert.ok(!seen.has(signature), 'duplicate signature');
    seen.add(signature);
    if (raw.meta.err !== null) {
      excluded.push({id, reason: raw.meta.err});
      continue;
    }
    const r = unpack(raw);
    assert.equal(r.signature, signature);
    assert.ok(r.input.instructions.some(ix => ix.programId === jupiter));
    records.push({id, slot: raw.slot, signature, sha256:r.sha256, original:r.bytes,
      inline:r.result.inline.bytes, greedy:r.result.greedy.bytes, optimal:r.result.optimal.bytes,
      tables:r.result.supplied.lookups.length, selected:r.result.optimal.lookups.length});
  }
  const digest = createHash('sha256').update(JSON.stringify({records,excluded})).digest('hex');
  assert.equal(digest, '7179d3a575f99cf2415509e186f3fa9e9a90d1acada4746eac372865d3deb49b', 'pinned replay result changed');
  return { revision, digest, records, excluded };
}

async function main([arg, path]) {
  if (arg === '--archive') return replay(path);
  if (!arg) throw Error('usage: node replay.mjs --archive [fixture-directory] | getTransaction.json [--input]');
  const doc = JSON.parse(readFileSync(arg));
  const {input, ...report} = unpack(doc.raw ?? doc.result ?? doc);
  return path === '--input' ? input : report;
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  console.log(JSON.stringify(await main(process.argv.slice(2)), null, 2));
}
