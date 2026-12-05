import Link from "next/link";
import { WholeSlab } from "@/components/stub/stub";
import { short, sol, stampUTC, usd, usdc } from "@/lib/format";
import { defaultAsset } from "@/lib/assets/registry";
import { ISSUERS, disclosure, pricedAsset } from "@/lib/save/catalogue";
import { nameOf } from "@/lib/save/names";
import { SAVE_MARK, SAVE_MEMO } from "@/lib/save/mark";
import { type SaveView, hopLabel } from "@/lib/save/read";
import { describeDeviation } from "@/lib/receipt/figures";
import { explorerUrl } from "@/lib/solana/cluster";
import { isTeam } from "@/lib/team";
import { LocalAmount } from "@/components/save/local-amount";
import { LocalTime } from "./local-time";
import { type FactRow, Headline, Rows, Strip, fineUnits } from "./parts";
import { AskForMatch, ShareReceipt } from "./share";

/**
 * THE RECEIPT OF A SAVE — the peak of the product, built from the transaction alone.
 *
 * The same object as an automatic save's receipt, with its own facts: the dollars and the stock,
 * the payment drawn whole in the cut's colour because all of it became stock, three facts, the
 * fill, and a share button. Then the two asks that only Scrip has: do this with every payment,
 * and ask whoever pays you to match it. Everything a checker wants is in the Proof drawer: the
 * transaction, the memo, the mark, the route hop by hop, the fill against Pyth where the chain
 * prices the stock, and what the network took.
 */
export function SaveReceipt({
  view,
  names,
  fresh,
  waiting,
  saving = null,
}: {
  view: SaveView;
  names: Record<string, string>;
  fresh: boolean;
  waiting: string | null;
  /** The saver already saves every payment (often turned on in this very transaction): no ask, a fact. */
  saving?: { rateBps: number; stockName: string } | null;
}) {
  const stock = view.stock;
  const name = stock?.name ?? `${view.mint.slice(0, 4)}…`;
  const units = fineUnits(view.amountRaw, view.decimals);
  const symbol = stock?.symbol ?? "token";
  const perUnit = view.amountRaw > 0n ? Number(view.paidUsdc) / 1e6 / (Number(view.amountRaw) / 10 ** view.decimals) : 0;
  const auto = stock ? !!pricedAsset(stock) : false;
  const ruleHref = `/app/rule${auto ? `?asset=${view.mint}` : ""}`;
  const line = stock ? disclosure(stock) : ISSUERS.xstocks.who;

  const rows: FactRow[] = [
    { k: "Filled at", v: perUnit > 0 ? `${usd(perUnit)} per ${symbol}` : "Not read" },
    { k: "Into", v: isTeam(view.owner) ? `${short(view.owner)}, Scrip’s own wallet` : `${short(view.owner)}’s own wallet` },
    { k: "Added by", v: "A Plan adds to automatic saves", tone: "muted" },
  ];

  return (
    <>
      <div className={`sp-rc${fresh ? " is-fresh" : ""}`}>
        <div className="sp-rc-a">
          <Headline
            mint={stock ? stock.mint : null}
            dollars={usdc(view.paidUsdc)}
            name={name}
            small={
              <>
                {units} {symbol} · <LocalTime unix={view.blockTime} utc={stampUTC(view.blockTime)} />
              </>
            }
          />
          <div className="sp-rc-slab">
            <WholeSlab label="Saved once" amount={usdc(view.paidUsdc)} height={132} />
          </div>
          <Strip
            cells={[
              {
                k: "Paid",
                v: usdc(view.paidUsdc).replace(/\.00$/, ""),
                note: (
                  <>
                    USDC
                    <LocalAmount usd={Number(view.paidUsdc) / 1e6} />
                  </>
                ),
              },
              { k: "Slice", v: "All of it", cut: true },
              { k: "How", v: "Once", note: "one approval, by hand" },
            ]}
          />
        </div>
        <div className="sp-rc-b">
          <Rows rows={rows} />
          <p className="sp-rc-disclosure">
            {line}
            {/go down/i.test(line) ? "" : " Stocks go down as well as up."}
          </p>
          <div className="sp-rc-actions">
            <ShareReceipt title={`${usdc(view.paidUsdc)} of ${name}`} text={`${usdc(view.paidUsdc)} of ${name}, in my own wallet. Saved with Scrip on Solana.`} />
            <details className="sp-rc-proof">
              <summary>See the proof</summary>
              <Rows rows={proofRows(view, names, name, symbol, auto)} className="is-proof" />
              <p className="sp-receipt-foot">
                <strong>This page is built from the transaction, not from our database.</strong> What was paid and what arrived are the
                transaction&rsquo;s own token balances; the route is Jupiter&rsquo;s own swap events inside it. No Scrip program touched this
                save: the saver signed a swap from their wallet to their wallet, and Scrip&rsquo;s memo says what it was for.
              </p>
            </details>
          </div>
          <p className="sp-rc-next">
            <Link href="/app/save">Save again</Link>
          </p>
        </div>
      </div>

      <section className={`sp-receipt-asks${fresh ? " is-fresh" : ""}`} aria-label="What next">
        {saving ? (
          <Link href="/app" className="sp-receipt-ask is-primary">
            <span className="t">Every payment saves {saving.rateBps / 100}% by itself</span>
            <span className="p">
              Into {saving.stockName}: whatever USDC lands in this wallet next saves its slice, with a receipt like this one.
              {waiting ? ` Right now automatic saves are waiting for a price Scrip can verify on Solana (the newest is ${waiting} old); payments stay as USDC until one returns.` : ""}{" "}
              Open your savings.
            </span>
          </Link>
        ) : (
          <Link href={ruleHref} className="sp-receipt-ask is-primary">
            <span className="t">Do this with every payment: 10%</span>
            <span className="p">
              {auto
                ? `Every USDC payment into this wallet saves 10% into ${name}. Scrip can move at most $200 in total, and you can stop any time.`
                : `Every USDC payment into this wallet saves 10% into the ${nameOf(defaultAsset().symbol)}. ${name} itself cannot be saved automatically: that needs a price Scrip can verify on Solana.`}
              {waiting
                ? ` Right now automatic saves are waiting: the newest price Pyth published on Solana is ${waiting} old, so payments stay as USDC until one returns.`
                : ""}
            </span>
          </Link>
        )}
        <div className="sp-receipt-ask">
          <AskForMatch from={short(view.owner)} className="sp-receipt-ask-btn" />
          <span className="p">A message for whoever pays you in USDC, with a link that shows them how to add to what you save.</span>
        </div>
      </section>

    </>
  );
}

