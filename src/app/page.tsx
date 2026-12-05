import Link from "next/link";
import { HomeNav } from "@/components/site/home-nav";
import { SiteFoot } from "@/components/site/site-foot";
import { displayPrices } from "@/components/start/display-prices";
import { RealSave } from "@/components/start/real-save";
import { StartCard } from "@/components/start/start-card";
import { StockLogo } from "@/components/stock/stock-logo";
import { BUILDERS, buildersWeekOn } from "@/lib/builders";
import { cut, points } from "@/lib/brand/slice";
import { choiceOpen } from "@/lib/curve/choice";
import { DEPLOYED } from "@/lib/curve/deployed";
import { curveCounts } from "@/lib/curve/read";
import { stampUTC } from "@/lib/format";
import { CURVE_SAVERS, MAINNET_PAUSED, PAUSED_PILL } from "@/lib/paused";
import { plansSummary } from "@/lib/plan/read";
import { type SaveStock, catalogue, powersSentence } from "@/lib/save/catalogue";
import { frontReceipt, strangersSaving } from "@/lib/save/latest";
import { startCardProps } from "@/lib/start/card";
import "./front.css";

// Nothing here depends on who is asking (the nav reads the session after it mounts), so the page
// is built once and refreshed every 30 seconds: a visitor gets it from the cache instead of
// waiting on prices and the receipt cache, which cost 1.9 s on every request.
// The reads below use uncached fetches (prices must never be stale inside a transaction), which would
// make the page render per request; force-static keeps the 30-second cache for this page alone.
export const dynamic = "force-static";
export const revalidate = 30;

/** The five the Market teaser shows, in this order; one Jupiter does not answer for shows no price. */
const TEASER = ["QQQx", "SPYx", "TSLAx", "NVDAx", "AAPLx"] as const;
/** What each issuer's token is, in two words, from its own documents (`ISSUERS[…].what`). */
const KIND: Readonly<Record<string, string>> = { xstocks: "tracker certificate", ondo: "structured note" };

/**
 * THE FRONT DOOR (the flagship identity, 1 December 2026): the start, opening on a payment.
 *
 * "Your income invests itself.", one line, and beside it the start card: a payment as a slab, the
 * one question, the stock, one mark-shaped button. Under the headline, how it works as three
 * slabs: a payment lands, Scrip cuts your slice, it is stock. Then a real receipt on mist, read
 * from mainnet and labelled with its wallet's tag; the Market teaser at Jupiter's display prices,
 * said to be display prices; and the plum close: the three ways stock reaches a saver (every
 * payment, whoever pays them, a launch that shares its fees), each a white slab with its slices and
 * what is on mainnet now. The machine stays at /proof.
 *
 * Since 6 December 2026 a launcher chooses who gets the fees, and keeping all of them is one of the
 * choices: the launch way says "a launcher can give savers half", never that every trade pays them.
 */
// Whether a launcher chooses who gets the fees (any stock's keep-all config on chain).
const CHOOSES = choiceOpen(DEPLOYED);

