import { ImageResponse } from "next/og";
import { OgMark, OgWhole, ShareCard, ogFonts, ogHost } from "@/components/receipt/og";
import { dateUTC, short, usdc } from "@/lib/format";
import { runView } from "@/lib/org/view";

export const runtime = "nodejs";
export const alt = "People paid in stock with Scrip";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

/** A RUN'S CARD, on plum: what was paid in stock, to how many people, by whom. Read from the receipts. */
export default async function Image({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const fonts = await ogFonts();
  const run = /^[0-9a-f]{32}$/.test(id) ? await runView(id) : null;
  if (!run) return new ImageResponse(<ShareCard ground="plum" art={<OgMark ground="plum" />} big="No run at this id." />, { ...size, fonts });
  const by = run.payerHandle ? `@${run.payerHandle}` : short(run.payer);
  const paid = usdc(BigInt(run.paidUsdc));
  return new ImageResponse(
    (
      <ShareCard
        ground="plum"
        art={<OgWhole label="Paid in stock" amount={paid.replace(/\.00$/, "")} />}
        label={run.label ? run.label.slice(0, 36) : `A run by ${by}`}
        big={`${run.settled} ${run.settled === 1 ? "person" : "people"}`}
        line="paid in stock"
        cells={[
          { k: "Paid", v: `${run.settled} of ${run.planned}` },
          { k: "In all", v: paid, cut: true },
        ]}
        foot={`${by}${run.rows[0] ? ` · ${dateUTC(run.rows[0].settledUnix)}` : ""} · ${ogHost()}/run/${id.slice(0, 6)}…`}
      />
    ),
    { ...size, fonts },
  );
}
