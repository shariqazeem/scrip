import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CutLink } from "@/components/brand/cut-button";
import { PublicTop } from "@/components/receipt/parts";
import { StubFromArrival } from "@/components/stub/from-row";
import { dateUTC } from "@/lib/format";
import { loadMoment } from "./load";
import { cluster } from "@/lib/solana/cluster";
import "@/components/stub/stub.css";
import "../../../pay/pay.css";
import "@/styles/app.css";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ at: string; id: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { at, id } = await params;
  const found = await loadMoment(at, id);
  if (!found) return { title: "A moment on Scrip" };
  return { title: `@${found.slug}: ${found.milestone.line}`, description: `${found.milestone.sub} On ${dateUTC(found.milestone.atUnix)}, from a receipt anyone can open.` };
}

/**
 * A MOMENT, SHAREABLE. One line, the receipt that crossed it, and the savings it belongs to.
 * Understated by design: the milestone is a fact the chain already holds, not a prize.
 */
export default async function MomentPage({ params }: Params) {
  const { at, id } = await params;
  const found = await loadMoment(at, id);
  if (!found) notFound();
  const { slug, milestone, arrival } = found;
  return (
    <main className="sp-pay">
      <div className="sp-pay-col">
        <PublicTop cluster={cluster()} />
        <p className="sp-label sp-pub-eyebrow">
          <Link href={`/@${slug}`}>@{slug}</Link> · {dateUTC(milestone.atUnix)}
        </p>
        <h1 className="sp-pay-h1">{milestone.line}</h1>
        <p className="sp-pay-lede">{milestone.sub}</p>
        {arrival ? (
          <div className="sp-moment-stub">
            <StubFromArrival a={arrival} handle={slug} compact={false} showHeld />
          </div>
        ) : null}
        <div className="sp-pub-actions">
          <CutLink href={`/receipt/${milestone.sig}`} inline>
            Open the receipt
          </CutLink>
          <Link href={`/@${slug}`}>See @{slug}&rsquo;s savings</Link>
        </div>
        <p className="sp-pub-note">Every figure here is read from the chain.</p>
      </div>
    </main>
  );
}
