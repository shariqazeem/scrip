/**
 * WHAT A BUY WOULD DELIVER, BEFORE ANYONE SIGNS — the figures a launch page shows under the amount,
 * from the same two quotes the buy itself is built on (`quoteBuy` in `build.ts`): Jupiter's route
 * from SOL or USDC into the curve's stock, then Meteora's own curve quote (`swapQuote2`) for the
 * route's guaranteed minimum, which is exactly what the buy puts into the curve.
 *
 * Pure arithmetic over the quotes' raw numbers, so it is tested without a network. Every figure is
 * a quote, not a promise: the chain enforces only the minimum, and refuses the buy below it.
 */

/** A buy, quoted. Raw amounts are in each token's base units; percentages are percent (1.5 = 1.5%). */
export type BuyQuote = {
  /** The token the buy is expected to deliver. */
  readonly tokensRaw: bigint;
  /** The least it accepts: below this the curve refuses the buy. */
  readonly tokensMinRaw: bigint;
  /** The stock that goes into the curve: the route's guaranteed minimum. */
  readonly stockIntoCurveRaw: bigint;
  /** The stock the route is expected to deliver above that minimum, which stays in the buyer's wallet. */
  readonly stockMarginRaw: bigint;
  /** The trading fee this buy pays, base and dynamic together, as a share of the stock going in. Null on a graduated pool. */
  readonly feePct: number | null;
  /** The most the fee can be right now: today's base fee and the largest dynamic part the config allows. */
  readonly feeMaxPct: number | null;
  /** How far this buy alone moves the price: the curve's, or on a graduated pool, Jupiter's impact. */
  readonly priceMovePct: number;
  /** The curve fills before taking all of it; what it can't take stays in the wallet as stock. */
  readonly partial: boolean;
};

/** The parts of Meteora's `swapQuote2` answer the figures need, as base-unit integers. */
export type CurveQuoteNumbers = {
  readonly outputAmount: bigint;
  readonly minimumAmountOut: bigint;
  readonly tradingFee: bigint;
  readonly protocolFee: bigint;
  readonly referralFee: bigint;
  readonly amountLeft: bigint;
  /** The curve's square-root price before the buy and after it (Q64.64; only their ratio is used). */
  readonly sqrtPriceBefore: bigint;
  readonly sqrtPriceAfter: bigint;
};

/** Meteora's fee numerators are out of a billion. */
export const FEE_DENOMINATOR = 1_000_000_000n;

/**
 * The figures for a buy on a curve: `routeOut` is what the route is expected to deliver, `routeMin`
 * its guaranteed minimum (the stock that goes into the curve), `q` the curve's quote for `routeMin`.
 * `baseFeeBps` is the base fee now and `maxVariableFeeNumerator` the largest dynamic part, out of
 * `FEE_DENOMINATOR`.
 */
export function buyFigures(input: { routeOut: bigint; routeMin: bigint; q: CurveQuoteNumbers; baseFeeBps: number; maxVariableFeeNumerator: bigint }): BuyQuote {
  const { routeOut, routeMin, q } = input;
  const fee = q.tradingFee + q.protocolFee + q.referralFee;
  // The fee is taken from what the curve takes in; when it fills early, that is less than the minimum.
  const taken = routeMin - q.amountLeft;
  return {
    tokensRaw: q.outputAmount,
    tokensMinRaw: q.minimumAmountOut,
    stockIntoCurveRaw: taken,
    stockMarginRaw: routeOut > routeMin ? routeOut - routeMin : 0n,
    feePct: taken > 0n ? ratioPct(fee, taken) : null,
    feeMaxPct: input.baseFeeBps / 100 + ratioPct(input.maxVariableFeeNumerator, FEE_DENOMINATOR),
    priceMovePct: priceMovePct(q.sqrtPriceBefore, q.sqrtPriceAfter),
    partial: q.amountLeft > 0n,
  };
}

/** `part / whole` as a percent, kept exact to a millionth of a percent before it becomes a number. */
function ratioPct(part: bigint, whole: bigint): number {
  if (whole <= 0n) return 0;
  return Number((part * 100_000_000n) / whole) / 1_000_000;
}

/**
 * How far the price moved, in percent: the price is the square of the square-root price, so the
 * move is (after / before)² − 1. Both are Q64.64 integers far past 2^53; their ratio is taken with
 * 18 digits kept, then squared.
 */
export function priceMovePct(sqrtBefore: bigint, sqrtAfter: bigint): number {
  if (sqrtBefore <= 0n) return 0;
  const SCALE = 1_000_000_000_000_000_000n;
  const ratio = Number((sqrtAfter * SCALE) / sqrtBefore) / 1e18;
  return (ratio * ratio - 1) * 100;
}
