import type { Metadata } from "next";
import { PageFrame } from "@/components/app/page-frame";
import { displayPrices } from "@/components/market/prices";
import { KIND_WORD } from "@/components/market/stock-table";
import { type LaunchRow, type MarketRow, SaveNow } from "@/components/save/save-now";
import { unitsText } from "@/components/save/types";
import { readCurve } from "@/lib/curve/read";
import { stampUTC } from "@/lib/format";
import { CATALOGUE_READ_AT, catalogue, defaultStock, disclosure, powersSentence, toPicker } from "@/lib/save/catalogue";
import { nameOf } from "@/lib/save/names";
import { readStockHoldings } from "@/lib/save/holdings";
import { currentOwner } from "@/lib/session/server";
import { cluster } from "@/lib/solana/cluster";
import "@/components/save/save.css";

export const metadata: Metadata = { title: "Market" };
export const dynamic = "force-dynamic";

/** A read that has not answered in time is "not known", never a zero. */
function within<T>(p: Promise<T>, ms: number): Promise<T | null> {
  return Promise.race([p.catch(() => null), new Promise<null>((r) => setTimeout(() => r(null), ms))]);
}

/**
 * THE MARKET — every stock a save can buy, as a price table with a column that is yours, then the
 * launches priced in a stock. Prices are Jupiter's, for display, and said so; what the signed-in
 * wallet holds is read from the wallet (`lib/save/holdings.ts`); the launches are read from the
 * chain (`lib/curve/read.ts`). Saving once is a tap on a row: it needs no sign-in, only the wallet.
 */
export default async function MarketPage({ searchParams }: { searchParams: Promise<{ stock?: string }> }) {
  const all = catalogue();
  const want = (await searchParams).stock?.trim().toLowerCase() ?? "";
  const owner = await currentOwner();
  const [prices, holdings, launches] = await Promise.all([
    displayPrices(all.map((s) => s.mint)),
    owner ? readStockHoldings(owner) : null,
    within(readCurve().launches, 2_500),
  ]);

  const heldBy = new Map((holdings?.ok ? holdings.value : []).map((h) => [h.stock.mint, h] as const));
  const rows: MarketRow[] = all.map((s) => {
    const p = prices.byMint[s.mint] ?? null;
    const h = heldBy.get(s.mint);
    return {
      ...toPicker(s),
      kind: KIND_WORD[s.issuer.key] ?? s.issuer.short,
      priceUsd: p?.usd ?? h?.usdPrice ?? null,
      change24hPct: p?.change24hPct ?? null,
      held: h ? { units: unitsText(h.raw, s.decimals), usd: h.usdValue } : null,
    };
  });
  // The wallet's own stocks lead, largest first; the rest keep the catalogue's order.
  const order = new Map([...heldBy.keys()].map((m, i) => [m, i] as const));
  rows.sort((a, b) => (order.get(a.mint) ?? 1e6) - (order.get(b.mint) ?? 1e6));

  const launchRows: LaunchRow[] | null = launches
    ? launches.list.map((l) => ({
        pool: l.pool,
        symbol: l.symbol || l.name || `${l.baseMint.slice(0, 4)}…${l.baseMint.slice(-4)}`,
        line: `${l.kind === "demonstration" ? "a demonstration, " : ""}priced in ${nameOf(l.stock)} · ${l.migrated ? "graduated" : "on its curve"}`,
      }))
    : null;

  const open = want ? all.find((s) => s.symbol.toLowerCase() === want || s.mint.toLowerCase() === want) : undefined;

  return (
    <PageFrame title="Market" compact actions={<a href="#prices">How prices work</a>}>
      <SaveNow
        rows={rows}
        defaultMint={defaultStock().mint}
        openMint={open?.mint ?? null}
        readAt={CATALOGUE_READ_AT}
        cluster={cluster()}
        pricesRead={prices.at !== null ? stampUTC(prices.at) : null}
        signedIn={owner !== null}
        holdingsWhy={holdings && !holdings.ok ? holdings.why : null}
        launches={launchRows}
        disclosures={Object.fromEntries(all.map((s) => [s.mint, disclosure(s)]))}
        issuerLines={Object.fromEntries(all.map((s) => [s.mint, `Issued by ${s.issuer.name}. ${powersSentence(s.powers)}`]))}
      />
    </PageFrame>
  );
}
