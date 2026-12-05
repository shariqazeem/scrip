import type { ReactNode } from "react";
import { MarkImage } from "@/components/brand/mark-image";
import { PALETTE } from "@/lib/brand/palette";
import { type SlabRecord, drawSlab } from "@/lib/brand/slab";
import { MARK, MARK_PROPORTIONS, points } from "@/lib/brand/slice";
import { WORDMARK } from "@/lib/brand/wordmark-path";
import { siteUrl } from "@/lib/site";

/**
 * EVERY SHARE CARD, ONE LANGUAGE (the flagship identity, 1 December 2026): a white or plum ground,
 * the payment's slab drawn by the slice rule with literal polygons, the dollars in the wide face,
 * a strip of facts, the lockup, and a foot that says whose wallet it is and where to open it.
 * next/og can't read tokens.css, so every colour is `lib/brand/palette.ts`, which a test holds to
 * the tokens. Satori needs `display: flex` on every box with more than one child; every box has it.
 */
export const OG_SIZE = { width: 1200, height: 630 } as const;
const ON_PLUM_SOFT = "#c9b9cc"; // --ink-inverse-muted

const row = { display: "flex" as const, flexDirection: "row" as const };
const col = { display: "flex" as const, flexDirection: "column" as const };

export type Ground = "white" | "plum";
const inks = (g: Ground) =>
  g === "plum"
    ? { ground: PALETTE.plum, ink: PALETTE.paper, soft: ON_PLUM_SOFT, slab: PALETTE.paper, onSlab: PALETTE.plum, line: PALETTE.paper }
    : { ground: PALETTE.paper, ink: PALETTE.plum, soft: PALETTE.inkMuted, slab: PALETTE.plum, onSlab: PALETTE.paper, line: PALETTE.plum };

/* ── Archivo, fetched as TTF from the Google Fonts CSS API, once per process ───────────────── */

type Face = { name: string; data: ArrayBuffer; weight: 600 | 800; style: "normal" };
const g = globalThis as typeof globalThis & { __scripOgFonts?: Promise<Face[]> };
// An old browser's name: the API answers it with a static TrueType file, which Satori can read.
const UA = "Mozilla/5.0 (Macintosh; U; Intel Mac OS X 10_6_8) AppleWebKit/533.21.1 (KHTML, like Gecko) Version/5.0.5 Safari/533.21.1";

async function face(axis: string): Promise<ArrayBuffer | null> {
  try {
    const css = await fetch(`https://fonts.googleapis.com/css2?family=Archivo:wdth,wght@${axis}`, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(4_000) });
    if (!css.ok) return null;
    const url = /url\((https:\/\/fonts\.gstatic\.com\/[^)]+\.ttf)\)/.exec(await css.text())?.[1];
    if (!url) return null;
    const ttf = await fetch(url, { signal: AbortSignal.timeout(6_000) });
    return ttf.ok ? await ttf.arrayBuffer() : null;
  } catch {
    return null;
  }
}

/** The wide face for figures and the reading face. Empty when Google can't be reached: the card then uses next/og's own font. */
export function ogFonts(): Promise<Face[]> {
  if (!g.__scripOgFonts) {
    const pending = Promise.all([face("125,800"), face("100,600")]).then(([wide, text]) => {
      const out: Face[] = [];
      if (wide) out.push({ name: "ArchivoWide", data: wide, weight: 800, style: "normal" });
      if (text) out.push({ name: "Archivo", data: text, weight: 600, style: "normal" });
      // A miss is asked again on the next card instead of being kept for the life of the process.
      if (out.length < 2) g.__scripOgFonts = undefined;
      return out;
    });
    g.__scripOgFonts = pending;
  }
  return g.__scripOgFonts;
}

const WIDE = { fontFamily: "ArchivoWide, Archivo, sans-serif", fontWeight: 800 as const };
const TEXT = { fontFamily: "Archivo, sans-serif", fontWeight: 600 as const };

/* ── a stock's logo, as a PNG next/og can draw ─────────────────────────────────────────────── */

const logos = new Map<string, string | null>();
/** The stock's square logo from this site's own route, re-encoded as PNG. Null when it can't be had: the card goes without. */
export async function ogLogo(mint: string | null | undefined): Promise<string | null> {
  if (!mint) return null;
  if (logos.has(mint)) return logos.get(mint) ?? null;
  try {
    const res = await fetch(`${siteUrl()}/api/stock-logo/${mint}`, { signal: AbortSignal.timeout(4_000) });
    if (!res.ok) return null;
    const sharp = (await import("sharp")).default;
    const png = await sharp(Buffer.from(await res.arrayBuffer())).png().toBuffer();
    const uri = `data:image/png;base64,${png.toString("base64")}`;
    logos.set(mint, uri);
    return uri;
  } catch {
    return null;
  }
}

