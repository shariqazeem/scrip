import "server-only";

import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { type Outcome, held, ok } from "@/lib/outcome";
import { cluster } from "@/lib/solana/cluster";

/**
 * A LAUNCH'S ASK FOR ITS OWN PLAN (since 5 Dec 2026): the launcher's button on the launch's page
 * (the launch form asked "Whose savers?" from 5 to 6 December, when the fee choice replaced it; asks
 * made there keep `via: "launch"`). A person reads every ask and opens the Plan by hand
 * (`scripts/curve.ts plan-asks`, then `plan-open`), so this is a queue and never a promise: until a
 * Plan is open, the launch's savers' share keeps going to its stock's Plan.
 *
 * Kept in `var/launch-plan-asks.<cluster>.json`, beside the launch content and outside the cache, so
 * a cache rebuild can't lose one. Every ask is public (its launch page says so) and names nothing
 * the chain doesn't: the pool, its launcher, its symbol and stock, and when.
 */
export type PlanAsk = {
  readonly pool: string;
  readonly creator: string;
  readonly symbol: string | null;
  readonly stock: string;
  /** Unix seconds: the first ask. Asking again changes nothing. */
  readonly askedAt: number;
  /** Where it was asked: on the launch form, or on the launch's page afterwards. */
  readonly via: "launch" | "page";
};

type File = { v: 1; asks: Record<string, PlanAsk> };

const path = () => join(process.cwd(), "var", `launch-plan-asks.${cluster()}.json`);

async function readFileOf(): Promise<File> {
  try {
    const f = JSON.parse(await readFile(path(), "utf8")) as File;
    return f && f.v === 1 && f.asks && typeof f.asks === "object" ? f : { v: 1, asks: {} };
  } catch {
    return { v: 1, asks: {} };
  }
}

/** Every ask, oldest first. */
export async function planAsks(): Promise<PlanAsk[]> {
  return Object.values((await readFileOf()).asks).sort((a, b) => a.askedAt - b.askedAt);
}

/** This launch's ask, if it made one. */
export async function planAskFor(pool: string): Promise<PlanAsk | null> {
  return (await readFileOf()).asks[pool] ?? null;
}

const g = globalThis as typeof globalThis & { __scripPlanAskWrite?: Promise<unknown> };

/** Records an ask, keeping the first one for a launch. One write at a time, so two asks never race. */
export function recordPlanAsk(ask: PlanAsk): Promise<Outcome<PlanAsk>> {
  const run = async (): Promise<Outcome<PlanAsk>> => {
    try {
      const f = await readFileOf();
      const kept = f.asks[ask.pool];
      if (kept) return ok(kept);
      f.asks[ask.pool] = ask;
      await mkdir(join(process.cwd(), "var"), { recursive: true });
      const t = `${path()}.${process.pid}.tmp`;
      await writeFile(t, JSON.stringify(f, null, 2));
      await rename(t, path());
      return ok(ask);
    } catch (err) {
      return held(`The ask could not be saved (${err instanceof Error ? err.message : String(err)}).`);
    }
  };
  const next = (g.__scripPlanAskWrite ?? Promise.resolve()).then(run, run);
  g.__scripPlanAskWrite = next.catch(() => undefined);
  return next;
}
