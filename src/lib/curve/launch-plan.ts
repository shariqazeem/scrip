import { PublicKey } from "@solana/web3.js";
import { planEscrow, planPda } from "@/lib/plan/instructions";
import { type CurveStock, curveQuote } from "./preset";

/**
 * A LAUNCH'S OWN PLAN (since 5 Dec 2026). Until then Scrip's share of every launch's trading fees
 * went to one Plan per stock, for savers the launcher had never met. A real launch can now have a
 * Plan of its own: its fees add stock to its own community's saves, and the receipt names the
 * launch ("Added by WILL's trades").
 *
 * Its id is made from the launch's pool, so anyone can find a launch's Plan from the chain: the four
 * bytes "slp1", then the pool's first twelve bytes. The tag also lets a page tell a launch's Plan
 * from any other Plan without a lookup. The sponsor is Scrip's Plan sponsor, the same wallet as the
 * stock Plans, so closing one returns its stock to Scrip and never to a launcher.
 *
 * The routing is Scrip's servers', not the program's: the fee claimer names the receiver of every
 * claim (`curveFeeToPlan`), and names a launch's own Plan whenever one exists, else its stock's.
 */
export const LAUNCH_PLAN_TAG = Uint8Array.from([0x73, 0x6c, 0x70, 0x31]); // "slp1"

const keyOf = (k: PublicKey | string) => (typeof k === "string" ? new PublicKey(k) : k);

/** The sixteen-byte plan id of a launch's own Plan: "slp1", then the pool's first twelve bytes. */
export function launchPlanId(pool: PublicKey | string): Uint8Array {
  const id = new Uint8Array(16);
  id.set(LAUNCH_PLAN_TAG, 0);
  id.set(keyOf(pool).toBytes().subarray(0, 12), 4);
  return id;
}

/** Whether a plan id (bytes or hex) is a launch's own Plan. */
export function isLaunchPlanId(id: Uint8Array | string): boolean {
  const bytes = typeof id === "string" ? Uint8Array.from(Buffer.from(id, "hex")) : id;
  return bytes.length === 16 && LAUNCH_PLAN_TAG.every((b, i) => bytes[i] === b);
}

/** Whether this launch's pool is the one a launch Plan's id was made from. */
export function launchPlanIdMatches(id: Uint8Array | string, pool: PublicKey | string): boolean {
  const bytes = typeof id === "string" ? Uint8Array.from(Buffer.from(id, "hex")) : id;
  const want = launchPlanId(pool);
  return bytes.length === 16 && want.every((b, i) => bytes[i] === b);
}

/** The launch's own Plan account under a sponsor. It may not exist: a Plan is opened per launch, by hand. */
export function launchPlanAddress(sponsor: PublicKey | string, pool: PublicKey | string): PublicKey {
  return planPda(keyOf(sponsor), launchPlanId(pool));
}

/** That Plan's escrow: its own account in the stock the curve is priced in. */
export function launchPlanEscrow(sponsor: PublicKey | string, pool: PublicKey | string, stock: CurveStock): PublicKey {
  return planEscrow(keyOf(sponsor), launchPlanId(pool), curveQuote(stock));
}

export type FeeTarget<T> = { readonly plan: T; readonly own: boolean };

/**
 * Where a launch's fees go: its own Plan when one is open, else the Plan in its stock, else nowhere.
 * A launch with its own Plan never pays the stock's, and never another launch's.
 */
export function feeTarget<T>(own: T | null, stock: T | null): FeeTarget<T> | null {
  if (own !== null) return { plan: own, own: true };
  if (stock !== null) return { plan: stock, own: false };
  return null;
}

/** "WILL's trades": how a receipt names what a launch's own Plan added. */
export function launchPlanLabel(symbol: string | null, pool: string): string {
  const s = symbol?.trim();
  return s ? `${s}’s trades` : `${pool.slice(0, 4)}…’s trades`;
}
