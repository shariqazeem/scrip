/**
 * BUILDERS' WEEK, 1–11 December 2026 (`/builders`): $20 each, paid in S&P 500, to the first five
 * builders who launch their product's token on Scrip Curve and save every payment from the same
 * wallet. Defined once: the page and the front door's pill read it, and the pill goes back to the
 * launchpad's own the moment entries close.
 */
export const BUILDERS = {
  /** Launches from this moment count (unix seconds, 1 Dec 2026 00:00 UTC). */
  opens: Date.UTC(2026, 11, 1) / 1000,
  /** Entries close at the end of Friday 11 December 2026, UTC. */
  closes: Date.UTC(2026, 11, 11, 23, 59, 59) / 1000,
  winners: 5,
  prizeUsd: 20,
  /** The announcement on X that entrants quote (posted 1 Dec 2026 by @scrippay). */
  post: "https://x.com/scrippay/status/2127692049340301485",
} as const;

export function buildersWeekOn(nowSeconds: number = Date.now() / 1000): boolean {
  return nowSeconds >= BUILDERS.opens && nowSeconds <= BUILDERS.closes;
}
