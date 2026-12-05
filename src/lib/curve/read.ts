import "server-only";

import { PublicKey } from "@solana/web3.js";
import { type Outcome, held, ok } from "@/lib/outcome";
import { planAt } from "@/lib/plan/read";
import { connection } from "@/lib/solana/connection";
import { readTxViewsAll } from "@/lib/solana/tx-view";
import { DEPLOYED } from "./deployed";
import { type ChainLaunch, launchesOnChain } from "./launches";
import { isLaunchPlanId, launchPlanAddress, launchPlanEscrow } from "./launch-plan";
import { CURVE_STOCKS, type CurveStock, DAMM_V2_PROGRAM_ID, DBC_PROGRAM_ID } from "./preset";

/**
 * SCRIP CURVE, READ FROM THE CHAIN — the Plan in each stock that the launches fund, every launch on
 * every config, and every fee that reached a Plan's escrow, for /curve. Every figure is an account
 * or a transaction read now; when nothing is deployed the page says so. Held for a minute: the
 * page is public and the chain is the scarce thing.
 */
export type FeeInflow = {
  readonly sig: string;
  readonly at: number;
  readonly raw: bigint;
  readonly from: "the curve" | "the graduated pool" | "the graduation fee";
  /** Every account the transaction named: a claim names the one curve or graduated pool it came from (`ownFees`). */
  readonly keys: readonly string[];
};

export type CurvePlanView = {
  readonly stock: CurveStock;
  readonly address: string;
  readonly escrow: string;
  readonly name: string | null;
  readonly sponsorHandle: string | null;
  readonly escrowRaw: bigint | null;
  readonly decimals: number;
  readonly members: number;
  readonly matches: number;
  readonly matchedRaw: bigint;
  readonly matchedUsdc: bigint;
  /** Every fee transfer into the escrow found in its recent history, newest first. */
  readonly inflows: readonly FeeInflow[];
  /** True when `inflows` was read from the escrow's whole history, so a fee missing from it never happened. */
  readonly inflowsComplete: boolean;
  readonly fromLaunchesRaw: bigint;
};

const HOLD_MS = 60_000;
/**
 * Every launch as last read, and when (ms). Null when the chain has not been read in this process:
 * a page then says it could not read it, never "no launch yet", which on 12 November 2026 /curve
 * said over two launches while its endpoint refused every call.
 */
export type LaunchesRead = { readonly list: readonly ChainLaunch[]; readonly at: number } | null;
type Read = { at: number; plans: Promise<CurvePlanView[]>; launches: Promise<LaunchesRead> };
const g = globalThis as typeof globalThis & { __scripCurveRead3?: Read; __scripCurveLaunchesGood?: LaunchesRead };

export function readCurve(): Read {
  const hit = g.__scripCurveRead3;
  if (hit && Date.now() - hit.at < HOLD_MS) return hit;
  // A read that fails answers with the last one that did not: launches only ever add up.
  const lastGood = (): LaunchesRead => g.__scripCurveLaunchesGood ?? null;
  const fresh: Read = {
    at: Date.now(),
    plans: readPlans().catch(() => []),
    launches: launchesOnChain(connection()).then(
      (r) => {
        if (!r.ok) return lastGood();
        const good: LaunchesRead = { list: r.value, at: Date.now() };
        g.__scripCurveLaunchesGood = good;
        return good;
      },
      () => lastGood(),
    ),
  };
  g.__scripCurveRead3 = fresh;
  return fresh;
}

/** How many Plans the launches pay into: the Plans the page can expect to read. */
export const DEPLOYED_PLANS = CURVE_STOCKS.filter((s) => DEPLOYED.plans[s]).length;

/**
 * Scrip Curve in one line, for the pages that mention it beside the rest of Scrip: how many
 * launches are on chain, how many graduated, and how many fees reached a Plan. Null when the
 * chain could not be read, so a page says nothing rather than a zero that means "unknown"; and
 * null while any Plan is unread, because its fees would be missing from the count.
 */
