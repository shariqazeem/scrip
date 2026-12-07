"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Keypair } from "@solana/web3.js";
import { CutButton, CutLink } from "@/components/brand/cut-button";
import { walletBrowseLinks } from "@/components/save/wallets";
import { type Connected, signAndRelay, useCurveWallet } from "./wallet-flow";
import { CURVE_SAVERS } from "@/lib/paused";

type Live = {
  tokensRaw: string | null;
  stockRaw: string | null;
  lamports: string | null;
  usdcRaw: string | null;
  solUsd: number | null;
  feeBps: number;
  quoteReserveRaw: string;
  thresholdRaw: string;
  migrated: boolean;
  creator: string;
  creatorWaitingRaw: string | null;
  kind: string;
};

/** What a buy would deliver, as `/api/curve/quote/<pool>` answers it (`lib/curve/quote.ts`). */
type Quoted = {
  tokensRaw: string;
  tokensMinRaw: string;
  stockIntoCurveRaw: string;
  stockMarginRaw: string;
  feePct: number | null;
  feeMaxPct: number | null;
  priceMovePct: number;
  partial: boolean;
  graduated: boolean;
};

/** A buy that moves the price more than this says so in words, above the button. */
const BIG_MOVE_PCT = 10;

const BUYS = [5, 25, 100] as const;
const SELLS = [25, 50, 100] as const;

const units = (raw: string | null | undefined, decimals: number, dp: number) => (raw ? (Number(raw) / 10 ** decimals).toLocaleString("en-US", { maximumFractionDigits: dp }) : "0");
/** A launch's token (six decimals): whole tokens once there are a thousand, two places below. */
const tokenCount = (raw: string) => {
  const n = Number(raw) / 1e6;
  return n.toLocaleString("en-US", { maximumFractionDigits: n >= 1000 ? 0 : 2 });
};
const pctText = (n: number) => `${n >= 10 ? n.toFixed(1) : n.toFixed(2)}%`;

/**
 * BUY OR SELL A LAUNCH — buy with SOL or USDC (Jupiter turns it into the stock, the stock buys
 * the token, one approval), sell back into the curve for SOL (the stock goes on into SOL in the
 * same approval) or for the stock, which stays in the seller's wallet. Amounts are dollars; paid
 * in SOL, the page shows the SOL beside them at Jupiter's price and the wallet shows it exactly.
 * Most people who buy a new token hold SOL, so SOL comes first. Balances and the fee are read
 * from the chain after every trade, never assumed, and the
 * page around it (the progress to graduation, what waits for savers) is re-read the moment a
 * trade lands or the curve changes, so nobody has to reload to see 100%.
 *
 * A FULL CURVE cannot be traded: it graduates. Meteora's own service graduates a stock-priced
 * curve worth $750 or more by itself; a smaller one (a demonstration, or a first-preset curve whose
 * stock has fallen since 10 October) waits for anyone to do it,
 * so the panel offers exactly that, in one approval, instead of a buy that would be refused.
 */
