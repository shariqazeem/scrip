import Link from "next/link";
import { LaunchPicture } from "@/components/curve/launch-picture";
import { StockLogo } from "@/components/stock/stock-logo";
import { progressOf } from "@/lib/curve/board";
import type { LaunchContent } from "@/lib/curve/content-store";
import type { ChainLaunch } from "@/lib/curve/launches";
import { curveQuote } from "@/lib/curve/preset";
import { dateUTC, short } from "@/lib/format";
import { nameOf } from "@/lib/save/names";

/**
 * ONE LAUNCH ON THE BOARD (since 3 December 2026): its picture, its symbol and name, the stock it is
 * priced in, its launcher's words when there are any, and how far along its curve it is, read from
 * the chain. The whole card opens the launch. Every launch gets the same card, so none is a line of
 * text at the bottom of the page; the order is decided by `logoFirst` (lib/curve/board.ts).
 */
export function LaunchCard({ launch: l, own, trades }: { launch: ChainLaunch; own: LaunchContent | null; trades: number | null }) {
  const symbol = l.symbol || short(l.baseMint);
  const name = l.name && l.name.toLowerCase() !== symbol.toLowerCase() ? l.name : null;
  const p = progressOf(l);
  const demo = l.kind === "demonstration";
  return (
    <li className={`sp-cv-card${own?.logo ? " has-own" : ""}`}>
      <div className="top">
        <LaunchPicture logo={own?.logo ?? null} symbol={symbol} size={64} />
        <div className="who">
          <Link href={`/curve/${l.pool}`} className="sym">
            {symbol}
          </Link>
          {name ? <span className="nm">{name}</span> : null}
          <span className="in">
            <StockLogo mint={curveQuote(l.stock).mint} size={18} />
            priced in {nameOf(l.stock)}
          </span>
        </div>
      </div>
      {own?.description ? <p className="d">{own.description}</p> : null}
      <div className="go">
        <div className={`bar${p.started ? " is-started" : ""}`} aria-hidden="true">
          <span style={{ width: `${p.perMille / 10}%` }} />
        </div>
        <p className="meta">
          <b>{p.label}</b>
          {trades !== null ? (
            <span>
              {trades} trade{trades === 1 ? "" : "s"}
            </span>
          ) : null}
        </p>
        <p className="when">
          <span>Launched {dateUTC(l.activationUnix)}</span>
          {demo ? <span className="sp-stamp">Demonstration</span> : null}
        </p>
      </div>
    </li>
  );
}

/**
 * The board's last card: the place a new launch takes, an empty picture slot drawn dashed, and the
 * one rule of the order said where a launcher reads it.
 */
export function LaunchYoursCard() {
  return (
    <li className="sp-cv-card is-yours">
      <div className="top">
        <span className="sp-cv-slot" aria-hidden="true" />
        <div className="who">
          <span className="t">Your launch here</span>
          <span className="in">Priced in a stock you pick</span>
        </div>
      </div>
      <p className="d">Your own picture, words and links, in one approval. Launches with a picture come first.</p>
      <div className="go">
        <Link href="/curve/launch" className="act">
          Launch a token <span aria-hidden="true">›</span>
        </Link>
      </div>
    </li>
  );
}