export type CurveCounts = { readonly launches: number; readonly graduated: number; readonly fees: number };
export async function curveCounts(): Promise<CurveCounts | null> {
  const read = readCurve();
  const [plans, launches] = await Promise.all([read.plans, read.launches]);
  if (!launches || plans.length < DEPLOYED_PLANS) return null;
  if (launches.list.length === 0 && plans.length === 0) return null;
  return { launches: launches.list.length, graduated: launches.list.filter((l) => l.migrated).length, fees: plans.reduce((n, p) => n + p.inflows.length, 0) };
}

async function readPlans(): Promise<CurvePlanView[]> {
  const all = await Promise.all(CURVE_STOCKS.map((stock) => curvePlan(stock)));
  return all.filter((p): p is CurvePlanView => p !== null);
}

/**
 * ONE STOCK'S PLAN, for a launch's page, which needs only the Plan its fees go to. Its fees reach the
 * Plan at most every half hour, so it is held five minutes and then answered from what is held while
 * it is read again behind the reader: a visit after a quiet spell no longer waits on fifty transactions.
 */
const PLAN_FRESH_MS = 5 * 60_000;
type PlanHeld = { at: number; value: Promise<CurvePlanView | null>; refreshing: boolean };
const gp = globalThis as typeof globalThis & { __scripCurvePlans?: Map<CurveStock, PlanHeld> };
const plansHeld = (gp.__scripCurvePlans ??= new Map<CurveStock, PlanHeld>());

export function curvePlan(stock: CurveStock): Promise<CurvePlanView | null> {
  const hit = plansHeld.get(stock);
  if (hit && (Date.now() - hit.at < PLAN_FRESH_MS || hit.refreshing)) return hit.value;
  if (hit) {
    hit.refreshing = true;
    void readPlan(stock)
      .catch(() => null)
      .then((v) => {
        if (v) plansHeld.set(stock, { at: Date.now(), value: Promise.resolve(v), refreshing: false });
        else hit.refreshing = false;
      });
    return hit.value;
  }
  const value = readPlan(stock).catch(() => null);
  plansHeld.set(stock, { at: Date.now(), value, refreshing: false });
  // A read that failed is not held: the next reader tries again.
  void value.then((v) => {
    if (!v && plansHeld.get(stock)?.value === value) plansHeld.delete(stock);
  });
  return value;
}

/**
 * A Plan that could not be read throws, so `curvePlan` keeps the last view it had (or none):
 * until 12 November 2026 an unread Plan came back as zero members and zero from launches, and
 * /curve printed those zeros as facts.
 */
async function readPlan(stock: CurveStock): Promise<CurvePlanView | null> {
  const p = DEPLOYED.plans[stock];
  if (!p) return null;
  const view = await planAt(p.address);
  if (!view.ok) throw new Error(view.why);
  const plan = view.value;
  if (!plan) return null;
  const { inflows, complete } = await feeInflows(new PublicKey(p.escrow));
  return {
    stock,
    address: p.address,
    escrow: p.escrow,
    name: plan.name,
    sponsorHandle: plan.sponsorHandle,
    escrowRaw: plan.escrowRaw,
    decimals: plan.decimals,
    members: plan.members,
    matches: plan.matches,
    matchedRaw: plan.matchedRaw,
    matchedUsdc: plan.matchedUsdc,
    inflows,
    inflowsComplete: complete,
    fromLaunchesRaw: inflows.reduce((n, f) => n + f.raw, 0n),
  };
}

/**
 * The escrow's recent history, kept to what came from a launch: Meteora's curve or graduated pool
 * claiming into it, or the fee claimer forwarding a graduation fee. A sponsor's own top-up or a
 * match paid out is neither, and is left out.
 */
const FEE_HISTORY = 50;

