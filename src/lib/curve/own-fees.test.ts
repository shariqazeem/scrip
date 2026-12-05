import { describe, expect, it } from "vitest";
import type { FeeInflow } from "./read";
import { ownFees } from "./own-fees";

const fee = (sig: string, keys: string[], from: FeeInflow["from"] = "the curve"): FeeInflow => ({ sig, at: 1, raw: 368n, from, keys });

describe("ownFees", () => {
  const claimer = "Keeper1111";
  const plan = "PlanQQQx111";
  const inflows = [
    fee("fromDhoom", [claimer, "curveDHOOM", plan]),
    fee("fromWill", [claimer, "curveWILL", plan]),
    fee("fromDemoPool", [claimer, "dammDEMO1", plan], "the graduated pool"),
    fee("graduationForward", [claimer, plan], "the graduation fee"),
  ];

  it("keeps only the fees whose claim named this launch's curve", () => {
    expect(ownFees(inflows, { pool: "curveWILL", dammPool: null }).map((f) => f.sig)).toEqual(["fromWill"]);
  });

  it("finds nothing for a launch whose curve no claim named, however busy its stock's Plan is", () => {
    expect(ownFees(inflows, { pool: "curveNOOR", dammPool: null })).toEqual([]);
  });

  it("counts a graduated launch's pool, and never a graduation fee forwarded without either", () => {
    expect(ownFees(inflows, { pool: "curveDEMO1", dammPool: "dammDEMO1" }).map((f) => f.sig)).toEqual(["fromDemoPool"]);
  });
});
