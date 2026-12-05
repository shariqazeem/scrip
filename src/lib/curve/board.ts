/**
 * THE LAUNCH BOARD ON /CURVE — the order every launch is drawn in, and how far each is along its
 * curve, as words a card can print. Pure, so the order and the words are tested, not eyeballed.
 *
 * Launches whose launcher added their own picture come first, newest first among them, then every
 * other launch, newest first: a launch that took the trouble to say what it is leads the board, and
 * nothing is left off it.
 */
import type { ChainLaunch } from "./launches";

/** Every item, those `hasLogo` says yes to first; each group keeps the order it came in. */
export function logoFirst<T>(items: readonly T[], hasLogo: (item: T, index: number) => boolean): T[] {
  const yes: T[] = [];
  const no: T[] = [];
  items.forEach((item, i) => (hasLogo(item, i) ? yes : no).push(item));
  return [...yes, ...no];
}

export type CurveProgress = {
  /** How far along, in thousandths, 0 to 1,000: what the bar draws. */
  readonly perMille: number;
  /** Anything in the curve at all: a bar with a first buy in it is never drawn empty. */
  readonly started: boolean;
  readonly state: "graduated" | "full" | "filling";
  /** "Graduated", "Full, ready to graduate", "Under 1% to graduation", "12% to graduation". */
  readonly label: string;
};

/**
 * How far a launch is along its curve, from what the curve holds against where it graduates. Never
 * rounded up, and never down to nothing: a curve with a first buy in it reads "Under 1%", not "0%".
 */
export function progressOf(l: Pick<ChainLaunch, "migrated" | "quoteReserveRaw" | "thresholdRaw">): CurveProgress {
  if (l.migrated) return { perMille: 1000, started: true, state: "graduated", label: "Graduated" };
  if (l.thresholdRaw > 0n && l.quoteReserveRaw >= l.thresholdRaw) return { perMille: 1000, started: true, state: "full", label: "Full, ready to graduate" };
  const started = l.thresholdRaw > 0n && l.quoteReserveRaw > 0n;
  const perMille = started ? Number((l.quoteReserveRaw * 1000n) / l.thresholdRaw) : 0;
  const percent = started ? Number((l.quoteReserveRaw * 100n) / l.thresholdRaw) : 0;
  const label = started && percent === 0 ? "Under 1% to graduation" : `${percent}% to graduation`;
  return { perMille, started, state: "filling", label };
}

/** The letter a launch without its own picture is drawn with: its symbol's first, or "?". */
export function initialOf(symbol: string | null | undefined): string {
  const c = (symbol ?? "").replace(/[^A-Za-z0-9]/g, "").charAt(0);
  return c ? c.toUpperCase() : "?";
}
