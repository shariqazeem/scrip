import type { Metadata } from "next";
import { isStranger, outsideTeam, paidByScrip } from "@/lib/team";
import Link from "next/link";
import { after } from "next/server";
import { inArray } from "drizzle-orm";
import { PageFrame } from "@/components/app/page-frame";
import { StubFromRow } from "@/components/stub/from-row";
import { EmptyStub } from "@/components/stub/stub";
import { resolveAssets } from "@/lib/assets/stand-in";
import { db } from "@/lib/db";
import { books } from "@/lib/db/schema";
import { bps, dateUTC, unitsFromRaw, usdc } from "@/lib/format";
import { type ReceiptRow, WINDOWS, firstMaturity, keepRate } from "@/lib/keep-rate";
import { plansSummary } from "@/lib/plan/read";
import { allReceiptRows, indexBooks, indexGrants, indexReceipts, ledgerTotals, recentReceipts, refreshMeasurements, unitsByAsset } from "@/lib/ledger/indexer";
import { indexSaves, saveTotals } from "@/lib/save/index-saves";
import "@/components/stub/stub.css";
import "./ledger.css";

export const metadata: Metadata = {
  title: "Ledger",
  description: "Everything Scrip has settled: automatic saves and payments, value converted, units delivered, wallets saving every payment, and keep-rate measured on chain at 7 and 30 days.",
};
export const dynamic = "force-dynamic";

/**
 * THE PUBLIC RECORD — the totals, then a wall of receipts, newest first, each drawn as its own slab.
 *
 * Every receipt is an account anyone can open. What is NOT here is a searchable balance
 * with somebody's name on it; a handle appears only where its owner published the book.
 */
