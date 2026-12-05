import { ImageResponse } from "next/og";
import { PublicKey } from "@solana/web3.js";
import { OgMark, ShareCard, ogFonts, ogHost } from "@/components/receipt/og";
import { readBookOf, resolveHandle } from "@/lib/book/read-book";
import { assetByMint } from "@/lib/assets/registry";
import { bps, short } from "@/lib/format";
import { validateSlug } from "@/lib/handle";
import { nameOf } from "@/lib/save/names";
import { connection } from "@/lib/solana/connection";

export const runtime = "nodejs";
export const alt = "Pay in stock on Scrip";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

/**
 * THE CARD A PAY LINK CARRIES, on plum. What the payer needs before they tap: who is being paid,
 * that it lands as stock in their own wallet, and what they save of every payment. Read from the
 * chain; where the address has no savings record, the card says it waits to be claimed.
 */
export default async function Image({ params }: { params: Promise<{ handle: string }> }) {
  const { handle } = await params;
  const fonts = await ogFonts();
  const slug = validateSlug(handle);
  const owner = slug.ok ? await resolveHandle(slug.value) : null;
  const who = slug.ok ? `@${slug.value}` : short(handle);
  const address = owner && owner.ok ? owner.value : null;
  const book = address ? await readBookOf(connection(), new PublicKey(address)).catch(() => null) : null;
  const rule = book && book.ok && book.value?.rule.enabled ? book.value.rule : null;
  const asset = book && book.ok && book.value ? assetByMint(book.value.asset) : undefined;

  return new ImageResponse(
    (
      <ShareCard
        ground="plum"
        // Their own mark: cut at the rate they save.
        art={<OgMark ground="plum" rate={rule ? Math.min(0.5, Math.max(0.01, rule.rateBps / 10_000)) : undefined} />}
        label="Pay in stock"
        big={`Pay ${who}`}
        sub={
          rule
            ? "It lands as stock in their own wallet, with your reason on a receipt anyone can open."
            : "It becomes stock they claim into their own wallet, with a receipt anyone can open."
        }
        cells={rule ? [{ k: "Saves", v: bps(rule.rateBps), cut: true }, ...(asset ? [{ k: "Into", v: nameOf(asset.symbol), note: "of every payment" }] : [])] : []}
        foot={`${ogHost()}/pay/${slug.ok ? slug.value : short(handle)}`}
      />
    ),
    { ...size, fonts },
  );
}
