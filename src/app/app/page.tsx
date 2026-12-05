import type { Metadata } from "next";
import Link from "next/link";
import { LiveBook } from "@/components/app/live-book";
import { FirstSteps, MoreWays, SavingsTotal, SignInPanel, YoursTable } from "@/components/app/savings-home";
import { SignOut } from "@/components/auth/connect";
import { PlanMemberships } from "@/components/plan/memberships";
import { RequestToJoin } from "@/components/plan/request-to-join";
import { SavedList } from "@/components/save/saved-list";
import { displayMoves } from "@/components/start/display-prices";
import { StartCard } from "@/components/start/start-card";
import { liveView } from "@/lib/book/live";
import { short } from "@/lib/format";
import { askedAt } from "@/lib/plan/open";
import { membershipsOf } from "@/lib/plan/read";
import { automaticToday, listOf } from "@/lib/save/card";
import { readStockHoldings } from "@/lib/save/holdings";
import { savesFor } from "@/lib/save/index-saves";
import { savingsTotals } from "@/lib/save/totals";
import { currentOwner } from "@/lib/session/server";
import { siteUrl } from "@/lib/site";
import { startCardProps } from "@/lib/start/card";
import { cluster } from "@/lib/solana/cluster";
import "@/styles/app.css";

export const metadata: Metadata = {
  title: "Your savings",
  description: "Every stock you own, every save with its receipt, and saving every payment, in one place. Start saving with one approval, in your own Solana wallet.",
};
export const dynamic = "force-dynamic";

/**
 * YOUR SAVINGS — the first screen of the app.
 *
 * The header strip ("Saving 10% · Nasdaq 100 · Stop"), the total in dollars, the last payment as
 * its slab, what arrived, then the table of what the wallet owns with a column that is yours. The
 * strip, the last payment and Arrived are live (polled every four seconds, where an automatic save
 * arrives as it lands); the total and the table are read when the page is, and re-read when a
 * receipt arrives.
 *
 * Signed out, it is a door, not an empty page: the start for somebody new, and the way in for
 * somebody already saving.
 */
export default async function HomePage() {
  const owner = await currentOwner();
  if (!owner) {
    // New: the start card, the same one as the front door. Already saving: sign in.
    const start = await startCardProps();
    const startMoves = await displayMoves(start.stocks.map((s) => s.mint));
    return (
      <main className="sp-page sp-home-page">
        <h1 className="sp-home-title sp-wide">Your savings</h1>
        <section className="sp-start-panel" aria-label="Start saving">
          <StartCard {...start} moves={startMoves} compact />
        </section>
        <SignInPanel />
      </main>
    );
  }

  const [view, saved, stocks, savedTotals, auto, plans, start] = await Promise.all([
    liveView(owner, { refresh: false }),
    savesFor(owner, 20),
    readStockHoldings(owner),
    savingsTotals(owner),
    automaticToday(),
    membershipsOf(owner),
    startCardProps(),
  ]);
  // A Plan's matches are not receipts: they are read from the Member account the program keeps,
  // and counted with everything else somebody added.
  const memberships = plans.ok ? plans.value : [];
  const matchedUsdc = memberships.reduce((n, r) => n + r.member.totalMatchedUsdc, 0n);
  const totals = { ...savedTotals, addedUsdc: savedTotals.addedUsdc + matchedUsdc, added: savedTotals.added + (matchedUsdc > 0n ? 1 : 0) };
  const inPlan = memberships.some((r) => r.member.status === "active");
  const live = view.ok ? view.value : null;
  const hasRecord = live?.handle != null;
  const holdings = stocks.ok ? stocks.value : [];
  // The move over 24 hours, for display beside each display price.
  // One read for the stocks held and, while nothing is set up, the stocks the start card offers.
  const startMoves = await displayMoves([...new Set([...holdings.map((h) => h.stock.mint), ...(hasRecord ? [] : start.stocks.map((s) => s.mint))])]);
  const moves = new Map(Object.entries(startMoves));
  // Scrip's own Plan, for a saver in no Plan: matches follow automatic saves, so only with a record.
  const offer = start.openPlan && hasRecord && memberships.length === 0 && owner !== start.openPlan.sponsor ? start.openPlan : null;
  const asked = offer ? await askedAt(offer.pda, owner).catch(() => null) : null;
  // Said only while it is true: an automatic save settles against a price the program can
  // verify, and today that is a short list.
  const automaticNote =
    auto.known && auto.defaultSettles === false
      ? auto.settling.length > 0
        ? `Right now automatic saves settle into the ${listOf(auto.settling)}; other stocks wait for a price.`
        : "Right now automatic saves are waiting for a price; payments stay in your wallet as USDC until one returns."
      : null;

  const total = <SavingsTotal holdings={holdings} totals={totals} why={stocks.ok ? null : stocks.why} moves={moves} />;
  // Under Arrived: what the wallet owns, then what a Plan adds, the next step, saves made by hand.
  const rest = (
    <>
      <YoursTable holdings={holdings} moves={moves} />
      <PlanMemberships owner={owner} cluster={cluster()} rows={memberships} hasRecord={hasRecord} />
      {offer ? <RequestToJoin plan={offer} askedAt={asked} /> : null}
      {hasRecord ? <FirstSteps owner={owner} totals={totals} hasRecord={hasRecord} automaticNote={automaticNote} inPlan={inPlan} /> : null}
      {saved.length > 0 ? (
        <section className="sp-saved-section" aria-labelledby="sp-saved-h">
          <div className="sp-arrived-head">
            <h2 id="sp-saved-h" className="sp-label">
              Saved by hand
            </h2>
            <Link href="/app/save" className="sp-arrived-all">
              Save again
            </Link>
          </div>
          <SavedList rows={saved} />
        </section>
      ) : null}
    </>
  );
  const showLive = live !== null && (hasRecord || live.arrivals.length > 0);

  return (
    <main className="sp-page sp-home-page">
      {live !== null && hasRecord ? (
        <LiveBook initial={live} mode="owner" site={siteUrl()} hideHoldings head={total}>
          {rest}
        </LiveBook>
      ) : (
        // Nothing set up yet: the total, then the one thing to do, which the card does all at once;
        // then whatever somebody else already added to this wallet.
        <div className="sp-home">
          {total}
          {!view.ok ? <p className="sp-home-why">{view.why}</p> : null}
          <section className="sp-start-panel" aria-labelledby="start-here">
            <h2 id="start-here" className="sp-label">
              Start saving
            </h2>
            <StartCard {...start} moves={startMoves} compact />
          </section>
          {live !== null && showLive ? <LiveBook initial={live} mode="owner" site={siteUrl()} hideHoldings hideHead /> : null}
          {rest}
        </div>
      )}
      <div className="sp-home-foot">
        <MoreWays from={short(owner)} />
        <SignOut />
      </div>
    </main>
  );
}
