import "server-only";

import { DEPLOYED } from "./deployed";
import { launchPlanAddress, launchPlanLabel } from "./launch-plan";
import { readCurve } from "./read";

/**
 * WHOSE TRADES ADDED IT — every launch's own-Plan address, mapped to the launch, so a match from a
 * launch's own Plan reads "Added by WILL's trades" on the receipt instead of naming Scrip, the
 * Plan's sponsor. Built from the launches as last read (`readCurve`, held a minute, the last good
 * list when the chain refuses); the addresses are derived, so a launch whose Plan was never opened
 * is in the map too, and simply never appears in a match.
 */
export type LaunchPlanName = { readonly pool: string; readonly symbol: string | null; readonly label: string };

const g = globalThis as typeof globalThis & { __scripLaunchPlanNames?: { at: number; map: Map<string, LaunchPlanName> } };

export async function launchPlanNames(): Promise<Map<string, LaunchPlanName>> {
  const read = await readCurve().launches.catch(() => null);
  if (!read) return g.__scripLaunchPlanNames?.map ?? new Map();
  const hit = g.__scripLaunchPlanNames;
  if (hit && hit.at === read.at) return hit.map;
  const map = new Map<string, LaunchPlanName>();
  for (const l of read.list) {
    const sponsor = DEPLOYED.plans[l.stock]?.sponsor;
    if (!sponsor) continue;
    map.set(launchPlanAddress(sponsor, l.pool).toBase58(), { pool: l.pool, symbol: l.symbol, label: launchPlanLabel(l.symbol, l.pool) });
  }
  g.__scripLaunchPlanNames = { at: read.at, map };
  return map;
}
