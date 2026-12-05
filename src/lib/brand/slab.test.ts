import { createRequire } from "node:module";
import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { drawSlab, hash } from "./slab";
import { points } from "./slice";

const KIT = "/Users/macbookair/projects/scrip-launch/design/flagship/kit/mark.js";

describe("the slab on a receipt", () => {
  it("cuts the slice at the saver's rate and slides it one step up", () => {
    const d = drawSlab({ id: "a", paidUsd: 6, rate: 0.1 }, { width: 320, height: 120 });
    expect(d.parts.map((p) => p.role)).toEqual(["slab", "slice"]);
    expect(d.top).toBe(26); // round(120 × 0.22)
    const slice = d.parts[1]!.points;
    expect(slice[1]![0] - slice[0]![0]).toBeCloseTo(32, 6); // 10% of 320
    expect(slice[0]![1]).toBe(-26);
  });

  it("puts a Plan's match and a launch's fees beside it, each a step further up", () => {
    const d = drawSlab({ id: "b", paidUsd: 250, rate: 0.1, added: { usd: 12.5, by: "@northwind" }, launch: { usd: 1, from: "DEMO1" } });
    expect(d.parts.map((p) => p.role)).toEqual(["slab", "slice", "added", "launch"]);
    expect(d.parts[2]!.points[0]![1]).toBe(-52);
    // A launch's sliver never drops under 3 px.
    expect(d.parts[3]!.points[1]![0] - d.parts[3]!.points[0]![0]).toBeCloseTo(3, 6);
  });

  it("draws a waiting slice dashed and in place", () => {
    const d = drawSlab({ id: "c", paidUsd: 6, rate: 0.1, waiting: true });
    expect(d.top).toBe(0);
    expect(d.parts[1]!.dashed).toBe(true);
    expect(Math.min(...d.parts[1]!.points.map(([, y]) => y))).toBe(1);
  });

  it("derives its id from the record, never a counter", () => {
    const a = drawSlab({ id: "x", paidUsd: 6, rate: 0.1 });
    expect(drawSlab({ id: "x", paidUsd: 6, rate: 0.1 }).id).toBe(a.id);
    expect(drawSlab({ id: "y", paidUsd: 6, rate: 0.1 }).id).not.toBe(a.id);
    expect(hash("scrip")).toMatch(/^[0-9a-z]+$/);
  });

  // The kit is the reference drawing; when it is on this machine, the port must agree with it point for point.
  it.runIf(existsSync(KIT))("agrees with the flagship kit's slab()", () => {
    const kit = createRequire(import.meta.url)(KIT) as { slab: (r: unknown, o: unknown) => string };
    const rec = { id: "2ABbjE", paidUsd: 6, rate: 0.1, added: { usd: 0.5, by: "@shariq" } };
    const svg = kit.slab(rec, { width: 320, height: 120, text: false });
    const d = drawSlab(rec, { width: 320, height: 120 });
    for (const p of d.parts) expect(svg).toContain(`points="${points(p.points)}"`);
    expect(svg).toContain(`id="${d.id}"`);
  });
});
