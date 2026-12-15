#!/usr/bin/env node
/** Inspect the serialized size of a complete Solana v1 packet, including signature slots. */
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';

export const CURRENT = 4096;
export const PROPOSED = 8192; // SIMD-0742. Informational only.
function check(ok, reason) {
  if (!ok) throw new TypeError(reason);
}

function unpackBytes(input) {
  if (input instanceof Uint8Array) return Buffer.from(input);
  const field = input?.result?.transaction ?? input?.transaction ?? input;
  if (Array.isArray(field)) check(field.length === 2 && field[1] === 'base64', 'expected base64 RPC data');
  const encoded = Array.isArray(field) ? field[0] : field;
  check(typeof encoded === 'string', 'expected a base64 string or transaction bytes');
  const bytes = Buffer.from(encoded, 'base64');
  check(bytes.toString('base64') === encoded, 'expected canonical base64');
  return bytes;
}

function budget(limit, size) {
  return {limit, remaining:limit-size, fitsSize:size<=limit};
}

export function inspectV1(input) {
  const b = unpackBytes(input);
  check(b[0] === 0x81, 'expected a complete Solana v1 transaction');
  check(b.length >= 42, 'truncated v1 header');
  const signatures = b[1], count = b[40], keys = b[41];
  check(signatures > 0 && signatures <= 12 && signatures <= keys, 'invalid signer count');
  check(b[2] < signatures && b[3] <= keys-signatures, 'invalid readonly counts');
  check(count <= 64, 'unsupported instruction count');
  const mask = b.readUInt32LE(4);
  check(mask <= 31 && [0,3].includes(mask & 3), 'unsupported config mask');
  const config = 4 * mask.toString(2).replaceAll('0','').length;
  const sizes = {header:42, accounts:keys*32, config, instructionHeaders:count*4,
    accountIndices:0, instructionData:0, signatures:signatures*64};
  const headers = 42 + sizes.accounts + config;
  let pos = headers + sizes.instructionHeaders;
  const end = b.length - sizes.signatures;
  check(pos <= end, 'missing account, config, instruction header or signature bytes');
  const instructions = [];
  for (let i=0; i<count; i++) {
    const h = headers + 4*i;
    const program = b[h], refs = b[h+1], data = b.readUInt16LE(h+2);
    check(program > 0 && program < keys, 'invalid program index');
    check(pos + refs + data <= end, 'instruction length exceeds message');
    for (let j=0; j<refs; j++) check(b[pos+j] < keys, 'invalid account index');
    instructions.push({index:i, program, refs, data, bytes:4+refs+data});
    sizes.accountIndices += refs;
    sizes.instructionData += data;
    pos += refs+data;
  }
  check(pos===end, 'unexpected bytes after instructions');
  const bytes = Object.values(sizes).reduce((a,n)=>a+n,0);
  return {version:1, bytes, keys, signatures, sizes, instructions,
    current:budget(CURRENT,bytes), proposedSIMD0742:budget(PROPOSED,bytes)};
}

// Synthetic layout, deliberately unsigned. Never broadcast it.
export function fixture(bytes) {
  const overhead = 42 + 64 + 8 + 4 + 1 + 64;
  check(Number.isInteger(bytes) && bytes>=overhead && bytes<=overhead+65535, 'unsupported demo size');
  const b = Buffer.alloc(bytes);
  b.set([0x81,1,0,1,12]);
  b.set([1,2],40);
  b[42]=1;
  b[74]=2;
  b.writeUInt32LE(200000,106);
  b.writeUInt32LE(65536,110);
  b.set([1,1],114);
  b.writeUInt16LE(bytes-overhead,116);
  return b;
}

function run([file,...extra]) {
  check(file && !extra.length, 'usage: node v1.mjs <base64.txt | response.json | - | --demo>');
  if (file==='--demo') {
    console.log('Solana v1    current 4096 B    proposed 8192 B');
    for (const n of [4095,4096,4097,8191,8192,8193]) {
      const r = inspectV1(fixture(n));
      const label = v => v.fitsSize ? v.remaining+' free' : -v.remaining+' over';
      console.log(n+' B       '+label(r.current).padEnd(18)+label(r.proposedSIMD0742));
    }
    return;
  }
  const raw = readFileSync(file==='-' ? 0 : file,'utf8').trim();
  const r = inspectV1(/^[{"\[]/.test(raw) ? JSON.parse(raw) : raw);
  console.log(JSON.stringify(r,null,2));
  if (!r.current.fitsSize) process.exitCode = 1;
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url) {
  try { run(process.argv.slice(2)); }
  catch (e) { console.error('v1:',e instanceof SyntaxError ? 'invalid JSON' : e.message); process.exitCode=2; }
}
