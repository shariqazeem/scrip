import Link from "next/link";
import type { ReactNode } from "react";
import { ConnectWallet } from "@/components/auth/connect";
import { CutLink } from "@/components/brand/cut-button";
import { AskForMatch } from "@/components/receipt/share";
import { unitsText } from "@/components/save/types";
import { short, usdAligned, usdc } from "@/lib/format";
import { StockLogo } from "@/components/stock/stock-logo";
import type { StockHolding } from "@/lib/save/holdings";
import { worthOf } from "@/lib/save/holdings";
import type { SavingsTotals } from "@/lib/save/totals";
import { dayMoveUsd } from "./day-moves";
import "./savings-home.css";

/**
 * YOUR SAVINGS, THE FIRST SCREEN (The Slice, 1 December 2026): the total in dollars, the last
 * payment as its slab, what arrived, and the table of what the wallet owns with a column that is
 * yours. The live parts (the header strip, the last payment, Arrived) are `LiveBook`'s owner view;
 * the parts read once per render are here.
 */

/** A 24-hour move beside a display price: always with its ▲ or ▼. */
function Move({ pct }: { pct: number }) {
  const up = pct >= 0;
  return (
    <span className={up ? "sp-up" : "sp-down"}>
      <span aria-hidden>{up ? "▲" : "▼"}</span>
      <span className="sr-only">{up ? "up" : "down"}</span> {Math.abs(pct).toFixed(2)}%
    </span>
  );
}

/** Signed out: the one way in, and what is inside. The start card for somebody new follows it. */
export function SignInPanel({ lead }: { lead?: ReactNode }) {
  return (
    <div className="sp-signin">
      <section className="sp-signin-card" aria-label="Sign in">
        <p className="sp-label">Already saving</p>
        <p className="sp-signin-lead">{lead ?? "Sign in with the wallet you save from. It is a signature, not a transaction: nothing moves, and it costs nothing."}</p>
        <ConnectWallet />
      </section>
      <section className="sp-signin-inside" aria-labelledby="inside">
        <p id="inside" className="sp-label">
          Inside
        </p>
        <ul>
          <li>
            <strong>Every stock you own</strong>
            <span>In your own wallet, in dollars.</span>
          </li>
          <li>
            <strong>Every save, with its receipt</strong>
            <span>Each one a public page.</span>
          </li>
          <li>
            <strong>Every payment</strong>
            <span>How much, into what. Stop any time.</span>
          </li>
        </ul>
      </section>
    </div>
  );
}

/**
 * THE TOTAL: what this wallet's stocks are worth, in dollars, at display prices. "Stocks go down
 * as well as up" sits under it, always, with the 24-hour move when every priced stock has one.
 */
export function SavingsTotal({
  holdings,
  totals,
  why,
  moves,
}: {
  holdings: readonly StockHolding[];
  totals: SavingsTotals;
  why: string | null;
  /** Percent over 24 hours per mint, from Jupiter, for display. */
  moves: ReadonlyMap<string, number>;
}) {
  if (why) {
    return (
      <section className="sp-total" aria-labelledby="sp-total-h">
        <h1 id="sp-total-h" className="sp-label">
          Your savings
        </h1>
        <p className="sp-total-words">Your wallet could not be read just now.</p>
        <p className="sp-total-note">Nothing is shown rather than a wrong number. Your stock is safe in your wallet; try again in a moment.</p>
      </section>
    );
  }
  const saved = totals.savedUsdc > 0n || totals.addedUsdc > 0n;
  if (holdings.length === 0) {
    return (
      <section className="sp-total" aria-labelledby="sp-total-h">
        <h1 id="sp-total-h" className="sp-label">
          Your savings
        </h1>
        <p className="sp-total-words">No stocks yet</p>
        <p className="sp-total-note">
          {saved ? "What was saved here has moved out of this wallet. Every save still has its receipt." : "Your first save arrives here, in dollars, with its receipt."}
        </p>
        <SumLine totals={totals} />
      </section>
    );
  }
  const worth = worthOf(holdings);
  const move = dayMoveUsd(
    holdings.map((h) => ({ mint: h.stock.mint, usdValue: h.usdValue })),
    moves,
  );
  return (
    <section className="sp-total" aria-labelledby="sp-total-h">
      <h1 id="sp-total-h" className="sp-label">
        Your savings
      </h1>
      <p className="sp-total-fig sp-wide">{usdAligned(worth.usd)}</p>
      <p className="sp-total-note">
        Stocks go down as well as up.
        {move !== null ? (
          <>
            {" "}
            <span className={move >= 0 ? "sp-up" : "sp-down"}>
              <span aria-hidden>{move >= 0 ? "▲" : "▼"}</span>
              <span className="sr-only">{move >= 0 ? "up" : "down"}</span> {usdAligned(Math.abs(move))} in 24 h
            </span>
          </>
        ) : null}
      </p>
      <SumLine totals={totals} unpriced={worth.unpriced} />
    </section>
  );
}

function SumLine({ totals, unpriced = 0 }: { totals: SavingsTotals; unpriced?: number }) {
  const parts: ReactNode[] = [];
  if (totals.savedUsdc > 0n) parts.push(<span key="s">Saved with Scrip {usdc(totals.savedUsdc)}</span>);
  if (totals.addedUsdc > 0n) parts.push(<span key="a">Added for you {usdc(totals.addedUsdc)}</span>);
  if (unpriced > 0) parts.push(<span key="u">{unpriced} without a display price, left out</span>);
  if (parts.length === 0) return null;
  return <p className="sp-total-sum">{parts}</p>;
}

