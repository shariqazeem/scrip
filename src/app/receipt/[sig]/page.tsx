import type { Metadata } from "next";
import Link from "next/link";
import { permanentRedirect } from "next/navigation";
import { ScripMark } from "@/components/brand/scrip-mark";
import { Slab } from "@/components/brand/slab";
import { type FactRow, Headline, ReceiptHeader, Rows, Strip, type StripCell, fineUnits } from "@/components/receipt/parts";
import { LocalTime } from "@/components/receipt/local-time";
import { ShareReceipt } from "@/components/receipt/share";
import { WholeSlab } from "@/components/stub/stub";
import { DEPLOYED } from "@/lib/curve/deployed";
import { walletTag } from "@/lib/team";
import { SaveReceipt } from "@/components/receipt/save-receipt";
import { SettlingReceipt } from "@/components/receipt/settling";
import { MatchWatch } from "@/components/receipt/match-watch";
import { readBookOf } from "@/lib/book/read-book";
import { poolLabels, readSaveTx, viewSave } from "@/lib/save/read";
import { pricedAsset, stockByMint } from "@/lib/save/catalogue";
import { nameOf } from "@/lib/save/names";
import { defaultAsset } from "@/lib/assets/registry";
import { waitedFor } from "@/lib/pyth/price";
import { priceState } from "@/lib/pyth/ready";
import { readReceiptBySignature, NOT_YET_SETTLED, TOUCHED_NOT_WRITTEN, writerForSignature } from "@/lib/book/read-receipt";
import { db } from "@/lib/db";
import { startedWith } from "@/lib/start/memo";
import { receipts as receiptsTable } from "@/lib/db/schema";
import { age, bps, cap, dateUTC, measuresOn, pythToUsd, short, sol, stampUTC, unitsFromRaw, usd, usdc } from "@/lib/format";
import { solUsd } from "@/lib/market";
import { describeDeviation, describeSeconds, fillVsPyth, landedToStock, splitCost } from "@/lib/receipt/figures";
import { multiplierAt } from "@/lib/receipt/multiplier";
import { measuredReading } from "@/lib/keep-rate";
import { matchesFor } from "@/lib/plan/matches";
import { membershipsOf } from "@/lib/plan/read";
import { assetByFeedId, assetByMint } from "@/lib/assets/registry";
import { explorerUrl } from "@/lib/solana/cluster";
import { connection } from "@/lib/solana/connection";
import { PublicKey } from "@solana/web3.js";
import { eq } from "drizzle-orm";
import "../receipt.css";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ sig: string }>; searchParams?: Promise<{ saved?: string }> };

/**
 * When an arrival landed: from the attribution when the indexer recorded it, otherwise from
 * the arrival's own transaction. Block times never change, so each is read once per process.
 */
const arrivalTimes = new Map<string, number | null>();
async function arrivalTime(a: { sig: string; at?: number | null }): Promise<number | null> {
  if (typeof a.at === "number") return a.at;
  if (arrivalTimes.has(a.sig)) return arrivalTimes.get(a.sig) ?? null;
  const tx = await connection()
    .getTransaction(a.sig, { commitment: "confirmed", maxSupportedTransactionVersion: 0 })
    .catch(() => null);
  const at = tx?.blockTime ?? null;
  if (tx) arrivalTimes.set(a.sig, at);
  return at;
}

/**
 * THE RECEIPT — built from ONE signature and nothing else.
 *
 * No session, no database for anything that is a claim: the account and the transaction
 * are read from the chain at request time. The cache contributes only the attribution of a
 * sweep to senders, and says so on the row. It renders identically from a cold RPC with our
 * servers off, and it will render in ten years if somebody keeps the link.
 */
