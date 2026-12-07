import { ImageResponse } from "next/og";
import { OgMark, ShareCard, ogFonts, ogHost } from "@/components/receipt/og";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const alt = "Scrip: your income invests itself";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

/** The front door's share card, and the one every page without its own inherits. */
export default async function Image() {
  const fonts = await ogFonts();
  return new ImageResponse(
    <ShareCard art={<OgMark ground="white" />} big="Your income invests itself." sub="A slice of every USDC payment you get becomes stock, in your own wallet." foot={ogHost()} />,
    { ...size, fonts },
  );
}
