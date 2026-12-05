import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageFrame } from "@/components/app/page-frame";
import { ConnectWallet, SignOut } from "@/components/auth/connect";
import { PrintButton } from "@/components/app/print-button";
import { Wordmark } from "@/components/brand/wordmark";
import { monthLabel, statementsFor } from "@/lib/book/statements";
import { bps, dateUTC, short, unitsFromRaw, usdc } from "@/lib/format";
import { nameOf } from "@/lib/save/names";
import { currentOwner } from "@/lib/session/server";
import "./statement.css";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ ym: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { ym } = await params;
  return { title: `Statement, ${monthLabel(ym)}` };
}

const KIND: Record<string, string> = { sweep: "Automatic", pay: "Paid", gift: "Gift", vest: "Vested", grant: "Granted" };

/** ONE MONTH, FROM RECEIPTS: what was paid in, what became stock, at what prices. Prints to one page. */
export default async function StatementPage({ params }: Params) {
  const { ym } = await params;
  if (!/^\d{4}-\d{2}$/.test(ym)) notFound();
  const owner = await currentOwner();
  if (!owner) {
    return (
      <PageFrame eyebrow="Statement" title={monthLabel(ym)} sub="Sign in first.">
        <ConnectWallet />
      </PageFrame>
    );
  }
  const s = (await statementsFor(owner)).find((x) => x.ym === ym);
  if (!s) {
    return (
      <PageFrame eyebrow="Statement" title={monthLabel(ym)} sub="No receipt for this wallet in this month, so there is nothing to state." actions={<SignOut />}>
        <p className="sp-statement-none">
          <Link href="/app/statements">Every month that has one</Link>
        </p>
      </PageFrame>
    );
  }
  return (
    <PageFrame eyebrow="Statement" title="" actions={<><PrintButton /><SignOut /></>}>
      <article className="sp-statement">
        <div className="sp-statement-top">
          <span className="sp-label">Statement · from receipts</span>
          <Wordmark size={18} />
        </div>
        <h1 className="sp-statement-h1 sp-wide">{s.label}</h1>
        <p className="sp-statement-sub">
          {dateUTC(s.fromUnix)} to {dateUTC(s.toUnix)} · wallet <span className="code">{short(owner)}</span>
        </p>
        <dl className="sp-statement-facts">
          <div className="is-fig">
            <dt className="sp-label">Became stock</dt>
            <dd className="sp-wide">{usdc(s.becameUsdc)}</dd>
          </div>
          {s.landedUsdc > 0n ? (
            <div>
              <dt className="sp-label">Paid in while saving</dt>
              <dd>{usdc(s.landedUsdc)}</dd>
            </div>
          ) : null}
          {s.unitsByAsset.map((u) => (
            <div key={u.asset}>
              <dt className="sp-label">{nameOf(u.symbol)}</dt>
              <dd>
                {u.decimals !== null ? unitsFromRaw(u.amountRaw, u.decimals) : u.amountRaw.toString()} {u.symbol}
                <span className="at">
                  {u.amountRaw > 0n && u.decimals !== null ? `about ${usdc((u.paidUsdc * BigInt(10 ** u.decimals)) / u.amountRaw)} per ${u.symbol}` : ""}
                </span>
              </dd>
            </div>
          ))}
          <div>
            <dt className="sp-label">Receipts</dt>
            <dd>
              {s.sweeps} automatic, {s.payments} paid, {s.vests} vested
            </dd>
          </div>
        </dl>
        <table className="sp-statement-table">
          <thead>
            <tr>
              <th>Date</th>
              <th>Kind</th>
              <th className="num">Paid in</th>
              <th className="num">Slice</th>
              <th className="num">Became</th>
              <th className="num">Units</th>
              <th>For</th>
              <th>Receipt</th>
            </tr>
          </thead>
          <tbody>
            {s.lines.map((l) => (
              <tr key={l.id}>
                <td>{dateUTC(l.settledUnix)}</td>
                <td>{KIND[l.kind] ?? l.kind}</td>
                <td className="num">{usdc(l.basisUsdc)}</td>
                <td className="num">{l.kind === "sweep" ? bps(l.rateBps) : "—"}</td>
                <td className="num strong">{usdc(l.paidUsdc)}</td>
                <td className="num">
                  {l.decimals !== null ? unitsFromRaw(l.amountRaw, l.decimals) : l.amountRaw.toString()} {l.symbol}
                </td>
                <td>{l.reason || (l.kind === "sweep" ? "saved by itself" : l.payer ? `from ${short(l.payer)}` : "")}</td>
                <td>
                  <Link href={`/receipt/${l.sig}`} className="code">
                    {l.sig.slice(0, 8)}…
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="sp-statement-foot">
          Arithmetic on receipts that exist on chain; prices are the receipts&rsquo; own. Nothing here is a projection or advice. Stocks go down as well as up. Whether
          each save is still held is measured at 7 and 30 days on its receipt.
        </p>
      </article>
    </PageFrame>
  );
}