export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { sig } = await params;
  const saved = await readSaveTx(sig);
  if (saved.ok && saved.value?.save) {
    const v = await viewSave(saved.value.save);
    const name = v.stock?.name ?? "a stock";
    const title = `${usdc(v.paidUsdc)} of ${name} · saved once`;
    return {
      title,
      description: `${unitsFromRaw(v.amountRaw, v.decimals)} ${name} in ${short(v.owner)}'s own wallet, ${stampUTC(v.blockTime)}. Saved with Scrip on Solana, read from the transaction.`,
      openGraph: { title, description: "Saved on Solana, into the saver's own wallet." },
    };
  }
  let r = await readReceiptBySignature(sig);
  if (!r.ok && r.why === TOUCHED_NOT_WRITTEN) {
    const writer = await writerForSignature(sig);
    if (writer) r = await readReceiptBySignature(writer);
  }
  if (!r.ok) return { title: "Receipt" };
  const v = r.value;
  const units = v.asset_ ? `${unitsFromRaw(v.amountRaw, v.asset_.decimals)} ${v.asset_.symbol}` : `${v.amountRaw} units`;
  // A first save counted at the start says so in the tab and the link preview too, as on the stub.
  const atStart =
    v.kind === "sweep" &&
    startedWith((await db.select({ a: receiptsTable.attributedJson }).from(receiptsTable).where(eq(receiptsTable.pda, v.address)).limit(1).catch(() => []))[0]?.a ?? "[]");
  const named = stockByMint(v.asset)?.name ?? (v.asset_ ? nameOf(v.asset_.symbol) : "stock");
  const title =
    v.kind === "sweep" ? `${usdc(v.paidUsdc)} of ${named} · ${bps(v.rateBps)} of ${usdc(v.basisUsdc)} ${atStart ? "at the start" : "paid in"}` : `${usdc(v.paidUsdc)} of ${named} · paid in stock`;
  return {
    title,
    description: `${units} in ${short(v.recipient)}'s own wallet, ${stampUTC(v.settledUnix)}. A permanent receipt on Solana, measured at 7 and 30 days.`,
    openGraph: { title, description: v.reason ? `“${v.reason}”` : "Settled on Solana." },
  };
}