/**
 * YOURS: the wallet as a price table with a column that is yours. Logo tile, the name a person
 * says, the display price with its 24-hour move, and your dollars in the filled cell with the
 * units small beneath. Prices are Jupiter's, for display, and the foot says so.
 */
export function YoursTable({ holdings, moves }: { holdings: readonly StockHolding[]; moves: ReadonlyMap<string, number> }) {
  if (holdings.length === 0) return null;
  return (
    <section className="sp-yours" aria-labelledby="sp-yours-h">
      <div className="sp-yours-head">
        <h2 id="sp-yours-h" className="sp-label">
          Stock · display price
        </h2>
        <span className="sp-label">Yours</span>
      </div>
      <ul className="sp-yours-rows">
        {holdings.map((h) => {
          const pct = moves.get(h.stock.mint);
          return (
            <li key={h.stock.mint} className="sp-yours-row">
              <StockLogo mint={h.stock.mint} size={44} />
              <span className="nm">
                <strong>{h.stock.name}</strong>
                <span className="px">
                  {h.usdPrice !== null ? usdAligned(h.usdPrice) : "no display price now"} {pct !== undefined && h.usdPrice !== null ? <Move pct={pct} /> : null}
                </span>
              </span>
              <span className="cell">
                <strong>{h.usdValue !== null ? usdAligned(h.usdValue) : "—"}</strong>
                <span className="u">
                  {unitsText(h.raw, h.stock.decimals)} {h.stock.symbol}
                </span>
              </span>
            </li>
          );
        })}
      </ul>
      <p className="sp-yours-foot">
        Prices from Jupiter, for display, with the move over 24 hours. A save settles against a verified price.{" "}
        <Link href="/app/save">See every stock</Link>
      </p>
    </section>
  );
}

type Step = { readonly key: string; readonly title: string; readonly done: boolean; readonly todo: ReactNode; readonly action: ReactNode };

/**
 * YOUR NEXT STEP — after starting, what is left: saving every payment (done the moment the start
 * ran) and asking whoever pays you to add to it. Each is read from the chain, never ticked by
 * hand. Only the next one is shown, as one row with its one action; gone once both are done.
 */
export function FirstSteps({
  owner,
  totals,
  hasRecord,
  automaticNote,
  inPlan = false,
}: {
  owner: string;
  totals: SavingsTotals;
  hasRecord: boolean;
  automaticNote: string | null;
  /** In a sponsor's Plan: whoever pays them already adds to what they save. */
  inPlan?: boolean;
}) {
  const steps: Step[] = [
    {
      key: "every",
      title: "Save every payment",
      done: hasRecord,
      todo: (
        <>
          Say yes once, and 10% of every payment is saved by itself. Scrip can move at most $200. Stop any time.{automaticNote ? ` ${automaticNote}` : ""}
        </>
      ),
      action: (
        <CutLink href="/app/rule" small inline>
          Save 10% of every payment
        </CutLink>
      ),
    },
    {
      key: "ask",
      title: "Ask whoever pays you to add to it",
      done: totals.added > 0 || inPlan,
      todo: "A message for whoever pays you, with a link that shows them how to add stock to what you save.",
      action: <AskForMatch from={short(owner)} className="sp-action is-primary" label="Share the message" />,
    },
  ];
  const done = steps.filter((s) => s.done).length;
  if (done === steps.length) return null;
  const next = steps.find((s) => !s.done)!;
  return (
    <section className="sp-next" aria-labelledby="first-steps">
      <p id="first-steps" className="sp-label">
        Next · step {done + 1} of {steps.length}
      </p>
      <div className="sp-next-row">
        <div>
          <p className="t">{next.title}</p>
          <p className="p">{next.todo}</p>
        </div>
        <div className="act">{next.action}</div>
      </div>
    </section>
  );
}

/**
 * MORE WAYS STOCK REACHES YOU — whoever pays you can match what you save, launches fund those
 * matches, and you can pay someone else in stock. Always shown, as three ruled rows, so nothing
 * Scrip does is more than one tap from home.
 */
export function MoreWays({ from }: { from: string }) {
  const ways = [
    { href: `/teams?${new URLSearchParams({ from })}`, t: "Whoever pays you can match it", p: "A Plan adds stock to every automatic save" },
    { href: "/curve", t: "Launchpad", p: "Launches can share their trading fees with savers" },
    { href: "/app/org", t: "Pay someone in stock", p: "One person or a team, with a receipt" },
  ];
  return (
    <section className="sp-more-ways" aria-labelledby="more-ways">
      <h2 id="more-ways" className="sp-label">
        More ways stock reaches you
      </h2>
      <ul>
        {ways.map((w) => (
          <li key={w.href}>
            <Link href={w.href} className="way">
              <span>
                <span className="t">{w.t}</span>
                <span className="p">{w.p}</span>
              </span>
              <span className="go" aria-hidden>
                ›
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The total and the table together, without the 24-hour moves: for a page that reads no moves. */
export function SavingsHead({ holdings, totals, why }: { holdings: readonly StockHolding[]; totals: SavingsTotals; why: string | null }) {
  const none = new Map<string, number>();
  return (
    <>
      <SavingsTotal holdings={holdings} totals={totals} why={why} moves={none} />
      {why ? null : <YoursTable holdings={holdings} moves={none} />}
    </>
  );
}
