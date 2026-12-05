import { ImageResponse } from "next/og";
import { eq } from "drizzle-orm";
import { OgMark, ShareCard, ogFonts, ogHost } from "@/components/receipt/og";
import { tagWords } from "@/components/stub/stub";
import { nameOf } from "@/lib/save/names";
import { walletTag } from "@/lib/team";
import { liveView } from "@/lib/book/live";
import { readHandle } from "@/lib/book/read-book";
import { db } from "@/lib/db";
import { books } from "@/lib/db/schema";
import { bps, unitsFromRaw, usdc } from "@/lib/format";
import { validateSlug } from "@/lib/handle";
import { orgView } from "@/lib/org/view";

export const runtime = "nodejs";
export const alt = "A Scrip page";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

/** The share card: a person's proof of saving, or an organisation's "pays in stock since". */
export default async function Image({ params }: { params: Promise<{ at: string }> }) {
  const { at } = await params;
  const raw = decodeURIComponent(at);
  const slug = raw.startsWith("@") ? validateSlug(raw.slice(1)) : null;
  const h = slug && slug.ok ? await readHandle(slug.value) : null;
  const owner = h && h.ok && h.value ? h.value.owner : null;
  const kind = h && h.ok && h.value ? h.value.kind : null;
  const handle = slug && slug.ok ? slug.value : raw;
  const fonts = await ogFonts();
  const opts = { ...size, fonts };
  const foot = `${ogHost()}/@${handle}`;
  if (!owner) return new ImageResponse(<ShareCard art={<OgMark ground="white" />} big={`Nobody has @${handle} yet.`} sub="A name is one account on Solana." />, opts);

  if (kind === "org") {
    const o = await orgView(owner);
    if (!o.ok) return new ImageResponse(<ShareCard ground="plum" art={<OgMark ground="plum" />} label={`@${handle}`} big="Pays in stock." foot={foot} />, opts);
    const v = o.value;
    return new ImageResponse(
      <ShareCard
        ground="plum"
        art={<OgMark ground="plum" />}
        label={`@${handle}, an organisation`}
        big="Pays in stock."
        sub="Every payment is a receipt anyone can open."
        cells={[
          { k: "People paid", v: String(v.peoplePaid) },
          { k: "Paid", v: usdc(BigInt(v.paidUsdc)), cut: true },
          { k: "Grants vesting", v: String(v.grantsActive) },
        ]}
        tag={tagWords(walletTag(owner))}
        foot={foot}
      />,
      opts,
    );
  }
  const [row] = await db.select({ published: books.published }).from(books).where(eq(books.owner, owner)).limit(1);
  if (!row || row.published !== 1) return new ImageResponse(<ShareCard art={<OgMark ground="white" />} label={`@${handle}`} big="These savings are private." sub="A person’s savings are public only when they say so." foot={foot} />, opts);
  const view = await liveView(owner, { refresh: false });
  if (!view.ok) return new ImageResponse(<ShareCard art={<OgMark ground="white" />} label={`@${handle}`} big="Saving with Scrip." foot={foot} />, opts);
  const v = view.value;
  const paid = v.arrivals.reduce((n, a) => n + BigInt(a.paidUsdc), 0n);
  const units = v.asset ? v.arrivals.filter((a) => a.asset === v.asset?.mint).reduce((n, a) => n + BigInt(a.amountRaw), 0n) : 0n;
  const held = v.asset ? (() => {
    const hh = v.holdings.find((x) => x.mint === v.asset?.mint);
    const bal = hh ? BigInt(hh.qtyRaw) : 0n;
    return units > 0n ? Number(((bal < units ? bal : units) * 10_000n) / units) : null;
  })() : null;
  const on = v.ruleOn && !!v.asset;
  return new ImageResponse(
    <ShareCard
      // The person's own mark: cut at their own rate.
      art={<OgMark ground="white" rate={on ? Math.min(0.5, Math.max(0.01, v.rateNowBps / 10_000)) : undefined} />}
      label={`@${handle}`}
      big={on ? `Saving ${bps(v.rateNowBps)}` : "Saving is off."}
      line={on && v.asset ? `of every payment, into ${nameOf(v.asset.symbol)}` : undefined}
      sub={v.arrivals.length === 0 ? "Nothing has been saved yet." : `${v.arrivals.length} receipt${v.arrivals.length === 1 ? "" : "s"}, each one anyone can open.`}
      cells={[
        { k: "Became stock", v: usdc(paid), cut: true },
        ...(v.asset ? [{ k: v.asset.symbol, v: unitsFromRaw(units, v.asset.decimals) }] : []),
        ...(held !== null ? [{ k: "Still held", v: bps(held) }] : []),
      ]}
      tag={tagWords(walletTag(owner))}
      foot={foot}
    />,
    opts,
  );
}