export default async function FrontDoor() {
  const [card, receipt, strangers, plans, curve] = await Promise.all([startCardProps(), frontReceipt(), strangersSaving(), plansSummary(), curveCounts()]);
  const live = plans.ok ? plans.value : null;
  const all = catalogue();
  const teaser = TEASER.flatMap((sym) => all.filter((s) => s.symbol === sym));
  // Jupiter's display prices and 24-hour moves, for the start's stock row and the teaser alike.
  const shown = await displayPrices([...new Set([...card.stocks.map((s) => s.mint), ...teaser.map((s) => s.mint)])]);
  const moves: Record<string, number> = {};
  for (const [mint, p] of shown) if (p.change24hPct !== null) moves[mint] = p.change24hPct;
  const priced = teaser.some((s) => shown.get(s.mint)?.usd);

  return (
    <div className="sp-home">
      <HomeNav front />

      <header className="sp-home-hero">
        <div className="sp-home-hero-copy">
          {MAINNET_PAUSED ? (
            <Link href="/proof" className="sp-home-pill is-paused">
              {PAUSED_PILL}
            </Link>
          ) : buildersWeekOn() ? (
            <Link href="/builders" className="sp-home-pill">
              <span className="sp-stamp is-solid">Builders&rsquo; week</span>
              <span>
                ${BUILDERS.winners * BUILDERS.prizeUsd} for {BUILDERS.winners} real launches, paid in stock
              </span>
            </Link>
          ) : (
            <Link href="/curve" className="sp-home-pill">
              <span className="sp-stamp is-solid">Live on Meteora</span>
              <span>
                {CHOOSES
                  ? "Launch a token priced in a stock, and choose who gets its fees"
                  : CURVE_SAVERS
                    ? "Every trade on the Launchpad pays savers"
                    : "Launch a token priced in a stock"}
              </span>
            </Link>
          )}
          <h1 className="sp-home-display">Your income invests itself.</h1>
          <p className="sp-home-lede">A slice of every USDC payment that lands in your wallet becomes stock, in the same wallet, by itself.</p>
        </div>

        <div className="sp-home-start" aria-label="Start saving">
          <StartCard {...card} moves={moves} />
          <p className="sp-home-once">
            Just want to save once? <Link href="/app/save">Open the Market</Link>.
          </p>
        </div>

        <section className="sp-home-how" aria-labelledby="how">
          <h2 id="how" className="sp-label">
            How it works
          </h2>
          <ol>
            <li>
              <HowSlab step={1} />
              <span className="t">A payment lands</span>
              <span className="p">in the wallet you already use</span>
            </li>
            <li>
              <HowSlab step={2} />
              <span className="t">Scrip cuts your slice</span>
              <span className="p">5, 10 or 20%: you choose once</span>
            </li>
            <li>
              <HowSlab step={3} />
              <span className="t">It is stock</span>
              <span className="p">in your wallet, with a public receipt</span>
            </li>
          </ol>
        </section>
      </header>

      {receipt ? (
        <div className="sp-home-real">
          <RealSave r={receipt} />
          {strangers > 0 ? (
            <p className="sp-home-strangers">
              {strangers} {strangers === 1 ? "person" : "people"} outside the team {strangers === 1 ? "is" : "are"} saving with Scrip.{" "}
              <Link href="/ledger">See every receipt</Link>
            </p>
          ) : null}
        </div>
      ) : null}

      <section className="sp-home-market" aria-labelledby="market">
        <div className="sp-home-market-copy">
          <h2 id="market" className="sp-home-h2">
            The market, in your wallet.
          </h2>
          <p className="sp-home-body">
            {all.length} stocks to save into. {card.stocks.length} of them can take a slice of every payment.
          </p>
          <Link href="/app/save" className="sp-home-link">
            Open the Market
          </Link>
        </div>
        <div className="sp-home-table">
          <div className="sp-home-table-head" aria-hidden>
            <span className="sp-label">Stock</span>
            <span className="sp-label">Price · 24 h</span>
          </div>
          <ul>
            {teaser.map((s) => {
              const p = shown.get(s.mint);
              const move = p?.change24hPct ?? null;
              return (
                <li key={s.mint}>
                  <StockLogo mint={s.mint} size={48} />
                  <span className="name">
                    <span className="n">{s.name}</span>
                    <span className="k">
                      {s.symbol} · {KIND[s.issuer.key] ?? s.issuer.short}
                    </span>
                  </span>
                  <span className="px">
                    {p?.usd ? <span className="usd">{price(p.usd)}</span> : <span className="none">No display price just now</span>}
                    {p?.usd && move !== null ? (
                      <span className={move < 0 ? "sp-down" : "sp-up"}>
                        {move < 0 ? "▼" : "▲"} {Math.abs(move).toFixed(2)}%
                      </span>
                    ) : null}
                  </span>
                  <Link href={`/app/save?stock=${s.symbol}`} className="go" aria-label={`Save into ${s.name}`}>
                    Save into it
                  </Link>
                </li>
              );
            })}
          </ul>
          <p className="sp-home-small">
            {priced ? `Prices from Jupiter, for display, ${stampUTC(Math.floor(Date.now() / 1000))}; each move is over 24 hours. ` : ""}A save settles against a
            verified price. {issuersNote(teaser)} Stocks go down as well as up.
          </p>
        </div>
      </section>

      <section className="sp-home-close" aria-labelledby="ways">
        <div className="sp-home-close-in">
          <h2 id="ways" className="sp-label">
            Three ways stock reaches you
          </h2>
          <ol className="sp-home-ways">
            <li>
              <WaySlab extras={[]} />
              <h3>From every payment</h3>
              <p>Your slice, saved by itself.</p>
              <p className="f">On mainnet since 21 September 2026.</p>
              <Link href="/ledger">Every receipt so far</Link>
            </li>
            <li>
              <WaySlab extras={[0.05]} />
              <h3>From whoever pays you</h3>
              <p>A Plan adds to each save. It shows on the receipt as &ldquo;Added by&rdquo;.</p>
              {live && live.plans > 0 ? (
                <p className="f">
                  On mainnet now: {live.plans} Plan{live.plans === 1 ? "" : "s"}, {live.matches} match{live.matches === 1 ? "" : "es"} paid.
                </p>
              ) : null}
              <Link href="/teams">Scrip for teams</Link>
            </li>
            <li>
              <WaySlab extras={CURVE_SAVERS ? [0.05, 0.03] : []} />
              <h3>{CURVE_SAVERS ? (CHOOSES ? "From launches that share" : "From every launch") : "From a token you launch"}</h3>
              <p>
                {CURVE_SAVERS
                  ? CHOOSES
                    ? "Tokens on the Launchpad are priced in a stock. A launcher can give savers half of every fee."
                    : "Tokens on the Launchpad are priced in a stock. Every trade pays savers."
                  : CHOOSES
                    ? "Tokens on the Launchpad are priced in a stock. Their launcher chooses who gets the fees."
                    : "Tokens on the Launchpad are priced in a stock. Their launcher keeps half of every fee after Meteora’s share."}
              </p>
              {CURVE_SAVERS && curve && curve.launches > 0 ? (
                <p className="f">
                  On mainnet now: {curve.launches} launch{curve.launches === 1 ? "" : "es"}, {curve.fees} fee{curve.fees === 1 ? "" : "s"} paid into a Plan.
                </p>
              ) : null}
              <Link href="/curve">The Launchpad</Link>
            </li>
          </ol>
          <p className="sp-home-close-small">
            A launch is a speculative token, not a stock and not a share of one, and it belongs to whoever launched it. Scrip makes no claim about any
            launch&rsquo;s price, only about where its fees go.
          </p>
        </div>
      </section>

      <SiteFoot onPlum />
    </div>
  );
}

