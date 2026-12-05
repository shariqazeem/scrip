import { PublicKey } from "@solana/web3.js";
import { type NextRequest, NextResponse } from "next/server";
import { launchAt } from "@/lib/curve/launches";
import { launchPlanView } from "@/lib/curve/read";
import { planAsks, recordPlanAsk } from "@/lib/curve/plan-asks";
import { CURVE_SAVERS } from "@/lib/paused";
import { currentOwner } from "@/lib/session/server";
import { connection } from "@/lib/solana/connection";

export const dynamic = "force-dynamic";

/**
 * A LAUNCH'S ASK FOR ITS OWN PLAN (`lib/curve/plan-asks.ts`).
 *
 *   GET            every ask whose launch is on chain, oldest first: the queue a person opens Plans
 *                  from (`curve.ts plan-asks`). An ask made on the form for a launch never sent stays out
 *   POST { pool }  the signed-in launcher asks for its launch's own Plan, from the launch's page
 *
 * Only the wallet that launched it may ask from the page, signed in; nothing moves and nothing is
 * signed but the sign-in. A launch made with "Your own people" on the form asked as it was built.
 */
const fail = (error: string, status = 422) => NextResponse.json({ error }, { status });

export async function GET() {
  const asks = await planAsks();
  const live: typeof asks = [];
  try {
    for (let i = 0; i < asks.length; i += 100) {
      const slice = asks.slice(i, i + 100);
      const infos = await connection().getMultipleAccountsInfo(slice.map((a) => new PublicKey(a.pool)), "confirmed");
      slice.forEach((a, j) => {
        if (infos[j]) live.push(a);
      });
    }
  } catch (err) {
    return fail(`The launches could not be read just now (${err instanceof Error ? err.message : String(err)}).`, 503);
  }
  return NextResponse.json({ asks: live }, { headers: { "cache-control": "no-store" } });
}

export async function POST(req: NextRequest) {
  if (!CURVE_SAVERS) return fail("Launches don't pay savers right now.", 503);
  const me = await currentOwner();
  if (!me) return fail("Sign in first, with the wallet that launched it.", 401);
  let pool: unknown;
  try {
    ({ pool } = (await req.json()) as { pool?: unknown });
  } catch {
    return fail("That request could not be read.", 400);
  }
  if (typeof pool !== "string" || pool.length < 32 || pool.length > 44) return fail("Which launch?", 400);
  const found = await launchAt(connection(), pool);
  if (!found.ok) return fail(found.why, 503);
  const l = found.value;
  if (!l) return fail("That is not a Scrip Curve launch.", 404);
  if (l.creator !== me) return fail("Only the wallet that launched it can ask for its own Plan.", 403);
  if (l.kind !== "public") return fail("A demonstration already sends every fee to savers.");
  const own = await launchPlanView(l);
  if (!own.ok) return fail(own.why, 503);
  if (own.value) return fail("It already has its own Plan.");
  const saved = await recordPlanAsk({ pool: l.pool, creator: l.creator, symbol: l.symbol, stock: l.stock, askedAt: Math.floor(Date.now() / 1000), via: "page" });
  if (!saved.ok) return fail(saved.why, 503);
  return NextResponse.json({ askedAt: saved.value.askedAt });
}
