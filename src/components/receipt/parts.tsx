import Link from "next/link";
import type { ReactNode } from "react";
import { Wordmark } from "@/components/brand/wordmark";
import { StockLogo } from "@/components/stock/stock-logo";
import { tagWords } from "@/components/stub/stub";
import { unitsFromRaw } from "@/lib/format";

/**
 * THE PARTS OF A RECEIPT PAGE, shared by the program's receipt and a save made once: the header
 * with the lockup and the wallet's tag, the dollars-first headline, the three-fact strip and the
 * ruled rows. Words and figures only; every value is handed in by the page that read it.
 */

/** Units as a person can check them: four places, or eight when the amount is under a hundredth. */
export function fineUnits(raw: bigint, decimals: number): string {
  if (!decimals) return raw.toString();
  const small = Number(raw) / 10 ** decimals < 0.01;
  return unitsFromRaw(raw, decimals, small ? Math.min(8, decimals) : 4);
}

export function ReceiptHeader({ tag }: { tag?: string | null }) {
  const stamp = tagWords(tag);
  return (
    <div className="sp-receipt-top">
      <Link href="/" className="sp-receipt-brand" aria-label="Scrip">
        <Wordmark size={24} />
      </Link>
      <span className="sp-receipt-top-right">
        {stamp ? <span className="sp-stamp is-solid">{stamp}</span> : null}
        {/* For the saver who just approved: their savings, one tap away. A stranger is asked to sign in. */}
        <Link href="/app" className="sp-receipt-mine">
          Your savings
        </Link>
      </span>
    </div>
  );
}

/** "$0.60 of Nasdaq 100", the stock's square logo beside it, the units and the time small beneath. */
export function Headline({ mint, dollars, name, line, small }: { mint?: string | null; dollars: string; name: string; /** Replaces "of <name>" where there are no dollars to lead with. */ line?: string; small: ReactNode }) {
  return (
    <header className="sp-rc-head">
      <div className="sp-rc-figure">
        {mint ? <StockLogo mint={mint} size={72} eager /> : null}
        <h1>
          <span className="d">{dollars}</span>
          <span className="of">{line ?? `of ${name}`}</span>
        </h1>
      </div>
      <p className="sp-rc-small">{small}</p>
    </header>
  );
}

export type StripCell = { readonly k: string; readonly v: ReactNode; readonly note?: ReactNode; readonly cut?: boolean };

/** PAID IN · SLICE · LATER: three facts, the slice on the cut's own colour. */
export function Strip({ cells }: { cells: readonly StripCell[] }) {
  return (
    <div className="sp-rc-strip" style={{ gridTemplateColumns: cells.map((c) => (c.note ? "1.5fr" : "1fr")).join(" ") }}>
      {cells.map((c) => (
        <div key={c.k} className={c.cut ? "is-cut" : undefined}>
          <span className="sp-label">{c.k}</span>
          <span className="v">{c.v}</span>
          {c.note ? <span className="n">{c.note}</span> : null}
        </div>
      ))}
    </div>
  );
}

export type FactRow = { readonly k: string; readonly v: ReactNode; readonly tone?: "ok" | "muted"; readonly code?: boolean };

export function Rows({ rows, className = "" }: { rows: readonly FactRow[]; className?: string }) {
  return (
    <dl className={`sp-rc-rows ${className}`.trim()}>
      {rows.map((r, i) => (
        <div key={`${r.k}-${i}`}>
          <dt>{r.k}</dt>
          <dd className={`${r.tone ? `is-${r.tone}` : ""}${r.code ? " is-code" : ""}`.trim() || undefined}>{r.v}</dd>
        </div>
      ))}
    </dl>
  );
}

/** The header of every public page (pay.css): the lockup, the cluster when it is not mainnet, your savings. */
export function PublicTop({ cluster }: { cluster: string }) {
  return (
    <div className="sp-pay-top">
      <Link href="/" className="sp-pay-brand" aria-label="Scrip">
        <Wordmark size={24} />
      </Link>
      <span className="sp-pay-top-right">
        {cluster === "mainnet-beta" ? null : <span className="sp-stamp">{cluster}</span>}
        <Link href="/app">Your savings</Link>
      </span>
    </div>
  );
}

/** A named fact on a public page: a label, a figure in the wide face, a note. */
export function PubFact({ k, v, note }: { k: string; v: ReactNode; note?: ReactNode }) {
  return (
    <div className="sp-pub-fact">
      <p className="k sp-label">{k}</p>
      <p className="v">{v}</p>
      {note ? <p className="note">{note}</p> : null}
    </div>
  );
}
