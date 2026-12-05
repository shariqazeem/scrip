"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Keypair } from "@solana/web3.js";
import { CutButton, CutLink } from "@/components/brand/cut-button";
import { walletBrowseLinks } from "@/components/save/wallets";
import { type Connected, signAndRelay, useCurveWallet } from "./wallet-flow";
import { CURVE_SAVERS } from "@/lib/paused";

type Live = { tokensRaw: string | null; stockRaw: string | null; feeBps: number; quoteReserveRaw: string; thresholdRaw: string; migrated: boolean; creator: string; creatorWaitingRaw: string | null; kind: string };

const BUYS = [5, 25, 100] as const;
const SELLS = [25, 50, 100] as const;

const units = (raw: string | null | undefined, decimals: number, dp: number) => (raw ? (Number(raw) / 10 ** decimals).toLocaleString("en-US", { maximumFractionDigits: dp }) : "0");

/**
 * BUY OR SELL A LAUNCH — buy with USDC (Jupiter turns it into the stock, the stock buys the
 * token, one approval), sell back into the curve for the stock, which stays in the seller's
 * wallet. Balances and the fee are read from the chain after every trade, never assumed, and the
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
  const [usd, setUsd] = useState<number>(25);
  const [other, setOther] = useState("");
  const [share, setShare] = useState<number>(100);
  const [live, setLive] = useState<Live | null>(null);
  const [phase, setPhase] = useState<"idle" | "wallet" | "swapping" | "building" | "signing">("idle");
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

  const isFull = live ? !live.migrated && BigInt(live.quoteReserveRaw) >= BigInt(live.thresholdRaw) : full;
  // What the server read until the first live answer, so a graduated launch never reads as a curve.
  const graduated = live ? live.migrated : migrated;
  const tokens = live?.tokensRaw ? BigInt(live.tokensRaw) : 0n;
  const sellRaw = (tokens * BigInt(share)) / 100n;

  /** POST to the builder: the transactions, a request to swap first, or why not. */
  const ask = async (body: Record<string, unknown>): Promise<{ ok: true; j: Record<string, unknown> } | { ok: false; swapFirst: boolean; why: string }> => {
    try {
      const res = await fetch("/api/curve/tx", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const j = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (res.status === 409 && j.swapFirst) return { ok: false, swapFirst: true, why: "" };
      if (!res.ok || !Array.isArray(j.transactions)) return { ok: false, swapFirst: false, why: typeof j.error === "string" ? j.error : "It could not be built." };
      return { ok: true, j };
    } catch {
      return { ok: false, swapFirst: false, why: "The network dropped the request. Nothing was sent." };
    }
  };

  /**
   * A buy in USDC that one transaction cannot carry is two approvals: the swap into the stock lands
   * first, then the buy is built for the stock really in the wallet, so each one checks clean in
   * the wallet. Never two dependent transactions under one prompt.
   */
  const go = async (c: Connected | null) => {
    setWhy(null);
    setDone(null);
    if (!c) return setPhase("wallet");
    if (tab === "sell" && sellRaw <= 0n) return setWhy(`This wallet holds no ${symbol}.`);
    setPhase("building");
    let built = await ask(tab === "buy" ? { action: "buy", owner: c.account.address, pool, usd } : { action: "sell", owner: c.account.address, pool, tokens: sellRaw.toString() });
    if (!built.ok && built.swapFirst) {
      setPhase("swapping");
      const swap = await ask({ action: "swap", owner: c.account.address, stock, usd });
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
      built = await ask({ action: "buy", owner: c.account.address, pool, stockRaw: String(swap.j.minOut) });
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
    setDone(tab === "buy" ? `Bought. ${symbol} is in your wallet.` : `Sold. The ${stockName} is in your wallet.`);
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

  const busy = phase === "swapping" || phase === "building" || phase === "signing";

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
              ${usd.toFixed(2)} <small>USDC</small>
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
          <p className="sp-cv-note">
            {graduated
              ? `Paid in USDC. Jupiter routes it to ${symbol} through its Meteora DAMM v2 pool.`
              : `Paid in USDC. Jupiter turns it into ${stockName}, which buys ${symbol}${live ? ` at the fee now, ${(live.feeBps / 100).toFixed(2)}%` : ""}.`}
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
          <p className="sp-cv-note">
            Sells {units(sellRaw.toString(), 6, 2)} {symbol} {graduated ? "through its Meteora DAMM v2 pool" : "back into the curve"}. You receive {stockName}, which stays in your wallet.
          </p>
        </>
      )}

      {owner ? (
        <p className="sp-cv-bal">
          {units(live?.tokensRaw, 6, 2)} {symbol} · {units(live?.stockRaw, 8, 6)} {stockName}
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
        {phase === "swapping" ? `1 of 2: $${usd} into ${stockName}…` : phase === "building" ? "Preparing…" : phase === "signing" ? "Waiting for your wallet…" : !connected ? "Connect a wallet" : tab === "buy" ? `Buy ${symbol}` : `Sell ${symbol}`}
      </CutButton>
    </div>
  );
}
