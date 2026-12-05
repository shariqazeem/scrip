import type { Metadata } from "next";
import Link from "next/link";
import { after } from "next/server";
import { type BuyerVerdict, COUNT_METHOD, type VerdictKind } from "@/lib/curve/count";
import { type CountFile, countNow, countView } from "@/lib/curve/count-run";
import { dateUTC, short, stampUTC } from "@/lib/format";
import { nameOf } from "@/lib/save/names";
import { explorerUrl } from "@/lib/solana/cluster";
import { Fact, Facts, Label } from "../parts";
import { Recount } from "./recount";
import "@/styles/app.css";
import "../curve.css";
import "./count.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Who really bought",
  description:
    "Every launch on Scrip Curve from outside the team, its buyers read from Solana. A buyer counts only if its wallet isn't linked to the launcher or to Scrip and didn't sell within two minutes. New wallets are shown apart.",
};

/** Each verdict as the page names it, in the order the rules apply. */
const KINDS: ReadonlyArray<{ kind: VerdictKind; label: string }> = [
  { kind: "counted", label: "Counted" },
  { kind: "new", label: "New wallets, shown apart" },
  { kind: "linked-launcher", label: "Linked to the launcher" },
  { kind: "linked-scrip", label: "Linked to Scrip" },
  { kind: "flipped", label: "In and out within two minutes" },
  { kind: "same-funder", label: "Funded with another buyer" },
  { kind: "launcher", label: "The launcher’s own" },
  { kind: "scrip", label: "Scrip’s own wallets" },
  { kind: "unchecked", label: "Not checked yet" },
];
const LABEL = new Map(KINDS.map((k) => [k.kind, k.label]));

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

/** The one sentence under the figure: what the count is, thin or not, in words. */
function headline(f: CountFile): string {
  const t = f.totals;
  if (t.buyers === 0) return t.trades === 0 ? "Nobody has traded a launch from outside the team yet." : "Nobody outside the launchers has bought yet.";
  const left = t.buyers - t.counted - t.newWallets;
  const parts = [
    t.counted === 0 ? "No buyer counts yet." : `${plural(t.counted, "buyer")} ${t.counted === 1 ? "counts" : "count"}.`,
    t.newWallets > 0 ? `${plural(t.newWallets, "new wallet")} ${t.newWallets === 1 ? "is" : "are"} shown apart.` : null,
    left > 0 ? `${plural(left, "other wallet")} bought and ${left === 1 ? "doesn’t" : "don’t"} count, each for the reason below.` : null,
  ];
  return parts.filter(Boolean).join(" ");
}

function Buyer({ v }: { v: BuyerVerdict }) {
  return (
    <li className={`sp-ct-buyer is-${v.kind}`}>
      <a className="sp-ct-addr" href={explorerUrl("address", v.wallet)} target="_blank" rel="noopener">
        <code>{short(v.wallet)}</code>
      </a>
      <span className="sp-ct-kind">{LABEL.get(v.kind)}</span>
      <span className="sp-ct-why">
        {v.why}{" "}
        {v.sig ? (
          <a href={explorerUrl("tx", v.sig)} target="_blank" rel="noopener">
            The transaction
          </a>
        ) : null}
      </span>
      <span className="sp-ct-when">
        {plural(v.buys, "buy")}
        {v.sells > 0 ? `, ${plural(v.sells, "sale")}` : ""} · first {dateUTC(v.firstBuyAt)}
      </span>
    </li>
  );
}

