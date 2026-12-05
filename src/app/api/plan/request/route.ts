import { PublicKey } from "@solana/web3.js";
import { type NextRequest, NextResponse } from "next/server";
import { DEPLOYED } from "@/lib/curve/deployed";
import { isLaunchPlanId } from "@/lib/curve/launch-plan";
import { askToJoin, openPlan } from "@/lib/plan/open";
import { membershipsOf, planAt } from "@/lib/plan/read";
import { currentOwner } from "@/lib/session/server";
import { connection } from "@/lib/solana/connection";
import { bookPda } from "@/lib/solana/program";

export const dynamic = "force-dynamic";

/**
 * ASK TO JOIN A PLAN — the signed-in wallet asks to be invited, into Scrip's own Plan or, since
 * 5 Dec 2026, into a launch's own Plan (`lib/curve/launch-plan.ts`). The address is the session's,
 * never the request's; nothing moves and nothing is signed. A person reads every request and
 * invites by hand.
 *
 * Scrip's own Plan takes requests only from somebody who already saves every payment. A launch's
 * Plan takes them before that too: its community is invited first, and the one-approval start
 * then accepts the invitation, so the first save is matched seconds later. Until January a wallet
 * joins one launch's Plan, because a save is matched by every Plan its saver is in.
 */
const fail = (error: string, status = 422) => NextResponse.json({ error }, { status });

/** The sponsors of Scrip Curve's Plans: a launch's own Plan is only ever opened under one of them. */
const curveSponsors = new Set(Object.values(DEPLOYED.plans).map((p) => p?.sponsor));

export async function POST(req: NextRequest) {
  const me = await currentOwner();
  if (!me) return fail("Sign in first.", 401);
  let plan: unknown;
  try {
    ({ plan } = (await req.json()) as { plan?: unknown });
  } catch {
    return fail("That request could not be read.", 400);
  }
  if (typeof plan !== "string") return fail("Which Plan?", 400);

  let target: { pda: string; sponsor: string; launch: boolean } | null = null;
  const open = await openPlan();
  if (open && open.pda === plan) target = { pda: open.pda, sponsor: open.sponsor, launch: false };
  else {
    try {
      new PublicKey(plan);
    } catch {
      return fail("That is not a Plan.", 400);
    }
    const view = await planAt(plan);
    if (!view.ok) return fail(view.why, 503);
    if (view.value && isLaunchPlanId(view.value.planId) && curveSponsors.has(view.value.sponsor)) target = { pda: plan, sponsor: view.value.sponsor, launch: true };
  }
  if (!target) return fail("This Plan is not taking requests right now.");
  const t = target;
  if (t.sponsor === me) return fail("A sponsor cannot match their own saves.");

  const memberships = await membershipsOf(me);
  if (!memberships.ok) return fail(memberships.why, 503);
  const mine = memberships.value.find((r) => r.plan.pda === t.pda);
  if (mine) return fail(mine.member.status === "active" ? "You are already in this Plan." : "You are already invited: join it on your savings page.");

  if (t.launch) {
    const other = memberships.value.find((r) => isLaunchPlanId(r.plan.planId));
    if (other) return fail(`You're already in ${other.plan.name ?? "another launch's Plan"}. Until January a wallet joins one launch's Plan.`);
  } else {
    // Scrip's own Plan matches automatic saves, so a request comes from somebody who saves every payment.
    try {
      const book = await connection().getAccountInfo(bookPda(new PublicKey(me)), "confirmed");
      if (!book) return fail("Start saving every payment first: a Plan matches automatic saves.");
    } catch {
      return fail("Your savings could not be read just now. Try again in a moment.", 503);
    }
  }

  return NextResponse.json({ askedAt: await askToJoin(t.pda, me) });
}
