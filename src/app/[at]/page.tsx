import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { LiveBook } from "@/components/app/live-book";
import { CutLink } from "@/components/brand/cut-button";
import { PublicTop } from "@/components/receipt/parts";
import { OrgPublic } from "@/components/org/org-public";
import { liveView } from "@/lib/book/live";
import { readHandle } from "@/lib/book/read-book";
import { db } from "@/lib/db";
import { books } from "@/lib/db/schema";
import { validateSlug } from "@/lib/handle";
import { orgView } from "@/lib/org/view";
import { cluster } from "@/lib/solana/cluster";
import { siteUrl } from "@/lib/site";
import "../pay/pay.css";
import "@/styles/app.css";
import "@/components/org/org.css";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ at: string }> };

/** `/@handle`: a person's savings (when they made them public) or an organisation's page. */
function slugOf(at: string): string | null {
  const raw = decodeURIComponent(at);
  if (!raw.startsWith("@")) return null;
  const v = validateSlug(raw.slice(1));
  return v.ok ? v.value : null;
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { at } = await params;
  const slug = slugOf(at);
  if (!slug) return { title: "Scrip" };
  const h = await readHandle(slug);
  const kind = h.ok && h.value ? h.value.kind : null;
  return {
    title: `@${slug}`,
    description: kind === "org" ? `@${slug} pays in stock through Scrip: people paid, stock delivered, grants vesting, every receipt.` : `@${slug} saves a slice of every payment into stock, in their own wallet, with a receipt each time.`,
  };
}

export default async function HandlePage({ params }: Params) {
  const { at } = await params;
  const slug = slugOf(at);
  if (!slug) notFound();
  const h = await readHandle(slug);
  const owner = h.ok && h.value ? h.value.owner : null;
  const kind = h.ok && h.value ? h.value.kind : null;
  const row = owner ? (await db.select({ published: books.published }).from(books).where(eq(books.owner, owner)).limit(1))[0] : undefined;

  return (
    <main className="sp-pay">
      <div className="sp-pay-col">
        <PublicTop cluster={cluster()} />
        {!owner ? (
          <>
            <h1 className="sp-pay-h1">Nobody has @{slug} yet.</h1>
            <p className="sp-pay-lede">If it is yours, start saving and take the name.</p>
            <CutLink href="/app/rule" inline>
              Start saving
            </CutLink>
          </>
        ) : kind === "org" ? (
          await (async () => {
            const v = await orgView(owner);
            return v.ok ? <OrgPublic view={v.value} site={siteUrl()} /> : <p className="sp-pay-lede">{v.why}</p>;
          })()
        ) : !row || row.published !== 1 ? (
          <>
            <h1 className="sp-pay-h1">@{slug} keeps their savings private.</h1>
            <p className="sp-pay-lede">A person&rsquo;s savings are public only when they say so. You can still pay them.</p>
            <CutLink href={`/pay/${slug}`} inline>
              Pay @{slug}
            </CutLink>
          </>
        ) : (
          await (async () => {
            const view = await liveView(owner, { refresh: false });
            if (!view.ok) return <p className="sp-pay-lede">{view.why}</p>;
            return (
              <>
                <p className="sp-label sp-pub-eyebrow">@{slug}, live</p>
                <LiveBook initial={view.value} mode="public" site={siteUrl()} />
              </>
            );
          })()
        )}
      </div>
    </main>
  );
}
