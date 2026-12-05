import { ImageResponse } from "next/og";
import type { NextRequest } from "next/server";
import { ogFonts } from "@/components/receipt/og";
import { PALETTE } from "@/lib/brand/palette";
import { SYMBOL_TRACKING, symbolSize } from "@/lib/curve/icon-size";
import { curveQuote, isCurveStock } from "@/lib/curve/preset";
import { nameOf } from "@/lib/save/names";

/**
 * A SCRIP CURVE TOKEN'S IMAGE, drawn from its symbol and the stock it is priced in: the picture of
 * every launch whose launcher added none of their own (`/api/curve/logo/<fingerprint>` serves those),
 * and the stand-in when Scrip hides one.
 *
 * TWO PICTURES, BY VERSION. A launch made since the 1 December 2026 identity asks for `v=2` (its
 * metadata address carries it, `metadataUri` in lib/curve/build.ts): a plum ground, the symbol, and
 * the stock named on a cut-coloured band; square, hard-cornered, without Scrip's mark, because a
 * launch is its launcher's. A launch made before then asks for no version and keeps the picture its
 * holders' wallets already show: changing what people hold needs the founder's yes first. Those old
 * colours live here and nowhere else.
 */
export async function GET(req: NextRequest) {
  const p = req.nextUrl.searchParams;
  const symbol = (p.get("s") ?? "").replace(/[^A-Za-z0-9]/g, "").toUpperCase().slice(0, 10) || "?";
  const stock = p.get("k");
  const priced = isCurveStock(stock) ? nameOf(curveQuote(stock).symbol) : "a stock";
  return p.get("v") === "2" ? current(symbol, priced, await ogFonts()) : original(symbol, priced);
}

/** In Archivo, the identity's one family: the symbol wide at 800, sized from its own letters' widths so any ten still fit (lib/curve/icon-size.ts). */
function current(symbol: string, priced: string, fonts: Awaited<ReturnType<typeof ogFonts>>) {
  const wide = fonts.length > 0;
  const size = symbolSize(symbol, wide ? "wide" : "fallback");
  const WIDE = wide ? { fontFamily: "ArchivoWide, Archivo, sans-serif", fontWeight: 800 as const } : { fontWeight: 800 as const };
  const TEXT = wide ? { fontFamily: "Archivo, sans-serif", fontWeight: 600 as const } : { fontWeight: 700 as const };
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", background: PALETTE.plum, color: PALETTE.paper }}>
        <div style={{ display: "flex", flex: 1, alignItems: "center", justifyContent: "center", padding: "0 28px" }}>
          <div style={{ ...WIDE, fontSize: size, letterSpacing: SYMBOL_TRACKING * size }}>{symbol}</div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", padding: "22px 36px 26px", background: PALETTE.cut, color: PALETTE.plum }}>
          <div style={{ ...TEXT, display: "flex", fontSize: 22, letterSpacing: 3 }}>PRICED IN</div>
          <div style={{ ...WIDE, display: "flex", fontSize: 46, letterSpacing: -1.5 }}>{priced}</div>
        </div>
      </div>
    ),
    // A day; ten minutes when Archivo could not be fetched, so the next answer has it.
    { width: 512, height: 512, ...(wide ? { fonts } : {}), headers: { "cache-control": `public, max-age=${wide ? 86400 : 600}` } },
  );
}

/** The picture every launch before 1 December 2026 was given, unchanged. */
function original(symbol: string, priced: string) {
  const INK = "#14161c";
  const TEXT = "#f4f2ee";
  const MUTED = "#b3b6bf";
  const BLUE = "#9db0f7";
  const GREEN = "#5fcf85";
  const size = symbol.length <= 4 ? 150 : symbol.length <= 6 ? 112 : 84;
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", background: INK, color: TEXT }}>
        <div style={{ display: "flex", width: 360, height: 360, borderRadius: 999, border: `10px solid ${BLUE}`, alignItems: "center", justifyContent: "center" }}>
          <div style={{ fontSize: size, fontWeight: 700, letterSpacing: -4 }}>{symbol}</div>
        </div>
        <div style={{ display: "flex", marginTop: 34, fontSize: 30, color: MUTED }}>
          priced in&nbsp;<span style={{ color: GREEN }}>{priced}</span>
        </div>
        <div style={{ display: "flex", marginTop: 10, fontSize: 24, color: MUTED }}>Scrip Curve</div>
      </div>
    ),
    { width: 512, height: 512, headers: { "cache-control": "public, max-age=86400, immutable" } },
  );
}
