import { PublicKey } from "@solana/web3.js";
import { type NextRequest, NextResponse } from "next/server";
import { CURVE_SAVERS } from "@/lib/paused";
import { TOO_LONG, buildBuy, buildClaimCreator, buildGraduate, buildLaunch, buildSell, buildStockToSol, buildSwap } from "@/lib/curve/build";
import { DEPLOYED } from "@/lib/curve/deployed";
import { checkWords, hasWords } from "@/lib/curve/content";
import { logoFromDataUrl, saveLaunchContent } from "@/lib/curve/content-store";
import { launchFingerprint } from "@/lib/curve/fingerprint";
import { launchAt } from "@/lib/curve/launches";
import { isFeeChoice, kindForChoice } from "@/lib/curve/choice";
import { type CurveKind, isCurveStock } from "@/lib/curve/preset";
import { solUsd } from "@/lib/market";
import { siteUrl } from "@/lib/site";
import { connection } from "@/lib/solana/connection";

export const dynamic = "force-dynamic";

/**
 * BUILD A SCRIP CURVE TRANSACTION — a swap, a launch, a buy or a sale, for the address the wallet
 * gave (`lib/curve/build.ts`). Only that wallet can sign what comes back, so it needs no sign-in;
 * a launch also needs the new token's own signature, which the browser adds from a keypair it made
 * and never sends here. Every answer is ONE transaction, simulated first, or says why it cannot be.
 *
 *   { action: "swap", owner, stock, usd, pay? }           SOL or USDC into the stock, the first of two
 *                                                         approvals of a buy too long for one
 *   { action: "launch", owner, stock, fees, feeTo?, name, symbol, mint, stockRaw?, words?, logo? }
 *                                                         `fees` is who gets them ("me", "someone"
 *                                                         with `feeTo` a wallet, "savers": `choice.ts`);
 *                                                         a first buy from stock held; `words`
 *                                                         { description, website, x, telegram } and
 *                                                         `logo` (a data URL) are the launcher's own,
 *                                                         stored before the answer and fixed by the
 *                                                         fingerprint the token's address carries.
 *                                                         A form from before 6 December sends `kind`
 *   { action: "buy", owner, pool, usd, pay? | stockRaw }  409 { swapFirst } when a buy is too long
 *   { action: "sell", owner, pool, tokens, to? }          tokens in the launch's base units; `to: "sol"`
 *                                                         sells on into SOL, 409 { sellFirst } when
 *                                                         that is too long for one transaction
 *   { action: "tosol", owner, stock, stockRaw }           the stock a sale just paid, into SOL: the
 *                                                         second of two approvals
 *   { action: "graduate", owner, pool, firstNft, secondNft }   a full curve into DAMM v2; the two
 *                                                         position mints are keys the browser made
 *   { action: "claim", owner, pool }                      the launcher's share of the fees, to their wallet
 *
 * Amounts to pay are dollars. `pay: "sol"` pays them in SOL at Jupiter's price this half-minute,
 * the same price the launch page shows beside the amount; the wallet shows the exact SOL.
 */
const MAX_USD = 10_000;

