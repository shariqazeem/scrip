import { ImageResponse } from "next/og";
import { eq } from "drizzle-orm";
import { OgSlab, OgWhole, ShareCard, ogFonts, ogHost, ogLogo } from "@/components/receipt/og";
import { tagWords } from "@/components/stub/stub";
import { TOUCHED_NOT_WRITTEN, readReceiptBySignature, writerForSignature } from "@/lib/book/read-receipt";
import { DEPLOYED } from "@/lib/curve/deployed";
import { db } from "@/lib/db";
import { receipts } from "@/lib/db/schema";
import { bps, short, stampUTC, usdc } from "@/lib/format";
import { matchesFor } from "@/lib/plan/matches";
import { describeSeconds, landedToStock } from "@/lib/receipt/figures";
import { stockByMint } from "@/lib/save/catalogue";
import { nameOf } from "@/lib/save/names";
import { readSaveTx } from "@/lib/save/read";
import { walletTag } from "@/lib/team";

export const runtime = "nodejs";
export const alt = "A Scrip receipt";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const plain = (s: string) => s.replace(/\.00$/, "");

/**
 * THE SHARE CARD — the receipt as people post it: the payment's slab bleeding off the left edge
 * with its slice cut at the saver's rate, the dollars and the stock, the slice and how much later,
 * the lockup, and whose wallet it is. Read from the chain like the page; when the signature
 * carries no receipt the card says so and draws no figure.
 */
export default async function Image({ params }: { params: Promise<{ sig: string }> }) {
  const { sig } = await params;
  const fonts = await ogFonts();
  const where = (s: string) => `${ogHost()}/receipt/${short(s)}`;

  // A save made once is read from its transaction: all of it became stock.
  const saved = await readSaveTx(sig);
  if (saved.ok && saved.value?.save) {
    const s = saved.value.save;
    const stock = stockByMint(s.mint);
    return new ImageResponse(
      (
        <ShareCard
          art={<OgWhole label="Saved once" amount={plain(usdc(s.paidUsdc))} />}
          logo={await ogLogo(stock ? s.mint : null)}
          big={usdc(s.paidUsdc)}
          line={`of ${stock?.name ?? "stock"}`}
          cells={[
            { k: "Slice", v: "All of it", cut: true },
            { k: "How", v: "Once", note: "one approval, by hand" },
          ]}
          tag={tagWords(walletTag(s.owner))}
          foot={`${stampUTC(s.blockTime)} · ${where(sig)}`}
        />
      ),
      { ...size, fonts },
    );
  }

  let r = await readReceiptBySignature(sig);
  if (!r.ok && r.why === TOUCHED_NOT_WRITTEN) {
    const writer = await writerForSignature(sig);
    if (writer) r = await readReceiptBySignature(writer);
  }
  if (!r.ok) {
    return new ImageResponse(<ShareCard art={<div style={{ display: "flex" }} />} big="No receipt at this signature" sub="Nothing has settled there." />, { ...size, fonts });
  }
  const v = r.value;
  const name = stockByMint(v.asset)?.name ?? (v.asset_ ? nameOf(v.asset_.symbol) : "stock");
  const tag = tagWords(walletTag(v.recipient));
  const foot = `${stampUTC(v.settledUnix)} · ${where(v.signature)}`;
  const logo = await ogLogo(v.asset_ ? v.asset : null);

  if (v.kind !== "sweep") {
    const how = v.kind === "gift" ? "A gift" : v.kind === "grant" ? "A grant" : v.kind === "vest" ? "A vest" : "Pay in stock";
    return new ImageResponse(
      (
        <ShareCard
          art={<OgWhole label={v.kind === "vest" ? "Vested" : "Paid"} amount={plain(usdc(v.paidUsdc))} />}
          logo={logo}
          big={usdc(v.paidUsdc)}
          line={`of ${name}`}
          cells={[
            { k: "In stock", v: "All of it", cut: true },
            { k: "How", v: how, note: v.reason ? `“${v.reason.slice(0, 40)}”` : undefined },
          ]}
          tag={tag}
          foot={foot}
        />
      ),
      { ...size, fonts },
    );
  }

  // How much later, from the same attribution the page reads; "after saving was turned on" for a start's first save.
  const cached = (await db.select({ a: receipts.attributedJson }).from(receipts).where(eq(receipts.pda, v.address)).limit(1).catch(() => []))[0]?.a ?? "[]";
  let attributed: Array<{ at?: number | null; start?: boolean }> = [];
  try {
    attributed = JSON.parse(cached) as typeof attributed;
  } catch {
    attributed = [];
  }
  const atStart = attributed.some((a) => a.start === true);
  const seconds = attributed.length > 0 ? landedToStock(v.settledUnix, attributed.map((a) => a.at)) : null;

  // A Plan's match and a launch's fees are Blush slices, as on the page.
  const matches = await matchesFor(v.address, v.signature).catch(() => []);
  // A stock's Plan or a launch's own Plan (`lib/curve/launch-plan.ts`) adds from a launch's fees.
  const launchPlans = new Set(Object.values(DEPLOYED.plans).map((p) => p?.address));
  const isLaunchFee = (m: (typeof matches)[number]) => launchPlans.has(m.plan) || m.launch !== null;
  const fromPlan = matches.filter((m) => !isLaunchFee(m));
  const fromLaunch = matches.filter(isLaunchFee);
  const sumUsd = (xs: typeof matches) => Number(xs.reduce((n, m) => n + m.usdc, 0n)) / 1e6;
  const by = fromPlan[0]?.by ?? "";
  // A launch's own Plan names the launch ("WILL's trades"); a stock's Plan, its trading fees in general.
  const ownLaunch = fromLaunch.find((m) => m.launch !== null) ?? null;
  const addedUsdc = matches.reduce((n, m) => n + m.usdc, 0n);

  return new ImageResponse(
    (
      <ShareCard
        art={
          <OgSlab
            ground="white"
            record={{
              id: v.signature,
              paidUsd: Number(v.basisUsdc) / 1e6,
              rate: v.rateBps / 10_000,
              added: fromPlan.length > 0 ? { usd: sumUsd(fromPlan), by } : null,
              launch: fromLaunch.length > 0 ? { usd: sumUsd(fromLaunch), from: ownLaunch ? ownLaunch.by : "a launch’s fees" } : null,
            }}
            label="Paid in"
            amount={plain(usdc(v.basisUsdc))}
          />
        }
        logo={logo}
        big={usdc(v.paidUsdc)}
        line={`of ${name}`}
        cells={[
          { k: "Slice", v: bps(v.rateBps), cut: true },
          matches.length > 0
            ? { k: fromPlan.length > 0 || ownLaunch ? "Added by" : "From a launch", v: `+${usdc(addedUsdc)}`, note: fromPlan.length > 0 ? by : ownLaunch ? ownLaunch.by : "its trading fees" }
            : seconds !== null
              ? { k: "Later", v: describeSeconds(seconds), note: atStart ? "after saving was turned on" : "after the payment landed" }
              : { k: "Saved", v: "By itself" },
        ]}
        tag={tag}
        foot={foot}
      />
    ),
    { ...size, fonts },
  );
}
