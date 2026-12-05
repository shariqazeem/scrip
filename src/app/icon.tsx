import { ImageResponse } from "next/og";
import { MarkImage } from "@/components/brand/mark-image";
import { PALETTE } from "@/lib/brand/palette";

export const runtime = "nodejs";
export const size = { width: 32, height: 32 };
export const contentType = "image/png";

/** THE FAVICON IS THE CUT: a white slab and its slice on plum, the mark's own inverse. */
export default function Icon() {
  return new ImageResponse(
    (
      <div style={{ display: "flex", width: "100%", height: "100%", background: PALETTE.plum, alignItems: "center", justifyContent: "center" }}>
        <MarkImage height={19} slab={PALETTE.paper} />
      </div>
    ),
    size,
  );
}
