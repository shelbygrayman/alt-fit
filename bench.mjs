import { createHash } from 'node:crypto';
import { cpus } from 'node:os';
import { performance } from 'node:perf_hooks';
import { pathToFileURL } from 'node:url';
import { plan, exampleKey as key } from './alt-fit.mjs';

export function corpus(n, seed = 402) {
  let state = seed;
  function random(limit) {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return Math.floor((state / 4294967296) * limit);
  }
  return Array.from({ length: n }, (_, i) => {
    const mode = ['disjoint', 'sparse', 'mixed', 'dense'][i % 4];
    const size = 16 + random(41);
    const count = 3 + random(8);
    const accounts = Array.from({ length: size }, (_, j) => ({
      pubkey: key(j + 3), isSigner: j === 0 && random(4) === 0, isWritable: random(2) === 1
    }));
    const entries = Array.from({ length: count }, (_, j) => {
      const members = accounts.filter((_, k) => mode === 'disjoint' ? k % count === j :
        random(100) < ({ sparse: 8, mixed: 22, dense: 44 })[mode]);
      return [key(100 + j), members.map(a => a.pubkey)];
    });
    return { mode, input: {
      version: 0, payer: key(1), addressesByLookupTableAddress: Object.fromEntries(entries),
      instructions: [{ programId: key(2), accounts, data: Buffer.alloc(random(901)).toString('base64') }]
    } };
  });
}

function run() {
  const data = corpus(1000);
  const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
  const evaluate = () => data.map(({ input }) => plan(input));
  const reference = evaluate();
  const digest = hash(reference);
  const timings = [];
  for (let i = 0; i < 7; i++) {
    const start = performance.now();
    const actual = evaluate();
    timings.push(Number((performance.now() - start).toFixed(3)));
    if (hash(actual) !== digest) throw new Error('inconsistent plans');
  }
  function stats(rows) {
    const result = { cases: rows.length };
    for (const name of ['inline', 'supplied', 'greedy', 'optimal']) {
      const deltas = rows.map(r => r[name].bytes - r.optimal.bytes);
      if (deltas.some(d => d < 0)) throw new Error('better baseline found');
      result[name] = {
        fits: rows.filter(r => r[name].fits).length,
        meanBytes: rows.reduce((sum, r) => sum + r[name].bytes, 0) / rows.length,
        optimalSmaller: deltas.filter(d => d > 0).length,
        extraFitsWithOptimal: rows.filter(r => !r[name].fits && r.optimal.fits).length,
        maxBytesSaved: Math.max(...deltas)
      };
    }
    return result;
  }
  const byMode = {};
  for (const mode of new Set(data.map(row => row.mode))) {
    byMode[mode] = stats(reference.filter((_, i) => data[i].mode === mode));
  }
  console.log(JSON.stringify({
    synthetic: true, seed: 402, corpusSHA256: hash(data), plansSHA256: digest,
    runtime: process.version, platform: process.platform, arch: process.arch, cpu: cpus()[0]?.model,
    runsMs: timings, medianMs: [...timings].sort((a,b) => a-b)[3],
    overall: stats(reference), byMode
  }, null, 2));
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) run();
