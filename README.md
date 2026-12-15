# alt-fit

Check the byte budget of a Solana transaction before signing. For v0, find the smallest combination of the lookup tables you already have. For v1, measure a complete encoded transaction and see how much space each instruction uses.

[**Open the live v0 explorer**](https://shelbygrayman.github.io/alt-fit/) · Try eight Jupiter swaps or open your own planner JSON. The file stays in your browser.

**Try either demo with Node 22 or newer.** No packages, wallet or RPC connection required.

```sh
git clone https://github.com/shelbygrayman/alt-fit.git
cd alt-fit
node alt-fit.mjs --demo
node v1.mjs --demo
```

[v1 inspector](#solana-v1) · [Kit integration](#solana-kit) · [1,000 mainnet transactions](#mainnet-benchmark) · [Interactive explorer](#explore-real-swaps) · [Report a byte mismatch](https://github.com/shelbygrayman/alt-fit/issues/1)

## Solana v0

**One example** · The biggest table covers four accounts. Taking it first leaves two singletons. Two smaller tables cover all six accounts together.

| Strategy | Bytes | Margin |
| --- | ---: | ---: |
| Inline all addresses | 1,346 | 114 over |
| Use every matching table in order | 1,262 | 30 over |
| Pick the biggest useful table first | 1,256 | 24 over |
| **alt-fit** | **1,228** | **4 free** |

### Check your own v0 input

```sh
node alt-fit.mjs --example > route.json
node alt-fit.mjs route.json --json
```

Use `-` to read JSON from stdin. Exit codes are `0` for a fit, `1` for oversized, `2` for invalid or unsupported input. The demo uses synthetic addresses and opaque data.

## Solana v1

Use a complete encoded transaction, including its signature slots. The inspector accepts a standard base64 string, a base64 RPC tuple, or a JSON `getTransaction` response using base64 encoding. The JavaScript API also accepts a Uint8Array. A bare message without its signature slots is incomplete.

```sh
node v1.mjs response.json
node v1.mjs - < transaction.b64
```

```js
import { inspectV1 } from './v1.mjs';
const report = inspectV1(wireBytes);
console.log(report.current.remaining, report.sizes, report.instructions);
```

The inspector counts decoded bytes, including the 42 byte header, inline addresses, configuration, instruction headers, account references, instruction data and signature slots. It checks lengths and references locally. It cannot verify account state, signatures, fee sufficiency, resource limits, wallet support or execution. A fit is only a size measurement.

| Full transaction | Current v1 limit | Proposed SIMD 0742 |
| --- | ---: | ---: |
| 4,095 bytes | 1 free | 4,097 free |
| 4,096 bytes | 0 free | 4,096 free |
| 4,097 bytes | 1 over | 4,095 free |
| 8,191 bytes | 4,095 over | 1 free |
| 8,192 bytes | 4,096 over | 0 free |
| 8,193 bytes | 4,097 over | 1 over |

Only the current 4,096 byte limit controls the CLI result. Exit codes are `0` within that limit, `1` over and `2` for malformed or unsupported input. The [proposed 8,192 byte limit](https://solana.com/upgrades/doubling-transaction-sizes) is displayed separately for planning. v0 stays at 1,232. The six demo packets have synthetic instruction data and empty signature slots.

### Compare the two formats

The [SDK comparison](https://github.com/shelbygrayman/alt-fit/actions/runs/49520596067) uses [1,000 generated cases](bench.mjs) with seed 402. Both versions use the same payer, account roles and application instruction bytes. v0 uses the smallest available lookup table combination. v1 lists accounts inline and includes two explicit resource settings totalling eight bytes. The v0 sample uses no Compute Budget instructions. This compares packet sizes only. It does not demonstrate equivalent execution, wallet compatibility or a mainnet migration rate.

**Kit 8.5.0 agreed on all 1,000 v1 sizes.** The v0 planner fit 624 inputs within 1,232 bytes. Kit encoded all 1,000 v1 inputs within 4,096 bytes. The largest v1 input was 2,915 bytes, so this comparison alone cannot test the upper boundary.

```sh
npm install --no-save --ignore-scripts @solana/kit@8.5.0
CHECK_V1=1 node --test v1.test.mjs
```

The test checks Kit's serialized output, reported size and the digest of all ordered v0 and v1 size pairs against an independent [calculation from the wire layout](https://solana.com/uk/news/transaction-v1-and-the-alt-trade-off). Expected SHA256 is `b433568877e875e439fcf4c3f7cf909035f425c60a82b30dcf4c6321cb024783`. The separate [mainnet benchmark](#mainnet-benchmark) only covers v0.


### Stress the limits

Run `node v1-bench.mjs` to inspect another 1,000 synthetic layouts with payloads deliberately spread across both thresholds. The script varies the instruction data length, uses one signature slot and a single instruction, and checks decoded lengths against the original sizes. These are unsigned fixtures. This distribution is artificial.

| Result | Packets |
| --- | ---: |
| Within 4,096 bytes | 470 |
| Above 4,096 and within 8,192 | 494 |
| Above both limits | 36 |

A packet can fit even when its base64 text looks too long. Decode the string before counting bytes.

| Byte budget | Characters at the limit | Packets that fit | Wrongly rejected by counting characters |
| --- | ---: | ---: | ---: |
| 4,096 bytes | 5,464 | 470 | 123 |
| 8,192 bytes (proposed) | 10,924 | 964 | 246 |

[GitHub Actions](https://github.com/shelbygrayman/alt-fit/actions/workflows/verify.yml) checks the same 1,000 inputs on Node 22 and 24. These counts describe the synthetic sample only.

The local median for decoding and inspecting all 1,000 strings was 4.190 ms on Node 24.24.0. Seven batches took 19.334, 4.190, 3.968, 3.023, 5.627, 3.774 and 7.479 ms after one warmup. Generation, assertions and output are outside the timer. Timing varies by machine.

## Solana Kit

Already have an unsigned v0 message in Node? Use the adapter before compression. Pass the full ordered arrays from available lookup tables and keep instruction data as bytes.

```js
import { getTransactionMessageSize } from '@solana/kit';
import { fitKit } from './kit.mjs';

const { message, report } = fitKit(originalMessage, addressesByLookupTableAddress);
const bytes = getTransactionMessageSize(message);
if (bytes !== report.optimal.bytes) throw Error('Unexpected compiled size');
if (!report.optimal.fits) throw Error('Still over budget');
console.log(bytes, report.optimal.headroom);
```

The returned message preserves fee payer, lifetime, signer references and instruction data. It assigns table addresses and original indices to eligible accounts. Keep the input uncompressed and sign only after recompilation and verification. No Solana package is required for the base CLI.

### Reproduce the SDK check

```sh
npm install --no-save --ignore-scripts @solana/kit@6.1.0
CHECK_KIT=1 node --test kit.test.mjs
```

Kit 6.1.0 matched all 1,001 inputs in the [verified run](https://github.com/shelbygrayman/alt-fit/actions/runs/49316885843). The test compares the planner with Kit's reported transaction size and the actual byte length of the unsigned transaction with signature slots. It uses the demo plus all 1,000 generated inputs. This measures encoding consistency. It does not test execution.

### Send a reproducible example

If Kit reports a different byte count, [open an issue](https://github.com/shelbygrayman/alt-fit/issues/new) with the Node and Kit versions, the expected and measured lengths, and a minimal synthetic input. Replace sensitive addresses and data while keeping duplicate keys, signer roles, table indices and data lengths consistent. Never include private keys, RPC credentials or unpublished signed transactions.

## Mainnet benchmark

**1,000 distinct signed Solana v0 transactions** across 47 finalized blocks, slots 481451300 through 481451346, on 14 December 2026. Every reconstructed layout matched the signed transaction size. The sample includes multiple programs and is not limited to Jupiter.

| Measurement | Result |
| --- | ---: |
| Smaller than the recorded layout | 52 of 1,000 |
| Total bytes saved | 189 |
| Largest saving on one transaction | 24 bytes |
| Smaller than greedy | 0 of 1,000 |
| Would exceed 1,232 bytes with all keys inline | 261 of 1,000 |

**Why greedy ties here.** A signed transaction records which table supplied each loaded address. Each address appears once. Replaying only those entries leaves no overlapping choices, so both strategies drop tables that load a single address. New builds can have overlapping candidate tables. The [synthetic benchmark](#synthetic-benchmark) tests that separate question.

The run passed over 15,276 transactions of other versions, 1,485 failed transactions or missing metadata records and 6,057 v0 transactions without lookup addresses. There were no duplicates or unsupported layouts among the remaining records.

Result digest · `1dcf65ceaf91bc7c753938dc42d2dcee5eeb90e685718cdcbb1611f9c63b6a6e`

### How to repeat the mainnet sample

```sh
node mainnet.mjs
```

This command uses public read only RPC calls. It scans up to 96 finalized Solana slots starting at 481451300 and stops at the first 1,000 eligible transactions in block order. It selects successful v0 messages with at least one loaded address and complete metadata, checks the block links, verifies each signed message and checks its reconstructed size against the original bytes. Repeated signatures count once. RPC errors and a short sample fail the current command.

See [the GitHub run](https://github.com/shelbygrayman/alt-fit/actions/runs/49316885843) and its downloadable mainnet results artifact (30 day retention). Run locally to regenerate `mainnet-results.json` while public endpoints still serve those blocks. Compare `summary.digest`, the SHA256 of the ordered result rows. Each row includes its signature, slot, original wire digest, table counts and byte totals.

The sample covers a short interval across Solana programs. It includes only transactions that landed. The replay has only the lookup addresses that each transaction actually loaded. It cannot recover unused entries, alternate candidate tables or rejected transactions. Consequently this measures the cost of retaining observed tables, not a general estimate of savings on new routes. See the [Jupiter examples](#explore-real-swaps) for the reconstruction method.

## Explore real swaps

For an offline copy, run `node visualise.mjs > AltFit.html` and open the resulting file in a browser. Select one of eight signed Jupiter swaps, change the byte allowance or open your own planner JSON. No server or network is needed. The slider adds a hypothetical number of wire bytes to each layout. It does not recompile an instruction.

**Mainnet replay · 22 April 2026** — All eight successful swaps matched their signed wire lengths. Seven were already as small as possible with the observed addresses. One went from **596 to 593 bytes** by dropping a table that supplied just one key. Greedy matched exact search on all eight. Three transactions would have exceeded 1,232 bytes with all addresses inline.

| Jupiter route | On chain | Greedy | Exact | All inline |
| --- | ---: | ---: | ---: | ---: |
| [1](https://solscan.io/tx/66NAH8RtPGibQg7MQFr2J9fhTz5uEV3TQj2gKyZZjDw5BHS9QpniknGCuAKdiyev1o2m3KHm9DKfo62TeMDB2RDb) | 614 | 614 | 614 | 1073 |
| [21](https://solscan.io/tx/TyswJcg75PHaMK4sjQ4XV7afimaaviEUXRbbiEWno9D3PMLHh5PTPuPq646ntSPijJxPQvuHAeRnwMcJi43DZyu) | 604 | 604 | 604 | 1091 |
| [7](https://solscan.io/tx/4DPfdCKCd3MLtWTUnBa2LSEXRjXo2nF79R4ediFuTL2sU38DfETX1c6yhAk6KofGhjdPEBGJtrzh8QZEiFvwe7Ng) | 1145 | 1145 | 1145 | 1908 |
| [8](https://solscan.io/tx/5HFr6ezvdgYu86kEJfbgWhu8DJ7aZDzD24FkGWLRAjU4FDNJdFeyJooyqvRHm783B1eCSQ5Sc9ifaBntZ7FzEtqj) | 596 | 593 | 593 | 1297 |
| [unknown 2](https://solscan.io/tx/2XD6vAGjFsEzFu9zhS5QFgjZ65yGaJEDgZUXUaWQoSdvu3bbAxxT2wtG8wXsbRCTKGEBscxhx36pi9qejSFp8Htj) | 843 | 843 | 843 | 1026 |
| [unrecognized 1](https://solscan.io/tx/45rnX5RNF7X1uRiQJ6kaowaJRWoH8BTrVE1N1gVsVZdYvLMAXBpGV1B9NL2n4AFyPTkaGZA15DL3C4y6fjxtAVCh) | 433 | 433 | 433 | 737 |
| [with ata 1](https://solscan.io/tx/39Z6bau2bQpY8kf67qNBZiLeA7zYS1SYyEzFjDa4w4fxc7XvRAU5HmXxjMDUmcYU5HTRoRa92CBs9MDi8viWh32T) | 647 | 647 | 647 | 861 |
| [with ata 3](https://solscan.io/tx/UnpVKhTh4nUF5jeScP1qAWLPK8UuHFXfsEoUaDe31W4DP88jFXHpGDeMK14HQVZesArxpC69N9S3DcYECKGjhZZ) | 1113 | 1113 | 1113 | 1848 |

The [pinned archive](https://github.com/jowency-me/solana-tx-parser/tree/71ba8bd960b2a7c74a5f9cec69f2ed597dedc1ca/testdata/transactions) contains 11 files matching `jupiter_route_*.json`. Three failed executions were excluded. The eight remaining signatures, slots and success statuses were checked on Solscan. This small sample spans 801 slots from first to last. It cannot establish a typical savings rate.

[Replay code](replay.mjs) checks Ed25519 signatures against the original v0 message and compares the measured wire length with the reconstructed supplied layout. The RPC metadata supplies the loaded addresses. Only the slots actually used by that transaction are known. The replay fills all other table positions with the ineligible payer to preserve indices without assuming additional coverage. The signature authenticates the message, not the external address metadata. [Results and hashes](routes.json)

```sh
# Fetch the pinned public archive and check the expected result digest
node replay.mjs --archive

# Or supply a directory containing the 11 pinned JSON files
node replay.mjs --archive ./testdata/transactions

# Inspect a successful v0 getTransaction response with base64 encoding
node replay.mjs transaction.json
node replay.mjs transaction.json --input > observed.json
```

Use the exported input for sizing only. The replay expects a standard compiled message without unused static keys, complete loaded addresses and the account limits below. Nothing is signed or broadcast.

## Bring your own v0 instructions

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

## Synthetic benchmark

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

## Why the v0 search works

Within the 64-account scope, all account and lookup vector counts fit in one byte. Moving an eligible address from a static key to a lookup saves 31 bytes. Each table costs 34 bytes for its key and two counts. For any subset, the saving is therefore **31 × distinct covered accounts − 34 × used tables**. Order can change which table supplies a key. Empty tables can always be dropped.

The planner keeps the payer, signers and invoked programs static. It merges roles across instructions, removes redundant subsets, seeds the search with greedy and prunes branches that cannot match the best saving. It rejects more than 20 remaining candidates to bound exponential work. The benchmark covers up to 10. Instruction data and account-reference lengths use compact-u16.

## v0 planner scope

The lookup table optimizer supports v0 only. Up to 64 distinct accounts, 12 signers and 64 top-level instructions. A fit measures packet size only. The tool cannot verify on-chain table contents, activation, instruction validity, compute costs, signatures or execution success. Confirm these independently. Solana v1 uses a different format.

[Solana wire format](https://solana.com/developers/docs/core/transactions/versioned-transactions) · [Transaction limits](https://solana.com/developers/docs/core/constants-reference) · [Lookup table trade-offs](https://solana.com/uk/news/transaction-v1-and-the-alt-trade-off)
