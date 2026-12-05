import "server-only";

/**
 * What the wallet's stocks moved in dollars over the last 24 hours (the moves are Jupiter's, read by
 * `displayMoves` in components/start/display-prices.ts, for display), at display prices: for each one,
 * what it is worth now less what the same units were worth a day ago. Null unless every priced
 * stock has a move, so the figure is never a part passed off as the whole.
 */
export function dayMoveUsd(rows: ReadonlyArray<{ readonly mint: string; readonly usdValue: number | null }>, moves: ReadonlyMap<string, number>): number | null {
  let sum = 0;
  let any = false;
  for (const r of rows) {
    if (r.usdValue === null) continue;
    const pct = moves.get(r.mint);
    if (pct === undefined || pct <= -100) return null;
    sum += r.usdValue - r.usdValue / (1 + pct / 100);
    any = true;
  }
  return any ? sum : null;
}
