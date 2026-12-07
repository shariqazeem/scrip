import { OgLockup, ogLogo } from "@/components/receipt/og";
import { PALETTE } from "@/lib/brand/palette";
import { CURVE_STOCKS, curveQuote } from "@/lib/curve/preset";
import { nameOf } from "@/lib/save/names";
import { siteUrl } from "@/lib/site";

/**
 * THE LAUNCHPAD'S SHARE CARDS (7 December 2026): what X, Telegram and every chat show under a
 * scrip.work/curve link. Until then those links had no picture at all, so a post that was only a
 * line and a link showed a grey box. Two cards in the share cards' one language
 * (`components/receipt/og.tsx`): the launchpad on plum, and a launch on white with its own
 * picture. Neither carries a live figure: a platform keeps a card for days, and a progress figure
 * frozen at the moment of the first share would be wrong for every reader after it.
 */
const row = { display: "flex" as const, flexDirection: "row" as const };
const col = { display: "flex" as const, flexDirection: "column" as const };
const WIDE = { fontFamily: "ArchivoWide, Archivo, sans-serif", fontWeight: 800 as const };
const fit = (text: string, max: number, room: number, advance = 0.74) => Math.round(Math.min(max, room / (Math.max(1, text.length) * advance)));

/** The four stocks a launch can be priced in, each with its logo as a PNG next/og can draw (null when it can't be had). */
export async function curveStockLogos(): Promise<Array<{ readonly name: string; readonly logo: string | null }>> {
  return Promise.all(CURVE_STOCKS.map(async (s) => ({ name: nameOf(s), logo: await ogLogo(curveQuote(s).mint) })));
}

/** A launch's own picture, re-encoded as PNG for next/og. Null when it has none or it can't be had: the card draws its letter. */
export async function ogLaunchPicture(path: string | null): Promise<string | null> {
  if (!path) return null;
  try {
    const res = await fetch(`${siteUrl()}${path}`, { signal: AbortSignal.timeout(4_000) });
    if (!res.ok) return null;
    const sharp = (await import("sharp")).default;
    const png = await sharp(Buffer.from(await res.arrayBuffer())).resize(400, 400, { fit: "cover" }).png().toBuffer();
    return `data:image/png;base64,${png.toString("base64")}`;
  } catch {
    return null;
  }
}

/** The launchpad: a title, the four stocks, one line, the lockup and the link. Plum ground. */
export function LaunchpadCard({ label, title, sub, stocks, foot }: { label: string; title: string; sub: string; stocks: ReadonlyArray<{ readonly name: string; readonly logo: string | null }>; foot: string }) {
  return (
    <div style={{ ...col, position: "relative", width: "100%", height: "100%", background: PALETTE.plum, color: PALETTE.paper, fontFamily: "Archivo, sans-serif", fontWeight: 600, padding: "58px 64px 0" }}>
      <div style={{ display: "flex", fontSize: 22, letterSpacing: 3, textTransform: "uppercase", color: PALETTE.cut }}>{label}</div>
      <div style={{ display: "flex", ...WIDE, fontSize: 80, letterSpacing: -3.2, lineHeight: 1.0, marginTop: 18, width: 1000 }}>{title}</div>
      <div style={{ ...row, marginTop: 34 }}>
        {stocks.map((s) => (
          <div key={s.name} style={{ ...row, alignItems: "center", marginRight: 30 }}>
            {s.logo ? (
              // eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text
              <img src={s.logo} width={52} height={52} style={{ marginRight: 12 }} />
            ) : null}
            <div style={{ display: "flex", fontSize: 26, color: PALETTE.paper }}>{s.name}</div>
          </div>
        ))}
      </div>
      <div style={{ display: "flex", fontSize: 28, lineHeight: 1.3, color: PALETTE.blush, marginTop: 30, width: 1000 }}>{sub}</div>
      <div style={{ ...row, position: "absolute", left: 64, right: 64, bottom: 44, alignItems: "flex-end", justifyContent: "space-between" }}>
        <OgLockup color={PALETTE.paper} />
        <div style={{ display: "flex", fontSize: 22, color: PALETTE.inkInverseMuted }}>{foot}</div>
      </div>
    </div>
  );
}