/* ── the pieces ────────────────────────────────────────────────────────────────────────────── */

/** The lockup: the mark, then "scrip" as outlines, so it never waits for a font. */
export function OgLockup({ height = 44, color }: { height?: number; color: string }) {
  const H = MARK_PROPORTIONS.height;
  const sc = H / WORDMARK.top;
  const wx = MARK.box.x + MARK.box.width + H * 0.3;
  const x1 = wx + WORDMARK.width * sc;
  const y1 = H + WORDMARK.bottom * sc;
  const vw = x1 - MARK.box.x;
  const vh = y1 - MARK.box.y;
  const k = height / H;
  return (
    <svg width={Math.round(vw * k)} height={Math.round(vh * k)} viewBox={`${MARK.box.x} ${MARK.box.y} ${vw} ${vh}`}>
      <polygon points={points(MARK.slab)} fill={color} />
      <polygon points={points(MARK.slices[0])} fill={PALETTE.cut} />
      <path fill={color} transform={`translate(${wx} ${H}) scale(${sc})`} d={WORDMARK.d} />
    </svg>
  );
}

const fit = (text: string, max: number, room: number, advance = 0.72) => Math.round(Math.min(max, room / (Math.max(1, text.length) * advance)));

/**
 * The payment's slab, by the slice rule, with its label and dollars on it. It bleeds off the
 * card's left edge, as on the reference card.
 */
export function OgSlab({ record, label, amount, ground, width = 540, height = 300 }: { record: SlabRecord; label: string; amount: string; ground: Ground; width?: number; height?: number }) {
  const c = inks(ground);
  // A large match widens the drawing: it is redrawn narrower so it never runs under the figures.
  const first = drawSlab(record, { width, height });
  const d = first.width > 620 ? drawSlab(record, { width: Math.floor((width * 620) / first.width), height }) : first;
  const fs = fit(amount, height * 0.44, d.room - 30);
  return (
    <div style={{ display: "flex", position: "relative", width: d.width, height: d.height + d.top }}>
      <svg width={d.width} height={d.height + d.top} viewBox={`0 ${-d.top} ${d.width} ${d.height + d.top}`}>
        {d.parts.map((p, i) =>
          p.role === "slab" ? (
            <polygon key={i} points={points(p.points)} fill={c.slab} />
          ) : p.dashed ? (
            <polygon key={i} points={points(p.points)} fill="none" stroke={c.slab} strokeWidth={3} strokeDasharray="10 8" />
          ) : (
            <polygon key={i} points={points(p.points)} fill={p.role === "slice" ? PALETTE.cut : PALETTE.blush} />
          ),
        )}
      </svg>
      <div style={{ ...col, position: "absolute", left: 56, bottom: 30, color: c.onSlab }}>
        <div style={{ display: "flex", ...TEXT, fontWeight: 600, fontSize: 20, letterSpacing: 2.6, textTransform: "uppercase", opacity: 0.78 }}>{label}</div>
        <div style={{ display: "flex", ...WIDE, fontSize: fs, letterSpacing: -fs * 0.04, lineHeight: 1 }}>{amount}</div>
      </div>
    </div>
  );
}

