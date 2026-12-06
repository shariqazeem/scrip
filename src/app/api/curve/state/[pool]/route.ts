import { TOKEN_2022_PROGRAM_ID, getAssociatedTokenAddressSync } from "@solana/spl-token";
import { PublicKey } from "@solana/web3.js";
import { type NextRequest, NextResponse } from "next/server";
import { USDC_MINT, creatorFeesWaiting } from "@/lib/curve/build";
import { launchAt } from "@/lib/curve/launches";
import { curveQuote, feeBpsAt } from "@/lib/curve/preset";
import { solUsd } from "@/lib/market";
import { connection } from "@/lib/solana/connection";

export const dynamic = "force-dynamic";

/**
 * A LAUNCH, NOW — its curve read from the chain, the trading fee at this second, and, for a
 * wallet that asks, what it holds of the token, of the stock, of SOL and of USDC, in one read of
 * four accounts. The launch page polls this after every trade; every number is an account read
 * now, as strings so nothing rounds. `solUsd` is Jupiter's price for DISPLAY: what the page shows
 * beside a dollar amount paid in SOL, and the price the builder converts it at.
 */

/** A token account's amount: the same eight bytes at offset 64 in both token programs. */
const amountOf = (data: Buffer | undefined | null): string => (data && data.length >= 72 ? data.readBigUInt64LE(64).toString() : "0");
export async function GET(req: NextRequest, { params }: { params: Promise<{ pool: string }> }) {
  const { pool } = await params;
  const conn = connection();
  const found = await launchAt(conn, pool);
  if (!found.ok) return NextResponse.json({ error: found.why }, { status: 503 });
  const l = found.value;
  if (!l) return NextResponse.json({ error: "That is not a Scrip Curve launch." }, { status: 404 });
  let tokensRaw: string | null = null;
  let stockRaw: string | null = null;
  let lamports: string | null = null;
  let usdcRaw: string | null = null;
  // The launcher's own share, read only when the launcher is asking.
  let creatorWaitingRaw: string | null = null;
  const ownerParam = req.nextUrl.searchParams.get("owner");
  if (ownerParam === l.creator) {
    const w = await creatorFeesWaiting(conn, l);
    creatorWaitingRaw = (w.onCurve + w.onPosition).toString();
  }
  const price = solUsd();
  if (ownerParam) {
    try {
      const owner = new PublicKey(ownerParam);
      const tokenAcc = getAssociatedTokenAddressSync(new PublicKey(l.baseMint), owner, true);
      const stockAcc = getAssociatedTokenAddressSync(new PublicKey(curveQuote(l.stock).mint), owner, true, TOKEN_2022_PROGRAM_ID);
      const usdcAcc = getAssociatedTokenAddressSync(new PublicKey(USDC_MINT), owner, true);
      const [t, s, u, w] = await conn.getMultipleAccountsInfo([tokenAcc, stockAcc, usdcAcc, owner], "confirmed");
      tokensRaw = amountOf(t?.data);
      stockRaw = amountOf(s?.data);
      usdcRaw = amountOf(u?.data);
      lamports = String(w?.lamports ?? 0);
    } catch {
      // Not an address, or the read was refused: answer the launch without balances.
    }
  }
  return NextResponse.json({
    pool: l.pool,
    stock: l.stock,
    migrated: l.migrated,
    quoteReserveRaw: l.quoteReserveRaw.toString(),
    thresholdRaw: l.thresholdRaw.toString(),
    partnerFeeRaw: l.partnerFeeRaw.toString(),
    feeBps: l.migrated ? 100 : feeBpsAt(Math.floor(Date.now() / 1000) - l.activationUnix, l.kind),
    tokensRaw,
    stockRaw,
    lamports,
    usdcRaw,
    solUsd: await price,
    creator: l.creator,
    creatorWaitingRaw,
    kind: l.kind,
  });
}
