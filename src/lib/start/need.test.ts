import { describe, expect, it } from "vitest";
import { MILLI_SOL, milliSolText, needFigures } from "./need";

/**
 * The low-SOL screen's figures (`need.ts`): the parts add up to the total as written, a deposit or
 * a prepaid fee is never written larger than it is, the amount to send is the total less what the
 * wallet holds as written, and sending it is always enough.
 */

// Read off scrip.work on 7 Dec 2026 for a wallet with no USDC account: prepaid saves, the savings
// record's deposit, the USDC account, the network fee and Solana's minimum.
const FRESH = [20_000_000n, 3_322_320n, 1_488_440n, 4_090_880n];
const sum = (xs: readonly bigint[]) => xs.reduce((a, b) => a + b, 0n);

describe("what a wallet short of SOL is shown", () => {
  it("adds the parts up to the total, where rounding each alone would not", () => {
    // Each rounded alone: 0.020 + 0.003 + 0.001 + 0.004 = 0.028, under a total of 0.029.
    const f = needFigures(sum(FRESH), 12_345_678n, FRESH);
    expect(milliSolText(f.total)).toBe("0.029");
    expect(f.parts!.map(milliSolText)).toEqual(["0.020", "0.003", "0.001", "0.005"]);
    expect(sum(f.parts!)).toBe(f.total);
  });

  it("asks for the total less what the wallet holds, as both are written", () => {
    const f = needFigures(sum(FRESH), 12_345_678n, FRESH);
    expect(milliSolText(f.have)).toBe("0.012");
    expect(milliSolText(f.send)).toBe("0.017");
    expect(f.send).toBe(f.total - f.have);
  });

  it("never asks for less than what is missing", () => {
    // Missing 0.01849: rounding to the nearest thousandth would ask for 0.018 and leave it short.
    const need = 28_490_000n;
    expect(milliSolText(needFigures(need, 10_000_000n, null).send)).toBe("0.019");
    for (const have of [0n, 1n, 999_999n, 1_000_000n, 12_345_678n, 28_489_999n]) {
      expect(have + needFigures(need, have, null).send * MILLI_SOL).toBeGreaterThanOrEqual(need);
    }
    expect(needFigures(need, need, null).send).toBe(0n);
  });

  it("leaves a part of zero at zero, and exact parts exact", () => {
    const withAccount = [20_000_000n, 3_322_320n, 0n, 4_090_880n];
    const f = needFigures(sum(withAccount), 0n, withAccount);
    expect(f.parts!.map(milliSolText)).toEqual(["0.020", "0.003", "0.000", "0.005"]);
    expect(sum(f.parts!)).toBe(f.total);
    const exact = [20_000_000n, 3_000_000n, 0n, 4_000_000n];
    expect(needFigures(sum(exact), 0n, exact).parts).toEqual([20n, 3n, 0n, 4n]);
  });

  it("holds for any parts, and draws no breakdown when the parts do not make the total", () => {
    let seed = 7;
    const next = () => (seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648);
    for (let n = 0; n < 500; n++) {
      const parts = [0, 1, 2, 3].map(() => BigInt(next() % 30_000_000));
      const f = needFigures(sum(parts), 0n, parts);
      expect(sum(f.parts!)).toBe(f.total);
      // A deposit or a fee is its own value rounded down; the last part at least its own.
      parts.slice(0, -1).forEach((p, i) => expect(f.parts![i]).toBe(p / MILLI_SOL));
      expect(f.parts![3]! * MILLI_SOL).toBeGreaterThanOrEqual(parts[3]! - (parts[3]! % MILLI_SOL));
    }
    expect(needFigures(sum(FRESH) + 1n, 0n, FRESH).parts).toBeNull();
    expect(needFigures(0n, 0n, []).parts).toBeNull();
  });
});
