import type { FeeInflow } from "./read";

/**
 * WHAT ONE LAUNCH PAID SAVERS. Every launch priced in a stock pays into that stock's one Plan, so
 * the Plan's history mixes all of them: until 5 December 2026 a launch's page called the Plan's
 * latest fee its own, and WILL, with no trade at all, showed another launch's fee as "Latest to
 * savers". Scrip's saving service claims one launch per transaction (`launchFeesToPlan` in
 * src/keeper/index.ts), and the claim names the curve, or after graduation the pool, it came from.
 * A graduation fee reaches the Plan in a transfer of its own that names neither, so it is never
 * counted as any one launch's.
 */
export function ownFees(
  inflows: readonly FeeInflow[],
  launch: { readonly pool: string; readonly dammPool: string | null },
): FeeInflow[] {
  return inflows.filter((f) => f.keys.includes(launch.pool) || (launch.dammPool !== null && f.keys.includes(launch.dammPool)));
}
