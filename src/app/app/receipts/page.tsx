import type { Metadata } from "next";
import Link from "next/link";
import { SignInPanel } from "@/components/app/savings-home";
import { PageFrame } from "@/components/app/page-frame";
import { SignOut } from "@/components/auth/connect";
import { rowToArrival } from "@/components/stub/from-row";
import { StockLogo } from "@/components/stock/stock-logo";
import { resolveAssets } from "@/lib/assets/stand-in";
import type { LiveArrival } from "@/lib/book/live-types";
import { bps, dateUTC, short, stampUTC, unitsFromRaw, usdcAligned } from "@/lib/format";
import { measuredReading } from "@/lib/keep-rate";
import { receiptsFor } from "@/lib/ledger/indexer";
import { nameOf } from "@/lib/save/names";
import { currentOwner } from "@/lib/session/server";
import "@/components/app/records.css";

export const metadata: Metadata = { title: "Receipts" };
export const dynamic = "force-dynamic";

const KINDS = ["all", "sweep", "pay", "gift", "vest", "grant"] as const;
const LABEL: Record<(typeof KINDS)[number], string> = { all: "All", sweep: "Automatic", pay: "Paid", gift: "Gifted", vest: "Vested", grant: "Granted" };

/** Where the dollars came from, in the words Your savings uses. */
function from(a: LiveArrival): string {
  const why = a.reason ? `, for “${a.reason}”` : "";
  if (a.kind === "sweep") return a.atStart ? `${bps(a.rateBps)} of ${usdcAligned(BigInt(a.basisUsdc))}, when saving was turned on` : `${bps(a.rateBps)} of a ${usdcAligned(BigInt(a.basisUsdc))} payment, saved by itself`;
  if (a.kind === "pay") return `Paid in stock by ${short(a.payer)}${why}`;
  if (a.kind === "gift") return `A gift from ${short(a.payer)}${why}`;
  if (a.kind === "vest") return `Vested from a grant${why}`;
  return `Granted by ${short(a.payer)}, vesting to you`;
}

/** Still held at 7 or 30 days: the balance the program measured, against what the receipt delivered. */
function Held({ a, days }: { a: LiveArrival; days: 7 | 30 }) {
  const at = days === 7 ? a.measured7dAt : a.measured30dAt;
  const raw = days === 7 ? a.measured7dRaw : a.measured30dRaw;
  if (!at) return <span>{days} days: {a.settledUnix + days * 86_400 > Date.now() / 1000 ? `to be measured ${dateUTC(a.settledUnix + days * 86_400)}` : "not measured yet"}</span>;
  const m = measuredReading(BigInt(raw), BigInt(a.amountRaw));
  return (
    <span className={m.tone === "ok" ? "is-ok" : undefined}>
      Held after {days} days: {m.share ?? "all of it"}
    </span>
  );
}

/** EVERY RECEIPT, as a table: dollars first, units small, filterable by kind, exportable. Each row opens its receipt. */
export default async function ReceiptsPage({ searchParams }: { searchParams: Promise<{ kind?: string }> }) {
  const owner = await currentOwner();
  if (!owner) {
    return (
      <PageFrame eyebrow="Your wallet" title="Receipts">
        <SignInPanel lead="Sign in with the wallet you save from to see every receipt it has. It is a signature, not a transaction: nothing moves." />
      </PageFrame>
    );
  }
  const { kind } = await searchParams;
  const which = (KINDS as readonly string[]).includes(kind ?? "") ? (kind as (typeof KINDS)[number]) : "all";
  const rows = (await receiptsFor(owner, 500)).filter((r) => which === "all" || r.kind === which);
  const labels = await resolveAssets(rows.map((r) => r.asset));
  const arrivals = rows.map((r) => rowToArrival(r, (m) => labels.get(m) ?? null));
  return (
    <PageFrame eyebrow="Your wallet" title="Receipts" actions={<SignOut />}>
      <div className="sp-rec">
        <div className="sp-rec-tools">
          {KINDS.map((k) => (
            <Link key={k} href={k === "all" ? "/app/receipts" : `/app/receipts?kind=${k}`} className={`sp-choice${which === k ? " on" : ""}`} aria-current={which === k ? "page" : undefined}>
              {LABEL[k]}
            </Link>
          ))}
          <a href="/api/me/export" className="sp-action is-quiet" download>
            Export CSV
          </a>
        </div>
        <div>
          <div className="sp-rec-head">
            <span className="sp-label">Became stock</span>
            <span className="sp-label">{arrivals.length === 1 ? "1 receipt" : `${arrivals.length} receipts`}</span>
          </div>
          {arrivals.length === 0 ? (
            <p className="sp-rec-empty">{which === "all" ? "No receipt yet. Your first automatic save, or the first payment to you in stock, arrives here." : "Nothing of that kind yet."}</p>
          ) : (
            <ul className="sp-rec-rows">
              {arrivals.map((a) => (
                <li key={a.id}>
                  <Link href={`/receipt/${a.sig}`} className="sp-rec-row">
                    <StockLogo mint={a.asset} size={44} />
                    <span className="what">
                      <strong>
                        {usdcAligned(BigInt(a.paidUsdc))} of {nameOf(a.symbol)}
                      </strong>
                      <span className="sub">{from(a)}</span>
                    </span>
                    <span className="side">
                      <span className="u">
                        {a.decimals !== null && a.symbol ? `${unitsFromRaw(BigInt(a.amountRaw), a.decimals)} ${a.symbol}` : `${BigInt(a.amountRaw).toLocaleString("en-US")} raw`}
                      </span>
                      <span className="when">{stampUTC(a.settledUnix)}</span>
                    </span>
                    {a.kind === "grant" ? null : (
                      <span className="held">
                        <Held a={a} days={7} />
                        <Held a={a} days={30} />
                      </span>
                    )}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </PageFrame>
  );
}
