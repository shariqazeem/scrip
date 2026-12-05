import { ImageResponse } from "next/og";
import { PublicKey } from "@solana/web3.js";
import { OgMark, OgWhole, ShareCard, ogFonts, ogHost, ogLogo } from "@/components/receipt/og";
import { readGrantAt } from "@/lib/book/read-grant";
import { dateUTC, short, unitsFromRaw, usdc } from "@/lib/format";
import { nameOf } from "@/lib/save/names";

export const runtime = "nodejs";
export const alt = "A grant of stock that vests, on Scrip";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

/** A GRANT'S CARD: what was bought, into what, how much of it has vested. Read from the grant's own account. */
export default async function Image({ params }: { params: Promise<{ pda: string }> }) {
  const { pda } = await params;
  const fonts = await ogFonts();
  let g = null;
  try {
    const r = await readGrantAt(new PublicKey(pda));
    g = r.ok ? r.value : null;
  } catch {
    g = null;
  }
  if (!g) return new ImageResponse(<ShareCard ground="plum" art={<OgMark ground="plum" />} big="No grant at this address." />, { ...size, fonts });
  const pct = g.totalRaw > 0n ? Number((g.releasedRaw * 10_000n) / g.totalRaw) / 100 : 0;
  const days = Math.round(g.durationSecs / 86_400);
  const bought = usdc(g.declaredUsdc);
  return new ImageResponse(
    (
      <ShareCard
        ground="plum"
        art={<OgWhole label="Granted in stock" amount={bought.replace(/\.00$/, "")} />}
        logo={await ogLogo(g.asset_ ? g.asset_.mint : null)}
        big={bought}
        line={`of ${g.asset_ ? nameOf(g.asset_.symbol) : "stock"}, vesting ${g.durationSecs > 0 ? `over ${days} days` : "at the cliff"}`}
        cells={[
          { k: "Vested", v: `${pct.toFixed(1)}%`, cut: true },
          { k: g.asset_ ? g.asset_.symbol : "Units", v: g.asset_ ? unitsFromRaw(g.totalRaw, g.asset_.decimals) : g.totalRaw.toString() },
          { k: "Vests", v: String(g.vests), note: g.state },
        ]}
        foot={`${dateUTC(g.createdUnix)} · ${ogHost()}/grant/${short(pda)}`}
      />
    ),
    { ...size, fonts },
  );
}
