import type { ReactNode } from "react";
import { StockLogo } from "@/components/stock/stock-logo";
import "./market-table.css";

/**
 * THE PIECES OF THE PRICE TABLE, shared by the Market, Your stocks and /assets. No state, so a
 * server page and a client one draw the same rows.
 *
 * A price here is a DISPLAY price (Jupiter's). It is labelled so wherever a table stands, and a
 * mint with no price says "no price now": never a zero.
 */

/** "$666.52"; a price under a dollar keeps four places. */
export function priceText(usd: number): string {
  const dp = usd >= 1 ? 2 : 4;
  return `$${usd.toLocaleString("en-US", { minimumFractionDigits: dp, maximumFractionDigits: dp })}`;
}

/** Dollars a wallet holds: "$812.40"; under a cent, "under $0.01". */
export function heldText(usd: number): string {
  if (usd > 0 && usd < 0.01) return "under $0.01";
  return `$${usd.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** Today's move: ▲ in green, ▼ in red, always with its arrow. Nothing when it is not known. */
export function Move({ pct }: { pct: number | null }) {
  if (pct === null) return null;
  const up = pct >= 0;
  return (
    <span className={`m ${up ? "sp-up" : "sp-down"}`}>
      <span aria-hidden>{up ? "▲" : "▼"}</span>
      <span className="sp-mk-sr">{up ? "up" : "down"}</span> {Math.abs(pct).toFixed(2)}%
    </span>
  );
}

/** The table's head. The third column is "Yours" unless a page says otherwise. */
export function TableHead({ third = "Yours" }: { third?: string }) {
  return (
    <div className="sp-mk-head" aria-hidden>
      <span className="sp-label">Stock</span>
      <span className="sp-label">Price today</span>
      <span className="sp-label">{third}</span>
    </div>
  );
}

/** A row's first three cells: the tile, the name with its small line, the price with its move. */
export function StockCells({ mint, name, sub, priceUsd, change24hPct, eager }: { mint: string; name: string; sub: ReactNode; priceUsd: number | null; change24hPct: number | null; eager?: boolean }) {
  return (
    <>
      <StockLogo mint={mint} size={40} eager={eager} />
      <span className="sp-mk-id">
        <span className="sp-mk-name">{name}</span>
        <span className="sp-mk-sub">{sub}</span>
      </span>
      <span className="sp-mk-px">
        {priceUsd !== null ? (
          <>
            <span className="p">{priceText(priceUsd)}</span>
            <Move pct={change24hPct} />
          </>
        ) : (
          <span className="none">no price now</span>
        )}
      </span>
    </>
  );
}

/** The filled cell: the dollars held, units small. */
export function YoursHeld({ usd, units, symbol }: { usd: number | null; units: string; symbol: string }) {
  return (
    <span className="sp-mk-yours is-held">
      <span className="usd">{usd !== null ? heldText(usd) : "no price now"}</span>
      <span className="units">
        {units} {symbol}
      </span>
    </span>
  );
}

/** What each issuer's token is, in two words, for the small line under a name. */
export const KIND_WORD: Readonly<Record<string, string>> = {
  xstocks: "tracker certificate",
  ondo: "structured note",
  backpack: "tokenized security",
  oro: "allocated gold",
};