async function feeInflows(escrow: PublicKey): Promise<{ inflows: FeeInflow[]; complete: boolean }> {
  const conn = connection();
  // Unread history throws: an empty list here would print "0.0000 from launches" as a fact.
  const sigs = await conn.getSignaturesForAddress(escrow, { limit: FEE_HISTORY }, "confirmed");
  const views = await readTxViewsAll(
    conn,
    sigs.filter((s) => !s.err).map((s) => s.signature),
  );
  const claimer = DEPLOYED.feeClaimer;
  const out: FeeInflow[] = [];
  for (const v of views) {
    if (!v || v.err) continue;
    const i = v.keys.indexOf(escrow.toBase58());
    if (i < 0) continue;
    const before = BigInt(v.preTokenBalances.find((b) => b.accountIndex === i)?.uiTokenAmount.amount ?? "0");
    const after = BigInt(v.postTokenBalances.find((b) => b.accountIndex === i)?.uiTokenAmount.amount ?? "0");
    if (after <= before) continue;
    const programs = new Set([...v.instructions, ...v.inner].map((x) => x.programId));
    const from = programs.has(DBC_PROGRAM_ID.toBase58())
      ? "the curve"
      : programs.has(DAMM_V2_PROGRAM_ID.toBase58())
        ? "the graduated pool"
        : claimer && v.signers.includes(claimer)
          ? "the graduation fee"
          : null;
    if (from) out.push({ sig: v.sig, at: v.blockTime, raw: after - before, from, keys: v.keys });
  }
  return { inflows: out.sort((a, b) => b.at - a.at), complete: sigs.length < FEE_HISTORY };
}

/**
 * A LAUNCH'S OWN PLAN, for its page (`launch-plan.ts`): its terms, what it holds, what it has added,
 * and every fee that reached it, which here is all this launch's own. `ok(null)` when the launch has
 * no Plan of its own; held when the chain could not be read, so the page never prints a zero that
 * means "unknown". A good read is held a minute per launch.
 */
export type LaunchPlanView = CurvePlanView & { readonly matchBps: number; readonly monthlyCapUsdc: bigint };

const gl = globalThis as typeof globalThis & { __scripLaunchPlans?: Map<string, { at: number; value: LaunchPlanView | null }> };
const launchPlansHeld = (gl.__scripLaunchPlans ??= new Map<string, { at: number; value: LaunchPlanView | null }>());

export async function launchPlanView(launch: Pick<ChainLaunch, "pool" | "stock">): Promise<Outcome<LaunchPlanView | null>> {
  const hit = launchPlansHeld.get(launch.pool);
  if (hit && Date.now() - hit.at < HOLD_MS) return ok(hit.value);
  const sponsor = DEPLOYED.plans[launch.stock]?.sponsor;
  if (!sponsor) return ok(null);
  try {
    const address = launchPlanAddress(sponsor, launch.pool);
    const view = await planAt(address.toBase58());
    if (!view.ok) return view;
    const plan = view.value;
    let value: LaunchPlanView | null = null;
    if (plan && isLaunchPlanId(plan.planId)) {
      const escrow = launchPlanEscrow(sponsor, launch.pool, launch.stock);
      const { inflows, complete } = await feeInflows(escrow);
      value = {
        stock: launch.stock,
        address: address.toBase58(),
        escrow: escrow.toBase58(),
        name: plan.name,
        sponsorHandle: plan.sponsorHandle,
        escrowRaw: plan.escrowRaw,
        decimals: plan.decimals,
        members: plan.members,
        matches: plan.matches,
        matchedRaw: plan.matchedRaw,
        matchedUsdc: plan.matchedUsdc,
        inflows,
        inflowsComplete: complete,
        fromLaunchesRaw: inflows.reduce((n, f) => n + f.raw, 0n),
        matchBps: plan.matchBps,
        monthlyCapUsdc: plan.monthlyCapUsdc,
      };
    }
    launchPlansHeld.set(launch.pool, { at: Date.now(), value });
    return ok(value);
  } catch (err) {
    return held(`This launch's Plan could not be read just now (${err instanceof Error ? err.message : String(err)}).`);
  }
}
