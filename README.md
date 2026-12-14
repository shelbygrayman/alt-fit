# alt-fit

Find the smallest Solana v0 transaction you can build with the address lookup tables you already have. Run it locally before signing, or fail CI when even the best combination exceeds 1,232 bytes.

**One example** · The biggest table covers four accounts. Taking it first leaves two singletons. Two smaller tables cover all six accounts together.

| Strategy | Bytes | Margin |
| --- | ---: | ---: |
| Inline all addresses | 1,346 | 114 over |
| Use every matching table in order | 1,262 | 30 over |
| Pick the biggest useful table first | 1,256 | 24 over |
| **alt-fit** | **1,228** | **4 free** |

## Try it

Node.js 22 or newer. No packages, RPC endpoint or wallet required.

```sh
git clone https://github.com/shelbygrayman/alt-fit.git
cd alt-fit
node alt-fit.mjs --demo
node alt-fit.mjs --example > route.json
node alt-fit.mjs route.json --json
```

Use `-` to read JSON from stdin. Exit codes are `0` for a fit, `1` for oversized, `2` for invalid or unsupported input. The demo uses synthetic addresses and opaque data.

## Bring your own instructions

Pass the **final** instruction list, including compute budget, setup, cleanup and any tips. Use a v0 payer, the uncompiled instruction objects and an ordered address array for each table. Keep the original table order within each array so index 0 stays index 0. Supply only tables and addresses available at the intended slot.

```js
import { plan } from './alt-fit.mjs';

const report = plan({
  version: 0,
  payer,                              // base58 public key
  instructions,                       // all instructions in execution order
  addressesByLookupTableAddress        // { [base58TableKey]: [base58Address, ...] }
});

const chosen = report.optimal.lookups.map(t => t.address);
console.log(chosen, report.optimal.headroom);
```

Each instruction has `programId` (base58), `accounts` (array of `{ pubkey, isSigner, isWritable }` with boolean flags) and `data` (padded standard base64, or an empty string). Use an empty object for no tables. A Jupiter-style build response can provide the instructions and address map. Assemble the final input explicitly, including your own additions.

Pass the chosen tables to your compiler. The reported writable and read-only indices show membership. Let your SDK order the accounts, compile again and check the serialized length before signing. Never edit a signed transaction in place.

## Benchmark

1,000 deterministic **synthetic** transactions, seed 402. Each row uses exactly the same inputs.

| Strategy | Fits out of 1,000 | Mean bytes | Cases alt-fit shrank | Additional fits with alt-fit |
| --- | ---: | ---: | ---: | ---: |
| Inline | 113 | 1,828.03 | 996 | 511 |
| Supplied order | 599 | 1,161.50 | 611 | 25 |
| Greedy | 620 | 1,143.50 | 93 | 4 |
| **Exact** | **624** | **1,141.38** | — | — |

Greedy tied the optimum on 907 cases, including every disjoint case. With dense overlap, exact search improved 56 of 250 cases. The largest improvement over greedy was 65 bytes. **376 cases still exceeded the limit.** These results describe the generator, not mainnet traffic.

```sh
node --test
node bench.mjs > local-results.json
```

Compare `corpusSHA256`, `plansSHA256` and `overall` against [results.json](results.json). Local median was 138.068 ms per 1,000 inputs for all four strategies combined, after one warm-up and seven measured batches on Node 24.24.0. Each batch includes key validation, planning and report construction. Generation, hashing and JSON output are outside the timer. Timing varies by machine.

[Generator](bench.mjs) · 250 cases per group. Each has one instruction, 16–56 account references, 3–10 candidate tables and 0–900 data bytes. Disjoint tables partition the accounts. Sparse, mixed and dense groups independently include each account with 8%, 22% and 44% probability respectively. Supplied order uses each table with at least one remaining hit. Greedy repeatedly chooses the biggest remaining coverage, breaking ties by input order and stopping below two hits.

[Tests](alt-fit.test.mjs) · A separate wire-layout builder materializes byte buffers with placeholders for fixed-width fields. It tries every subset on all 1,000 inputs (251,888 subsets) and checks the minimum and each reported strategy. This is an offline length check. No live swaps or SDK benchmarks were run.

## Why the search works

Within the 64-account scope, all account and lookup vector counts fit in one byte. Moving an eligible address from a static key to a lookup saves 31 bytes. Each table costs 34 bytes for its key and two counts. For any subset, the saving is therefore **31 × distinct covered accounts − 34 × used tables**. Order can change which table supplies a key. Empty tables can always be dropped.

The planner keeps the payer, signers and invoked programs static. It merges roles across instructions, removes redundant subsets, seeds the search with greedy and prunes branches that cannot match the best saving. It rejects more than 20 remaining candidates to bound exponential work. The benchmark covers up to 10. Instruction data and account-reference lengths use compact-u16.

## Scope

Solana v0 only. Up to 64 distinct accounts, 12 signers and 64 top-level instructions. A fit measures packet size only. The tool cannot verify on-chain table contents, activation, instruction validity, compute costs, signatures or execution success. Confirm these independently. Solana v1 uses a different format.

[Solana wire format](https://solana.com/developers/docs/core/transactions/versioned-transactions) · [Transaction limits](https://solana.com/developers/docs/core/constants-reference) · [Lookup table trade-offs](https://solana.com/uk/news/transaction-v1-and-the-alt-trade-off)
