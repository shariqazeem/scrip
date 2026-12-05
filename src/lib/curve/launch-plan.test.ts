/**
 * @vitest-environment node
 */
import { Keypair, PublicKey } from "@solana/web3.js";
import { describe, expect, it } from "vitest";
import { planPda } from "@/lib/plan/instructions";
import { DEPLOYED } from "./deployed";
import { LAUNCH_PLAN_TAG, feeTarget, isLaunchPlanId, launchPlanAddress, launchPlanEscrow, launchPlanId, launchPlanIdMatches, launchPlanLabel } from "./launch-plan";

// WILL's pool and Scrip's Plan sponsor, as on mainnet on 5 Dec 2026.
const WILL = new PublicKey("9jJeA7QmS9mKyhup4iFv1BP9Duxoaq6iVYAny9iWEFmN");
const SPONSOR = new PublicKey("BbDN31Q4qK53ddNuJnvpvWfC5UFMi87HGxQmuJobUv3q");

describe("a launch's own Plan", () => {
  it("is sixteen bytes: the tag, then the pool's first twelve", () => {
    const id = launchPlanId(WILL);
    expect(id.length).toBe(16);
    expect([...id.subarray(0, 4)]).toEqual([...LAUNCH_PLAN_TAG]);
    expect(Buffer.from(LAUNCH_PLAN_TAG).toString("utf8")).toBe("slp1");
    expect([...id.subarray(4)]).toEqual([...WILL.toBytes().subarray(0, 12)]);
  });

  it("is the same from the address string or the key, so anyone can derive it", () => {
    expect([...launchPlanId(WILL.toBase58())]).toEqual([...launchPlanId(WILL)]);
    expect(launchPlanAddress(SPONSOR, WILL).toBase58()).toBe(planPda(SPONSOR, launchPlanId(WILL)).toBase58());
  });

  it("differs for every launch", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 50; i++) seen.add(launchPlanAddress(SPONSOR, Keypair.generate().publicKey).toBase58());
    expect(seen.size).toBe(50);
  });

  it("is told apart from any other Plan by its tag, in bytes or hex", () => {
    expect(isLaunchPlanId(launchPlanId(WILL))).toBe(true);
    expect(isLaunchPlanId(Buffer.from(launchPlanId(WILL)).toString("hex"))).toBe(true);
    for (const plan of Object.values(DEPLOYED.plans)) expect(isLaunchPlanId(plan!.planId)).toBe(false);
    expect(isLaunchPlanId(new Uint8Array(15))).toBe(false);
  });

  it("matches its own pool and no other", () => {
    const id = launchPlanId(WILL);
    expect(launchPlanIdMatches(id, WILL)).toBe(true);
    expect(launchPlanIdMatches(Buffer.from(id).toString("hex"), WILL.toBase58())).toBe(true);
    expect(launchPlanIdMatches(id, Keypair.generate().publicKey)).toBe(false);
  });

  it("keeps its escrow in the curve's own stock, never the stock Plan's", () => {
    const own = launchPlanEscrow(SPONSOR, WILL, "QQQx").toBase58();
    expect(own).not.toBe(DEPLOYED.plans.QQQx!.escrow);
    expect(own).not.toBe(launchPlanEscrow(SPONSOR, WILL, "TSLAx").toBase58());
  });
});

describe("feeTarget", () => {
  it("sends a launch with its own Plan there, never to its stock's", () => {
    expect(feeTarget("ownPlan", "stockPlan")).toEqual({ plan: "ownPlan", own: true });
  });

  it("falls back to the stock's Plan while the launch has none", () => {
    expect(feeTarget(null, "stockPlan")).toEqual({ plan: "stockPlan", own: false });
  });

  it("sends nothing when neither exists", () => {
    expect(feeTarget(null, null)).toBeNull();
  });
});

describe("launchPlanLabel", () => {
  it("names the launch's trades", () => {
    expect(launchPlanLabel("WILL", WILL.toBase58())).toBe("WILL’s trades");
    expect(launchPlanLabel(null, WILL.toBase58())).toBe("9jJe…’s trades");
    expect(launchPlanLabel("  ", WILL.toBase58())).toBe("9jJe…’s trades");
  });
});
