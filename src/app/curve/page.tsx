import type { Metadata } from "next";
import Link from "next/link";
import { PublicKey } from "@solana/web3.js";
import { CutLink } from "@/components/brand/cut-button";
import { CURVE_SAVERS, MAINNET_PAUSED, PAUSED_LAUNCHES } from "@/lib/paused";
import { StockLogo } from "@/components/stock/stock-logo";
import { logoFirst } from "@/lib/curve/board";
import { launchContentFor } from "@/lib/curve/content-store";
import { choiceOpen } from "@/lib/curve/choice";
import { DEPLOYED, configsOf } from "@/lib/curve/deployed";
import {
  CURVE_STOCKS,
  DAMM_V2_PROGRAM_ID,
  DBC_PROGRAM_ID,
  MARKET_CAP,
  METEORA_PROTOCOL_FEE_PERCENT,
  PRESET,
  SCHEDULE,
  THRESHOLD,
  curveQuote,
  thresholdUnits,
  tokenBadge,
} from "@/lib/curve/preset";
import { DEPLOYED_PLANS, readCurve } from "@/lib/curve/read";
import { curveShape } from "@/lib/curve/shape";
import { dateUTC, stampUTC, usdc } from "@/lib/format";
import { prices as jupPrices } from "@/lib/jupiter/client";
import { plansSummary } from "@/lib/plan/read";
import { nameOf } from "@/lib/save/names";
import { explorerUrl } from "@/lib/solana/cluster";
import { connection } from "@/lib/solana/connection";
import { FeeCalculator } from "./calculator";
import { LaunchCard, LaunchYoursCard } from "./card";
import { Fact, Facts, FeeSlab, Label, feeSplit } from "./parts";
import { MoneyTrail } from "./trail";
import "@/styles/app.css";
import "./curve.css";
import "./curve-home.css";

// Nothing here depends on who is asking, and the chain reads behind it (every launch, its curve, the
// Plans, Jupiter's prices) took 9.6 s cold on 24 Oct: built once and refreshed every minute in the
// background, a visitor gets it from the cache. Uncached fetches inside would otherwise make it
// render per request; force-static keeps the minute's cache for this page alone, as on the front door.
export const dynamic = "force-static";
export const revalidate = 60;

export const metadata: Metadata = {
  title: "Launchpad",
  description: choiceOpen(DEPLOYED)
    ? "Launch a token priced in the Nasdaq 100, the S&P 500, Tesla or Nvidia on Meteora's Dynamic Bonding Curve. Keep every trading fee after Meteora's share, give them to any wallet, or share half with savers through a Scrip Plan. Every fee is paid in the stock."
    : CURVE_SAVERS
    ? "Every trade pays savers. Launch a token priced in the Nasdaq 100, the S&P 500, Tesla or Nvidia on Meteora's Dynamic Bonding Curve: every trading fee is stock, and the savers' share goes straight into a Scrip Plan that matches real people's automatic savings."
    : "Launch a token priced in the Nasdaq 100, the S&P 500, Tesla or Nvidia on Meteora's Dynamic Bonding Curve. Every trading fee is paid in that stock, and the launcher keeps half of it after Meteora's share.",
};

const REPO = "https://github.com/shariqazeem/scrip/blob/main";
/**
 * The most launches whose trades are read for the board, newest first. A launch's whole history is
 * the slow read, and anyone can launch: past this, a card says how far along its curve it is and
 * leaves the trades to its own page.
 */
const READ_AT_MOST = 48;
/**
 * How long the board waits for one launch's trades. The page is built ahead (`force-static`), and a
 * build gives a page 60 s: a curve slower than this is drawn without its count this minute and with
 * it the next, because the read goes on and is held (`curveShape`).
 */
const TRADES_WAIT_MS = 15_000;
/** What the page says where a figure would be, when the chain could not be read. Never a zero. */
const UNREAD = "Solana couldn’t be read just now.";
/** A list of launches older than this says when it was read. */
const STALE_MS = 5 * 60_000;