/** All of it became stock: one leaning block in the cut's colour, the dollars on it in plum. */
export function OgWhole({ label, amount, width = 580, height = 300 }: { label: string; amount: string; width?: number; height?: number }) {
  const lean = height * MARK_PROPORTIONS.lean;
  const fs = fit(amount, height * 0.44, width - lean - 56 - 40);
  return (
    <div style={{ display: "flex", position: "relative", width, height }}>
      <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`}>
        <polygon points={`0,0 ${width},0 ${width - lean},${height} 0,${height}`} fill={PALETTE.cut} />
      </svg>
      <div style={{ ...col, position: "absolute", left: 56, bottom: 30, color: PALETTE.plum }}>
        <div style={{ display: "flex", ...TEXT, fontSize: 20, letterSpacing: 2.6, textTransform: "uppercase" }}>{label}</div>
        <div style={{ display: "flex", ...WIDE, fontSize: fs, letterSpacing: -fs * 0.04, lineHeight: 1 }}>{amount}</div>
      </div>
    </div>
  );
}

/** The mark at poster size, cut at a person's own rate when one is given. */
export function OgMark({ ground, rate, height = 250 }: { ground: Ground; rate?: number; height?: number }) {
  const c = inks(ground);
  return (
    <div style={{ display: "flex", paddingLeft: 56 }}>
      <MarkImage height={height} rate={rate} slab={c.slab} />
    </div>
  );
}

export type OgCell = { readonly k: string; readonly v: string; readonly note?: string; readonly cut?: boolean };

export type OgCard = {
  readonly ground?: Ground;
  /** The left half: an <OgSlab>, an <OgWhole> or an <OgMark>. */
  readonly art: ReactNode;
  /** A PNG data URI from `ogLogo`. */
  readonly logo?: string | null;
  /** A small uppercase line above the figure. */
  readonly label?: string;
  /** The figure, in the wide face: dollars where there are dollars. */
  readonly big: string;
  /** Beneath it: "of Nasdaq 100". */
  readonly line?: string;
  /** A sentence, where the card needs one. */
  readonly sub?: string;
  readonly cells?: readonly OgCell[];
  /** The wallet's tag, as a solid stamp: "Scrip team’s wallet". */
  readonly tag?: string | null;
  /** The foot, right of the lockup: a date and where to open it. */
  readonly foot?: string;
};

export function ShareCard({ ground = "white", art, logo, label, big, line, sub, cells = [], tag, foot }: OgCard) {
  const c = inks(ground);
  const room = 504;
  // A figure is short and set as large as it fits; a sentence is set as a title and wraps.
  const figure = big.length <= 12;
  const fs = figure ? fit(big, 150, room) : big.length <= 34 ? 60 : 46;
  const grow = (cell: OgCell) => (cell.note ? 1.6 : 1);
  const grown = cells.reduce((n, cell) => n + grow(cell), 0) || 1;
  const cellRoom = (cell: OgCell) => ((room - 6) * grow(cell)) / grown - 34;
  return (
    <div style={{ ...row, position: "relative", width: "100%", height: "100%", background: c.ground, color: c.ink, ...TEXT }}>
      <div style={{ ...col, width: 640, height: 500, justifyContent: "center" }}>{art}</div>
      <div style={{ ...col, width: room, height: 500, justifyContent: "center", paddingTop: 24 }}>
        {logo ? (
          // eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text
          <img src={logo} width={76} height={76} style={{ marginBottom: 18 }} />
        ) : null}
        {label ? <div style={{ display: "flex", fontSize: 20, letterSpacing: 2.6, textTransform: "uppercase", color: c.soft, marginBottom: 10 }}>{label}</div> : null}
        <div style={{ display: "flex", ...WIDE, fontSize: fs, letterSpacing: -fs * 0.04, lineHeight: figure ? 1 : 1.04 }}>{big}</div>
        {line ? <div style={{ display: "flex", ...WIDE, fontSize: line.length > 22 ? 32 : 42, letterSpacing: -1, lineHeight: 1.15, marginTop: 8 }}>{line}</div> : null}
        {sub ? <div style={{ display: "flex", fontSize: 24, lineHeight: 1.35, color: c.soft, marginTop: 14 }}>{sub}</div> : null}
        {cells.length > 0 ? (
          <div style={{ ...row, marginTop: 28, border: `3px solid ${c.line}` }}>
            {cells.map((cell, i) => (
              <div
                key={cell.k}
                style={{
                  ...col,
                  flexGrow: grow(cell),
                  flexBasis: 0,
                  padding: "12px 14px 12px",
                  borderLeft: i === 0 ? "none" : `3px solid ${c.line}`,
                  background: cell.cut ? PALETTE.cut : "transparent",
                  color: cell.cut ? PALETTE.plum : c.ink,
                }}
              >
                <div style={{ display: "flex", fontSize: 15, letterSpacing: 2, textTransform: "uppercase" }}>{cell.k}</div>
                <div style={{ display: "flex", ...WIDE, fontSize: fit(cell.v, 34, cellRoom(cell), 0.7), letterSpacing: -1, lineHeight: 1.1 }}>{cell.v}</div>
                {cell.note ? <div style={{ display: "flex", fontSize: 15, lineHeight: 1.2 }}>{cell.note}</div> : null}
              </div>
            ))}
          </div>
        ) : null}
      </div>
      <div style={{ ...row, position: "absolute", left: 56, right: 56, bottom: 40, alignItems: "flex-end", justifyContent: "space-between" }}>
        <OgLockup color={c.ink} />
        <div style={{ ...row, alignItems: "center", fontSize: 18, color: c.ink }}>
          {tag ? <div style={{ display: "flex", background: ground === "plum" ? PALETTE.paper : PALETTE.plum, color: ground === "plum" ? PALETTE.plum : PALETTE.paper, padding: "4px 9px", marginRight: 10 }}>{tag}</div> : null}
          {foot ? <div style={{ display: "flex" }}>{tag ? `· ${foot}` : foot}</div> : null}
        </div>
      </div>
    </div>
  );
}

/** The host a card says to open, without its scheme: "scrip.work". */
export const ogHost = (): string => siteUrl().replace(/^https?:\/\//, "");