const price = (usd: number): string => `$${usd.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** What these stocks are and what their issuers can do, in the issuers' and the mints' own terms. */
function issuersNote(stocks: readonly SaveStock[]): string {
  const what = [...new Set(stocks.map((s) => s.issuer.what))];
  const powers = [...new Set(stocks.map((s) => powersSentence(s.powers)))];
  const who = [...new Set(stocks.map((s) => s.issuer.who))];
  return [...what, ...powers, ...who].join(" ");
}

/** The geometry the three "how it works" slabs share, so their edges line up across the row. */
const HOW = { width: 260, height: 160, kerf: 8, slide: 40, rate: 0.1 } as const;

/**
 * HOW IT WORKS, DRAWN: a payment (the whole slab), the cut (the slice still in place), the slice
 * slid up the cut. The same rule as the mark (`lib/brand/slice.ts`); nothing here is a figure.
 */
function HowSlab({ step }: { step: 1 | 2 | 3 }) {
  const { width, height: H, kerf, slide, rate } = HOW;
  const c = cut({ rate, width, height: H, kerf, slide: step === 3 ? slide : 0 });
  // The whole payment ends where the unslid slice does, so the three drawings share one edge.
  const right = cut({ rate, width, height: H, kerf, slide: 0 }).slices[0][1]![0];
  const whole = `0,0 ${right},0 ${right - 0.2 * H},${H} 0,${H}`;
  return (
    <svg className={`sp-home-how-slab is-${step}`} viewBox={`0 ${-slide} ${right + 0.2 * slide} ${H + slide}`} aria-hidden focusable="false">
      {step === 1 ? (
        <polygon points={whole} fill="var(--plum)" />
      ) : (
        <>
          <polygon points={points(c.slab)} fill="var(--plum)" />
          <polygon className="slice" points={points(c.slices[0])} fill="var(--cut)" />
        </>
      )}
    </svg>
  );
}

/** A way stock reaches a saver, on the plum ground: a white slab, the saver's slice, and what others add in blush. */
function WaySlab({ extras }: { extras: readonly number[] }) {
  const c = cut({ rate: 0.1, extras, width: 300, height: 84, kerf: 6, slide: 18 });
  return (
    <svg className="sp-home-way-slab" viewBox="0 -54 360 138" aria-hidden focusable="false">
      <polygon points={points(c.slab)} fill="var(--white)" />
      {c.slices.map((s, i) => (
        <polygon key={i} points={points(s)} fill={i === 0 ? "var(--cut)" : "var(--blush)"} />
      ))}
    </svg>
  );
}
