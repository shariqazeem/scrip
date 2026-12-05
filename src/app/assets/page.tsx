import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { PageFrame } from "@/components/app/page-frame";
import { displayPrices } from "@/components/market/prices";
import { StockCells, TableHead } from "@/components/market/stock-table";
import { ASSETS, type Asset, DEFAULT_ASSET_SYMBOL } from "@/lib/assets/registry";
import { stampUTC, usd } from "@/lib/format";
import { nameOf } from "@/lib/save/names";
import { explorerUrl } from "@/lib/solana/cluster";

export const metadata: Metadata = {
  title: "Assets",
  description: "What every payment can save into, with the issuer, the wrapper, and what the issuer can do named on every row. Read from the mint accounts themselves.",
};
export const dynamic = "force-dynamic";

const UNIT: Record<Asset["unit"], string> = { share: "share-equivalents", "troy-ounce": "troy ounces", dollar: "dollars" };
const KIND: Record<Asset["kind"], string> = { index: "tracker certificate", equity: "tracker certificate", metal: "allocated gold", cash: "the pay-in dollar" };

/**
 * THE REGISTRY, ON A PAGE, in the Market's own table — where the product's honesty is either real
 * or theatre.
 *
 * Every row names what the token is and, in one line, what its issuer can do; the rest (the
 * issuer, the wrapper, the mint, the feed, the depth) is one tap under it. The facts were read off
 * the mint account itself (2026-09-12 and 2026-09-15), which is why the disclosure is per row and
 * never a banner: Oro GOLD has no freeze authority and no permanent delegate; every xStock has
 * both. The price beside a name is Jupiter's, for display, and said so.
 */
export default async function AssetsPage() {
  const rule = ASSETS.filter((a) => a.ruleEligible);
  const payIn = ASSETS.filter((a) => !a.ruleEligible);
  const prices = await displayPrices(rule.map((a) => a.mint));
  const row = (a: Asset) => <Row key={a.mint} a={a} priceUsd={prices.byMint[a.mint]?.usd ?? null} change24hPct={prices.byMint[a.mint]?.change24hPct ?? null} />;
  return (
    <PageFrame eyebrow="Assets" title="What every payment can buy, and whose token it is." sub="Read from the mint accounts. Each row says what its issuer can do.">
      <div className="sp-mk">
        <section className="sp-mk-table" aria-label="Stocks every payment can save into">
          <TableHead third="Save" />
          <ul className="sp-mk-rows">{rule.map(row)}</ul>
        </section>

        <section className="sp-mk-section" aria-labelledby="as-payin">
          <p id="as-payin" className="sp-label">
            The pay-in dollar · what Scrip watches for
          </p>
          <div className="sp-mk-table">
            <ul className="sp-mk-rows">{payIn.map(row)}</ul>
          </div>
        </section>

        <p className="sp-mk-note">
          {prices.at !== null ? `Display prices from Jupiter, read ${stampUTC(prices.at)}. ` : "Jupiter could not be reached just now, so no price is shown rather than an old one. "}
          An automatic save settles only against a price verified on Solana, so where none is fresh, saves wait. One stock per savings record; the default is the{" "}
          {nameOf(DEFAULT_ASSET_SYMBOL)}. Stocks go down as well as up.
        </p>

        <div className="sp-mk-more is-page">
          <details>
            <summary>How it works: what an xStock is</summary>
            <p>
              <strong>Every xStock is a tracker certificate, not a share.</strong> Issued by Backed, 1:1 collateralised, no voting rights, not offered to US persons. Dividends
              are reinvested through a mint-level multiplier, never paid, so Scrip never shows an expected income. Read across fourteen mints on 2026-09-15: every one carries
              a permanent delegate, a pause authority, and the multiplier; activations were observed at 23:55, 00:30 and 04:00 UTC, so nothing here assumes an hour.
            </p>
          </details>
          <details>
            <summary>How a quantity is counted</summary>
            <p>
              A token account holds <strong>raw units</strong>. A tracker that rebases carries a mint-level multiplier, and the quantity a screen shows is raw units through
              that multiplier: share-equivalents. Receipts and keep-rate are computed from raw units, so a reinvested dividend never reads as a gain and a four-for-one split
              never reads as a 300% return. The multiplier in force is the one whose timestamp has passed, which on the SPYx mint is not the field named{" "}
              <span className="addr">multiplier</span>.
            </p>
          </details>
        </div>
      </div>
    </PageFrame>
  );
}

