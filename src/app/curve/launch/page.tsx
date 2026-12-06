import type { Metadata } from "next";
import { type ChoiceInfo, LaunchForm, type LaunchStock } from "@/components/curve/launch-form";
import { CURVE_SAVERS } from "@/lib/paused";
import { FEE_CHOICES, type FeeChoice, choiceOpen, kindForChoice } from "@/lib/curve/choice";
import { DEPLOYED } from "@/lib/curve/deployed";
import { CURVE_STOCKS, type CurveKind, type CurveStock, MARKET_CAP, SCHEDULE, curveQuote, isCurveStock, thresholdUnits } from "@/lib/curve/preset";
import { prices as jupPrices } from "@/lib/jupiter/client";
import { solUsd } from "@/lib/market";
import { nameOf } from "@/lib/save/names";
import { cluster } from "@/lib/solana/cluster";
import Link from "next/link";
import { feeSlice } from "../parts";
import "@/styles/app.css";
import "../curve.css";

export const dynamic = "force-dynamic";

const CHOOSES = choiceOpen(DEPLOYED);

export const metadata: Metadata = {
  title: "Launch a token",
  description: CHOOSES
    ? "Launch a token priced in the Nasdaq 100, the S&P 500, Tesla or Nvidia, with your own logo and links. Keep every trading fee after Meteora's fifth, send them to any wallet, or share half with savers, as stock."
    : "Launch a token priced in the Nasdaq 100, the S&P 500, Tesla or Nvidia, with your own logo and links. After Meteora's fifth, its trading fees go half to you and half to savers, as stock.",
};

/** A dollar figure for a sentence, rounded as far as a moving price deserves. */
function about(n: number): string {
  const r = n >= 10_000 ? Math.round(n / 1_000) * 1_000 : n >= 1_000 ? Math.round(n / 100) * 100 : Math.round(n / 10) * 10;
  return `about $${r.toLocaleString("en-US")}`;
}

/** How big a curve of `kind` in `stock` is, in a sentence: dollars at today's price when Jupiter answers, else units of the stock. */
function sizeOf(kind: CurveKind, stock: CurveStock, price: number | null): string {
  const name = nameOf(stock);
  const raised = thresholdUnits(kind, stock);
  if (kind === "all" || kind === "half") {
    const cap = MARKET_CAP[stock];
    return price
      ? `It starts at ${about(cap.start * price)} of market cap and graduates at ${about(cap.graduate * price)}, once ${about(raised * price)} of ${name} has gone in, at today's price.`
      : `It starts at ${cap.start} ${stock} of market cap and graduates at ${cap.graduate} ${stock}, once ${raised.toFixed(2)} ${stock} has gone in.`;
  }
  return price ? `It graduates at ${about(raised * price)} of ${name}, at today's price.` : `It graduates once ${raised.toFixed(2)} ${stock} has gone in.`;
}

/**
 * /CURVE/LAUNCH — a token on Scrip Curve from the launcher's own wallet: a stock, a name, a
 * symbol, optionally its own logo, description and links, who gets the fees, an optional first
 * buy, one approval. A choice is offered in a stock once its config exists on chain
 * (`deployed.json`); until then the stock says so instead of failing in the wallet.
 */
export default async function LaunchPage({ searchParams }: { searchParams: Promise<{ stock?: string }> }) {
  // "Launch in Tesla" on /curve opens the form on Tesla.
  const { stock: asked } = await searchParams;
  const [px, sol] = await Promise.all([jupPrices(CURVE_STOCKS.map((s) => curveQuote(s).mint)).catch(() => null), solUsd()]);
  const priceOf = (s: CurveStock) => (px && px.ok ? (px.value.get(curveQuote(s).mint) ?? null) : null);
  const stocks: LaunchStock[] = CURVE_STOCKS.map((s) => {
    const choices: Partial<Record<FeeChoice, ChoiceInfo>> = {};
    for (const choice of FEE_CHOICES) {
      const kind = kindForChoice(DEPLOYED, s, choice);
      if (!kind) continue;
      // Half to savers only while the Plans take it, unless it is all this stock has: then it is the first preset's half to Scrip.
      if (choice === "savers" && !CURVE_SAVERS && DEPLOYED.configs[s]?.all) continue;
      const schedule = SCHEDULE[kind];
      choices[choice] = {
        slice: feeSlice(kind, choice === "someone" ? "them" : "you"),
        size: sizeOf(kind, s, priceOf(s)),
        rush: schedule.decaySeconds < 3_600 ? "minute" : "hour",
      };
    }
    return { symbol: s, mint: curveQuote(s).mint, name: nameOf(s), issuer: `${curveQuote(s).symbol}, issued by Backed (xStocks)`, choices };
  });
  return (
    <main className="sp-page sp-cv">
      <header className="sp-cv-top">
        <Link href="/curve" className="sp-cv-back">
          <span aria-hidden>‹</span> Launchpad
        </Link>
      </header>
      <h1 className="sp-cv-pitch">Launch a token priced in a stock.</h1>
      <p className="sp-cv-note">
        {CHOOSES
          ? "Pick the stock, name it, add your logo and links if you like, choose who gets the fees, and sign once. Keep every trading fee after Meteora's fifth, send them to any wallet, or share half with savers. Every fee is paid in the stock."
          : CURVE_SAVERS
            ? "Pick the stock, name it, add your logo and links if you like, and sign once. After Meteora's fifth, its trading fees go half to you and half to savers, as stock."
            : "Pick the stock, name it, add your logo and links if you like, and sign once. Every trading fee is paid in that stock, and half of it, after Meteora's share, is yours."}
      </p>
      <LaunchForm stocks={stocks} cluster={cluster()} initialStock={isCurveStock(asked) ? asked : undefined} solUsd={sol} />
    </main>
  );
}
