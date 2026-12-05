import type { MetadataRoute } from "next";
import { PALETTE } from "@/lib/brand/palette";

/**
 * INSTALLABLE. Scrip on a phone's home screen opens straight to your savings, with the cut as its
 * icon. Nothing here is offline: every figure is read from chain.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Scrip",
    short_name: "Scrip",
    description: "Stocks you own, from money already moving: a slice of every payment, matched by whoever pays you and by launches on Scrip Curve.",
    start_url: "/app",
    display: "standalone",
    background_color: PALETTE.paper,
    theme_color: PALETTE.plum,
    icons: [
      { src: "/apple-icon", sizes: "180x180", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
  };
}
