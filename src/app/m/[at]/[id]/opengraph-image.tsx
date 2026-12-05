import { ImageResponse } from "next/og";
import { OgMark, OgSlab, OgWhole, ShareCard, ogFonts, ogHost, ogLogo } from "@/components/receipt/og";
import { bps, dateUTC, usdc } from "@/lib/format";
import { loadMoment } from "./load";

export const runtime = "nodejs";
export const alt = "A moment on Scrip";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

/** THE SHARE CARD: the milestone's line, beside the slab of the receipt that crossed it. No confetti. */
export default async function Image({ params }: { params: Promise<{ at: string; id: string }> }) {
  const { at, id } = await params;
  const fonts = await ogFonts();
  const found = await loadMoment(at, id);
  if (!found) return new ImageResponse(<ShareCard art={<OgMark ground="white" />} big="No moment at this address." />, { ...size, fonts });
  const a = found.arrival;
  const plain = (s: string) => s.replace(/\.00$/, "");
  const art = !a ? (
    <OgMark ground="white" />
  ) : a.kind === "sweep" && BigInt(a.basisUsdc) > 0n && a.rateBps > 0 ? (
    <OgSlab ground="white" record={{ id: a.sig, paidUsd: Number(a.basisUsdc) / 1e6, rate: a.rateBps / 10_000 }} label={a.atStart ? "At the start" : "Paid in"} amount={plain(usdc(BigInt(a.basisUsdc)))} />
  ) : (
    <OgWhole label={a.kind === "vest" ? "Vested" : "Paid"} amount={plain(usdc(BigInt(a.paidUsdc)))} />
  );
  return new ImageResponse(
    (
      <ShareCard
        art={art}
        logo={a ? await ogLogo(a.asset) : null}
        label={`@${found.slug}`}
        big={found.milestone.line}
        sub={found.milestone.sub}
        cells={a ? [...(a.kind === "sweep" ? [{ k: "Slice", v: bps(a.rateBps), cut: true }] : []), { k: "Became stock", v: usdc(BigInt(a.paidUsdc)) }] : []}
        foot={`${dateUTC(found.milestone.atUnix)} · ${ogHost()}/@${found.slug}`}
      />
    ),
    { ...size, fonts },
  );
}
