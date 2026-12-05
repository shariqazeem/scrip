import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PublicTop } from "@/components/receipt/parts";
import { StubFromRow } from "@/components/stub/from-row";
import { WholeSlab } from "@/components/stub/stub";
import { dateUTC, short, usdc } from "@/lib/format";
import { runView } from "@/lib/org/view";
import { cluster } from "@/lib/solana/cluster";
import "../../pay/pay.css";
import "@/styles/app.css";
import "@/components/org/org.css";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { id } = await params;
  const run = /^[0-9a-f]{32}$/.test(id) ? await runView(id) : null;
  if (!run) return { title: "Run" };
  return { title: run.label || `Run ${id.slice(0, 6)}`, description: `${run.settled} people paid in stock by ${run.payerHandle ? `@${run.payerHandle}` : short(run.payer)}, ${usdc(BigInt(run.paidUsdc))} in all, every receipt open.` };
}

/** A RUN — who was paid in stock, with every receipt and its reason. A payslip for a team. */
export default async function RunPage({ params }: Params) {
  const { id } = await params;
  if (!/^[0-9a-f]{32}$/.test(id)) notFound();
  const run = await runView(id);
  if (!run) notFound();
  const resolve = (m: string) => run.labels.get(m) ?? null;
  return (
    <main className="sp-pay">
      <div className="sp-pay-col">
        <PublicTop cluster={cluster()} />
        <p className="sp-label sp-pub-eyebrow">
          Paid in stock by <Link href={`/@${run.payerHandle ?? run.payer}`}>{run.payerHandle ? `@${run.payerHandle}` : short(run.payer)}</Link>
          {run.rows[0] ? ` · ${dateUTC(run.rows[0].settledUnix)}` : ""}
        </p>
        <h1 className="sp-pay-h1">{run.label || `Run ${id.slice(0, 6)}`}</h1>
        <div className="sp-pub-slab">
          <WholeSlab label={`${run.settled} of ${run.planned} paid in stock`} amount={usdc(BigInt(run.paidUsdc))} height={116} />
        </div>
        <section className="sp-pub-section">
          <p className="sp-label">
            <span>One receipt each, with its reason</span>
            <span>{run.rows.length}</span>
          </p>
          {run.rows.length === 0 ? (
            <p className="sp-pub-empty">Nothing from this run has settled yet. Each receipt appears here as its payment lands.</p>
          ) : (
            <div className="stub-wall">
              {run.rows.map((r) => (
                <StubFromRow key={r.id} row={r} handle={run.handleOf.get(r.recipient) ?? null} compact resolve={resolve} />
              ))}
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
