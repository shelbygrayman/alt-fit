#!/usr/bin/env node
/** Offline Solana v0 transaction sizing. No RPC, signing, or dependencies. */
import { readFileSync, realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const LIMIT = 1232;
const alphabet = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

function check(ok, message) {
  if (!ok) throw new TypeError(message);
}

function pubkey(value) {
  check(typeof value === 'string' && value.length >= 32 && value.length <= 44, 'expected a base58 public key');
  let n = 0n;
  for (const c of value) {
    const digit = alphabet.indexOf(c);
    check(digit >= 0, 'invalid base58 character');
    n = n * 58n + BigInt(digit);
  }
  const leading = value.match(/^1*/)[0].length;
  const bytes = n === 0n ? 0 : Math.ceil(n.toString(2).length / 8);
  check(leading + bytes === 32, 'public key must decode to 32 bytes');
  return value;
}

function compact(n) {
  check(n <= 65535, 'length exceeds compact-u16');
  return n < 128 ? 1 : n < 16384 ? 2 : 3;
}

function count(bits) {
  let n = 0;
  while (bits) {
    bits &= bits - 1n;
    n++;
  }
  return n;
}

function prepare(input) {
  const { payer, instructions, addressesByLookupTableAddress: tables } = input;
  check(input.version === undefined || input.version === 0, 'only version 0 is supported');
  check(Array.isArray(instructions) && instructions.length > 0 && instructions.length <= 64, 'expected 1–64 instructions');
  check(tables && typeof tables === 'object' && !Array.isArray(tables), 'expected addressesByLookupTableAddress map');
  const keys = new Set([pubkey(payer)]);
  const signers = new Set([payer]);
  const invoked = new Set();
  const writable = new Set([payer]);
  let instructionBytes = compact(instructions.length);
  for (const { programId, accounts, data } of instructions) {
    keys.add(pubkey(programId));
    invoked.add(programId);
    check(Array.isArray(accounts), 'expected instruction accounts');
    for (const { pubkey: address, isSigner, isWritable } of accounts) {
      check(typeof isSigner === 'boolean' && typeof isWritable === 'boolean', 'account flags must be booleans');
      keys.add(pubkey(address));
      if (isSigner) signers.add(address);
      if (isWritable) writable.add(address);
    }
    check(typeof data === 'string' && data.length <= 87380, 'expected base64 instruction data');
    const bytes = Buffer.from(data, 'base64');
    check(bytes.toString('base64') === data, 'instruction data must be canonical base64');
    instructionBytes += 1 + compact(accounts.length) + accounts.length + compact(bytes.length) + bytes.length;
  }
  check(keys.size <= 64, 'outside supported v0 scope of 64 distinct accounts');
  check(signers.size <= 12, 'outside supported v0 scope of 12 signatures');
  const eligible = [...keys].filter(k => !invoked.has(k) && !signers.has(k));
  const bit = new Map(eligible.map((k, i) => [k, 1n << BigInt(i)]));
  const candidates = Object.entries(tables).map(([address, entries]) => {
    pubkey(address);
    check(Array.isArray(entries) && entries.length <= 256, 'expected at most 256 addresses per table');
    const index = new Map();
    let mask = 0n;
    for (const [i, key] of entries.entries()) {
      const flag = bit.get(pubkey(key));
      if (flag && !index.has(key)) {
        index.set(key, i);
        mask |= flag;
      }
    }
    return { address, index, mask, size: index.size };
  });
  const signatureBytes = compact(signers.size) + 64 * signers.size;
  // Version, header, blockhash, static vector prefix and lookup vector prefix.
  const fixedBytes = 1 + 3 + 32 + 1 + 1;
  const inline = fixedBytes + signatureBytes + instructionBytes + 32 * keys.size;
  return { candidates, writable, inline, accounts: keys.size, signatureBytes, instructionBytes, fixedBytes };
}

// Greedy chooses the highest positive marginal saving. Break ties by input order.
function greedy(tables) {
  const chosen = [];
  let used = 0n;
  while (true) {
    let best, hits = 1;
    for (const table of tables) {
      const n = count(table.mask & ~used);
      if (n > hits) {
        best = table;
        hits = n;
      }
    }
    if (!best) return chosen;
    chosen.push(best);
    used |= best.mask;
  }
}

function optimum(tables, seed) {
  // Replacing a subset with its superset cannot cost more. Keep the first duplicate.
  const sorted = tables.filter(t => t.size > 1).sort((a, b) => b.size - a.size);
  const pool = [];
  for (const t of sorted) {
    if (pool.some(u => (t.mask & u.mask) === t.mask)) continue;
    pool.push(t);
    check(pool.length <= 20, 'more than 20 non-dominated tables; narrow the candidate list');
  }
  const suffix = Array(pool.length + 1).fill(0n);
  for (let i = pool.length - 1; i >= 0; i--) suffix[i] = suffix[i + 1] | pool[i].mask;
  let best = seed;
  let score = 31 * count(seed.reduce((m, t) => m | t.mask, 0n)) - 34 * seed.length;
  const path = [];
  function search(i, used, saved) {
    if (saved > score || (saved === score && path.length < best.length)) {
      best = path.slice();
      score = saved;
    }
    // Optimistically charge only one more table to load every remaining key.
    if (i === pool.length || saved + 31 * count(suffix[i] & ~used) - 34 < score) return;
    const t = pool[i];
    const gain = 31 * count(t.mask & ~used) - 34;
    if (gain > 0) {
      path.push(t);
      search(i + 1, used | t.mask, saved + gain);
      path.pop();
    }
    search(i + 1, used, saved);
  }
  search(0, 0n, 0);
  return best;
}

export function plan(input) {
  const { candidates, writable, inline, ...layout } = prepare(input);
  function measure(order) {
    const used = new Set();
    const lookups = [];
    for (const { address, index } of order) {
      const writableIndexes = [], readonlyIndexes = [];
      for (const [account, i] of index) {
        if (used.has(account)) continue;
        used.add(account);
        (writable.has(account) ? writableIndexes : readonlyIndexes).push(i);
      }
      if (writableIndexes.length + readonlyIndexes.length) {
        lookups.push({ address, writableIndexes, readonlyIndexes });
      }
    }
    const bytes = inline - 31 * used.size + 34 * lookups.length;
    return { bytes, headroom: LIMIT - bytes, fits: bytes <= LIMIT, loaded: used.size, lookups };
  }
  const seed = greedy(candidates);
  return { limit: LIMIT, ...layout, inline: measure([]), supplied: measure(candidates),
    greedy: measure(seed), optimal: measure(optimum(candidates, seed)) };
}

// Deterministic public-key-shaped labels for the offline example and tests.
export function exampleKey(i) {
  check(Number.isSafeInteger(i) && i >= 0 && i < 256, 'example key index must be a byte');
  return '1'.repeat(i === 0 ? 32 : 31) + (i >= 58 ? alphabet[Math.floor(i / 58)] : '') + (i ? alphabet[i % 58] : '');
}

export function example() {
  const k = exampleKey;
  return {
    version: 0, payer: k(1),
    instructions: [{
      programId: k(2), data: Buffer.alloc(184).toString('base64'),
      accounts: Array.from({ length: 30 }, (_, i) => ({
        pubkey: k(3 + i), isSigner: false, isWritable: i % 2 === 0
      }))
    }],
    addressesByLookupTableAddress: {
      [k(90)]: [3, 4, 5, 6].map(k),
      [k(91)]: [3, 4, 7].map(k),
      [k(92)]: [5, 6, 8].map(k)
    }
  };
}

function main(args) {
  const usage = 'node alt-fit.mjs <file.json | - | --demo> [--json]  or  node alt-fit.mjs --example';
  if (args.length === 1 && args[0] === '--example') return console.log(JSON.stringify(example(), null, 2));
  if (args.length === 1 && args[0] === '--help') return console.log(usage);
  const [file, format] = args;
  check(file && (!file.startsWith('--') || file === '--demo') &&
    (args.length === 1 || (args.length === 2 && format === '--json')), usage);
  const input = file === '--demo' ? example() : JSON.parse(readFileSync(file === '-' ? 0 : file, 'utf8'));
  const result = plan(input);
  if (format) console.log(JSON.stringify(result, null, 2));
  else {
    console.log('alt-fit   /   Solana v0   /   ' + result.limit + ' byte limit');
    for (const name of ['inline', 'supplied', 'greedy', 'optimal']) {
      const r = result[name];
      console.log(name.padEnd(10), String(r.bytes).padStart(5), 'B  ',
        r.fits ? r.headroom + ' B free' : -r.headroom + ' B over');
    }
    for (const t of result.optimal.lookups) {
      console.log('use', t.address, 'writable', JSON.stringify(t.writableIndexes), 'readonly', JSON.stringify(t.readonlyIndexes));
    }
  }
  if (!result.optimal.fits) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  try { main(process.argv.slice(2)); }
  catch (error) { console.error('alt-fit:', error.message); process.exitCode = 2; }
}
