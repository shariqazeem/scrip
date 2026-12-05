import type { Metadata } from "next";
import Link from "next/link";
import { PageFrame } from "@/components/app/page-frame";
import { SignOut } from "@/components/auth/connect";
import { SignInPanel } from "@/components/app/savings-home";
import { displayPrices } from "@/components/market/prices";
import { KIND_WORD, StockCells, TableHead, YoursHeld, heldText } from "@/components/market/stock-table";
import { GrantBar } from "@/components/org/grant-bar";
import { liveView } from "@/lib/book/live";
import { unitsText } from "@/components/save/types";
import { dateUTC, short, stampUTC, unitsFromRaw, usdc } from "@/lib/format";
import { readStockHoldings, worthOf } from "@/lib/save/holdings";
import { savingsTotals } from "@/lib/save/totals";
import { currentOwner } from "@/lib/session/server";
import "@/components/org/org.css";

export const metadata: Metadata = { title: "Stocks" };
export const dynamic = "force-dynamic";

/**
 * YOUR STOCKS — every stock in this wallet that Scrip knows, whoever put it there, in the Market's
 * own table: the tile, the name, a display price with today's move, and the dollars that are yours
 * in the filled cell, units small. Then every grant vesting to this wallet, with its schedule.
 * Dollars are Jupiter's display price, and said so; units are the token's own, the figure every
 * receipt prints.
 */
export default async function HoldingsPage() {
  const owner = await currentOwner();
  if (!owner) {
    return (
      <PageFrame eyebrow="Stocks" title="Your stocks">
        <SignInPanel lead="Sign in with the Solana wallet you save from to see every stock in it. It is a signature, not a transaction: nothing moves." />
      </PageFrame>
    );
  }
  const [v, stocks, totals] = await Promise.all([liveView(owner, { refresh: false }), readStockHoldings(owner), savingsTotals(owner)]);
  const now = Math.floor(Date.now() / 1000);
  const vesting = v.ok ? v.value.vesting : [];
  const rows = stocks.ok ? stocks.value : [];
  const prices = await displayPrices(rows.map((h) => h.stock.mint));
  const worth = worthOf(rows);
  const everSaved = totals.savedUsdc > 0n || totals.addedUsdc > 0n;
  return (
    <PageFrame eyebrow={v.ok && v.value.handle ? `@${v.value.handle}` : undefined} title="Your stocks" actions={<SignOut />}>
      <div className="sp-mk">
        {!stocks.ok ? (
          <p className="sp-mk-empty">Your wallet could not be read just now, so nothing is shown rather than a wrong number. Your stock is safe in your wallet; try again in a moment.</p>
        ) : (
          <>
            <section className="sp-mk-total" aria-label="What your stocks are worth">
              <p className="sp-label">In this wallet now</p>
              {rows.length > 0 ? <p className="fig">{heldText(worth.usd)}</p> : <p className="fig is-quiet">No stocks</p>}
              <p className="sp-mk-note">
                {rows.length > 0
                  ? `At Jupiter's display price${worth.unpriced > 0 ? `, leaving out ${worth.unpriced} it cannot price` : ""}. Stocks go down as well as up.`
                  : everSaved
                    ? "What was saved here has moved out of this wallet. Every save still has its receipt."
                    : "Your first save puts one here, in an account only you control."}
              </p>
            </section>

            {everSaved ? (
              <dl className="sp-mk-strip">
                <div>
                  <dt className="sp-label">Saved with Scrip</dt>
                  <dd>{usdc(totals.savedUsdc)}</dd>
                </div>
                {totals.addedUsdc > 0n ? (
                  <div className="is-added">
                    <dt className="sp-label">Added for you</dt>
                    <dd>{usdc(totals.addedUsdc)}</dd>
                  </div>
                ) : null}
              </dl>
            ) : null}

            {rows.length > 0 ? (
              <section className="sp-mk-table" aria-label="Your stocks">
                <TableHead />
                <ul className="sp-mk-rows">
                  {rows.map((h) => (
                    <li key={h.stock.mint}>
                      <Link href={`/app/save?stock=${h.stock.symbol}`} className="sp-mk-row" aria-label={`${h.stock.name}. Save more`}>
                        <StockCells
                          mint={h.stock.mint}
                          name={h.stock.name}
                          sub={`${h.stock.symbol} · ${KIND_WORD[h.stock.issuer.key] ?? h.stock.issuer.short}`}
                          priceUsd={prices.byMint[h.stock.mint]?.usd ?? h.usdPrice}
                          change24hPct={prices.byMint[h.stock.mint]?.change24hPct ?? null}
                          eager
                        />
                        <YoursHeld usd={h.usdValue} units={unitsText(h.raw, h.stock.decimals)} symbol={h.stock.symbol} />
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}

            <p className="sp-mk-note">
              {rows.length > 0 ? `Prices from Jupiter${prices.at !== null ? `, read ${stampUTC(prices.at)}` : ""}, for display only. ` : ""}
              These are tracker certificates and notes from their issuers, not shares; they reinvest dividends rather than pay them.{" "}
              <Link href="/app/save" className="sp-mk-link">
                See the Market
              </Link>
            </p>
          </>
        )}
      </div>
      <div className="sp-org">
        <section className="sp-org-section">
          <p className="sp-section-label">
            <span>Vesting to you</span>
            <span>{vesting.length}</span>
          </p>
          {vesting.length === 0 ? (
            <p className="sp-register-empty">No grant is vesting to this wallet. When an organisation grants you stock on a schedule, it appears here with its cliff and its next vest.</p>
          ) : (
            <div className="sp-org-rows">
              {vesting.map((g) => (
                <div key={g.pda} className="sp-org-row" style={{ gridTemplateColumns: "minmax(0, 1fr)" }}>
                  <span className="what">
                    <Link href={`/grant/${g.pda}`}>
                      {g.decimals !== null ? unitsFromRaw(BigInt(g.totalRaw), g.decimals) : g.totalRaw} {g.symbol}
                    </Link>{" "}
                    from {g.payerHandle ? `@${g.payerHandle}` : short(g.payer)}
                    {g.reason ? <span className="why"> · “{g.reason}”</span> : null}
                    <span className="why"> · {g.state === "revoked" ? "revoked; what had accrued still vests" : `cliff ${dateUTC(g.startUnix + g.cliffSecs)}`}</span>
                  </span>
                  <GrantBar totalRaw={BigInt(g.totalRaw)} releasedRaw={BigInt(g.releasedRaw)} startUnix={g.startUnix} cliffSecs={g.cliffSecs} durationSecs={g.durationSecs} now={now} />
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </PageFrame>
  );
}
