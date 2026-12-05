import type { Metadata } from "next";
import Link from "next/link";
import { SignInPanel } from "@/components/app/savings-home";
import { PageFrame } from "@/components/app/page-frame";
import { SignOut } from "@/components/auth/connect";
import { statementsFor } from "@/lib/book/statements";
import { unitsFromRaw, usdc } from "@/lib/format";
import { currentOwner } from "@/lib/session/server";
import { nameOf } from "@/lib/save/names";
import "@/components/app/records.css";

export const metadata: Metadata = { title: "Statements" };
export const dynamic = "force-dynamic";

/** MONTHLY STATEMENTS — one per month with a receipt, as a table; each opens a page that prints. */
export default async function StatementsPage() {
  const owner = await currentOwner();
  if (!owner) {
    return (
      <PageFrame eyebrow="Your wallet" title="Statements">
        <SignInPanel lead="Sign in with the wallet you save from to see a statement for every month it saved. It is a signature, not a transaction." />
      </PageFrame>
    );
  }
  const statements = await statementsFor(owner);
  return (
    <PageFrame eyebrow="Your wallet" title="Statements" sub="One a month, from your receipts. Each one prints to a page." actions={<SignOut />}>
      <div className="sp-rec">
        <div>
          <div className="sp-rec-head">
            <span className="sp-label">Month · became stock</span>
            <span className="sp-label">Receipts</span>
          </div>
          {statements.length === 0 ? (
            <p className="sp-rec-empty">No month has a receipt yet. Your first save starts your first statement.</p>
          ) : (
            <ul className="sp-rec-rows">
              {statements.map((s) => (
                <li key={s.ym}>
                  <Link href={`/app/statements/${s.ym}`} className="sp-rec-row is-month">
                    <span className="what">
                      <strong>
                        {s.label} · {usdc(s.becameUsdc)}
                      </strong>
                      <span className="sub">
                        {s.landedUsdc > 0n ? `Of ${usdc(s.landedUsdc)} paid in. ` : ""}
                        {s.unitsByAsset.map((u) => `${u.decimals !== null ? unitsFromRaw(u.amountRaw, u.decimals) : u.amountRaw} ${nameOf(u.symbol)}`).join(", ")}
                      </span>
                    </span>
                    <span className="side">
                      <span className="u">{s.lines.length}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </PageFrame>
  );
}
