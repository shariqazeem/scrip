"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, TriangleAlert } from "lucide-react";
import { ConnectWallet } from "@/components/auth/connect";
import { CutButton } from "@/components/brand/cut-button";
import { Slab } from "@/components/brand/slab";
import { bps as fmtBps, sol, usd, usdAligned, usdc, usdcAligned } from "@/lib/format";
import { nameFromAddress, normalizeSlug, validateSlug } from "@/lib/handle";
import {
  DEFAULT_ALLOWANCE_USDC,
  DEFAULT_CAP_USDC,
  DEFAULT_ESCALATION_BPS,
  DEFAULT_RATE_BPS,
  DEFAULT_TOLERANCE_BPS,
  MAX_RATE_BPS,
  RATE_PRESETS_BPS,
  FIRST_SWEEP_LAMPORTS,
  SUGGESTED_FLOAT_LAMPORTS,
  SWEEP_COST_LAMPORTS,
  preview,
  sweepsCovered,
  validateRule,
} from "@/lib/rule/slice";
import { signRuleAction } from "./sign-rule";
import { CopyText } from "@/components/app/copy-text";
import { QrClient } from "@/components/pay/qr-client";
import "./rule.css";
import { useTxToast } from "@/components/toast/use-tx-toast";
import { StockLogo } from "@/components/stock/stock-logo";

type AssetOpt = { mint: string; symbol: string; name: string; label: string; singleName: boolean; xstocks: boolean; issuer: string; kind: string; disclosure?: string };
type View = {
  hasBook: boolean;
  slug: string | null;
  assetMint: string | null;
  state: string;
  rule: { enabled: boolean; rateBps: number; escalateBps: number; floorUsdc: string; capUsdc: string; toleranceBps: number } | null;
  usdcBalance: string;
  usdcExists: boolean;
  /** Rent for the USDC account the turn-on signature opens when it is missing; "0" when it exists. */
  usdcAccountRentLamports: string;
  delegatedAmount: string;
  floatLamports: string;
  sweepsCovered: number;
  /** The owner's own SOL, and what a Book plus a Handle costs on this cluster. */
  ownerLamports: string;
  openCostLamports: string;
};

/**
 * EVERY PAYMENT, IN THE SLICE. One question, "Save how much of every payment?", answered with
 * three cut buttons over the person's own slab (their last payment when there is one, an example
 * stamped EXAMPLE when there is not), the stock as a Market row, limits folded, prepaid saves,
 * and Stop. One mark-shaped button names the change.
 *
 * Validated continuously against the ranges the program enforces, so nobody pays a fee to
 * be told their rate is out of range.
 */
/** What the page shows before a wallet is connected: the question, answerable, with nothing to sign yet. */
const SIGNED_OUT: View = { hasBook: false, slug: null, assetMint: null, state: "off", rule: null, usdcBalance: "0", usdcExists: true, usdcAccountRentLamports: "0", delegatedAmount: "0", floatLamports: "0", sweepsCovered: 0, ownerLamports: "0", openCostLamports: "0" };


