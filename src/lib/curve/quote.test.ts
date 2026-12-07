// @vitest-environment node
import { getVariableFeeNumerator } from "@meteora-ag/dynamic-bonding-curve-sdk";
import BN from "bn.js";
import { describe, expect, it } from "vitest";
import { FEE_DENOMINATOR, buyFigures, priceMovePct } from "./quote";

/**
 * The quote a launch page shows before anyone signs (`quote.ts`): what the buy delivers, the least
 * it accepts, the fee it pays with its ceiling, the price move, and the stock that stays in the
 * wallet. Pure arithmetic over the quotes' numbers.
 */

const Q64 = 1n << 64n;

describe("the price move", () => {
  it("is the square of the square-root price's ratio, less one", () => {
    // sqrt price up 10%: the price is up 21%.
    expect(priceMovePct(Q64, (Q64 * 110n) / 100n)).toBeCloseTo(21, 6);
    expect(priceMovePct(Q64 * 1000n, Q64 * 1000n)).toBe(0);
  });

  it("keeps its precision on Q64.64 numbers far past 2^53", () => {
    const before = 79_226_673_521_066_979_257_578_248_091n; // a real curve's sqrt price, about 2^96
    const after = before + before / 1_000_000n; // up one part in a million
    expect(priceMovePct(before, after)).toBeCloseTo(0.0002, 6);
  });

  it("is zero, never a division by zero, when the price before is unknown", () => {
    expect(priceMovePct(0n, Q64)).toBe(0);
  });
});

/** A $20 buy of DHOOM as the curve quoted it on 7 Dec 2026 (stock and tokens in base units). */
const dhoom = {
  outputAmount: 75_737_829_818_409n,
  minimumAmountOut: 73_465_694_923_856n,
  tradingFee: 24_514n,
  protocolFee: 6_128n,
  referralFee: 0n,
  amountLeft: 0n,
  sqrtPriceBefore: Q64 * 1_000n,
  sqrtPriceAfter: (Q64 * 1_076_550n) / 1_000n,
};

describe("a buy's figures", () => {
  it("are the curve's own output, minimum and fee on the stock the route guarantees", () => {
    const f = buyFigures({ routeOut: 3_084_729n, routeMin: 3_053_881n, q: dhoom, baseFeeBps: 100, maxVariableFeeNumerator: 0n });
    expect(f.tokensRaw).toBe(75_737_829_818_409n);
    expect(f.tokensMinRaw).toBe(73_465_694_923_856n);
    expect(f.stockIntoCurveRaw).toBe(3_053_881n);
    // The route's stock above its minimum stays in the buyer's wallet.
    expect(f.stockMarginRaw).toBe(30_848n);
    // 30,642 of fee on 3,053,881 of stock in: 1.0034%.
    expect(f.feePct).toBeCloseTo(1.003379, 5);
    expect(f.priceMovePct).toBeCloseTo((1.07655 ** 2 - 1) * 100, 4);
    expect(f.partial).toBe(false);
  });

  it("put the fee on what the curve took when it fills before taking it all, and say so", () => {
    const f = buyFigures({ routeOut: 1_010n, routeMin: 1_000n, q: { ...dhoom, tradingFee: 4n, protocolFee: 1n, amountLeft: 500n }, baseFeeBps: 100, maxVariableFeeNumerator: 0n });
    expect(f.stockIntoCurveRaw).toBe(500n);
    expect(f.feePct).toBe(1);
    expect(f.partial).toBe(true);
  });

  it("never show a margin the route didn't quote", () => {
    const f = buyFigures({ routeOut: 900n, routeMin: 1_000n, q: dhoom, baseFeeBps: 100, maxVariableFeeNumerator: 0n });
    expect(f.stockMarginRaw).toBe(0n);
  });
});

describe("the fee's ceiling", () => {
  it("is today's base fee and the largest dynamic part Scrip Curve's configs allow: 1.20%", () => {
    // Every Scrip Curve config on mainnet, read 7 Dec 2026: bin step 1, variable fee control 956,
    // max volatility accumulator 14,460,000.
    const dynamicFee = { initialized: 1, maxVolatilityAccumulator: 14_460_000, variableFeeControl: 956, binStep: 1, binStepU128: new BN(0), filterPeriod: 10, decayPeriod: 120, reductionFactor: 5000 };
    const max = BigInt(getVariableFeeNumerator(dynamicFee as never, { volatilityAccumulator: new BN(dynamicFee.maxVolatilityAccumulator) } as never).toString());
    expect(Number(max) / Number(FEE_DENOMINATOR)).toBeCloseTo(0.002, 5);
    const f = buyFigures({ routeOut: 1_000n, routeMin: 1_000n, q: { ...dhoom, amountLeft: 0n }, baseFeeBps: 100, maxVariableFeeNumerator: max });
    expect(f.feeMaxPct).toBeCloseTo(1.2, 3);
  });
});
