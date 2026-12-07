import { ImageResponse } from "next/og";
import { LaunchpadCard, curveStockLogos } from "@/components/curve/og";
import { ogFonts, ogHost } from "@/components/receipt/og";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const alt = "Launch a memecoin priced in stocks on Scrip Curve";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

/** The launch form's share card: what a scrip.work/curve/launch link shows. */
export default async function Image() {
  const [fonts, stocks] = await Promise.all([ogFonts(), curveStockLogos()]);
  return new ImageResponse(
    (
      <LaunchpadCard
        label="Launch on Scrip Curve"
        title="Launch a memecoin priced in stocks."
        stocks={stocks}
        sub="Your logo, your words. Keep 80% of every trading fee, or send it to anyone."
        foot={`${ogHost()}/curve/launch`}
      />
    ),
    { ...size, fonts },
  );
}