/** One launch: its picture (or its letter on a plum tile), $SYMBOL, what it is priced in, two facts, the link. White ground. */
export function LaunchCard({ picture, initial, symbol, name, stockName, stockLogo, cells, foot }: {
  picture: string | null;
  initial: string;
  symbol: string;
  name: string | null;
  stockName: string;
  stockLogo: string | null;
  cells: ReadonlyArray<{ readonly k: string; readonly v: string }>;
  foot: string;
}) {
  const room = 600;
  const ticker = `$${symbol}`;
  // The wide face's capitals run about one em each: sized on that, so a ten-letter symbol still fits.
  const fs = fit(ticker, 128, room, 1.0);
  return (
    <div style={{ ...row, position: "relative", width: "100%", height: "100%", background: PALETTE.paper, color: PALETTE.plum, fontFamily: "Archivo, sans-serif", fontWeight: 600 }}>
      <div style={{ ...col, width: 500, height: 520, justifyContent: "center", paddingLeft: 64 }}>
        {picture ? (
          // eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text
          <img src={picture} width={380} height={380} />
        ) : (
          <div style={{ ...col, width: 380, height: 380, background: PALETTE.plum, alignItems: "center", justifyContent: "space-between" }}>
            <div style={{ display: "flex", ...WIDE, fontSize: 210, color: PALETTE.paper, marginTop: 50, lineHeight: 1 }}>{initial}</div>
            <div style={{ display: "flex", width: 380, height: 46, background: PALETTE.cut }} />
          </div>
        )}
      </div>
      <div style={{ ...col, width: room + 40, height: 520, justifyContent: "center", paddingLeft: 24 }}>
        <div style={{ display: "flex", fontSize: 20, letterSpacing: 2.6, textTransform: "uppercase", color: PALETTE.inkMuted }}>{name ? `${name} · on Scrip Curve` : "On Scrip Curve"}</div>
        <div style={{ display: "flex", ...WIDE, fontSize: fs, letterSpacing: -fs * 0.04, lineHeight: 1, marginTop: 10 }}>{ticker}</div>
        <div style={{ ...row, alignItems: "center", marginTop: 18 }}>
          <div style={{ display: "flex", fontSize: 34, color: PALETTE.inkMuted, marginRight: 14 }}>priced in</div>
          {stockLogo ? (
            // eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text
            <img src={stockLogo} width={48} height={48} style={{ marginRight: 12 }} />
          ) : null}
          <div style={{ display: "flex", ...WIDE, fontSize: 40, letterSpacing: -1.2 }}>{stockName}</div>
        </div>
        <div style={{ ...row, marginTop: 34, border: `3px solid ${PALETTE.plum}` }}>
          {cells.map((cell, i) => (
            <div key={cell.k} style={{ ...col, flexGrow: 1, flexBasis: 0, padding: "12px 16px", borderLeft: i === 0 ? "none" : `3px solid ${PALETTE.plum}` }}>
              <div style={{ display: "flex", fontSize: 15, letterSpacing: 2, textTransform: "uppercase" }}>{cell.k}</div>
              <div style={{ display: "flex", ...WIDE, fontSize: fit(cell.v, 32, 250, 0.7), letterSpacing: -1, lineHeight: 1.1 }}>{cell.v}</div>
            </div>
          ))}
        </div>
      </div>
      <div style={{ ...row, position: "absolute", left: 64, right: 64, bottom: 40, alignItems: "flex-end", justifyContent: "space-between" }}>
        <OgLockup color={PALETTE.plum} />
        <div style={{ display: "flex", fontSize: 20, color: PALETTE.plum }}>{foot}</div>
      </div>
    </div>
  );
}
