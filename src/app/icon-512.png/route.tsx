import { ImageResponse } from "next/og";
import { MarkImage } from "@/components/brand/mark-image";
import { PALETTE } from "@/lib/brand/palette";

export const runtime = "nodejs";
export const dynamic = "force-static";

/** The manifest's maskable icon: the cut inside the safe zone, plum to the edge. */
export function GET() {
  return new ImageResponse(
    (
      <div style={{ display: "flex", width: "100%", height: "100%", background: PALETTE.plum, alignItems: "center", justifyContent: "center" }}>
        <MarkImage height={210} slab={PALETTE.paper} />
      </div>
    ),
    { width: 512, height: 512 },
  );
}
