import { type NextRequest, NextResponse } from "next/server";
import { quoteBuy } from "@/lib/curve/build";
import { type ChainLaunch, launchAt } from "@/lib/curve/launches";
import { solUsd } from "@/lib/market";
import { connection } from "@/lib/solana/connection";

export const dynamic = "force-dynamic";

/**
 * WHAT A BUY WOULD DELIVER — `GET /api/curve/quote/<pool>?usd=25&pay=sol`, no wallet and no
 * sign-in: the tokens a buy of that many dollars is expected to deliver, the least it accepts (the
 * chain refuses the buy below it), how far it moves the price, and the fee it pays with that fee's
 * ceiling now (`quoteBuy`, the same route and curve quote the buy is built on). Paid in SOL, the
 * dollars become SOL at the price the page shows beside them, as the buy converts them.
 *
 * Quotes are kept ten seconds per pool, amount and payment, and a launch's fixed facts a minute, so
 * a page whose amount is clicked through, or many people on one launch, cost the chain one read.
 */
const MAX_USD = 10_000;
const QUOTE_MS = 10_000;
const LAUNCH_MS = 60_000;
const KEEP = 300;

type Answer = { status: number; body: Record<string, unknown> };
const quotes = new Map<string, { at: number; answer: Promise<Answer> }>();
const launches = new Map<string, { at: number; launch: Promise<Awaited<ReturnType<typeof launchAt>>> }>();

function remember<V extends { at: number }>(map: Map<string, V>, key: string, value: V) {
  map.set(key, value);
  if (map.size > KEEP) map.delete(map.keys().next().value as string);
}

async function answer(pool: string, usd: number, pay: "sol" | "usdc"): Promise<Answer> {
  const conn = connection();
  let found = launches.get(pool);
  if (!found || Date.now() - found.at > LAUNCH_MS) {
    found = { at: Date.now(), launch: launchAt(conn, pool) };
    remember(launches, pool, found);
  }
  const l = await found.launch;
  if (!l.ok) {
    launches.delete(pool);
    return { status: 503, body: { error: l.why } };
  }
  if (!l.value) return { status: 404, body: { error: "That is not a Scrip Curve launch." } };
  const launch: ChainLaunch = l.value;
  let paid: { usdc: bigint } | { lamports: bigint } = { usdc: BigInt(Math.round(usd * 1e6)) };
  let price: number | null = null;
  if (pay === "sol") {
    price = await solUsd();
    if (!price || price <= 0) return { status: 503, body: { error: "The price of SOL couldn't be read just now." } };
    paid = { lamports: BigInt(Math.round((usd / price) * 1e9)) };
  }
  const q = await quoteBuy(conn, { launch, ...paid });
  if (!q.ok) return { status: 422, body: { error: q.why } };
  const v = q.value;
  return {
    status: 200,
    body: {
      pool,
      usd,
      pay,
      solUsd: price,
      graduated: launch.migrated,
      tokensRaw: v.tokensRaw.toString(),
      tokensMinRaw: v.tokensMinRaw.toString(),
      stockIntoCurveRaw: v.stockIntoCurveRaw.toString(),
      stockMarginRaw: v.stockMarginRaw.toString(),
      feePct: v.feePct,
      feeMaxPct: v.feeMaxPct,
      priceMovePct: v.priceMovePct,
      partial: v.partial,
      at: Math.floor(Date.now() / 1000),
    },
  };
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ pool: string }> }) {
  const { pool } = await params;
  const usd = Number(req.nextUrl.searchParams.get("usd"));
  if (!Number.isFinite(usd) || usd < 1 || usd > MAX_USD) return NextResponse.json({ error: `A buy is between $1 and $${MAX_USD.toLocaleString("en-US")}.` }, { status: 400 });
  const pay = req.nextUrl.searchParams.get("pay") === "usdc" ? "usdc" : "sol";
  // Cents are the finest amount the page can ask for; a key per cent keeps the cache honest.
  const cents = Math.round(usd * 100);
  const key = `${pool}|${cents}|${pay}`;
  let hit = quotes.get(key);
  if (!hit || Date.now() - hit.at > QUOTE_MS) {
    hit = { at: Date.now(), answer: answer(pool, cents / 100, pay).catch((err: unknown) => ({ status: 503, body: { error: `It couldn't be quoted just now (${err instanceof Error ? err.message : String(err)}).` } })) };
    remember(quotes, key, hit);
  }
  const a = await hit.answer;
  // A refusal is not kept: the next ask tries again.
  if (a.status !== 200) quotes.delete(key);
  return NextResponse.json(a.body, { status: a.status, headers: { "cache-control": "no-store" } });
}
