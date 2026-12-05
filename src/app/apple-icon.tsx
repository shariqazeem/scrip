import { ImageResponse } from "next/og";
import { MarkImage } from "@/components/brand/mark-image";
import { PALETTE } from "@/lib/brand/palette";

export const runtime = "nodejs";
export const size = { width: 180, height: 180 };
export const contentType = "image/png";

/** The home-screen icon: the cut on plum, no transparency (iOS paints black behind it). */
export default function AppleIcon() {
  return new ImageResponse(
    (
      <div style={{ display: "flex", width: "100%", height: "100%", background: PALETTE.plum, alignItems: "center", justifyContent: "center" }}>
        <MarkImage height={92} slab={PALETTE.paper} />
      </div>
    ),
    size,
  );
}
