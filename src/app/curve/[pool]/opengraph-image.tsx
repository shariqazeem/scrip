import { ImageResponse } from "next/og";
import { LaunchCard, LaunchpadCard, curveStockLogos, ogLaunchPicture } from "@/components/curve/og";
import { ogFonts, ogHost, ogLogo } from "@/components/receipt/og";
import { initialOf } from "@/lib/curve/board";
import { launchContentFor } from "@/lib/curve/content-store";
import { launchAt } from "@/lib/curve/launches";
import { curveQuote } from "@/lib/curve/preset";
import { short } from "@/lib/format";
import { nameOf } from "@/lib/save/names";
import { connection } from "@/lib/solana/connection";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const alt = "A launch on Scrip Curve";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

/**
 * A LAUNCH'S SHARE CARD: its picture, $SYMBOL, the stock it is priced in, how to buy it, the link.
 * No progress figure: a platform keeps the card for days, and a figure frozen at the first share
 * would be wrong for everyone after. A pool that isn't a launch here gets the launchpad's card.
 */
export default async function Image({ params }: { params: Promise<{ pool: string }> }) {
  const { pool } = await params;
  const [fonts, found] = await Promise.all([ogFonts(), launchAt(connection(), pool)]);
  const l = found.ok ? found.value : null;
  if (!l) {
    const stocks = await curveStockLogos();
    return new ImageResponse(<LaunchpadCard label="Scrip Curve" title="Memecoins priced in stocks." stocks={stocks} sub="Launch one, or buy one with SOL." foot={`${ogHost()}/curve`} />, { ...size, fonts });
  }
  const [content, stockLogo] = await Promise.all([launchContentFor(l), ogLogo(curveQuote(l.stock).mint)]);
  const picture = await ogLaunchPicture(content?.logo ?? null);
  const symbol = l.symbol || short(l.baseMint);
  return new ImageResponse(
    (
      <LaunchCard
        picture={picture}
        initial={initialOf(symbol)}
        symbol={symbol}
        name={l.name}
        stockName={nameOf(l.stock)}
        stockLogo={stockLogo}
        cells={l.migrated ? [{ k: "Graduated", v: "To Meteora" }] : [{ k: "Buy with", v: "SOL or USDC" }, { k: "Graduates to", v: "Meteora" }]}
        foot={`${ogHost()}/curve/${pool.slice(0, 4)}…${pool.slice(-4)}`}
      />
    ),
    { ...size, fonts },
  );
}