/** Everything a checker wants, in machine words: folded behind "See the proof". */
function proofRows(view: SaveView, names: Record<string, string>, name: string, symbol: string, auto: boolean): FactRow[] {
  const stock = view.stock;
  const rows: FactRow[] = [
    { k: "Transaction", v: <a href={explorerUrl("tx", view.sig)}>{short(view.sig)}</a>, code: true },
    { k: "Saver", v: <a href={explorerUrl("address", view.owner)}>{view.owner}</a>, code: true },
    { k: "Memo", v: SAVE_MEMO, code: true },
    {
      k: "Save mark",
      v: view.marked ? (
        <>
          carried, so this save is listed under <a href={explorerUrl("address", SAVE_MARK.toBase58())}>{short(SAVE_MARK.toBase58())}</a> with every other
        </>
      ) : (
        "not carried: a save built outside Scrip"
      ),
    },
    { k: "Route", v: view.hops.length > 0 ? `Jupiter, through ${[...new Set(view.hops.map((h) => hopLabel(h, names)))].join(", then ")}` : "Jupiter, in one transaction" },
    {
      k: "Against Pyth",
      v:
        view.fill && view.stamp
          ? `${usd(view.fill.perUnitUsd)} ${view.stamp.basis === "adjusted" ? "against the underlying" : `per ${symbol}`} · ${describeDeviation(view.fill.deviationBps)} (${view.stamp.label}, published ${stampUTC(view.stamp.publishTime)}). A price read beside the save, not one a program checked.`
          : auto
            ? "No Pyth price was recorded within two minutes of this save, so no fill is shown against one."
            : "Pyth does not price this token on Solana, so the fill is shown against nothing but the transaction.",
    },
    { k: "Network fee", v: sol(view.feeLamports) },
  ];
  if (view.depositLamports > 0) rows.push({ k: "Deposit", v: `${sol(view.depositLamports)} opened the saver’s ${name} account; it comes back if the account is closed` });
  rows.push({ k: "Raw units", v: `${view.amountRaw.toString()} at ${view.decimals} decimals`, code: true });
  rows.push({ k: "Slot", v: view.slot.toLocaleString("en-US") });
  rows.push({
    k: "What it is",
    v: stock ? (
      <>
        {stock.name} ({stock.symbol}) · <a href={stock.issuer.url}>{stock.issuer.name}</a>
      </>
    ) : (
      `A token Scrip’s list does not name, ${view.mint}`
    ),
  });
  return rows;
}
