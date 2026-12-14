import {plan} from './alt-fit.mjs';

/**
 * Optimize an uncompressed, unsigned Solana Kit v0 message.
 * AccountRole uses bit 0 for writable and bit 1 for signer.
 * The return value preserves the original fee payer, instruction data and signer objects.
 */
export function fitKit(message, addressesByLookupTableAddress) {
  if (message.version !== 0) throw new TypeError('expected an uncompressed Kit v0 message');
  const instructions = message.instructions.map(({programAddress, accounts = [], data}) => {
    if (data !== undefined && !(data instanceof Uint8Array)) throw new TypeError('expected Uint8Array data');
    return {
      programId: programAddress,
      accounts: accounts.map(meta => {
        if ('lookupTableAddress' in meta || 'addressIndex' in meta) {
          throw new TypeError('pass the original message before compression');
        }
        const {address, role} = meta;
        if (!Number.isInteger(role) || role < 0 || role > 3) throw new TypeError('invalid Kit AccountRole');
        return {pubkey: address, isSigner: Boolean(role & 2), isWritable: Boolean(role & 1)};
      }),
      data: Buffer.from(data ?? []).toString('base64')
    };
  });
  const report = plan({payer:message.feePayer.address, version:0, instructions, addressesByLookupTableAddress});
  const selected = new Map();
  for (const table of report.optimal.lookups) {
    const entries = addressesByLookupTableAddress[table.address];
    for (const index of [...table.writableIndexes, ...table.readonlyIndexes]) {
      selected.set(entries[index], {lookupTableAddress:table.address, addressIndex:index});
    }
  }
  const optimized = {...message, instructions: message.instructions.map(ix => {
    if (!ix.accounts) return ix;
    return {...ix, accounts: ix.accounts.map(a => selected.has(a.address) ?
      {...a, ...selected.get(a.address)} : a)};
  })};
  return {message:optimized, report};
}
