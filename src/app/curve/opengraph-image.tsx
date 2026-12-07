import { ImageResponse } from "next/og";
import { LaunchpadCard, curveStockLogos } from "@/components/curve/og";
import { ogFonts, ogHost } from "@/components/receipt/og";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const alt = "Scrip Curve: memecoins priced in stocks";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

/** The launchpad's share card: what a scrip.work/curve link shows on X and in every chat. */
export default async function Image() {
  const [fonts, stocks] = await Promise.all([ogFonts(), curveStockLogos()]);
  return new ImageResponse(
    (
      <LaunchpadCard
        label="Scrip Curve"
        title="Memecoins priced in stocks."
        stocks={stocks}
        sub="Launch one, or buy one with SOL. A launcher can keep 80% of every trading fee."
        foot={`${ogHost()}/curve`}
      />
    ),
    { ...size, fonts },
  );
}