export function RuleEditor({
  owner,
  view: viewIn,
  assets,
  prices = {},
  solPrice = null,
  initialAsset = null,
  waits = {},
  last = null,
}: {
  owner: string | null;
  view: View | null;
  assets: AssetOpt[];
  prices?: Record<string, number>;
  /** SOL in dollars on Jupiter, for DISPLAY: what a receipt costs in money a person reads. */
  solPrice?: number | null;
  /** The stock a save's receipt asked about: "do this with every payment". */
  initialAsset?: string | null;
  /** Per mint, how long the chain's newest verifiable price has waited, when no sweep could settle now. */
  waits?: Record<string, string | null>;
  /** The wallet's own last payment that was saved automatically, from its receipt; null when there is none. */
  last?: { usd: number; when: string } | null;
}) {
  const router = useRouter();
  const view: View = viewIn ?? SIGNED_OUT;
  const r = view.rule;
  const enabled = !!r?.enabled;
  const [slug, setSlug] = useState(view.slug ?? "");
  const asked = initialAsset && assets.some((a) => a.mint === initialAsset) ? initialAsset : null;
  const [assetMint, setAssetMint] = useState(view.assetMint ?? asked ?? assets[0]?.mint ?? "");
  const [rateBps, setRateBps] = useState(r?.rateBps ?? DEFAULT_RATE_BPS);
  const [custom, setCustom] = useState(r ? !RATE_PRESETS_BPS.includes(r.rateBps as (typeof RATE_PRESETS_BPS)[number]) : false);
  const [escalate, setEscalate] = useState((r?.escalateBps ?? 0) > 0);
  const [floor, setFloor] = useState(r && Number(r.floorUsdc) > 0 ? String(Number(r.floorUsdc) / 1e6) : "");
  const [cap, setCap] = useState(r ? (Number(r.capUsdc) > 0 ? String(Number(r.capUsdc) / 1e6) : "") : String(Number(DEFAULT_CAP_USDC) / 1e6));
  const [toleranceBps, setToleranceBps] = useState(r?.toleranceBps ?? DEFAULT_TOLERANCE_BPS);
  const [allowance, setAllowance] = useState(String(Number(DEFAULT_ALLOWANCE_USDC) / 1e6));
  const [floatSol, setFloatSol] = useState(String(Number(SUGGESTED_FLOAT_LAMPORTS) / 1e9));
  const [attest, setAttest] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [why, setWhy] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [choosing, setChoosing] = useState(false);
  // The same words as the button, where a person can still see them after scrolling away.
  useTxToast(why ? "failed" : done ? "done" : busy ? "signing" : "idle", busy === "start" || busy === "enable" ? "Save every payment" : busy ? "Change your saving" : "Saving", { href: done ? `/receipt/${done}` : undefined, detail: why ?? undefined });

  // The answer survives the wallet popup: chosen signed out, kept through sign-in.
  useEffect(() => {
    if (viewIn?.hasBook) return;
    try {
      const saved = JSON.parse(sessionStorage.getItem("scrip.rule") ?? "null") as { rateBps?: number; slug?: string; assetMint?: string; custom?: boolean } | null;
      if (saved?.rateBps) setRateBps(saved.rateBps);
      if (saved?.custom) setCustom(true);
      if (saved?.slug) setSlug(saved.slug);
      if (saved?.assetMint && !asked && assets.some((a) => a.mint === saved.assetMint)) setAssetMint(saved.assetMint);
    } catch {
      // nothing saved, or storage unavailable: the defaults stand
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (view.hasBook) return;
    try {
      sessionStorage.setItem("scrip.rule", JSON.stringify({ rateBps, slug, assetMint, custom }));
    } catch {
      // storage unavailable: the choice lives in this render only
    }
  }, [rateBps, slug, assetMint, custom, view.hasBook]);

  const asset = assets.find((a) => a.mint === assetMint) ?? assets[0]!;
  // The name a person says: "S&P 500", "Nvidia". The ticker stays in the small print.
  const label = asset.label;
  const terms = useMemo(
    () => ({
      rateBps,
      escalateBps: escalate ? DEFAULT_ESCALATION_BPS : 0,
      floorUsdc: BigInt(Math.round(Number(floor || 0) * 1e6)),
      capUsdc: BigInt(Math.round(Number(cap || 0) * 1e6)),
      toleranceBps,
    }),
    [rateBps, escalate, floor, cap, toleranceBps],
  );
  const validity = validateRule(terms);
  // The slab: this wallet's own last payment, or an example that says it is one.
  const basisUsd = last?.usd ?? 250;
  const basis = BigInt(Math.round(basisUsd * 1e6));
  const example = preview(basis, terms);
  // A name is optional: an empty one is made from the address when the signature is built.
  const slugCheck = view.hasBook || slug === "" ? null : validateSlug(slug);
  const needsAttest = asset.xstocks && (!view.hasBook || view.assetMint !== asset.mint);
  // What the person changed on a savings record that already exists, so only those buttons ask.
  const assetChanged = view.hasBook && view.assetMint !== asset.mint;
  const allowanceUsdc = BigInt(Math.round(Number(allowance || 0) * 1e6));
  const floatLamports = BigInt(Math.round(Number(floatSol || 0) * 1e9));
  const termsBody = { rateBps: terms.rateBps, escalateBps: terms.escalateBps, floorUsdc: terms.floorUsdc.toString(), capUsdc: terms.capUsdc.toString(), toleranceBps: terms.toleranceBps };
  const rateChanged = !view.rule || termsBody.rateBps !== view.rule.rateBps;
  const termsChanged =
    !view.rule ||
    rateChanged ||
    termsBody.escalateBps !== view.rule.escalateBps ||
    termsBody.floorUsdc !== view.rule.floorUsdc ||
    termsBody.capUsdc !== view.rule.capUsdc ||
    termsBody.toleranceBps !== view.rule.toleranceBps;

  // CAN THIS WALLET AFFORD IT? The program moves the float with a system transfer, so a
  // wallet short by a lamport fails at simulation — and a wallet shows that as "Failed to
  // simulate the results of this request", which tells the owner nothing at all. Anyone who
  // meets that message once does not come back. Answer it here, before the wallet opens,
  // with the real numbers: rent read off this cluster, plus the float they chose, plus a
  // little for the signature.
  // Units for the preview stub, from the display price. Never rendered when absent.
  const assetPrice = prices[assetMint] ?? null;
  const FEE_HEADROOM = 100_000n;
  const ownerLamports = BigInt(view.ownerLamports || "0");
  const usdcRent = BigInt(view.usdcAccountRentLamports || "0");
  const needed = (view.hasBook ? 0n : BigInt(view.openCostLamports || "0")) + usdcRent + floatLamports + FEE_HEADROOM;
  const short = owner !== null && ownerLamports < needed ? needed - ownerLamports : 0n;
  // What starting costs, in the three parts a person can weigh: a deposit that comes back, the
  // receipts they prepay, and the one fee. None of it is Scrip's.
  const deposit = (view.hasBook ? 0n : BigInt(view.openCostLamports || "0")) + usdcRent;
  // One prepaid receipt, rounded up to what the field can hold (four decimals of SOL).
  const liteFloat = ((FIRST_SWEEP_LAMPORTS + 99_999n) / 100_000n) * 100_000n;
  const liteNeeded = deposit + liteFloat + FEE_HEADROOM;
  const receipts = (lamports: bigint) => {
    const n = sweepsCovered(lamports);
    return n === 1 ? "your first save" : `your first ${n} saves`;
  };
  // Waiting for SOL is a step, not an error: while this wallet is short, ask the server again
  // every few seconds, so the page notices the deposit the moment it lands.
  useEffect(() => {
    if (short === 0n || !owner) return;
    const timer = setInterval(() => router.refresh(), 5_000);
    return () => clearInterval(timer);
  }, [short, owner, router]);
  const [wasShort, setWasShort] = useState(false);
  useEffect(() => {
    if (short > 0n) setWasShort(true);
  }, [short]);

  async function run(label: string, body: Record<string, unknown>, message: string, then?: () => void) {
    if (!owner) return;
    setBusy(label);
    setWhy(null);
    setDone(null);
    const out = await signRuleAction(owner, body);
    setBusy(null);
    if (!out.ok) {
      if (out.why) setWhy(out.why);
      return;
    }
    setDone(message);
    router.refresh();
    then?.();
  }

  const goHome = () => setTimeout(() => router.push("/app"), 900);
  const canStart = validity.ok && (view.hasBook || slugCheck === null || slugCheck.ok) && (!needsAttest || attest) && allowanceUsdc > 0n;
  const chosenSlug = slug || (owner ? nameFromAddress(owner) : "");

  const sliceUsd = example.ok ? Number(example.value.slice) / 1e6 : null;
  const costUsd = solPrice ? (Number(SWEEP_COST_LAMPORTS) / 1e9) * solPrice : null;
  const nothingChanged = enabled && !assetChanged && !termsChanged;

  return (
    <div className="sp-rulepage">
      {/* ── the one question, on the person's own slab ───────────────────── */}
      <section className="sp-rq" aria-labelledby="sp-rq-h">
        <p className="sp-rq-over">
          <span className="sp-label">{last ? `Your last payment · ${last.when}` : "A payment"}</span>
          {last ? null : <span className="sp-stamp">Example</span>}
        </p>
        <div className="sp-rq-slab">
          <Slab
            record={{ id: `${owner ?? "rule"}:${basisUsd}`, paidUsd: basisUsd, rate: Math.min(0.5, Math.max(0.01, rateBps / 10_000)) }}
            label={last ? "Landed in your wallet" : "Lands in your wallet"}
            amount={`+${usdAligned(basisUsd)}`}
            width={360}
            height={130}
          />
        </div>
        <h2 id="sp-rq-h" className="sp-rq-h sp-wide">
          {enabled ? "You save this much of every payment" : "Save how much of every payment?"}
        </h2>
        <div className="sp-rates" role="group" aria-label="How much of every payment">
          {RATE_PRESETS_BPS.map((p) => (
            <button
              key={p}
              type="button"
              className={`sp-rate${!custom && rateBps === p ? " on" : ""}`}
              aria-pressed={!custom && rateBps === p}
              onClick={() => {
                setCustom(false);
                setRateBps(p);
              }}
            >
              {fmtBps(p)}
            </button>
          ))}
        </div>
        {custom ? (
          <label className="sp-q-slider">
            <input type="range" min={100} max={MAX_RATE_BPS} step={50} value={rateBps} className="sp-range" onChange={(e) => setRateBps(Number(e.target.value))} aria-label="Rate" />
            <span className="sp-wide">{fmtBps(rateBps)}</span>
          </label>
        ) : (
          <button type="button" className="sp-linkish sp-rq-other" onClick={() => setCustom(true)}>
            Another amount
          </button>
        )}

        <p className="sp-rq-goes">
          {example.ok ? (
            <>
              <span className="fig sp-wide">{usdcAligned(example.value.slice)}</span> <span className="say">goes into</span>
            </>
          ) : (
            <span className="say">{example.why}</span>
          )}
        </p>

        {/* ── the stock, as its Market row ───────────────────────────────── */}
        <div className="sp-mrow">
          <StockLogo mint={asset.mint} size={44} eager />
          <span className="nm">
            <strong>{label}</strong>
            <span className="px">
              {asset.symbol}
              {assetPrice !== null ? ` · ${usdAligned(assetPrice)} per ${asset.symbol}, display price` : ` · ${asset.issuer}`}
            </span>
          </span>
          <button type="button" className="sp-mrow-change" aria-expanded={choosing} onClick={() => setChoosing(!choosing)}>
            {choosing ? "Done" : "Change"}
          </button>
        </div>
        {choosing ? (
          <div className="sp-choices sp-rq-stocks">
            {assets.map((a) => (
              <button key={a.mint} type="button" className={`sp-choice${assetMint === a.mint ? " on" : ""}`} aria-pressed={assetMint === a.mint} onClick={() => setAssetMint(a.mint)} title={`${a.name} (${a.symbol})`}>
                <StockLogo mint={a.mint} size={22} />
                {a.label}
              </button>
            ))}
          </div>
        ) : null}
        <p className="sp-rq-note">
          {asset.disclosure ?? `${label} (${asset.symbol}), issued by ${asset.issuer}.`}
          {asset.singleName ? " One company is your choice, never a default." : ""}
          {asset.kind === "metal" ? " Priced in market hours, so saves wait outside them." : ""}
          {view.hasBook && view.assetMint !== asset.mint ? " Switching counts only payments that land from now." : ""}
        </p>
        {waits[asset.mint] ? (
          <p className="sp-q-wait">
            No verified price for {label} right now: the newest is {waits[asset.mint]} old. Until one returns, payments stay in your wallet as USDC.
          </p>
        ) : null}
        {needsAttest ? (
          <label className="sp-check">
            <input type="checkbox" checked={attest} onChange={(e) => setAttest(e.target.checked)} />
            <span>
              I am not a US person, and I understand that {label} here is a token issued by {asset.issuer}, which can freeze or move it, and that dividends are
              reinvested, not paid.
            </span>
          </label>
        ) : null}
        {!view.hasBook ? (
          <label className="sp-q-row">
            <span className="k sp-label">Name, optional</span>
            <span className="v">
              <span className="sp-q-at">@</span>
              <input className="sp-input" placeholder={owner ? nameFromAddress(owner) : "yourname"} value={slug} onChange={(e) => setSlug(normalizeSlug(e.target.value))} aria-label="Name, optional" />
            </span>
            <span className="note">
              {slugCheck && !slugCheck.ok ? slugCheck.why : `Your pay link: /pay/${chosenSlug || "yourname"}. Empty, Scrip makes one from your address. It cannot be changed later.`}
            </span>
          </label>
        ) : null}
      </section>

      {/* ── the one button, and what it does ─────────────────────────────── */}
      <section className="sp-q-sign">
        {!validity.ok ? (
          <p className="sp-why">
            <TriangleAlert size={14} strokeWidth={2} aria-hidden /> {validity.why}
          </p>
        ) : null}
        {owner && !nothingChanged ? (
          <p className="sp-q-trust">
            Scrip can move at most {enabled ? usdc(BigInt(view.delegatedAmount)) : usd(Number(allowance || 0))}, only into stock. Stop any time.
          </p>
        ) : null}
        {owner && !view.usdcExists && !enabled ? (
          <p className="sp-q-cost-foot">This wallet has never held USDC, so the same approval opens its USDC account: {sol(usdcRent)} of deposit that stays yours.</p>
        ) : null}
        {!owner ? (
          <div className="sp-q-connect">
            <p className="sp-q-connect-h">Connect the wallet you get paid to.</p>
            <ConnectWallet />
          </div>
        ) : !view.hasBook ? (
          <CutButton
            disabled={busy !== null || !canStart || short > 0n}
            onClick={() => void run("start", { action: "start", slug: chosenSlug, assetMint: asset.mint, termsVersion: asset.xstocks ? 1 : 0, terms: termsBody, allowanceUsdc: allowanceUsdc.toString(), floatLamports: floatLamports.toString() }, `Saving is on. Every payment from now saves ${fmtBps(rateBps)}.`, goHome)}
          >
            {busy === "start" ? "Waiting for your wallet…" : `Save ${fmtBps(rateBps)} of every payment`}
          </CutButton>
        ) : !enabled ? (
          <CutButton
            disabled={busy !== null || !canStart || short > 0n}
            onClick={() => void run("enable", { action: "enable", terms: termsBody, allowanceUsdc: allowanceUsdc.toString(), floatLamports: floatLamports.toString() }, `Saving is on. Every payment from now saves ${fmtBps(rateBps)}.`, goHome)}
          >
            {busy === "enable" ? "Waiting for your wallet…" : `Save ${fmtBps(rateBps)} of every payment`}
          </CutButton>
        ) : assetChanged ? (
          <>
            <CutButton disabled={busy !== null || (needsAttest && !attest)} onClick={() => void run("asset", { action: "asset", assetMint: asset.mint, termsVersion: asset.xstocks ? 1 : 0 }, `Now saving into ${label}.`)}>
              {busy === "asset" ? "Waiting for your wallet…" : `Save into ${label} instead`}
            </CutButton>
            {termsChanged ? (
              <button type="button" className="sp-action" disabled={busy !== null || !validity.ok} onClick={() => void run("change", { action: "change", terms: termsBody }, "Changed.", goHome)}>
                {busy === "change" ? "Waiting for your wallet…" : rateChanged ? `Change to ${fmtBps(rateBps)}` : "Save these changes"}
              </button>
            ) : null}
            {needsAttest && !attest ? <p className="sp-q-hint">Tick the box above first: saving into {label} needs your yes to what its issuer can do.</p> : null}
          </>
        ) : termsChanged ? (
          <CutButton disabled={busy !== null || !validity.ok} onClick={() => void run("change", { action: "change", terms: termsBody }, "Changed.", goHome)}>
            {busy === "change" ? "Waiting for your wallet…" : rateChanged ? `Change to ${fmtBps(rateBps)}` : "Save these changes"}
          </CutButton>
        ) : (
          <CutButton disabled>
            Saving {fmtBps(rateBps)} into {label}
          </CutButton>
        )}
        {why ? (
          <p className="sp-why is-err">
            <TriangleAlert size={14} strokeWidth={2} aria-hidden /> {why}
          </p>
        ) : null}
        {done ? (
          <p className="sp-why is-ok">
            <Check size={14} strokeWidth={2} aria-hidden /> {done}
          </p>
        ) : null}
        <p className="sp-q-fine">
          {!owner
            ? "Connecting moves nothing: it is a signature, not a transaction."
            : !view.hasBook
              ? `One approval. Starting costs ${sol(needed)}: a ${sol(deposit)} deposit that comes back if you ever stop for good, and ${sol(floatLamports)} that prepays ${receipts(floatLamports)}.`
              : enabled
                ? "A new amount counts from today; what already landed is not saved again."
                : `One approval sets the limit, prepays saves and starts saving. Your current ${usdc(BigInt(view.usdcBalance))} stays as it is.`}
        </p>
      </section>

      {/* ── limits: defaults, folded ─────────────────────────────────────── */}
      <details className="sp-q-advanced">
        <summary>
          <span>Limits</span>
          <span className="sum">
            {enabled ? `${usdc(BigInt(view.delegatedAmount))} left` : `at most ${usd(Number(allowance || 0))}`} · {cap ? `${usd(Number(cap))} a payment` : "no cap a payment"}
            {floor ? ` · keep ${usd(Number(floor))}` : ""}
          </span>
        </summary>
        <div className="sp-q-advanced-body">
          <div className="sp-q-row">
            <span className="k sp-label">Limit</span>
            <span className="v">
              <span className="sp-input-wrap">
                <span className="sp-input-prefix">$</span>
                <input className="sp-input is-mono" inputMode="decimal" aria-label="Limit, in dollars" value={allowance} onChange={(e) => setAllowance(e.target.value.replace(/[^0-9.]/g, ""))} />
              </span>
              {enabled ? (
                <button type="button" className="sp-action" disabled={busy !== null} onClick={() => void run("allowance", { action: "allowance", allowanceUsdc: allowanceUsdc.toString() }, "Limit set.")}>
                  {busy === "allowance" ? "Waiting…" : `Set the limit to ${usd(Number(allowance || 0))}`}
                </button>
              ) : null}
            </span>
            <span className="note">
              The most Scrip can ever move from this wallet in total, only into stock in this same wallet. Used up, saving pauses until you approve a new limit;
              Scrip cannot raise it for you.
            </span>
          </div>
          <label className="sp-q-row">
            <span className="k sp-label">Most per payment</span>
            <span className="v">
              <span className="sp-input-wrap">
                <span className="sp-input-prefix">$</span>
                <input className="sp-input is-mono" inputMode="decimal" placeholder="none" value={cap} onChange={(e) => setCap(e.target.value.replace(/[^0-9.]/g, ""))} />
              </span>
            </span>
            <span className="note">The most of one payment that counts. A large move between your own wallets is not saved in full.</span>
          </label>
          <label className="sp-q-row">
            <span className="k sp-label">Keep at least</span>
            <span className="v">
              <span className="sp-input-wrap">
                <span className="sp-input-prefix">$</span>
                <input className="sp-input is-mono" inputMode="decimal" placeholder="none" value={floor} onChange={(e) => setFloor(e.target.value.replace(/[^0-9.]/g, ""))} />
              </span>
            </span>
            <span className="note">Saving never takes your USDC below this.</span>
          </label>
          <label className="sp-q-row">
            <span className="k sp-label">Price protection</span>
            <span className="v">
              <input type="range" min={50} max={300} step={10} value={toleranceBps} className="sp-range" onChange={(e) => setToleranceBps(Number(e.target.value))} aria-label="Price protection" />
              <span className="sp-wide">{fmtBps(toleranceBps)}</span>
            </span>
            <span className="note">How far below the verified price a save may fill. A worse fill undoes the whole save, and only you can loosen it.</span>
          </label>
          <label className="sp-check">
            <input type="checkbox" checked={escalate} onChange={(e) => setEscalate(e.target.checked)} />
            <span>Add 1% every three months, up to 50%. You can turn this off any time.</span>
          </label>
          {enabled ? <p className="sp-q-hint">Per-payment limits, price protection and the rise are saved with the button above.</p> : null}
        </div>
      </details>

      {/* ── prepaid saves ────────────────────────────────────────────────── */}
      <details className="sp-q-advanced" open={short > 0n}>
        <summary>
          <span>Prepaid saves</span>
          <span className="sum">{view.hasBook ? `${view.sweepsCovered} left` : `${receipts(floatLamports)}`}</span>
        </summary>
        <div className="sp-q-advanced-body">
          <div className="sp-q-row">
            <span className="k sp-label">Prepay, in SOL</span>
            <span className="v">
              <span className="sp-input-wrap">
                <span className="sp-input-prefix">◎</span>
                <input className="sp-input is-mono" inputMode="decimal" aria-label="Prepaid for saves, in SOL" value={floatSol} onChange={(e) => setFloatSol(e.target.value.replace(/[^0-9.]/g, ""))} />
              </span>
              {enabled ? (
                <button type="button" className="sp-action" disabled={busy !== null} onClick={() => void run("float", { action: "float", lamports: floatLamports.toString() }, "More saves prepaid.")}>
                  {busy === "float" ? "Waiting…" : `Prepay more saves (${sol(floatLamports)})`}
                </button>
              ) : null}
            </span>
            <span className="note">
              Each automatic save costs {sol(SWEEP_COST_LAMPORTS)}
              {costUsd !== null ? `, about ${usd(costUsd)}` : ""}: a small fee, and a deposit for its receipt, which stays on chain.
              {costUsd !== null && sliceUsd ? ` On this ${usdAligned(basisUsd)} payment that is ${((costUsd / sliceUsd) * 100).toFixed(1)}% of the ${usdAligned(sliceUsd)} saved.` : ""} Scrip waits
              until there is at least $2 to save, so small payments become one save. None of it goes to Scrip, and what is unused comes back when you stop.
            </span>
          </div>
          {!view.hasBook && owner !== null ? (
            <div className="sp-q-cost">
              <p className="sp-q-cost-head">
                <span className="sp-label">What starting costs</span> <span className="sp-wide">{sol(needed)}</span>
              </p>
              <p className="sp-q-cost-row">
                <strong>{sol(BigInt(view.openCostLamports))}</strong> a deposit that opens your savings record and its name. It comes back if you ever close them.
              </p>
              {usdcRent > 0n ? (
                <p className="sp-q-cost-row">
                  <strong>{sol(usdcRent)}</strong> a deposit for your USDC account, opened in the same approval: yours, like any token account.
                </p>
              ) : null}
              <p className="sp-q-cost-row">
                <strong>{sol(floatLamports)}</strong> prepaid for {receipts(floatLamports)}.
              </p>
            </div>
          ) : null}
          {short > 0n ? (
            <section className="sp-q-fund" aria-live="polite">
              <p className="sp-q-fund-h">
                <span>{ownerLamports === 0n ? "This wallet has no SOL yet" : "This wallet needs a little more SOL"}</span>
                <span className="sp-wide">
                  add {sol(short)}
                  {solPrice ? <span className="sp-q-fund-usd"> about {usd((Number(short) / 1e9) * solPrice)}</span> : null}
                </span>
              </p>
              <p className="sp-q-fund-p">Solana asks for a small deposit before anything is created in your name, and your first saves are prepaid. None of it is paid to Scrip.</p>
              <div className="sp-q-fund-rows">
                {deposit > 0n ? (
                  <p>
                    <strong>{sol(deposit)}</strong>
                    <span>deposit for your savings record{usdcRent > 0n ? ", its name and your USDC account" : " and its name"}. It comes back if you ever close them.</span>
                  </p>
                ) : null}
                <p>
                  <strong>{sol(floatLamports)}</strong>
                  <span>prepaid for {receipts(floatLamports)}. What is unused, you can withdraw at any time.</span>
                </p>
                <p>
                  <strong>{sol(FEE_HEADROOM)}</strong>
                  <span>the network fee for the one approval.</span>
                </p>
              </div>
              <div className="sp-q-fund-send">
                <div className="sp-q-fund-where">
                  <p className="sp-label">Send SOL to this wallet</p>
                  <p className="sp-q-fund-addr">{owner}</p>
                  <CopyText text={owner ?? ""} label="Copy address" />
                  <p className="sp-q-fund-watch">Waiting for SOL. This page checks every few seconds.</p>
                </div>
                <QrClient
                  text={`solana:${owner}?amount=${(Math.ceil(Number(short) / 1e5) / 1e4).toFixed(4)}&label=${encodeURIComponent("Scrip")}&message=${encodeURIComponent("Deposit to start saving")}`}
                  size={132}
                  label={`Send ${sol(short)} to this wallet with a phone wallet`}
                />
              </div>
              {floatLamports > liteFloat ? (
                <p className="sp-q-fund-lite">
                  Short on SOL?{" "}
                  <button type="button" className="sp-q-fund-link" onClick={() => setFloatSol((Number(liteFloat) / 1e9).toFixed(4))}>
                    Prepay one save instead
                  </button>
                  , and starting needs {sol(liteNeeded)}. You can add more later.
                </p>
              ) : null}
            </section>
          ) : owner && wasShort && !enabled ? (
            <p className="sp-q-fund-ready">SOL arrived. You can start saving.</p>
          ) : null}
        </div>
      </details>

      {/* ── stop ─────────────────────────────────────────────────────────── */}
      {owner && enabled ? (
        <section className="sp-q-stop" id="stop" aria-labelledby="sp-q-stop-h">
          <div>
            <h2 id="sp-q-stop-h" className="sp-label">
              Stop
            </h2>
            <p>
              Your stock stays in your wallet, and Scrip can no longer move your USDC. To take back your prepaid SOL too, <Link href="/app/settings">stop in Settings</Link>.
            </p>
          </div>
          <button type="button" className="sp-action" disabled={busy !== null} onClick={() => void run("disable", { action: "disable" }, "Stopped. Your stock stays in your wallet, and Scrip can no longer move your USDC.", goHome)}>
            {busy === "disable" ? "Waiting…" : "Stop saving"}
          </button>
        </section>
      ) : null}
    </div>
  );
}