export default async function LedgerPage() {
  const [totals, events, rows, units, saved, plans] = await Promise.all([ledgerTotals(), recentReceipts(48), allReceiptRows(), unitsByAsset(), saveTotals(), plansSummary()]);
  const planTotals = plans.ok ? plans.value : null;
  const labels = await resolveAssets([...events.map((e) => e.asset), ...units.map((u) => u.asset)]);
  const assetByMint = (mint: string) => labels.get(mint) ?? null;
  const owners = [...new Set(events.map((e) => e.recipient))];
  const rowsOf = owners.length > 0 ? await db.select({ owner: books.owner, slug: books.slug, published: books.published }).from(books).where(inArray(books.owner, owners)) : [];
  // A handle is named on the wall only where its owner published the book.
  const handleOf = new Map(rowsOf.filter((b) => b.published === 1).map((b) => [b.owner, b.slug] as const));

  // Refresh the cache AFTER the response, so a slow RPC never makes this page slow.
  after(async () => {
    await indexReceipts();
    await indexSaves();
    await indexBooks();
    await indexGrants();
    await refreshMeasurements();
  });

  const now = Math.floor(Date.now() / 1000);
  const asRows = rows.map(toRow);
  const outside = outsideTeam(rows);
  // Whose dollars each receipt moved: Scrip's (its own wallets, and anyone it paid to test) or
  // everyone else's. The two add up to "Became stock", and a wallet Scrip paid never reads as a user.
  const byScrip = rows.filter(paidByScrip);
  const byOthers = rows.filter((r) => !paidByScrip(r));
  const sumUsdc = (rs: typeof rows) => rs.reduce((n, r) => n + BigInt(r.paidUsdc), 0n);
  const othersToTeam = byOthers.length - outside.receipts;
  // Kept apart for people outside the team: the team's own wallets include test wallets whose
  // stock was moved on purpose, and a judge should not read those as "people sell". A gift Scrip
  // paid is left out too: holding it says nothing about a person's own saving.
  const strangerRows = rows.filter((r) => isStranger(r.recipient) && !paidByScrip(r)).map(toRow);
  const matchedByScrip =
    !planTotals || planTotals.matchedUsdc === 0n
      ? ""
      : planTotals.byScrip.matchedUsdc === planTotals.matchedUsdc
        ? ". All of it paid by Scrip, from Plans it sponsors"
        : planTotals.byScrip.matchedUsdc > 0n
          ? `. ${usdc(planTotals.byScrip.matchedUsdc)} of it paid by Scrip, from Plans it sponsors`
          : "";
  const rates = WINDOWS.map((w) => ({ w, rate: keepRate(asRows, w, now), first: firstMaturity(asRows, w, now), outside: keepRate(strangerRows, w, now) }));
  const registered = units.filter((u) => assetByMint(u.asset));
  const unregistered = units.filter((u) => !assetByMint(u.asset));

  return (
    <PageFrame eyebrow="Public record" title="Everything saved and paid, and how much of it is still held." sub="Read from receipts on Solana and nothing else. Each one is an account anyone can open.">
      <div className="sp-lg">
        <section className="sp-lg-section">
          <p className="sp-label sp-lg-label">
            <span>The totals</span>
            <Link href="/docs/keep-rate">How “still held” is measured</Link>
          </p>
          <div className="sp-lg-facts">
            <Fact lead k="Became stock" v={usdc(totals.paidUsdc)} note="automatic saves and payments, at the dollars that went in; saves made once are counted beside" />
            <Fact k="Receipts" v={totals.receipts.toLocaleString("en-US")} note={`${totals.sweeps.toLocaleString("en-US")} automatic saves, ${(totals.receipts - totals.sweeps).toLocaleString("en-US")} payments`} />
            <Fact
              k="Paid by others"
              v={usdc(sumUsdc(byOthers))}
              note={
                byOthers.length === 0
                  ? "None yet: every receipt so far was paid with Scrip's money"
                  : `${plural(outside.receipts, "receipt")} to ${plural(outside.wallets, "wallet")} outside the team, from their own money or someone else's${othersToTeam > 0 ? `, and ${plural(othersToTeam, "receipt")} to the team's wallets` : ""}`
              }
            />
            <Fact
              k="Paid by Scrip"
              v={usdc(sumUsdc(byScrip))}
              note={`${plural(byScrip.length, "receipt")} paid with Scrip's money: its own wallets saving and paying, and anyone it paid to test. Counted apart, so a wallet Scrip paid never reads as a user${outside.scripReceipts > 0 ? `; ${plural(outside.scripReceipts, "receipt")} of them went to ${plural(outside.scripWallets, "wallet")} outside the team` : ""}. The team's wallets are named on /security and tagged on their receipts${outside.testers > 0 ? `, ${plural(outside.testers, "paid tester")} tagged "paid tester"` : ""}`}
            />
            <Fact
              k="Saved once"
              v={saved.saves.toLocaleString("en-US")}
              note={`${usdc(saved.paidUsdc)} by ${saved.savers} wallet${saved.savers === 1 ? "" : "s"}, ${saved.outsideSaves} of the saves outside the team. Listed by the chain under the save mark`}
            />
            {planTotals && planTotals.plans > 0 ? (
              <Fact
                added
                k="Added by Plans"
                v={usdc(planTotals.matchedUsdc)}
                note={`${planTotals.matches} time${planTotals.matches === 1 ? "" : "s"}, from ${planTotals.plans} Plan${planTotals.plans === 1 ? "" : "s"} with ${planTotals.members} member${planTotals.members === 1 ? "" : "s"}, read from the chain; each one is on its save's receipt${matchedByScrip}`}
              />
            ) : null}
            <Fact
              k="Units delivered"
              v={registered.length > 0 ? registered.map((u) => `${unitsFromRaw(u.amountRaw, assetByMint(u.asset)!.decimals)} ${assetByMint(u.asset)!.symbol}`).join(" · ") : units.length === 0 ? "0" : null}
              held={registered.length === 0 && unregistered.length > 0 ? `${unregistered.reduce((n, u) => n + Number(u.count), 0)} receipts in stocks not on Scrip's list.` : null}
              note={unregistered.length > 0 && registered.length > 0 ? "plus receipts in stocks not on Scrip's list, not counted" : "as the wallets' own accounts hold them"}
            />
            <Fact k="Wallets saving every payment" v={totals.rulesOn.toLocaleString("en-US")} note={`${totals.books.toLocaleString("en-US")} savings records opened`} />
            {rates.map(({ w, rate, first, outside: out }) => (
              <Fact
                key={w}
                k={`Still held after ${w} days`}
                v={rate.ok ? bps(rate.value.bps) : null}
                held={rate.ok ? null : first ? `The first receipt is ${w} days old on ${dateUTC(first)}.` : rate.why}
                note={
                  rate.ok
                    ? `over ${rate.value.receipts} receipt${rate.value.receipts === 1 ? "" : "s"} and ${rate.value.recipients} wallet${rate.value.recipients === 1 ? "" : "s"}. ${
                        out.ok
                          ? `Outside the team: ${bps(out.value.bps)} over ${out.value.receipts} receipt${out.value.receipts === 1 ? "" : "s"}`
                          : "All of them the team's own or paid by Scrip, including test wallets whose stock was moved during testing; outside the team, none measured yet"
                      }`
                    : undefined
                }
              />
            ))}
          </div>
        </section>

        <section className="sp-lg-section">
          <p className="sp-label sp-lg-label">
            <span>Receipts, newest first</span>
            {events.length > 0 ? <span>{events.length} most recent</span> : null}
          </p>
          {events.length === 0 ? (
            <EmptyStub note="This wall is read from receipts on Solana. The first automatic save or payment to settle appears here with a link anyone can open." />
          ) : (
            <div className="stub-wall">
              {events.map((e) => (
                <StubFromRow key={e.id} row={e} handle={handleOf.get(e.recipient) ?? null} compact showHeld resolve={assetByMint} />
              ))}
            </div>
          )}
        </section>
      </div>
    </PageFrame>
  );
}

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

function Fact({ k, v, note, held, lead = false, added = false }: { k: string; v: string | null; note?: string; held?: string | null; lead?: boolean; added?: boolean }) {
  return (
    <div className={`sp-lg-fact${lead ? " is-lead" : ""}${added ? " is-added" : ""}`}>
      <p className="k sp-label">{k}</p>
      {v !== null ? <p className="v">{v}</p> : <p className="held">{held}</p>}
      {note ? <p className="note">{note}</p> : null}
    </div>
  );
}

function toRow(r: Awaited<ReturnType<typeof allReceiptRows>>[number]): ReceiptRow {
  return {
    recipient: r.recipient,
    asset: r.asset,
    settledUnix: r.settledUnix,
    paidUsdc: BigInt(r.paidUsdc),
    amountRaw: BigInt(r.amountRaw),
    measured7dRaw: r.measured7dAt === 0 ? null : BigInt(r.measured7dRaw),
    measured30dRaw: r.measured30dAt === 0 ? null : BigInt(r.measured30dRaw),
  };
}