export async function POST(req: NextRequest) {
  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "That request could not be read." }, { status: 400 });
  }
  let owner: PublicKey;
  try {
    owner = new PublicKey(String(body.owner ?? ""));
  } catch {
    return NextResponse.json({ error: "That is not a Solana address." }, { status: 400 });
  }
  if (!PublicKey.isOnCurve(owner.toBytes())) return NextResponse.json({ error: "A wallet signs this, not a program account." }, { status: 400 });
  const usd = body.usd === undefined || body.usd === null || body.usd === "" ? 0 : Number(body.usd);
  if (!Number.isFinite(usd) || usd < 0 || usd > MAX_USD) return NextResponse.json({ error: `An amount is between $0 and $${MAX_USD.toLocaleString("en-US")}.` }, { status: 400 });
  const usdc = BigInt(Math.round(usd * 1e6));
  let stockRaw: bigint | undefined;
  try {
    stockRaw = body.stockRaw === undefined || body.stockRaw === null || body.stockRaw === "" ? undefined : BigInt(String(body.stockRaw));
  } catch {
    return NextResponse.json({ error: "That amount of stock could not be read." }, { status: 400 });
  }
  if (stockRaw !== undefined && stockRaw < 0n) return NextResponse.json({ error: "That amount of stock could not be read." }, { status: 400 });
  const conn = connection();
  // Dollars paid in SOL: converted here, once, at the price the page shows beside the amount.
  let lamports: bigint | undefined;
  if (body.pay === "sol" && usd > 0 && stockRaw === undefined) {
    const price = await solUsd();
    if (!price || price <= 0) return NextResponse.json({ error: "The price of SOL couldn't be read just now. Try again in a moment, or pay with USDC." }, { status: 503 });
    lamports = BigInt(Math.round((usd / price) * 1e9));
  }
  const paid = lamports !== undefined ? { lamports } : { usdc };

  if (body.action === "swap") {
    if (!isCurveStock(body.stock)) return NextResponse.json({ error: "Choose one of the four stocks." }, { status: 400 });
    if (usd < 1) return NextResponse.json({ error: "A swap is at least $1." }, { status: 400 });
    const built = await buildSwap(conn, { owner, stock: body.stock, ...paid });
    if (!built.ok) return NextResponse.json({ error: built.why }, { status: 422 });
    return NextResponse.json({ transactions: built.value.transactions, simulated: built.value.simulated, minOut: built.value.minOut.toString() });
  }

  if (body.action === "tosol") {
    if (!isCurveStock(body.stock)) return NextResponse.json({ error: "Choose one of the four stocks." }, { status: 400 });
    if (stockRaw === undefined || stockRaw <= 0n) return NextResponse.json({ error: "There is no stock to turn into SOL." }, { status: 400 });
    const built = await buildStockToSol(conn, { owner, stock: body.stock, stockRaw });
    if (!built.ok) return NextResponse.json({ error: built.why }, { status: 422 });
    return NextResponse.json({ transactions: built.value.transactions, simulated: built.value.simulated, lamportsMin: built.value.lamportsMin.toString() });
  }

  if (body.action === "launch") {
    if (!isCurveStock(body.stock)) return NextResponse.json({ error: "Choose one of the four stocks." }, { status: 400 });
    let mint: PublicKey;
    try {
      mint = new PublicKey(String(body.mint ?? ""));
    } catch {
      return NextResponse.json({ error: "The new token's address is missing." }, { status: 400 });
    }
    // Who gets the fees decides the config; a page loaded before the choice existed sends `kind` instead.
    let kind: CurveKind;
    let feeTo: string | null = null;
    if (isFeeChoice(body.fees)) {
      const k = kindForChoice(DEPLOYED, body.stock, body.fees);
      if (!k) return NextResponse.json({ error: "That choice isn't open in this stock yet. Reload the page to see what is." }, { status: 400 });
      kind = k;
      if (body.fees === "someone") {
        feeTo = String(body.feeTo ?? "").trim();
        if (!feeTo) return NextResponse.json({ error: "Paste the wallet that gets the fees." }, { status: 400 });
      }
    } else {
      kind = body.kind === "demonstration" ? "demonstration" : "public";
    }
    const config = DEPLOYED.configs[body.stock]?.[kind]?.address;
    // The launcher's own picture and words, checked by the rule the form typed them against.
    const words = checkWords(body.words && typeof body.words === "object" ? (body.words as Record<string, unknown>) : null);
    if (!words.ok) return NextResponse.json({ error: words.why }, { status: 400 });
    const logo = await logoFromDataUrl(body.logo);
    if (!logo.ok) return NextResponse.json({ error: logo.why }, { status: 400 });
    const fingerprint = hasWords(words.value) || logo.value ? launchFingerprint(mint.toBase58(), words.value, logo.value) : null;
    const name = String(body.name ?? "");
    const symbol = String(body.symbol ?? "");
    const built = await buildLaunch(conn, { owner, stock: body.stock, kind, config, table: DEPLOYED.lookupTable, name, symbol, mint, site: siteUrl(), firstStockRaw: stockRaw, content: fingerprint, feeTo });
    if (!built.ok) return NextResponse.json({ error: built.why }, { status: 422 });
    if (fingerprint) {
      // Stored before the wallet is asked: a token that names a fingerprint always finds it.
      const saved = await saveLaunchContent(
        {
          v: 1,
          fingerprint,
          mint: mint.toBase58(),
          pool: built.value.pool,
          creator: owner.toBase58(),
          stock: body.stock,
          kind,
          name: name.trim(),
          symbol: symbol.trim().toUpperCase(),
          ...words.value,
          logo: Boolean(logo.value),
          createdAt: Math.floor(Date.now() / 1000),
        },
        logo.value,
      );
      if (!saved.ok) return NextResponse.json({ error: saved.why }, { status: 503 });
    }
    return NextResponse.json({ transactions: built.value.transactions, pool: built.value.pool, simulated: built.value.simulated, firstStockRaw: built.value.firstStockRaw.toString(), kind, feeTo: built.value.feeTo });
  }

  if (body.action === "claim") {
    const found = await launchAt(conn, String(body.pool ?? ""));
    if (!found.ok) return NextResponse.json({ error: found.why }, { status: 503 });
    if (!found.value) return NextResponse.json({ error: "That is not a Scrip Curve launch." }, { status: 404 });
    const built = await buildClaimCreator(conn, { owner, launch: found.value, table: DEPLOYED.lookupTable, planEscrow: CURVE_SAVERS ? (DEPLOYED.plans[found.value.stock]?.escrow ?? null) : null });
    if (!built.ok) return NextResponse.json({ error: built.why }, { status: 422 });
    return NextResponse.json({ transactions: built.value.transactions, simulated: built.value.simulated, amountRaw: built.value.amountRaw.toString(), toSavers: built.value.toSavers });
  }

  if (body.action === "graduate") {
    let firstNft: PublicKey;
    let secondNft: PublicKey;
    try {
      firstNft = new PublicKey(String(body.firstNft ?? ""));
      secondNft = new PublicKey(String(body.secondNft ?? ""));
    } catch {
      return NextResponse.json({ error: "The new pool's position keys are missing." }, { status: 400 });
    }
    const found = await launchAt(conn, String(body.pool ?? ""));
    if (!found.ok) return NextResponse.json({ error: found.why }, { status: 503 });
    if (!found.value) return NextResponse.json({ error: "That is not a Scrip Curve launch." }, { status: 404 });
    const built = await buildGraduate(conn, { owner, launch: found.value, table: DEPLOYED.lookupTable, firstNft, secondNft });
    if (!built.ok) return NextResponse.json({ error: built.why }, { status: 422 });
    return NextResponse.json({ transactions: built.value.transactions, simulated: built.value.simulated, dammPool: built.value.dammPool });
  }

  if (body.action === "buy" || body.action === "sell") {
    const found = await launchAt(conn, String(body.pool ?? ""));
    if (!found.ok) return NextResponse.json({ error: found.why }, { status: 503 });
    if (!found.value) return NextResponse.json({ error: "That is not a Scrip Curve launch." }, { status: 404 });
    if (body.action === "buy") {
      if (stockRaw === undefined && usd < 1) return NextResponse.json({ error: "A buy is at least $1." }, { status: 400 });
      const built = await buildBuy(conn, { owner, launch: found.value, table: DEPLOYED.lookupTable, ...(stockRaw !== undefined ? { stockRaw } : paid) });
      // Too long for one transaction: the browser swaps first, then buys with the stock it got.
      if (!built.ok && built.why === TOO_LONG) return NextResponse.json({ swapFirst: true, stock: found.value.stock }, { status: 409 });
      if (!built.ok) return NextResponse.json({ error: built.why }, { status: 422 });
      return NextResponse.json({ transactions: built.value.transactions, simulated: built.value.simulated, tokensMin: built.value.tokensMin.toString() });
    }
    let tokens: bigint;
    try {
      tokens = BigInt(String(body.tokens ?? "0"));
    } catch {
      return NextResponse.json({ error: "Choose an amount to sell." }, { status: 400 });
    }
    const to = body.to === "sol" ? "sol" : "stock";
    const built = await buildSell(conn, { owner, launch: found.value, table: DEPLOYED.lookupTable, tokensRaw: tokens, to });
    // Too long for one transaction: the browser sells for the stock first, then turns it into SOL.
    if (!built.ok && built.why === TOO_LONG && to === "sol") return NextResponse.json({ sellFirst: true, stock: found.value.stock }, { status: 409 });
    if (!built.ok) return NextResponse.json({ error: built.why }, { status: 422 });
    return NextResponse.json({ transactions: built.value.transactions, simulated: built.value.simulated, stockMin: built.value.stockMin.toString(), lamportsMin: built.value.lamportsMin.toString() });
  }

  return NextResponse.json({ error: "Unknown action." }, { status: 400 });
}
