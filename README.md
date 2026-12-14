# alt-fit

Find the smallest Solana v0 transaction you can build with the address lookup tables you already have. Run it locally before signing, or fail CI when even the best combination exceeds 1,232 bytes.

[Solana Kit adapter](#solana-kit) · [1,000 signed transactions](#mainnet-benchmark) · [Interactive explorer](#explore-real-swaps)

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

Run `node visualise.mjs > AltFit.html` and open the resulting file in a browser. Select one of eight signed Jupiter swaps, change the byte allowance or open your own planner JSON. No server or network is needed. The slider adds a hypothetical number of wire bytes to each layout. It does not recompile an instruction.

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

## Why the search works

Within the 64-account scope, all account and lookup vector counts fit in one byte. Moving an eligible address from a static key to a lookup saves 31 bytes. Each table costs 34 bytes for its key and two counts. For any subset, the saving is therefore **31 × distinct covered accounts − 34 × used tables**. Order can change which table supplies a key. Empty tables can always be dropped.

The planner keeps the payer, signers and invoked programs static. It merges roles across instructions, removes redundant subsets, seeds the search with greedy and prunes branches that cannot match the best saving. It rejects more than 20 remaining candidates to bound exponential work. The benchmark covers up to 10. Instruction data and account-reference lengths use compact-u16.

## Scope

Solana v0 only. Up to 64 distinct accounts, 12 signers and 64 top-level instructions. A fit measures packet size only. The tool cannot verify on-chain table contents, activation, instruction validity, compute costs, signatures or execution success. Confirm these independently. Solana v1 uses a different format.

[Solana wire format](https://solana.com/developers/docs/core/transactions/versioned-transactions) · [Transaction limits](https://solana.com/developers/docs/core/constants-reference) · [Lookup table trade-offs](https://solana.com/uk/news/transaction-v1-and-the-alt-trade-off)