export function TradePanel({
  pool,
  symbol,
  stock,
  stockName,
  cluster,
  kind,
  savers,
  full,
  migrated,
}: {
  pool: string;
  symbol: string;
  stock: string;
  stockName: string;
  cluster: string;
  /** The launch's config kind (`CurveKind`): a string here so the preset's SDK stays out of the browser. */
  kind: string;
  /** Whether savers share this launch's fees (not when its launcher kept them all). */
  savers: boolean;
  full: boolean;
  migrated: boolean;
}) {
  const router = useRouter();
  const { wallets, connected, choose } = useCurveWallet();
  const [tab, setTab] = useState<"buy" | "sell">("buy");
  const [pay, setPay] = useState<"sol" | "usdc">("sol");
  const [receive, setReceive] = useState<"sol" | "stock">("sol");
  const [usd, setUsd] = useState<number>(25);
  const [other, setOther] = useState("");
  const [share, setShare] = useState<number>(100);
  const [live, setLive] = useState<Live | null>(null);
  const [phase, setPhase] = useState<"idle" | "wallet" | "swapping" | "selling" | "converting" | "building" | "signing">("idle");
  const [why, setWhy] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const owner = connected?.account.address ?? null;

  const refresh = useCallback(async () => {
    const q = owner ? `?owner=${owner}` : "";
    const res = await fetch(`/api/curve/state/${pool}${q}`, { cache: "no-store" }).catch(() => null);
    if (res?.ok) setLive((await res.json()) as Live);
  }, [owner, pool]);
  useEffect(() => {
    void refresh();
    const t = setInterval(() => void refresh(), 15_000);
    return () => clearInterval(t);
  }, [refresh]);

  // The curve moved (anyone's trade, a graduation by Meteora or by someone else): re-read the page.
  const seen = useRef<string | null>(null);
  useEffect(() => {
    if (!live) return;
    const key = `${live.quoteReserveRaw}:${live.migrated}`;
    if (seen.current !== null && seen.current !== key) router.refresh();
    seen.current = key;
  }, [live, router]);

  // Pay with what the wallet can pay with: SOL, unless its SOL cannot cover the amount and its USDC
  // can. Decided once per wallet, from its first balances, and never over the buyer's own choice.
  const picked = useRef<string | null>(null);
  const touched = useRef(false);
  useEffect(() => {
    if (!owner || picked.current === owner || touched.current || live?.lamports == null || !live.solUsd) return;
    picked.current = owner;
    const solDollars = (Number(live.lamports) / 1e9) * live.solUsd;
    const usdcDollars = Number(live.usdcRaw ?? "0") / 1e6;
    if (solDollars < usd + 1 && usdcDollars >= usd) setPay("usdc");
  }, [owner, live, usd]);

  const isFull = live ? !live.migrated && BigInt(live.quoteReserveRaw) >= BigInt(live.thresholdRaw) : full;

  // What this buy would deliver, quoted before any wallet opens: again whenever the amount, the
  // payment or the curve changes, a moment after the last click so clicking through costs one quote.
  const quoteKey = `${usd}|${pay}`;
  const [quote, setQuote] = useState<{ key: string; q: Quoted | null; why: string | null } | null>(null);
  const reserve = live?.quoteReserveRaw ?? null;
  // Prices move while a page sits open: the quote is asked again every half-minute, in place.
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setTick((x) => x + 1), 30_000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    if (tab !== "buy" || isFull || usd < 1) return;
    let stale = false;
    const t = setTimeout(async () => {
      const res = await fetch(`/api/curve/quote/${pool}?usd=${usd}&pay=${pay}`, { cache: "no-store" }).catch(() => null);
      const j = res ? ((await res.json().catch(() => null)) as (Quoted & { error?: string }) | null) : null;
      if (stale) return;
      if (res?.ok && j && typeof j.tokensRaw === "string") setQuote({ key: quoteKey, q: j, why: null });
      else setQuote({ key: quoteKey, q: null, why: j?.error ?? "It couldn't be quoted just now." });
    }, 350);
    return () => {
      stale = true;
      clearTimeout(t);
    };
  }, [tab, isFull, usd, pay, pool, quoteKey, reserve, tick]);
  // What the server read until the first live answer, so a graduated launch never reads as a curve.
  const graduated = live ? live.migrated : migrated;
  const tokens = live?.tokensRaw ? BigInt(live.tokensRaw) : 0n;
  const sellRaw = (tokens * BigInt(share)) / 100n;

  /** POST to the builder: the transactions, a request to swap or sell first, or why not. */
  const ask = async (body: Record<string, unknown>): Promise<{ ok: true; j: Record<string, unknown> } | { ok: false; swapFirst: boolean; sellFirst: boolean; why: string }> => {
    try {
      const res = await fetch("/api/curve/tx", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const j = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (res.status === 409 && (j.swapFirst || j.sellFirst)) return { ok: false, swapFirst: Boolean(j.swapFirst), sellFirst: Boolean(j.sellFirst), why: "" };
      if (!res.ok || !Array.isArray(j.transactions)) return { ok: false, swapFirst: false, sellFirst: false, why: typeof j.error === "string" ? j.error : "It could not be built." };
      return { ok: true, j };
    } catch {
      return { ok: false, swapFirst: false, sellFirst: false, why: "The network dropped the request. Nothing was sent." };
    }
  };

  /** The stock this wallet holds now, read from the chain, or null when it could not be read. */
  const stockHeld = async (address: string): Promise<bigint | null> => {
    const res = await fetch(`/api/curve/state/${pool}?owner=${address}`, { cache: "no-store" }).catch(() => null);
    if (!res?.ok) return null;
    const j = (await res.json().catch(() => null)) as Live | null;
    if (!j) return null;
    setLive(j);
    return j.stockRaw === null ? null : BigInt(j.stockRaw);
  };

  /**
   * A buy that one transaction cannot carry is two approvals: the swap into the stock lands first,
   * then the buy is built for the stock really in the wallet, so each one checks clean in the
   * wallet. A sale into SOL that one cannot carry is the same the other way: the sale for the stock
   * lands first, then exactly the stock it paid (read from the chain before and after) goes into
   * SOL. Never two dependent transactions under one prompt.
   */
  const go = async (c: Connected | null) => {
    setWhy(null);
    setDone(null);
    if (!c) return setPhase("wallet");
    if (tab === "sell" && sellRaw <= 0n) return setWhy(`This wallet holds no ${symbol}.`);
    const address = c.account.address;
    setPhase("building");
    let built = await ask(tab === "buy" ? { action: "buy", owner: address, pool, usd, pay } : { action: "sell", owner: address, pool, tokens: sellRaw.toString(), to: receive });
    if (!built.ok && built.sellFirst) {
      const before = await stockHeld(address);
      setPhase("selling");
      const sale = await ask({ action: "sell", owner: address, pool, tokens: sellRaw.toString(), to: "stock" });
      if (!sale.ok) {
        setPhase("idle");
        return setWhy(sale.why);
      }
      const sold = await signAndRelay(c, cluster, sale.j.transactions as string[]);
      if (!sold.ok) {
        setPhase("idle");
        return setWhy(sold.why || null);
      }
      const after = await stockHeld(address);
      const arrived = before !== null && after !== null && after > before ? after - before : BigInt(String(sale.j.stockMin ?? "0"));
      setPhase("converting");
      built = await ask({ action: "tosol", owner: address, stock, stockRaw: arrived.toString() });
      if (!built.ok) {
        setPhase("idle");
        router.refresh();
        return setWhy(`${built.why} The sale went through: the ${stockName} is in your wallet.`);
      }
    }
    if (!built.ok && built.swapFirst) {
      setPhase("swapping");
      const swap = await ask({ action: "swap", owner: address, stock, usd, pay });
      if (!swap.ok) {
        setPhase("idle");
        return setWhy(swap.why);
      }
      const sent = await signAndRelay(c, cluster, swap.j.transactions as string[]);
      if (!sent.ok) {
        setPhase("idle");
        return setWhy(sent.why || null);
      }
      setPhase("building");
      built = await ask({ action: "buy", owner: address, pool, stockRaw: String(swap.j.minOut) });
      if (!built.ok) {
        setPhase("idle");
        await refresh();
        return setWhy(`${built.why} Your $${usd} is ${stockName} in your wallet now.`);
      }
    }
    if (!built.ok) {
      setPhase("idle");
      return setWhy(built.why);
    }
    setPhase("signing");
    const sent = await signAndRelay(c, cluster, built.j.transactions as string[]);
    setPhase("idle");
    await refresh();
    if (!sent.ok) return setWhy(sent.why || null);
    router.refresh();
    setDone(tab === "buy" ? `Bought. ${symbol} is in your wallet.` : receive === "sol" ? "Sold. The SOL is in your wallet." : `Sold. The ${stockName} is in your wallet.`);
  };

  /**
   * Graduate a full curve: two position keys made here (they sign after the wallet, like a
   * launch's mint), one approval, the new pool's accounts paid by this wallet.
   */
  const graduate = async (c: Connected | null) => {
    setWhy(null);
    setDone(null);
    if (!c) return setPhase("wallet");
    setPhase("building");
    const first = Keypair.generate();
    const second = Keypair.generate();
    const built = await ask({ action: "graduate", owner: c.account.address, pool, firstNft: first.publicKey.toBase58(), secondNft: second.publicKey.toBase58() });
    if (!built.ok) {
      setPhase("idle");
      await refresh();
      return setWhy(built.why);
    }
    setPhase("signing");
    const sent = await signAndRelay(c, cluster, built.j.transactions as string[], [first, second]);
    setPhase("idle");
    await refresh();
    if (!sent.ok) return setWhy(sent.why || null);
    router.refresh();
    setDone(`Graduated. ${symbol} now trades in its Meteora DAMM v2 pool, every position locked for good.`);
  };

  const busy = phase === "swapping" || phase === "selling" || phase === "converting" || phase === "building" || phase === "signing";
  const paysWith = pay === "sol" ? "SOL" : "USDC";
  // Dollars first; paid in SOL, the SOL beside them at the price the builder converts at.
  const inSol = live?.solUsd ? `≈ ${(usd / live.solUsd).toLocaleString("en-US", { maximumFractionDigits: 4 })} SOL` : "in SOL";
  // Signed out there is no amount yet: the note says what a sale does, not "0".
  const selling = owner ? `${units(sellRaw.toString(), 6, 2)} ${symbol}` : `your ${symbol}`;

  /** The launcher's share of the fees, claimed to their own wallet in one approval. */
  const claim = async (c: Connected | null) => {
    setWhy(null);
    setDone(null);
    if (!c) return setPhase("wallet");
    setPhase("building");
    const built = await ask({ action: "claim", owner: c.account.address, pool });
    if (!built.ok) {
      setPhase("idle");
      return setWhy(built.why);
    }
    setPhase("signing");
    const sent = await signAndRelay(c, cluster, built.j.transactions as string[]);
    setPhase("idle");
    await refresh();
    if (!sent.ok) return setWhy(sent.why || null);
    router.refresh();
    setDone(built.j.toSavers ? `Sent. Your share of the fees is in the ${stockName} Plan, for savers.` : `Claimed. Your share is ${stockName} in your wallet.`);
  };
  const mine = owner && live && live.creator === owner;
  const waiting = mine && live?.creatorWaitingRaw ? BigInt(live.creatorWaitingRaw) : 0n;
  const launcherRow = mine ? (
    <div className="sp-cv-mine">
      <span className="k">{live?.kind === "demonstration" && CURVE_SAVERS ? "Your position's share of the fees" : "Your share of the fees"}</span>
      <span className="v">{waiting > 0n ? `${units(waiting.toString(), 8, 6)} ${stockName} waiting` : "none waiting yet"}</span>
      {waiting > 0n ? (
        <CutButton quiet small inline disabled={busy} onClick={() => claim(connected)}>
          {phase === "building" ? "Preparing…" : phase === "signing" ? "Waiting for your wallet…" : live?.kind === "demonstration" && CURVE_SAVERS ? "Send it to savers" : "Claim to your wallet"}
        </CutButton>
      ) : null}
    </div>
  ) : null;

  if (isFull) {
    return (
      <div className="sp-cv-trade">
        <p className="sp-cv-full">The curve is full.</p>
        <p className="sp-cv-note">
          {kind !== "demonstration"
            ? `Meteora's own service graduates a stock-priced curve worth $750 or more by itself, into a Meteora DAMM v2 pool where trading continues, usually within minutes. Until it does, anyone can graduate it here: your wallet pays about 0.025 SOL for the new pool's accounts.`
            : `A demonstration is smaller than the $750 Meteora's own service graduates by itself, so anyone can graduate it here, in one approval: your wallet pays about 0.025 SOL for the new pool's accounts.`}{" "}
          Every position in the new pool is locked for good{savers ? ", and its fees keep reaching savers" : ""}.
        </p>
        {phase === "wallet" && !connected ? (
          wallets.length > 0 ? (
            <div className="sp-cv-wallets">
              {wallets.map((w) => (
                <CutButton
                  key={w.name}
                  quiet
                  small
                  inline
                  onClick={async () => {
                    const c = await choose(w);
                    if (typeof c === "string") return setWhy(c || null);
                    void graduate(c);
                  }}
                >
                  {w.name}
                </CutButton>
              ))}
            </div>
          ) : (
            <div className="sp-cv-wallets">
              {walletBrowseLinks(typeof window === "undefined" ? "https://scrip.work/curve" : window.location.href).map((l) => (
                <CutLink key={l.name} quiet small inline href={l.href}>
                  Open in {l.name}
                </CutLink>
              ))}
            </div>
          )
        ) : null}
        {launcherRow}
        {why ? <p className="sp-cv-err">{why}</p> : null}
        {done ? <p className="sp-cv-done">{done}</p> : null}
        <CutButton disabled={busy} onClick={() => graduate(connected)}>
          {phase === "building" ? "Preparing the graduation…" : phase === "signing" ? "Waiting for your wallet…" : !connected ? "Connect a wallet" : `Graduate ${symbol}`}
        </CutButton>
      </div>
    );
  }

  return (
    <div className="sp-cv-trade">
      <div className="sp-cv-tabs" role="tablist" aria-label="Buy or sell">
        {(["buy", "sell"] as const).map((t) => (
          <button key={t} type="button" role="tab" aria-selected={tab === t} className={`sp-cv-tab${tab === t ? " is-on" : ""}`} onClick={() => setTab(t)}>
            {t === "buy" ? "Buy" : "Sell"}
          </button>
        ))}
      </div>

      {tab === "buy" ? (
        <>
          <div className="sp-cv-pay">
            <span className="k">You pay</span>
            <span className="v">
              ${usd.toFixed(2)} <small>{pay === "sol" ? inSol : "USDC"}</small>
            </span>
          </div>
          <div className="sp-cv-amounts">
            {BUYS.map((a) => (
              <button
                key={a}
                type="button"
                aria-pressed={usd === a && !other}
                className={`sp-cv-amount${usd === a && !other ? " is-on" : ""}`}
                onClick={() => {
                  setUsd(a);
                  setOther("");
                }}
              >
                ${a}
              </button>
            ))}
            <input
              className="sp-cv-input is-amount"
              aria-label="Another amount, in dollars"
              inputMode="decimal"
              placeholder="$ other"
              value={other}
              onChange={(e) => {
                const raw = e.target.value.replace(/[^0-9.]/g, "");
                setOther(raw);
                const v = Number(raw);
                if (Number.isFinite(v) && v > 0) setUsd(Math.min(10_000, v));
              }}
            />
          </div>
          <div className="sp-cv-with" role="group" aria-label="Pay with">
            <span className="k">Pay with</span>
            {(["sol", "usdc"] as const).map((p) => (
              <button
                key={p}
                type="button"
                aria-pressed={pay === p}
                className={`sp-cv-amount${pay === p ? " is-on" : ""}`}
                onClick={() => {
                  touched.current = true;
                  setPay(p);
                }}
              >
                {p === "sol" ? "SOL" : "USDC"}
              </button>
            ))}
          </div>
          <BuyQuote
            quoted={usd < 1 ? { q: null, why: "A buy is at least $1." } : quote?.key === quoteKey ? quote : null}
            usd={usd}
            symbol={symbol}
            stockName={stockName}
            graduated={graduated}
          />
          <p className="sp-cv-note">
            {graduated
              ? `Paid in ${paysWith}. Jupiter routes it to ${symbol} through its Meteora DAMM v2 pool.`
              : `Paid in ${paysWith}. Jupiter turns it into ${stockName}, which buys ${symbol} on its curve.`}
          </p>
        </>
      ) : (
        <>
          <div className="sp-cv-pay">
            <span className="k">You sell</span>
            <span className="v">
              {share}% <small>of your {symbol}</small>
            </span>
          </div>
          <div className="sp-cv-amounts">
            {SELLS.map((p) => (
              <button key={p} type="button" aria-pressed={share === p} className={`sp-cv-amount${share === p ? " is-on" : ""}`} onClick={() => setShare(p)}>
                {p}%
              </button>
            ))}
          </div>
          <div className="sp-cv-with" role="group" aria-label="You get">
            <span className="k">You get</span>
            {(["sol", "stock"] as const).map((r) => (
              <button key={r} type="button" aria-pressed={receive === r} className={`sp-cv-amount${receive === r ? " is-on" : ""}`} onClick={() => setReceive(r)}>
                {r === "sol" ? "SOL" : stockName}
              </button>
            ))}
          </div>
          <p className="sp-cv-note">
            {receive === "sol"
              ? graduated
                ? `Sells ${selling} through its Meteora DAMM v2 pool, and Jupiter pays you in SOL.`
                : `Sells ${selling} back into the curve, and Jupiter turns the ${stockName} into SOL. About 0.5% of it stays in your wallet as ${stockName}.`
              : `Sells ${selling} ${graduated ? "through its Meteora DAMM v2 pool" : "back into the curve"}. You receive ${stockName}, which stays in your wallet.`}
          </p>
        </>
      )}

      {owner ? (
        <p className="sp-cv-bal">
          {units(live?.tokensRaw, 6, 2)} {symbol} · {units(live?.lamports, 9, 4)} SOL
          {tab === "buy" && pay === "usdc" ? ` · ${units(live?.usdcRaw, 6, 2)} USDC` : ""} · {units(live?.stockRaw, 8, 6)} {stockName}
        </p>
      ) : null}

      {phase === "wallet" && !connected ? (
        wallets.length > 0 ? (
          <div className="sp-cv-wallets">
            {wallets.map((w) => (
              <CutButton
                key={w.name}
                quiet
                small
                inline
                onClick={async () => {
                  const c = await choose(w);
                  if (typeof c === "string") return setWhy(c || null);
                  setPhase("idle");
                }}
              >
                {w.name}
              </CutButton>
            ))}
          </div>
        ) : (
          <div className="sp-cv-wallets">
            {walletBrowseLinks(typeof window === "undefined" ? "https://scrip.work/curve" : window.location.href).map((l) => (
              <CutLink key={l.name} quiet small inline href={l.href}>
                Open in {l.name}
              </CutLink>
            ))}
          </div>
        )
      ) : null}

      {launcherRow}
      {why ? <p className="sp-cv-err">{why}</p> : null}
      {done ? <p className="sp-cv-done">{done}</p> : null}

      <CutButton disabled={busy} onClick={() => go(connected)}>
        {phase === "swapping"
          ? `1 of 2: $${usd} into ${stockName}…`
          : phase === "selling"
            ? `1 of 2: selling ${symbol}…`
            : phase === "converting"
              ? `2 of 2: ${stockName} into SOL…`
              : phase === "building"
                ? "Preparing…"
                : phase === "signing"
                  ? "Waiting for your wallet…"
                  : !connected
                    ? "Connect a wallet"
                    : tab === "buy"
                      ? `Buy ${symbol}`
                      : `Sell ${symbol}`}
      </CutButton>
    </div>
  );
}

