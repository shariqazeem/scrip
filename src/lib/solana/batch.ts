import type { Connection, VersionedTransactionResponse } from "@solana/web3.js";

/**
 * MANY TRANSACTIONS IN ONE ROUND TRIP. `getTransaction` once per signature is what an
 * endpoint refuses first: Solana's public RPC caps a *single method* far below its overall
 * rate, so a first index asking forty times in a row is forty refusals however slowly it
 * asks. `getTransactions` sends one JSON-RPC batch, which is one HTTP request and one call
 * against that cap, and a paid RPC bills it as one request too.
 *
 * A failed batch is not fatal: the caller gets nulls for that slice and reports them as
 * holds, the way a failed single read was reported before.
 *
 * Each answer is filed under the signatures its transaction carries, never by its place in the
 * batch: JSON-RPC lets a server answer in any order, web3.js's `getTransactions` keeps whatever
 * order comes back, and Solana's public endpoint reorders (5 Dec 2026: four of seven out of place).
 */
export const BATCH_SIZE = 25;

export async function transactionsFor(
  conn: Connection,
  signatures: readonly string[],
  size = BATCH_SIZE,
): Promise<Map<string, VersionedTransactionResponse | null>> {
  const out = new Map<string, VersionedTransactionResponse | null>();
  for (let i = 0; i < signatures.length; i += size) {
    const slice = signatures.slice(i, i + size);
    let got: Array<VersionedTransactionResponse | null>;
    try {
      got = await conn.getTransactions([...slice], { commitment: "confirmed", maxSupportedTransactionVersion: 0 });
    } catch {
      // One transaction the batch cannot carry (a version this client refuses, say) fails the
      // whole batch; asked one by one, only that one is missing.
      got = [];
      for (const sig of slice) {
        got.push(await conn.getTransaction(sig, { commitment: "confirmed", maxSupportedTransactionVersion: 0 }).catch(() => null));
      }
    }
    const wanted = new Set(slice);
    for (const sig of slice) if (!out.has(sig)) out.set(sig, null);
    for (const tx of got) {
      for (const sig of tx?.transaction.signatures ?? []) if (wanted.has(sig) && out.get(sig) === null) out.set(sig, tx);
    }
  }
  return out;
}
