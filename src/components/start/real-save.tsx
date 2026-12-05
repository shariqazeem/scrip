import Link from "next/link";
import { Slab } from "@/components/brand/slab";
import { StockLogo } from "@/components/stock/stock-logo";
import { bps, short, stampUTC, unitsFromRaw, usdc } from "@/lib/format";
import { describeSeconds } from "@/lib/receipt/figures";
import { stockByMint } from "@/lib/save/catalogue";
import type { FrontReceipt } from "@/lib/save/latest";
import { Strip } from "./strip";
import "./real-save.css";

/**
 * A REAL RECEIPT, ON THE FRONT DOOR — read from Solana mainnet (`frontReceipt`), never a sample.
 *
 * Left, what it became: the stock's logo and the dollars, "of Nasdaq 100", the units small. Right,
 * the payment as its own slab, cut at the rate it was saved at, with a sponsor's slice in blush
 * when a Plan added to it, and the three facts: Paid in · Slice · Later. Every figure is the
 * receipt's own and the whole band opens it. A receipt to the team's own wallet says so.
 *
 * A save made by hand has no payment and no rate, so it draws no slab: only what was saved.
 */
export function RealSave({ r }: { r: FrontReceipt }) {
  const symbol = stockByMint(r.mint)?.symbol ?? r.ticker;
  const auto = r.kind === "sweep" && r.basisUsdc !== null && r.basisUsdc > 0n && r.rateBps !== null && r.rateBps > 0;
  const paidIn = auto ? Number(r.basisUsdc) / 1e6 : 0;
  return (
    <section className="sp-real" aria-label="A real receipt on Solana mainnet">
      <div className="sp-real-in">
        <div className="sp-real-what">
          <p className="sp-real-head">
            <span className="sp-label">A real receipt</span>
            {r.tag ? <span className="sp-stamp is-solid">Scrip {r.tag}</span> : null}
          </p>
          <Link href={`/receipt/${r.sig}`} className="sp-real-fig">
            <StockLogo mint={r.mint} size={112} eager />
            <span className="txt">
              <span className="amt">{usdc(r.paidUsdc)}</span>
              <span className="of">of {r.name}</span>
            </span>
          </Link>
          <p className="sp-real-small">
            {unitsFromRaw(r.amountRaw, r.decimals)} {symbol} · {stampUTC(r.settledUnix)} ·{" "}
            <Link href={`/receipt/${r.sig}`}>scrip.work/receipt/{short(r.sig)}</Link>
          </p>
        </div>
        {auto ? (
          <div className="sp-real-how">
            <div className="sp-real-slab" aria-hidden>
              <Slab
                record={{
                  id: r.sig,
                  paidUsd: paidIn,
                  rate: (r.rateBps ?? 0) / 10_000,
                  added: r.match ? { usd: Number(r.match.usdc) / 1e6, by: r.match.by } : null,
                }}
                width={520}
                height={160}
              />
            </div>
            <Strip
              paid={usdc(r.basisUsdc ?? 0n)}
              slice={bps(r.rateBps ?? 0)}
              later={r.seconds !== null ? describeSeconds(r.seconds) : null}
              laterNote={r.atStart ? "after saving was turned on" : "after the payment landed"}
            />
            {r.match ? (
              <p className="sp-real-added">
                + {usdc(r.match.usdc)} Added by {r.match.by}
                <span className="u">
                  {unitsFromRaw(r.match.amountRaw, r.decimals)} {symbol}
                </span>
              </p>
            ) : null}
          </div>
        ) : null}
      </div>
    </section>
  );
}