/**
 * THE QUOTE, under the amount: what the buy is expected to deliver, the least it accepts, how far
 * it moves the price and the fee it pays, read from the curve before the wallet opens. While a
 * new amount is being quoted the rows keep their place with a rule where the figure goes.
 */
function BuyQuote({
  quoted,
  usd,
  symbol,
  stockName,
  graduated,
}: {
  quoted: { q: Quoted | null; why: string | null } | null;
  usd: number;
  symbol: string;
  stockName: string;
  graduated: boolean;
}) {
  const q = quoted?.q ?? null;
  if (quoted && !q) return <p className="sp-cv-quote-why">No quote for this amount. {quoted.why}</p>;
  const bar = <span className="sp-cv-quote-bar" aria-hidden="true" />;
  const into = q ? Number(q.stockIntoCurveRaw) : 0;
  const margin = q ? Number(q.stockMarginRaw) : 0;
  // The route's stock above its guaranteed minimum stays in the wallet; in dollars, its share of the amount.
  const marginUsd = q && into + margin > 0 ? (usd * margin) / (into + margin) : 0;
  const move = q ? q.priceMovePct : 0;
  return (
    <div className="sp-cv-quote" aria-live="polite" aria-busy={!q}>
      <dl>
        <div className="r is-big">
          <dt>You get</dt>
          <dd>{q ? `≈ ${tokenCount(q.tokensRaw)} ${symbol}` : bar}</dd>
        </div>
        <div className="r">
          <dt>At least</dt>
          <dd>
            {q ? (
              <>
                {tokenCount(q.tokensMinRaw)} <small>or the buy is refused</small>
              </>
            ) : (
              bar
            )}
          </dd>
        </div>
        <div className="r">
          <dt>{graduated ? "Price impact" : "Price moves"}</dt>
          <dd>
            {q ? (
              <>
                +{pctText(move)} <small>on this buy</small>
              </>
            ) : (
              bar
            )}
          </dd>
        </div>
        {graduated ? null : (
          <div className="r">
            <dt>Fee</dt>
            <dd>
              {q && q.feePct !== null ? (
                <>
                  {q.feePct.toFixed(2)}%{q.feeMaxPct !== null ? <small> up to {q.feeMaxPct.toFixed(2)}% when trading is busy</small> : null}
                </>
              ) : (
                bar
              )}
            </dd>
          </div>
        )}
      </dl>
      {q && move > BIG_MOVE_PCT ? <p className="w">A small curve: every buy moves its price a lot, and every sale too.</p> : null}
      {q && q.partial ? (
        <p className="s">The curve fills before taking all of it. What it can&rsquo;t take stays in your wallet as {stockName}.</p>
      ) : q && marginUsd >= 0.01 ? (
        <p className="s">
          About ${marginUsd.toFixed(2)} arrives as {stockName} and stays in your wallet: the route&rsquo;s margin.
        </p>
      ) : null}
    </div>
  );
}