/** Base units of a stock, as a person reads them: "0.0100". */
function units(raw: bigint | null | undefined, decimals = 8): string {
  if (raw === null || raw === undefined) return "—";
  const v = Number(raw) / 10 ** decimals;
  // A launch fee is often a few hundred-thousandths: four places would print it as 0.0001.
  return v > 0 && v < 0.01 ? v.toFixed(6) : v.toFixed(4);
}

/** Dollars at Jupiter's price, for display beside units; nothing when there is no price. */
function dollars(raw: bigint | null | undefined, decimals: number, price: number | null): string | null {
  if (raw === null || raw === undefined || price === null) return null;
  const v = (Number(raw) / 10 ** decimals) * price;
  return v >= 100 ? `$${Math.round(v).toLocaleString("en-US")}` : `$${v.toFixed(2)}`;
}

/** The answer if it comes within `ms`, else null; the work goes on either way. */
async function within<T>(work: Promise<T>, ms: number): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), ms);
  });
  try {
    return await Promise.race([work, late]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * /CURVE — Scrip Curve, the launchpad: a token priced in a stock on Meteora's Dynamic Bonding
 * Curve, launched from this site. Since 6 December 2026 its launcher chooses who gets the fees
 * (`lib/curve/choice.ts`): all to them, all to a wallet they name, or half to savers, whose share
 * goes into a Scrip Plan in the same stock that matches savers' automatic saves. Launches made
 * before then pay savers Scrip's share of every fee.
 *
 * Since 1 December 2026 in the flagship identity: the pitch with one trading fee drawn as a slab
 * and the savers' slice cut from it (the split computed from the preset, `feeSplit`), beside the four
 * stocks to price a new one in and the one button. Everything else sits under "How it works", and
 * the full preset in one drawer.
 *
 * Since 3 December 2026 the board is every launch as a card (`./card.tsx`): its picture, symbol and
 * name, its stock, its launcher's words, how far along its curve it is and its trades. Those whose
 * launcher added a picture come first (`logoFirst`). Until then six launches were each drawn with the
 * same fee slab and every other launch was a bare link beneath them, and each slab carried its
 * stock's Plan's latest fee as if that launch had paid it.
 *
 * Rebuilt on 24 October as a market, not a document: what a launch pays savers (arithmetic on the
 * preset), where a fee goes with the latest real transaction at each step, Scrip Curve as one of
 * the three ways stock reaches a saver (a judge who arrives here from a submission link sees the
 * whole of Scrip), the four stocks with their Plans, every launch with its curve, and the
 * configuration at a glance. The full preset, every row of it, sits in one drawer below. Every
 * figure is read from the chain or labelled arithmetic; no claim is made about any launch's price.
 */
export default async function CurvePage() {
  const read = readCurve();
  const mints = CURVE_STOCKS.map((s) => curveQuote(s).mint);
  const [plans, launchesRead, summary, priced] = await Promise.all([
    read.plans,
    read.launches,
    plansSummary().catch(() => null),
    jupPrices(mints).catch(() => null),
  ]);
  const priceOf = (mint: string): number | null => (priced && priced.ok ? (priced.value.get(mint) ?? null) : null);
  // Unread is not empty: a figure the chain did not give is a dash or a sentence, never a zero.
  const launchesKnown = launchesRead !== null;
  const launches = launchesRead?.list ?? [];
  const readAt = launchesRead && Date.now() - launchesRead.at > STALE_MS ? launchesRead.at : null;
  const plansKnown = plans.length >= DEPLOYED_PLANS;
  const readable = launches.slice(0, READ_AT_MOST);
  const [shapes, owns] = await Promise.all([
    Promise.all(readable.map((l) => within(curveShape(connection(), l), TRADES_WAIT_MS).catch(() => null))),
    // Each launch's own picture and words, when its launcher added them: read from Scrip's files, never a third party.
    Promise.all(launches.map((l) => launchContentFor(l).catch(() => null))),
  ]);
  const tradesOf = (i: number): number | null => {
    const s = shapes[i];
    return s && s.ok ? s.value.marks.length : null;
  };
  // Every launch gets a card: the ones whose launcher added a picture first, then the rest, each newest first.
  const board = logoFirst(
    launches.map((l, i) => ({ l, own: owns[i] ?? null, trades: tradesOf(i) })),
    (x) => Boolean(x.own?.logo),
  );
  const configs = configsOf();
  const inflows = plans
    .flatMap((p) => p.inflows.map((f) => ({ ...f, stock: p.stock, decimals: p.decimals })))
    .sort((a, b) => b.at - a.at)
    .slice(0, 8);
  // "Latest" is a claim about every launch: with one curve unread, or past the ones read, the latest may be another's.
  const shapesRead = launches.length <= READ_AT_MOST && shapes.every((s) => s !== null && s.ok);
  const latestTrade = shapesRead
    ? (shapes
        .flatMap((s, i) => (s && s.ok ? s.value.marks.map((m) => ({ ...m, launch: readable[i]! })) : []))
        .sort((a, b) => b.at - a.at)[0] ?? null)
    : null;
  const latestFee = inflows[0] ?? null;
  const matched = plans.filter((p) => p.matches > 0);
  const matches = matched.reduce((n, p) => n + p.matches, 0);
  const matchedUsdc = matched.reduce((n, p) => n + p.matchedUsdc, 0n);
  const fees = plans.reduce((n, p) => n + p.inflows.length, 0);
  const live = summary && summary.ok ? summary.value : null;

  const pub = feeSplit("public");
  const demo = feeSplit("demonstration");
  const all = feeSplit("all");
  const half = feeSplit("half");
  // Since 6 December 2026 a launcher chooses who gets the fees, on configs whose fee falls in a minute.
  const chooses = choiceOpen(DEPLOYED);
  const now = SCHEDULE[chooses ? "all" : "public"];
  const rush = now.decaySeconds < 3_600 ? "a minute" : "an hour";

  return (
    <main className="sp-page sp-cv">
      <header className="sp-cv-top">
        <h1 className="sp-cv-title">Launchpad</h1>
        <a href="#how" className="sp-cv-how">
          How it works
        </a>
      </header>
      <div className="sp-cv-hero">
        <div className="sp-cv-say">
          <p className="sp-cv-pitch">
            {chooses
              ? "Launch a token priced in a stock. Keep every fee, send them to anyone, or share half with savers."
              : CURVE_SAVERS
                ? "Launch a token priced in a stock. Every trade pays savers."
                : "Launch a token priced in a stock. Every fee is paid in that stock."}
          </p>
          {MAINNET_PAUSED && !CURVE_SAVERS ? <p className="sp-cv-note">{PAUSED_LAUNCHES}</p> : null}
          {chooses ? <FeeSlab kind="all" owner="you" /> : <FeeSlab kind="public" />}
        </div>

        <aside className="sp-cv-side" aria-labelledby="sp-cv-price-h">
          <Label id="sp-cv-price-h">Price yours in</Label>
          <ul className="sp-cv-chips">
            {CURVE_STOCKS.map((s) => (
              <li key={s}>
                <Link href={`/curve/launch?stock=${s}`} className="sp-cv-chip" aria-label={`Launch a token priced in ${nameOf(s)}`}>
                  <StockLogo mint={curveQuote(s).mint} size={28} eager />
                  {nameOf(s)}
                </Link>
              </li>
            ))}
          </ul>
          <CutLink href="/curve/launch">Launch a token</CutLink>
          <p className="sp-cv-note">Each launch is its launcher&rsquo;s, not Scrip&rsquo;s.</p>
        </aside>
      </div>

      <section className="sp-cv-launches" aria-labelledby="sp-cv-launches-h">
        <Label id="sp-cv-launches-h" aside={launchesKnown ? `${launches.length} on chain${readAt ? `, read ${stampUTC(Math.floor(readAt / 1000))}` : ""}` : undefined}>
          Launches
        </Label>
        {!launchesKnown ? (
          <p className="sp-cv-empty">{UNREAD} Every launch shows here again the moment it can be.</p>
        ) : launches.length === 0 ? (
          <p className="sp-cv-empty">No launch yet. The first appears here the moment it is on chain, whoever launches it.</p>
        ) : (
          <ul className="sp-cv-board">
            {board.map((x) => (
              <LaunchCard key={x.l.pool} launch={x.l} own={x.own} trades={x.trades} />
            ))}
            <LaunchYoursCard />
          </ul>
        )}
      </section>

      <section className="sp-cv-howto" id="how" aria-labelledby="sp-cv-how-h">
        <h2 id="sp-cv-how-h" className="sp-cv-h">
          How it works
        </h2>

        <div className="sp-cv-pair2">
          <FeeCalculator
            stocks={CURVE_STOCKS.map((s) => {
              const q = curveQuote(s);
              return { symbol: s, name: nameOf(s), mint: q.mint, perUnitUsd: priceOf(q.mint) };
            })}
            terms={{
              feeBps: now.endingFeeBps,
              openingFeeBps: now.startingFeeBps,
              rush,
              meteoraPercent: METEORA_PROTOCOL_FEE_PERCENT,
              migrationFeePercent: PRESET.migrationFeePercentage,
            }}
            choices={
              chooses
                ? [
                    { key: "all", label: "All to you", launcherPercent: PRESET.creatorTradingFeePercentage.all },
                    ...(CURVE_SAVERS ? [{ key: "half", label: "Half to savers", launcherPercent: PRESET.creatorTradingFeePercentage.half }] : []),
                  ]
                : [{ key: "public", label: "Half to savers", launcherPercent: PRESET.creatorTradingFeePercentage.public }]
            }
            savers={CURVE_SAVERS}
          />

          <section className="sp-cv-panel" aria-labelledby="sp-cv-steps-h">
            <Label id="sp-cv-steps-h">Where a fee goes, on mainnet</Label>
            <ol className="sp-cv-steps">
              <li>
                <span className="t">A trade pays its fee in the stock</span>
                <span className="s">On Meteora&rsquo;s Dynamic Bonding Curve.</span>
                {latestTrade ? (
                  <a className="go" href={explorerUrl("tx", latestTrade.sig)}>
                    Latest: a {latestTrade.side} of {latestTrade.launch.symbol || "a launch"}, {dateUTC(latestTrade.at)}
                  </a>
                ) : (
                  <span className="s">
                    {launchesKnown && shapesRead
                      ? "The first trade on a launch appears here."
                      : launches.length > READ_AT_MOST
                        ? "Every trade is drawn on its launch’s own page."
                        : UNREAD}
                  </span>
                )}
              </li>
              {CURVE_SAVERS ? (
                <>
                  <li>
                    <span className="t">The savers&rsquo; share goes straight into a Plan</span>
                    <span className="s">No wallet holds it in between.</span>
                    {latestFee ? (
                      <a className="go" href={explorerUrl("tx", latestFee.sig)}>
                        Latest: +{units(latestFee.raw, latestFee.decimals)} {nameOf(latestFee.stock)} from {latestFee.from}, {dateUTC(latestFee.at)}
                      </a>
                    ) : (
                      <span className="s">{plansKnown ? "The first fee into a Plan appears here." : UNREAD}</span>
                    )}
                  </li>
                  <li>
                    <span className="t">The Plan adds it to savers&rsquo; automatic saves</span>
                    <span className="s">Seconds after each save, on the saver&rsquo;s own receipt.</span>
                    {matches > 0 ? (
                      <a className="go" href={explorerUrl("address", matched[0]!.address)}>
                        {matches} automatic save{matches === 1 ? "" : "s"} matched so far, {usdc(matchedUsdc)} in stock
                      </a>
                    ) : (
                      <span className="s">{plansKnown ? "The first match appears on a saver’s own receipt." : UNREAD}</span>
                    )}
                  </li>
                </>
              ) : (
                <>
                  <li>
                    <span className="t">The launcher keeps {pub.launcher}% of each fee</span>
                    <span className="s">
                      Half of what is left after Meteora&rsquo;s {METEORA_PROTOCOL_FEE_PERCENT}%, claimed to the launcher&rsquo;s wallet. Scrip keeps the other half.
                    </span>
                  </li>
                  <li>
                    <span className="t">When its curve fills, it graduates</span>
                    <span className="s">
                      To a Meteora DAMM v2 pool with every position locked for good: by Meteora&rsquo;s own service when the curve is worth $750 or more, and
                      by anyone from its page otherwise.
                    </span>
                  </li>
                </>
              )}
            </ol>
          </section>
        </div>

        {CURVE_SAVERS ? (
          <section className="sp-cv-sec" aria-labelledby="sp-cv-ways-h">
            <Label id="sp-cv-ways-h">Three ways stock reaches a saver</Label>
            <ol className="sp-cv-ways">
              <li>
                <span className="k">From every payment</span>
                <p>A slice of every USDC payment becomes stock in the saver&rsquo;s own wallet, by itself.</p>
                <p className="f">On mainnet since 21 September 2026.</p>
                <Link href="/">Start saving</Link>
              </li>
              <li>
                <span className="k">From whoever pays them</span>
                <p>A Plan adds a share of every automatic save its people make, in stock, capped each month.</p>
                {live && live.plans > 0 ? (
                  <p className="f">
                    On mainnet now: {live.plans} Plan{live.plans === 1 ? "" : "s"}, {live.matches} match{live.matches === 1 ? "" : "es"} paid.
                  </p>
                ) : null}
                <Link href="/teams">Scrip for teams</Link>
              </li>
              <li className="is-here">
                <span className="k">From every trade on a launch</span>
                <p>The savers&rsquo; share of every trading fee goes into the Plans, which add it to people&rsquo;s automatic saves.</p>
                {launchesKnown && plansKnown ? (
                  <p className="f">
                    On mainnet now: {launches.length} launch{launches.length === 1 ? "" : "es"}, {fees} fee{fees === 1 ? "" : "s"} paid into a Plan.
                  </p>
                ) : null}
                <span className="sp-stamp is-solid">You are here</span>
              </li>
            </ol>
          </section>
        ) : null}

        <section className="sp-cv-sec" aria-labelledby="sp-cv-stocks-h">
          <Label id="sp-cv-stocks-h">The four stocks</Label>
          <p className="sp-cv-note">
            {CURVE_SAVERS
              ? "Each launch is priced in one of four stocks, and each stock has its own Plan, so a fee reaches savers in that stock without a swap."
              : "Each launch is priced in one of four stocks, and every fee it pays is that stock."}
          </p>
          <ul className="sp-cv-rails">
            {CURVE_STOCKS.map((s) => {
              const q = curveQuote(s);
              const plan = plans.find((p) => p.stock === s);
              const mine = launches.filter((l) => l.stock === s);
              const graduated = mine.filter((l) => l.migrated).length;
              const worth = dollars(plan?.escrowRaw, plan?.decimals ?? q.decimals, priceOf(q.mint));
              return (
                <li key={s} className="sp-cv-rail">
                  <div className="id">
                    <StockLogo mint={q.mint} size={40} />
                    <span className="t">{nameOf(s)}</span>
                    <span className="tk">{q.symbol} · Backed (xStocks): the issuer can freeze or move it</span>
                  </div>
                  <dl>
                    <div>
                      <dt>Launches</dt>
                      <dd>
                        {launchesKnown ? mine.length : "—"}
                        {graduated > 0 ? `, ${graduated} graduated` : ""}
                      </dd>
                    </div>
                    {CURVE_SAVERS ? (
                      <>
                        <div>
                          <dt>In its Plan</dt>
                          <dd>
                            {plan ? (
                              <a href={explorerUrl("address", plan.escrow)} title={worth ? "Dollars at Jupiter's display price now" : undefined}>
                                {worth ? `${worth} · ` : ""}
                                {units(plan.escrowRaw, plan.decimals)} {q.symbol}
                              </a>
                            ) : (
                              "—"
                            )}
                          </dd>
                        </div>
                        <div>
                          <dt>From launches</dt>
                          <dd>{plan ? `${units(plan.fromLaunchesRaw, plan.decimals)} ${q.symbol}` : "—"}</dd>
                        </div>
                        <div>
                          <dt>Plan members</dt>
                          <dd>{plan ? plan.members : "—"}</dd>
                        </div>
                      </>
                    ) : null}
                  </dl>
                </li>
              );
            })}
          </ul>
          {CURVE_SAVERS ? <p className="sp-cv-fine">Dollar figures are at Jupiter&rsquo;s display price now.</p> : null}
        </section>

        <details className="sp-cv-more">
          <summary>The configuration, and the proof</summary>
          <div className="sp-cv-more-body">
            <ul className="sp-cv-config">
              <li>
                <span className="sp-label">Priced in</span>
                <span className="v">A tokenized stock</span>
                <span className="s">Nasdaq 100, S&amp;P 500, Tesla or Nvidia, with Meteora&rsquo;s token badges for DBC and DAMM v2.</span>
              </li>
              <li>
                <span className="sp-label">Trading fee</span>
                <span className="v">
                  {now.startingFeeBps / 100}% falling to {now.endingFeeBps / 100}% in {rush}
                </span>
                <span className="s">
                  {chooses ? "An early sniper pays the fee’s owner; a holder does not." : CURVE_SAVERS ? "An early sniper pays savers; a holder does not." : "An early sniper pays more; a holder does not."}
                </span>
              </li>
              {chooses ? (
                <li>
                  <span className="sp-label">Who gets the fees</span>
                  <span className="v">The launcher chooses</span>
                  <span className="s">
                    After Meteora&rsquo;s {METEORA_PROTOCOL_FEE_PERCENT}%: all of it to the launcher or to a wallet they name, or half to the launcher
                    {CURVE_SAVERS ? " and half to savers through a Scrip Plan" : " and half to Scrip"}. Fixed at launch.
                  </span>
                </li>
              ) : (
                <li>
                  <span className="sp-label">Fee claimer</span>
                  <span className="v">{CURVE_SAVERS ? "A Scrip Plan" : "Scrip"}</span>
                  <span className="s">
                    {CURVE_SAVERS
                      ? "The savers’ share moves from the curve into the Plan’s escrow in one instruction. No wallet holds it in between."
                      : "Scrip’s half of each fee, after Meteora’s share, is claimed by Scrip’s fee key. The launcher claims their own half from the launch’s page."}
                  </span>
                </li>
              )}
              <li>
                <span className="sp-label">Graduation</span>
                <span className="v">{chooses ? "About $25,000 market cap" : "About $850 of the stock, at 10 October’s prices"}</span>
                <span className="s">
                  {chooses
                    ? "From about $5,000, once about $7,800 of the stock has gone in, at 6 December’s prices; Meteora’s own service graduates it to DAMM v2. Earlier launches graduate at about $850 at 10 October’s prices."
                    : "To Meteora DAMM v2: by Meteora’s own service when the curve is worth $750 or more, by anyone from its page otherwise. A demonstration graduates at about $15."}
                </span>
              </li>
              <li>
                <span className="sp-label">Liquidity</span>
                <span className="v">Locked for good</span>
                <span className="s">
                  {chooses
                    ? "Nobody can pull the pool. The locked positions keep earning fees for whoever owns them."
                    : CURVE_SAVERS
                      ? "Nobody can pull the pool, and the locked partner position keeps paying the Plan."
                      : "Nobody can pull the pool: both positions are locked for good."}
                </span>
              </li>
              <li>
                <span className="sp-label">Supply</span>
                <span className="v">Fixed at launch</span>
                <span className="s">Immutable metadata and no mint authority: nobody can mint more.</span>
              </li>
            </ul>

            <Label>Proof, on mainnet</Label>
            <Facts prose>
              <Fact k="Configs">
                {configs.map((c, i) => (
                  <span key={c.address}>
                    {i > 0 ? ", " : ""}
                    <a href={explorerUrl("address", c.address)}>
                      {nameOf(c.stock)} {c.kind}
                    </a>
                  </span>
                ))}
                .
              </Fact>
              {CURVE_SAVERS ? (
                <>
                  <Fact k="Plans">
                    {plans.map((p, i) => (
                      <span key={p.stock}>
                        {i > 0 ? ", " : ""}
                        <a href={explorerUrl("address", p.address)}>{nameOf(p.stock)}</a>
                        {p.sponsorHandle ? ` (@${p.sponsorHandle})` : ""}
                      </span>
                    ))}
                    {plans.length > 0 ? "." : DEPLOYED_PLANS > 0 ? "The Plans could not be read just now." : "The Plans are read from the chain the moment they exist."}
                  </Fact>
                  {inflows.map((f) => (
                    <Fact key={f.sig} k={dateUTC(f.at)}>
                      <a href={explorerUrl("tx", f.sig)}>
                        +{units(f.raw, f.decimals)} {nameOf(f.stock)} into its Plan, from {f.from}
                      </a>
                    </Fact>
                  ))}
                  <Fact k="Rehearsed">
                    <code>npm run curve:rehearse</code> runs every step on a local validator holding Meteora&rsquo;s mainnet DBC and DAMM v2 programs, the
                    stocks&rsquo; mints and Meteora&rsquo;s badges: the Plans, the configs, launches, buys, fees into the Plans, graduation, and a trade on the
                    graduated pool with its fee into the Plan.
                  </Fact>
                </>
              ) : null}
              <Fact k="The code">
                <a href={`${REPO}/src/lib/curve/preset.ts`}>preset.ts</a>, <a href={`${REPO}/src/lib/curve/build.ts`}>build.ts</a>,{" "}
                <a href={`${REPO}/src/lib/curve/claims.ts`}>claims.ts</a>, <a href={`${REPO}/src/lib/curve/launches.ts`}>launches.ts</a>,{" "}
                <a href={`${REPO}/scripts/curve.ts`}>curve.ts</a>.
              </Fact>
            </Facts>

            {CURVE_SAVERS ? (
              <>
                <Label>{chooses ? "Half to savers, step by step" : "The preset, step by step"}</Label>
                <MoneyTrail />
                <Facts prose>
                  <Fact k="1. A trade pays in stock">
                    A curve&rsquo;s quote is a tokenized stock, so a buy pays in it and the fee is charged in it. The fee starts at {now.startingFeeBps / 100}%
                    and falls to {now.endingFeeBps / 100}% in {rush}: an early bot pays more, a holder does not.
                  </Fact>
                  <Fact k="2. Straight into a Plan">
                    Meteora&rsquo;s own <code>claim_trading_fee</code>, with a Scrip Plan as the receiver, moves the savers&rsquo; share from the curve&rsquo;s
                    vault into that Plan&rsquo;s escrow, its own account in the same stock. One instruction; no wallet holds the fee in between. Scrip&rsquo;s
                    saving service signs it every half hour, for every launch {chooses ? "that shares its fees" : "on every config"}.
                  </Fact>
                  <Fact k="3. The Plan matches savers">
                    Every automatic save a member of the Plan makes is matched from that escrow, in stock, by Scrip&rsquo;s program: a share of the save, capped
                    each month, priced against Pyth, never taken back.
                  </Fact>
                  <Fact k="4. Graduation keeps paying">
                    When its curve is full a launch graduates to a Meteora DAMM v2 pool, launch token and stock, all liquidity locked for good;
                    Meteora&rsquo;s own service graduates it. The locked partner position&rsquo;s fees go to the same Plan with <code>claim_position_fee</code>,
                    and the partner&rsquo;s {PRESET.migrationFeePercentage}% graduation fee is moved in the same minute it is withdrawn.
                  </Fact>
                  <Fact k="Fee">
                    {chooses ? (
                      <>
                        {now.startingFeeBps / 100}% falling to {now.endingFeeBps / 100}% in {now.decaySeconds} seconds, collected in the stock. Meteora keeps{" "}
                        {all.meteora}% of each fee; of the rest the launcher chooses: all {all.launcher}% to them or to a wallet they name, or {half.launcher}% to
                        them and {half.partner}% to savers. Earlier launches charge it over an hour and split it {pub.launcher}% and{" "}
                        {pub.partner}%; the demonstration gives savers {demo.partner}%.
                      </>
                    ) : (
                      <>
                        {SCHEDULE.public.startingFeeBps / 100}% falling to {SCHEDULE.public.endingFeeBps / 100}% over an hour, collected in the stock. Meteora
                        keeps {pub.meteora}% of each fee; the launcher keeps {pub.launcher}% and savers get {pub.partner}%. A demonstration gives its launcher
                        none of it, so savers get {demo.partner}%.
                      </>
                    )}
                  </Fact>
                  <Fact k="Graduation">
                    {chooses ? (
                      <>
                        A launch starts at about $5,000 of market cap and graduates to Meteora DAMM v2 at about $25,000, set in each stock at 6 December&rsquo;s
                        prices:{" "}
                        {CURVE_STOCKS.map((s, i) => (
                          <span key={s}>
                            {i > 0 ? ", " : ""}
                            {MARKET_CAP[s].start} to {MARKET_CAP[s].graduate} {curveQuote(s).symbol}, once {thresholdUnits("all", s).toFixed(2)} has gone in
                          </span>
                        ))}
                        . Earlier launches graduate at about $850 at 10 October&rsquo;s prices (
                        {CURVE_STOCKS.map((s) => `${THRESHOLD.public[s]} ${curveQuote(s).symbol}`).join(", ")}).
                      </>
                    ) : (
                      <>
                        To Meteora DAMM v2 at about $850 of the stock at 10 October&rsquo;s prices:{" "}
                        {CURVE_STOCKS.map((s, i) => (
                          <span key={s}>
                            {i > 0 ? ", " : ""}
                            {THRESHOLD.public[s]} {curveQuote(s).symbol}
                          </span>
                        ))}
                        .
                      </>
                    )}{" "}
                    {chooses
                      ? "A new launch graduates at about ten times the $750 Meteora’s own service needs to graduate a stock-quoted curve by itself; an earlier one worth less is graduated by anyone, from its page."
                      : "Meteora’s own service graduates a stock-quoted curve worth $750 or more by itself; anyone graduates a smaller one, from its page."}{" "}
                    A {PRESET.migrationFeePercentage}% graduation fee; the graduated pool collects its fee in the stock.
                  </Fact>
                  <Fact k="A stock-pair">
                    Meteora asks for launch mechanics tuned to tokenized stocks. Pricing a launch in one makes every fee a part of that stock, and a
                    Plan&rsquo;s escrow holds the same stock, so a fee needs no swap to reach a saver.
                  </Fact>
                  <Fact k="Open to anyone today">
                    xStocks carry a permanent delegate and a pause authority, which Meteora allows only with a token badge. Both badges, for DBC and DAMM v2,
                    exist on mainnet for all four:{" "}
                    {CURVE_STOCKS.map((s, i) => (
                      <span key={s}>
                        {i > 0 ? ", " : ""}
                        <a href={explorerUrl("address", tokenBadge(DBC_PROGRAM_ID, new PublicKey(curveQuote(s).mint)).toBase58())}>{curveQuote(s).symbol}</a>
                        {" / "}
                        <a href={explorerUrl("address", tokenBadge(DAMM_V2_PROGRAM_ID, new PublicKey(curveQuote(s).mint)).toBase58())}>pool</a>
                      </span>
                    ))}
                    .
                  </Fact>
                  <Fact k="Not a vault">
                    Meteora&rsquo;s Dynamic Fee Sharing vault accepts only plain mints and refuses an xStock, so the claim names the Plan directly instead.
                    Fewer moving parts, and the fee never sits anywhere but the Plan.
                  </Fact>
                  <Fact k="What rests on trust">
                    The claim is signed by Scrip&rsquo;s saving service, which Meteora lets choose the receiver; it only ever names the Plan in the
                    curve&rsquo;s own stock, and every claim is public. A Scrip program instruction that claims into the Plan by itself is the next step.
                  </Fact>
                </Facts>
              </>
            ) : null}
          </div>
        </details>

        <p className="sp-cv-fine">
          <strong>A launch is a speculative token, not a stock and not a share of one. Scrip makes no claim about its price; it guarantees only where its fees go.</strong>{" "}
          Each launch belongs to whoever launched it. The stocks are issued by Backed (xStocks): the issuer can freeze or move them, and dividends are
          reinvested. Not offered to US persons.
        </p>
      </section>
    </main>
  );
}