function Row({ a, priceUsd, change24hPct }: { a: Asset; priceUsd: number | null; change24hPct: number | null }) {
  const name = nameOf(a.symbol);
  const isDefault = a.symbol === DEFAULT_ASSET_SYMBOL;
  const can = [a.powers.permanentDelegate && "move or burn it (permanent delegate)", a.powers.freezeAuthority && "freeze an account", a.powers.pausable && "pause every transfer"].filter(Boolean);
  const cells = <StockCells mint={a.mint} name={name} sub={`${a.symbol} · ${KIND[a.kind]}`} priceUsd={priceUsd} change24hPct={change24hPct} />;
  let main: ReactNode;
  if (!a.ruleEligible) {
    main = (
      <div className="sp-mk-row">
        <StockCells mint={a.mint} name={name} sub={`${a.symbol} · ${KIND[a.kind]}`} priceUsd={null} change24hPct={null} />
        <span className="sp-mk-yours is-quiet">Paid in</span>
      </div>
    );
  } else {
    main = (
      <Link href={`/app/save?stock=${a.symbol}`} className="sp-mk-row" aria-label={`${name}. Save once`}>
        {cells}
        {isDefault ? <span className="sp-mk-yours is-cut">Default</span> : <span className="sp-mk-yours is-act">Save</span>}
      </Link>
    );
  }
  return (
    <li>
      {main}
      <div className="sp-mk-more">
        <p>{a.disclosure}</p>
        <details>
          <summary>Everything about {name}</summary>
          <dl className="sp-mk-facts">
            <dt>Issuer</dt>
            <dd>
              <a href={a.issuer.url} target="_blank" rel="noreferrer" className="sp-mk-link">
                {a.issuer.name}
              </a>
            </dd>
            <dt>What it is</dt>
            <dd>{a.issuer.wrapper}</dd>
            <dt>The issuer can</dt>
            <dd>{can.length > 0 ? can.join("; ") : "do none of these: no permanent delegate, no freeze, no pause"}</dd>
            <dt>Counted in</dt>
            <dd>
              {UNIT[a.unit]}, {a.decimals} decimals, {a.program}
              {a.powers.hasMultiplier ? ", rebases through a multiplier" : ""}
            </dd>
            {a.feedRaw ? (
              <>
                <dt>Verified price</dt>
                <dd>
                  {a.feedRaw.label}
                  {a.unpriced ? ". No fresh price on Solana, so it is not offered to every payment; saving once still works" : ""}
                </dd>
              </>
            ) : null}
            {a.depth ? (
              <>
                <dt>On Jupiter, {a.depth.readAt}</dt>
                <dd>
                  liquidity {usd(a.depth.liquidityUsd)}, 24-hour volume {usd(a.depth.volume24hUsd)}, {a.depth.holders.toLocaleString("en-US")} holders
                </dd>
              </>
            ) : null}
            {a.singleName ? (
              <>
                <dt>One company</dt>
                <dd>a choice, never a default; after-hours liquidity can be thin</dd>
              </>
            ) : null}
            <dt>Mint</dt>
            <dd>
              <a className="sp-mk-link addr" href={explorerUrl("address", a.mint, "mainnet-beta")} target="_blank" rel="noreferrer">
                {a.mint}
              </a>
            </dd>
          </dl>
        </details>
      </div>
    </li>
  );
}