export default async function ReceiptPage({ params, searchParams }: Params) {
  const { sig } = await params;
  const fresh = (await searchParams)?.saved === "1";

  // A save is a Jupiter swap the saver signed, with Scrip's memo: no program account, so it is
  // read from the transaction alone. Anything else falls through to the program's receipts.
  const saved = await readSaveTx(sig);
  if (saved.ok && saved.value === null) {
    return (
      <main className="sp-receipt">
        <div className="sp-receipt-col">
          <ReceiptHeader />
          <SettlingReceipt short={short(sig)} />
          <Foot />
        </div>
      </main>
    );
  }
  if (saved.ok && saved.value?.save) {
    const [view, names] = await Promise.all([viewSave(saved.value.save), poolLabels()]);
    // Already saving every payment? Then the receipt says so instead of asking; a start turns it
    // on in the same transaction as this save.
    const book = await readBookOf(connection(), new PublicKey(view.owner)).catch(() => null);
    const rule = book && book.ok && book.value && book.value.rule.enabled ? book.value : null;
    const savingInto = rule ? assetByMint(rule.asset) : undefined;
    // Whether "every payment" could settle today, for the ask (or the fact) under the receipt.
    const ruleAsset = savingInto ?? (view.stock ? pricedAsset(view.stock) : undefined) ?? defaultAsset();
    const state = await priceState(ruleAsset);
    const waiting = state.ready === false ? (waitedFor(state.lastAt) ?? "days") : null;
    const saving = rule ? { rateBps: rule.rule.rateBps, stockName: savingInto ? nameOf(savingInto.symbol) : "your stock" } : null;
    return (
      <main className="sp-receipt">
        <div className="sp-receipt-col">
          <ReceiptHeader tag={walletTag(view.owner)} />
          <SaveReceipt view={view} names={names} fresh={fresh} waiting={waiting} saving={saving} />
        </div>
      </main>
    );
  }

  const receipt = await readReceiptBySignature(sig);

  // A measurement or a match: the receipt lives at the transaction that wrote it. Links printed
  // before 8 October point here, so they move, permanently, rather than break.
  if (!receipt.ok && receipt.why === TOUCHED_NOT_WRITTEN) {
    const writer = await writerForSignature(sig);
    if (writer) permanentRedirect(`/receipt/${writer}`);
  }

  if (!receipt.ok && receipt.why === NOT_YET_SETTLED) {
    return (
      <main className="sp-receipt">
        <div className="sp-receipt-col">
          <ReceiptHeader />
          <SettlingReceipt short={short(sig)} />
          <Foot />
        </div>
      </main>
    );
  }

  if (!receipt.ok) {
    return (
      <main className="sp-receipt">
        <div className="sp-receipt-col">
          <ReceiptHeader />
          <div className="sp-receipt-held">
            <ScripMark size={26} />
            <p>
              <strong>There is no receipt at that signature.</strong>
            </p>
            <p className="why">{receipt.why}</p>
            <p className="mono">{short(sig)}</p>
          </div>
          <Foot />
        </div>
      </main>
    );
  }

  const r = receipt.value;
  const asset = r.asset_;
  const decimals = asset?.decimals ?? 0;
  const symbol = asset?.symbol ?? `${r.asset.slice(0, 4)}…`;
  const name = stockByMint(r.asset)?.name ?? (asset ? nameOf(asset.symbol) : symbol);
  const units = fineUnits(r.amountRaw, decimals);
  const isSweep = r.kind === "sweep";
  const tag = walletTag(r.recipient);

  // The recipient's handle, from their Book: one read, and only for the "in @x's wallet" line.
  const book = await readBookOf(connection(), new PublicKey(r.recipient)).catch(() => null);
  const handle = book && book.ok && book.value ? book.value.slug : null;
  const who = handle ? `@${handle}` : short(r.recipient);

  // Attribution comes from the cache and is labelled as such on the row.
  const cached = isSweep ? (await db.select({ attributedJson: receiptsTable.attributedJson }).from(receiptsTable).where(eq(receiptsTable.pda, r.address)).limit(1))[0] : undefined;
  const attributed: Array<{ from: string; usdc: string; sig: string; at?: number | null; start?: boolean }> = cached
    ? (JSON.parse(cached.attributedJson) as Array<{ from: string; usdc: string; sig: string; at?: number | null; start?: boolean }>)
    : [];
  // The rule's first payment, counted as saving was turned on (`lib/start/first.ts`): the money was
  // already in the wallet, so the clock runs from the start, and the receipt says so.
  const atStart = attributed.some((a) => a.start === true);

  // What the receipt DID, in three figures a stranger can check: how fast the stock followed
  // the money, what it paid against the Pyth price it was bound by, and what it cost.
  const seconds = isSweep && attributed.length > 0 ? landedToStock(r.settledUnix, await Promise.all(attributed.map(arrivalTime))) : null;
  const stamped = r.price ? assetByFeedId(r.price.feed) : undefined;
  const inShares = stamped?.basis === "adjusted";
  const multiplier = inShares && stamped ? await multiplierAt(stamped.asset, r.settledUnix) : null;
  const fill =
    r.price && asset && (!inShares || multiplier !== null)
      ? fillVsPyth({ paidUsdc: r.paidUsdc, amountRaw: r.amountRaw, decimals: asset.decimals, price: r.price.price, expo: r.price.expo, multiplier: inShares ? multiplier : null })
      : null;
  // On the page both prices are said per token ("per QQQx"), never "a share": when the program
  // checked the underlying's price, one token is `multiplier` of it, so both sides scale by it.
  const perToken = inShares ? (multiplier !== null ? Number(multiplier) : null) : 1;
  const per = asset?.unit === "troy-ounce" && !inShares ? "per ounce" : `per ${symbol}`;
  const checkedUsd = r.price ? pythToUsd(r.price.price, r.price.expo) : null;
  const cost = isSweep || r.kind === "vest" ? splitCost(r.floatSpentLamports, r.rentLamports) : null;
  const solPrice = cost ? await solUsd() : null;

  // A sponsor's match, read from its own transaction's event. While a fresh save by a Plan
  // member has none yet, the page keeps looking for three minutes: it lands within seconds.
  const matches = isSweep ? await matchesFor(r.address, r.signature) : [];
  const WATCH_SECONDS = 180;
  const awaitingMatch = isSweep && matches.length === 0 && Date.now() / 1000 - r.settledUnix < WATCH_SECONDS;
  const watch = awaitingMatch ? await membershipsOf(r.recipient).then((m) => m.ok && m.value.some((x) => x.member.status === "active")).catch(() => false) : false;
  // A Plan that launches fund adds from a launch's fees: a stock's Plan (`lib/curve/deployed.json`),
  // or since 5 Dec 2026 a launch's own Plan, which the receipt names ("Added by WILL's trades").
  const launchPlans = new Set(Object.values(DEPLOYED.plans).map((p) => p?.address));
  const byOf = (m: (typeof matches)[number]) => m.by;
  const isLaunchFee = (m: (typeof matches)[number]) => launchPlans.has(m.plan) || m.launch !== null;
  const fromPlan = matches.filter((m) => !isLaunchFee(m));
  const fromLaunch = matches.filter(isLaunchFee);
  const sumUsd = (xs: typeof matches) => Number(xs.reduce((n, m) => n + m.usdc, 0n)) / 1e6;

  const kindWord = r.kind === "gift" ? "A gift, claimed" : r.kind === "grant" ? "Granted, vesting" : r.kind === "vest" ? "Vested" : "Paid in stock";
  const plain = (s: string) => s.replace(/\.00$/, "");

  // ── the strip: three facts ──
  const strip: StripCell[] = isSweep
    ? [
        { k: "Paid in", v: plain(usdc(r.basisUsdc)) },
        { k: "Slice", v: bps(r.rateBps), cut: true },
        seconds !== null
          ? { k: "Later", v: describeSeconds(seconds), note: atStart ? "after saving was turned on" : "after the payment landed" }
          : { k: "Saved", v: dateUTC(r.settledUnix), note: "by itself" },
      ]
    : [
        { k: r.kind === "vest" ? "Vested" : "Paid", v: plain(usdc(r.paidUsdc)) },
        { k: "In stock", v: "All of it", cut: true },
        { k: "How", v: r.kind === "gift" ? "A gift" : r.kind === "grant" ? "A grant" : r.kind === "vest" ? "A vest" : "Pay in stock", note: r.reason ? `“${r.reason}”` : undefined },
      ];

  // ── the rows a person reads ──
  const heldIn = (m: { at: number; balanceRaw: bigint } | null, due: number, first: boolean): FactRow["v"] => {
    if (!m) return cap(measuresOn(due));
    const reading = measuredReading(m.balanceRaw, r.amountRaw);
    if (reading.tone === "ok") return "Yes";
    if (m.balanceRaw > 0n) return cap(reading.share ?? "part of it");
    return tag === "team" && first ? "No, a test wallet moved it" : "No";
  };
  const heldTone = (m: { at: number; balanceRaw: bigint } | null): FactRow["tone"] => (!m ? "muted" : measuredReading(m.balanceRaw, r.amountRaw).tone === "ok" ? "ok" : undefined);
  const moved7 = !!r.measured7d && r.measured7d.balanceRaw === 0n;
  const rows: FactRow[] = [];
  if (isSweep) {
    for (const m of matches) {
      rows.push({
        k: m.launch === null && launchPlans.has(m.plan) ? "From a launch’s fees" : "Added by",
        v: (
          <a href={explorerUrl("tx", m.signature)}>
            {byOf(m)} · +{usdc(m.usdc)} of {name}
          </a>
        ),
        tone: "ok",
      });
    }
    if (matches.length === 0) rows.push(watch ? { k: "Added by", v: <MatchWatch until={r.settledUnix + WATCH_SECONDS} /> } : { k: "Added by", v: "No Plan on this save", tone: "muted" });
  } else {
    rows.push({ k: "From", v: r.payer ? <a href={explorerUrl("address", r.payer)}>{short(r.payer)}</a> : "Not recorded" });
    if (r.reason) rows.push({ k: "For", v: `“${r.reason}”` });
  }
  if (checkedUsd !== null) {
    // How fresh the price was when the save used it, beside the price itself: a reader who sees a long wait
    // in the strip can see at once that the save waited for a fresh price rather than using a stale one.
    const fresh = r.price ? ` · ${age(r.settledUnix - r.price.publishTime)} old at the save` : "";
    rows.push({ k: "Price checked", v: perToken !== null ? `${usd(checkedUsd * perToken)} ${per}, verified${fresh}` : `${usd(checkedUsd)} for the underlying, verified${fresh}` });
    if (fill && perToken !== null) rows.push({ k: "Filled at", v: `${usd(fill.perUnitUsd * perToken)} ${per}` });
  }
  rows.push({ k: "Held after 7 days", v: heldIn(r.measured7d, r.settledUnix + 7 * 86_400, true), tone: heldTone(r.measured7d) });
  rows.push({ k: "Held after 30 days", v: heldIn(r.measured30d, r.settledUnix + 30 * 86_400, !moved7), tone: heldTone(r.measured30d) });

  // ── the proof: every machine fact, folded ──
  const measuredLine = (m: { at: number; balanceRaw: bigint } | null, due: number) => {
    if (!m) return measuresOn(due);
    const share = measuredReading(m.balanceRaw, r.amountRaw).share;
    return `${unitsFromRaw(m.balanceRaw, decimals)} ${symbol} in the wallet on ${dateUTC(m.at)}${share ? ` · ${share}` : ""}`;
  };
  const proof: FactRow[] = [];
  if (isSweep) {
    if (attributed.length > 0) {
      for (const a of attributed) {
        proof.push({
          k: a.start ? "Already in the wallet at the start" : `From ${a.from ? short(a.from) : "an unknown sender"}`,
          v: <a href={explorerUrl("tx", a.sig)}>{usdc(BigInt(a.usdc))}</a>,
        });
      }
      proof.push({ k: "Attribution", v: atStart ? "the first payment, counted as saving was turned on" : "from the account’s transfer history", tone: "muted" });
    } else proof.push({ k: "From", v: "not attributed yet; senders are read after the save", tone: "muted" });
    if (seconds !== null) proof.push({ k: "Became stock", v: `${describeSeconds(seconds)} after ${atStart ? "saving was turned on" : "the money landed"}` });
    for (const m of matches) {
      proof.push({
        k: `Match by ${byOf(m)}`,
        v: (
          <a href={explorerUrl("tx", m.signature)}>
            {usdc(m.usdc)} → {decimals ? unitsFromRaw(m.amountRaw, decimals) : m.amountRaw.toString()} {symbol} · {describeSeconds(Math.max(0, m.at - r.settledUnix))} after the save, in its own transaction
          </a>
        ),
      });
    }
  } else {
    proof.push({ k: "Paid", v: usdc(r.paidUsdc) });
    if (r.reasonMismatch) proof.push({ k: "Memo", v: "does not match the receipt’s hash", tone: "muted" });
  }
  if (r.price && checkedUsd !== null) {
    const feed = assetByFeedId(r.price.feed);
    proof.push({
      k: "Pyth price",
      v: `${usd(checkedUsd)} · ${feed && feed.asset.symbol === symbol ? (feed.basis === "raw" ? "Pyth, the token" : "Pyth, the underlying") : "Pyth"} · ${age(r.settledUnix - r.price.publishTime)} old`,
    });
    proof.push({ k: "Band", v: `±${usd(pythToUsd(r.price.conf, r.price.expo))}` });
    if (fill) proof.push({ k: "Fill against Pyth", v: `${usd(fill.perUnitUsd)} ${inShares ? "against the underlying" : per} · ${describeDeviation(fill.deviationBps)}` });
  }
  if (cost) {
    // In the words a saver uses: what keeps this receipt on Solana, what paid for making the save,
    // and the stock account it opened, which belongs to the saver.
    const parts = [`${sol(cost.rentLamports)} keeps this receipt on Solana for good`, `${sol(cost.tipLamports)} for making the save`];
    if (cost.accountLamports > 0) parts.push(`${sol(cost.accountLamports)} opened the ${symbol} account, which is the saver’s`);
    proof.push({
      k: "Cost",
      v: `${sol(cost.totalLamports)} from ${r.kind === "vest" ? "the grant’s prepaid fees" : "the saver’s prepaid saves"}${solPrice ? ` · ≈ ${usd((cost.totalLamports / 1e9) * solPrice)} at today’s SOL price` : ""}`,
    });
    proof.push({ k: "Of which", v: parts.join(" · "), tone: "muted" });
  }
  proof.push({ k: "Measured at 7 days", v: measuredLine(r.measured7d, r.settledUnix + 7 * 86_400) });
  proof.push({ k: "Measured at 30 days", v: measuredLine(r.measured30d, r.settledUnix + 30 * 86_400) });
  if (asset) {
    const powers = [
      asset.powers.permanentDelegate ? "issuer permanent delegate" : null,
      asset.powers.pausable ? "issuer can pause" : null,
      asset.powers.hasMultiplier ? "dividends reinvested via multiplier" : null,
      !asset.powers.permanentDelegate && !asset.powers.freezeAuthority ? "no freeze authority, no delegate" : null,
      asset.kind === "metal" ? "allocated metal" : null,
    ].filter(Boolean);
    proof.push({ k: "What arrived", v: `${asset.name} (${asset.symbol}) · ${asset.issuer.name} · ${asset.issuer.wrapper}` });
    if (powers.length > 0) proof.push({ k: "Read off the mint", v: powers.join(" · ") });
  } else proof.push({ k: "What arrived", v: `An unrecognised mint, ${r.asset}`, code: true });
  proof.push({ k: `Raw units, at ${decimals} decimals`, v: r.amountRaw.toString(), code: true });
  proof.push({ k: "Recipient", v: <a href={explorerUrl("address", r.recipient)}>{r.recipient}</a>, code: true });
  proof.push(
    r.payer
      ? { k: "Payer", v: <a href={explorerUrl("address", r.payer)}>{r.payer}</a>, code: true }
      : { k: "Submitted by", v: <a href={explorerUrl("address", r.submitter)}>{short(r.submitter)}</a>, code: true },
  );
  proof.push({ k: "Receipt account", v: <a href={explorerUrl("address", r.address)}>{r.address}</a>, code: true });
  proof.push({ k: "Transaction", v: <a href={explorerUrl("tx", r.signature)}>{short(r.signature)}</a>, code: true });
  proof.push({ k: "Slot", v: r.settledSlot.toLocaleString("en-US") });
  proof.push({ k: "Release id", v: r.releaseId, code: true });

  const dollars = r.paidUsdc > 0n ? usdc(r.paidUsdc) : null;
  const disclosureLine = asset ? `${asset.disclosure}${/go down/i.test(asset.disclosure) ? "" : " Stocks go down as well as up."}` : "Scrip’s list does not name this token, so nothing is claimed about it here.";

  return (
    <main className="sp-receipt">
      <div className="sp-receipt-col">
        <ReceiptHeader tag={tag} />

        <div className="sp-rc">
          <div className="sp-rc-a">
            <Headline
              mint={asset ? r.asset : null}
              dollars={dollars ?? `${units} ${symbol}`}
              name={name}
              line={dollars ? undefined : kindWord}
              small={
                <>
                  {dollars ? `${units} ${symbol} · ` : ""}in {who}&rsquo;s wallet · <LocalTime unix={r.settledUnix} utc={stampUTC(r.settledUnix)} />
                </>
              }
            />
            <div className="sp-rc-slab">
              {isSweep ? (
                <Slab
                  record={{
                    id: r.signature,
                    paidUsd: Number(r.basisUsdc) / 1e6,
                    rate: r.rateBps / 10_000,
                    added: fromPlan.length > 0 ? { usd: sumUsd(fromPlan), by: byOf(fromPlan[0]!) } : null,
                    launch: fromLaunch.length > 0 ? { usd: sumUsd(fromLaunch), from: fromLaunch.find((m) => m.launch !== null)?.by ?? "a launch’s fees" } : null,
                  }}
                  label="Paid in"
                  amount={usdc(r.basisUsdc)}
                  width={420}
                  height={132}
                  fluid
                  title={`${usdc(r.basisUsdc)} ${atStart ? "was in the wallet when saving was turned on" : "was paid in"}; ${bps(r.rateBps)} of it, ${usdc(r.paidUsdc)}, became ${name}${
                    matches.length > 0 ? `; ${usdc(matches.reduce((n, m) => n + m.usdc, 0n))} more was added` : ""
                  }`}
                />
              ) : (
                <WholeSlab label={kindWord} amount={dollars ?? `${units} ${symbol}`} height={132} />
              )}
            </div>
            <Strip cells={strip} />
          </div>

          <div className="sp-rc-b">
            <Rows rows={rows} />
            <p className="sp-rc-disclosure">{disclosureLine}</p>
            <div className="sp-rc-actions">
              <ShareReceipt
                title={`${dollars ?? `${units} ${symbol}`} of ${name}`}
                text={
                  isSweep
                    ? `${usdc(r.paidUsdc)} of ${name}: ${bps(r.rateBps)} of ${usdc(r.basisUsdc)}, saved by itself with Scrip.`
                    : `${dollars ?? `${units} ${symbol}`} of ${name}, paid in stock with Scrip.`
                }
              />
              <details className="sp-rc-proof">
                <summary>See the proof</summary>
                <Rows rows={proof} className="is-proof" />
                <Foot />
              </details>
            </div>
            <p className="sp-rc-next">
              <Link href={`/pay/${handle ?? r.recipient}`}>Pay {who} in stock</Link>
            </p>
          </div>
        </div>
      </div>
    </main>
  );
}

function Foot() {
  return (
    <p className="sp-receipt-foot">
      <strong>This page is built from the chain, not from our database.</strong> Every figure is read from an account anyone can
      open, anchored to a transaction that settled. The 7- and 30-day lines are written by the program from the recipient&rsquo;s own
      token account.
    </p>
  );
}
