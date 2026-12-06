/**
 * WHAT A WALLET SHORT OF SOL IS SHOWN, in thousandths of a SOL. The total is rounded up and what
 * the wallet holds is rounded down, so the amount to send (their difference) agrees with the two
 * figures above it and is never less than what is missing. Every part but the last is rounded
 * down, so a deposit or a prepaid fee is never written larger than it is and what comes back is
 * never less than the card said; the last part, the network fee and Solana's minimum (most of
 * which stays in the wallet), takes what rounding left, so the rows add up to the total exactly.
 */

/** A thousandth of a SOL, in lamports. */
export const MILLI_SOL = 1_000_000n;

export type NeedFigures = {
  /** What starting needs, rounded up. */
  total: bigint;
  /** What the wallet holds, rounded down. */
  have: bigint;
  /** What to send: `total − have`, never less than what is missing; nothing when nothing is. */
  send: bigint;
  /** Each part, in the order given, adding up to `total`; null when the parts do not make `need`. */
  parts: bigint[] | null;
};

export function needFigures(need: bigint, have: bigint, parts: readonly bigint[] | null): NeedFigures {
  const total = (need + MILLI_SOL - 1n) / MILLI_SOL;
  const held = have / MILLI_SOL;
  // Short by even a lamport, the difference as written (always above zero then); else nothing.
  const send = have >= need ? 0n : total - held;
  if (!parts || parts.length === 0 || parts.reduce((a, b) => a + b, 0n) !== need) return { total, have: held, send, parts: null };
  const out = parts.map((p) => p / MILLI_SOL);
  out[out.length - 1] = total - out.slice(0, -1).reduce((a, b) => a + b, 0n);
  return { total, have: held, send, parts: out };
}

/** Thousandths of a SOL as the card writes them: "0.029". */
export const milliSolText = (m: bigint): string => (Number(m) / 1000).toFixed(3);
