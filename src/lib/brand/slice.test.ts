import { describe, expect, it } from "vitest";
import { MARK, MARK_SMALL, PUBLIC_RATE, cut, points, viewBox, type Point } from "./slice";

/** Shoelace area of a polygon. */
const area = (pts: readonly Point[]) =>
  Math.abs(pts.reduce((sum, [x, y], i) => {
    const [nx, ny] = pts[(i + 1) % pts.length] ?? [0, 0];
    return sum + x * ny - nx * y;
  }, 0)) / 2;

describe("the slice rule", () => {
  it("draws the public mark exactly as the flagship kit does", () => {
    // design/flagship/kit/README.md: slab 140 × 100, lean 1 in 5, kerf 6, slid 25, cut at 30%.
    expect(points(MARK.slab)).toBe("0,0 105,0 85,100 0,100");
    expect(points(MARK.slices[0])).toBe("116,-25 158,-25 138,75 96,75");
    expect(PUBLIC_RATE).toBe(0.3);
    // Below 64 px the kerf is 8.
    expect(points(MARK_SMALL.slab)).toBe("0,0 104,0 84,100 0,100");
  });

  it("makes the slice's area exactly the rate of the slab's", () => {
    for (const rate of [0.05, 0.1, 0.2, 0.35]) {
      const c = cut({ rate });
      expect(area(c.slices[0])).toBeCloseTo(rate * 140 * 100, 6);
    }
  });

  it("puts a match beside the saver's slice, one step further up the cut", () => {
    const c = cut({ rate: 0.1, extras: [0.05] });
    expect(c.slices).toHaveLength(2);
    const mine = c.slices[0];
    const added = c.slices[1]!;
    expect(Math.min(...added.map(([x]) => x))).toBeGreaterThan(Math.min(...mine.map(([x]) => x)));
    expect(Math.min(...added.map(([, y]) => y))).toBeLessThan(Math.min(...mine.map(([, y]) => y)));
    expect(area(added)).toBeCloseTo(0.05 * 140 * 100, 6);
  });

  it("is deterministic and clamps nonsense", () => {
    expect(points(cut({ rate: 0.1 }).slices[0])).toBe(points(cut({ rate: 0.1 }).slices[0]));
    expect(cut({ rate: Number.NaN }).slices[0]).toEqual(MARK.slices[0]);
    expect(area(cut({ rate: 3 }).slices[0])).toBeCloseTo(0.5 * 140 * 100, 6);
  });

  it("frames every polygon in its viewBox", () => {
    expect(viewBox(MARK)).toBe("0 -25 158 125");
    expect(viewBox(MARK, 2)).toBe("-2 -27 162 129");
  });
});