export default async function CountPage() {
  const view = await countView();
  if (view.due) after(() => void countNow());
  const f = view.file;
  const traded = f ? f.launches.filter((l) => l.trades > 0) : [];
  const quiet = f ? f.launches.filter((l) => l.trades === 0) : [];

  return (
    <main className="sp-page sp-cv sp-ct">
      <Recount counting={view.counting || (view.due && !f)} />
      <header className="sp-cv-top">
        <Link href="/curve" className="sp-cv-back">
          <span aria-hidden>‹</span> Launchpad
        </Link>
      </header>
      <h1 className="sp-cv-pitch">Who really bought.</h1>
      <p className="sp-cv-note">
        Every launch from outside the team, its buyers read from Solana. A buyer counts only if its wallet isn&rsquo;t linked to the launcher or to Scrip and
        didn&rsquo;t sell within two minutes. Wallets under three weeks old are shown apart.
      </p>

      {f ? (
        <section className="sp-ct-head" aria-labelledby="ct-figure">
          <p className="sp-ct-figure" id="ct-figure">
            <span className="sp-ct-n">{f.totals.counted.toLocaleString("en-US")}</span>
            <span className="sp-ct-unit">{f.totals.counted === 1 ? "buyer counts" : "buyers count"}</span>
          </p>
          <p className="sp-ct-say">{headline(f)}</p>
          <p className="sp-cv-fine">
            Counted {stampUTC(f.at)}. {view.counting ? "Counting again now." : "Counted again every 30 minutes."}
          </p>
        </section>
      ) : (
        <section className="sp-ct-head" aria-live="polite">
          <p className="sp-ct-say">{view.counting || view.due ? "Counting for the first time: every launch’s trades, then each buyer’s history. This page fills in by itself in a minute or two." : "The count couldn’t be read from Solana just now. It tries again in a few minutes."}</p>
        </section>
      )}

      {f ? (
        <section className="sp-ct-sec" aria-labelledby="ct-totals">
          <Label id="ct-totals">The count</Label>
          <Facts>
            <Fact k="Launches from outside the team">
              {plural(f.totals.launches, "launch", "launches")}, from {plural(f.totals.builders, "builder")}
            </Fact>
            <Fact k="Launches with a trade">{f.totals.traded.toLocaleString("en-US")}</Fact>
            <Fact k="Trades">{f.totals.trades.toLocaleString("en-US")}</Fact>
            <Fact k="Wallets that bought">{f.totals.buyers.toLocaleString("en-US")}</Fact>
            {KINDS.map(({ kind, label }) => (kind === "unchecked" && f.totals.byKind.unchecked === 0 ? null : (
              <Fact key={kind} k={label}>
                {f.totals.byKind[kind].toLocaleString("en-US")}
              </Fact>
            )))}
          </Facts>
          <p className="sp-cv-fine">Counted and new are wallets; the reasons below count each wallet once per launch it bought.</p>
          {f.notes.map((n) => (
            <p key={n} className="sp-cv-fine">
              {n}
            </p>
          ))}
        </section>
      ) : null}

      {f && traded.length > 0 ? (
        <section className="sp-ct-sec" aria-labelledby="ct-launches">
          <Label id="ct-launches" aside={plural(traded.length, "launch", "launches") + " with a trade"}>
            Every buyer
          </Label>
          <ol className="sp-ct-launches">
            {traded.map((l) => {
              const counted = l.verdicts.filter((v) => v.kind === "counted").length;
              return (
                <li key={l.pool} className="sp-ct-launch">
                  <div className="sp-ct-launch-head">
                    <Link href={`/curve/${l.pool}`} className="sp-ct-sym">
                      {l.symbol ?? short(l.pool)}
                    </Link>
                    <span className="sp-ct-meta">
                      in {nameOf(l.stock)} · {plural(l.trades, "trade")} · {plural(l.verdicts.length, "wallet")} bought · {counted.toLocaleString("en-US")} counted
                    </span>
                  </div>
                  {l.builder.length > 0 ? <p className="sp-cv-fine">The same builder launched {l.builder.join(", ")}: their wallets count as one launcher.</p> : null}
                  {l.verdicts.length > 0 ? (
                    <ul className="sp-ct-buyers">
                      {l.verdicts.map((v) => (
                        <Buyer key={v.wallet} v={v} />
                      ))}
                    </ul>
                  ) : (
                    <p className="sp-cv-fine">Its trades so far are sales only.</p>
                  )}
                </li>
              );
            })}
          </ol>
        </section>
      ) : null}

      {f && quiet.length > 0 ? (
        <section className="sp-ct-sec" aria-labelledby="ct-quiet">
          <Label id="ct-quiet" aside={plural(quiet.length, "launch", "launches")}>
            No trade yet
          </Label>
          <p className="sp-ct-quiet">
            {quiet.map((l, i) => (
              <span key={l.pool}>
                <Link href={`/curve/${l.pool}`}>{l.symbol ?? short(l.pool)}</Link>
                {i < quiet.length - 1 ? ", " : ""}
              </span>
            ))}
          </p>
        </section>
      ) : null}

      <section className="sp-ct-sec sp-ct-method" aria-labelledby="ct-method">
        <Label id="ct-method" aside={`Written ${dateUTC(COUNT_METHOD.writtenUnix)}`}>
          How the count works
        </Label>
        <p className="sp-cv-note">
          Every launch whose launcher isn&rsquo;t one of Scrip&rsquo;s wallets is in it; Scrip&rsquo;s own launches are not. Each wallet that bought gets one
          verdict, the first of these that applies:
        </p>
        <ol className="sp-ct-rules">
          <li>
            <strong>The launcher&rsquo;s own.</strong> The wallet that launched it, or another wallet of the same builder: launcher wallets are one builder when one
            signed a transaction naming the other, one first funded the other, or the same wallet first funded both.
          </li>
          <li>
            <strong>Scrip&rsquo;s own wallets.</strong> The wallets listed on <Link href="/security">Security</Link>, and anyone Scrip paid to test.
          </li>
          <li>
            <strong>Linked to the launcher.</strong> Its first SOL came from the builder, from the wallet that first funded the builder, or from a wallet the builder
            dealt with; or the buyer and the builder are in a transaction one of them signed.
          </li>
          <li>
            <strong>Linked to Scrip.</strong> Its first SOL came from Scrip&rsquo;s wallets or from a wallet they paid; Scrip&rsquo;s wallets sent it money; or it holds
            a receipt Scrip paid.
          </li>
          <li>
            <strong>In and out within two minutes.</strong> It sold within {COUNT_METHOD.flipSeconds} seconds of a buy.
          </li>
          <li>
            <strong>Funded with another buyer.</strong> Its first SOL came from the wallet that funded a buyer of the same launch counted before it. Wallets funded
            together count once.
          </li>
          <li>
            <strong>New, shown apart.</strong> Its first transaction was less than {COUNT_METHOD.newWalletDays / 7} weeks before it bought.
          </li>
          <li>
            <strong>Counted.</strong> None of the above.
          </li>
        </ol>
        <p className="sp-cv-note">What it can&rsquo;t see, said plainly:</p>
        <ul className="sp-ct-limits">
          <li>
            A wallet so busy that a thousand of its transactions fit inside a week (an exchange, a market maker) funds strangers by the thousand, so it is never a
            link by itself.
          </li>
          <li>Links run one wallet deep. Two wallets joined only through wallets that never touch either look unrelated.</li>
          <li>
            Between a launcher and a buyer, a link is a transaction that names both wallets. A token sent into a token account that already exists names the
            account, not its owner, so that payment isn&rsquo;t seen; SOL sent between them, or a token that opens the account, is. Scrip&rsquo;s own wallets are
            read in full, so every payment they made is seen.
          </li>
          <li>
            A history longer than {COUNT_METHOD.historyCap.toLocaleString("en-US")} transactions is read in its newest {COUNT_METHOD.historyCap.toLocaleString("en-US")}.
          </li>
          <li>Trades are read from the launch&rsquo;s own curve and, once it graduates, its pool on Meteora. Trades on any other exchange are not.</li>
          <li>A wallet whose history couldn&rsquo;t be read is not counted until it is.</li>
        </ul>
        <p className="sp-cv-fine">
          Written before any new trade. Every verdict but &ldquo;Not checked yet&rdquo; links the transaction it rests on. Scrip pays nobody to buy or trade a launch. A change to these rules comes as a new version, dated.
        </p>
      </section>
    </main>
  );
}
