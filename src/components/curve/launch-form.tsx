"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Keypair } from "@solana/web3.js";
import { FEE_CHOICES, type FeeChoice, feeToProblem } from "@/lib/curve/choice";
import { CutButton, CutLink } from "@/components/brand/cut-button";
import { DESCRIPTION_MAX, checkWords } from "@/lib/curve/content";
import { launchNameProblem } from "@/lib/curve/names";
import { walletBrowseLinks } from "@/components/save/wallets";
import { StockLogo } from "@/components/stock/stock-logo";
import { squareLogo } from "./square-logo";
import { type Connected, signAndRelay, useCurveWallet } from "./wallet-flow";
import { CURVE_SAVERS } from "@/lib/paused";

/** What one fee choice means in one stock, said by the server from the preset and today's price. */
export type ChoiceInfo = {
  readonly slice: LaunchSlice;
  /** How big the curve is: where it starts and graduates. */
  readonly size: string;
  /** How long its opening fee lasts: a minute since 6 December 2026, an hour on the first preset. */
  readonly rush: "minute" | "hour";
};

export type LaunchStock = {
  readonly symbol: string;
  readonly mint: string;
  readonly name: string;
  readonly issuer: string;
  /** Each choice this stock offers now; one without its config on chain is absent. */
  readonly choices: Readonly<Partial<Record<FeeChoice, ChoiceInfo>>>;
};

const shortKey = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;

const FIRST_BUYS = [0, 5, 25, 100] as const;

/**
 * LAUNCH A TOKEN ON SCRIP CURVE — the stock it is priced in, a name and a symbol, optionally its
 * own logo, description and links, an optional first buy in SOL or USDC, one wallet prompt. The new
 * token's key is made here and signs after the wallet; the server never sees it. Who gets the fees
 * is the launcher's choice (`lib/curve/choice.ts`): all to them, all to a wallet they paste, or half
 * to savers. What each choice keeps, what it costs and how big the curve is are said before the
 * button, in the button's own words.
 */
export type LaunchSlice = { readonly percent: number; readonly whose: string; readonly label: string };

export function LaunchForm({
  stocks,
  cluster,
  initialStock,
  solUsd,
}: {
  stocks: readonly LaunchStock[];
  cluster: string;
  initialStock?: string;
  /** Jupiter's price of SOL as the page was drawn, for the "about N SOL" beside a first buy; the server converts at its own. */
  solUsd: number | null;
}) {
  const { wallets, connected, choose } = useCurveWallet();
  const open = (s: LaunchStock) => Object.keys(s.choices).length > 0;
  const ready = stocks.filter(open);
  const [stock, setStock] = useState<string>(ready.some((s) => s.symbol === initialStock) ? initialStock! : (ready[0]?.symbol ?? "QQQx"));
  const [choice, setChoice] = useState<FeeChoice>("me");
  const [feeTo, setFeeTo] = useState("");
  const [name, setName] = useState("");
  const [symbol, setSymbol] = useState("");
  const [first, setFirst] = useState<number>(0);
  // What the first buy is paid with: SOL first, because most people who launch a token hold it.
  const [pay, setPay] = useState<"sol" | "usdc">("sol");
  // The launcher's own picture and words, all optional, checked as typed by the rule the server builds by.
  const [logo, setLogo] = useState<string | null>(null);
  const [logoWhy, setLogoWhy] = useState<string | null>(null);
  const [description, setDescription] = useState("");
  const [website, setWebsite] = useState("");
  const [x, setX] = useState("");
  const [telegram, setTelegram] = useState("");
  const [phase, setPhase] = useState<"idle" | "wallet" | "swapping" | "building" | "signing" | "done">("idle");
  // Stock a first-buy swap already delivered, kept so a retry of the launch never swaps twice.
  const [swapped, setSwapped] = useState<{ stock: string; raw: string } | null>(null);
  const [why, setWhy] = useState<string | null>(null);
  const [pool, setPool] = useState<string | null>(null);
  const picked = stocks.find((s) => s.symbol === stock);
  // A choice this stock does not offer is never sent: it falls to the first one it does.
  const offered = FEE_CHOICES.filter((c) => picked?.choices[c]);
  const fees: FeeChoice | null = picked?.choices[choice] ? choice : (offered[0] ?? null);
  const info = fees ? picked?.choices[fees] : undefined;
  const feeToWhy = fees === "someone" && feeTo.trim() ? feeToProblem(feeTo, connected?.account.address ?? null) : null;
  const feeToReady = fees !== "someone" || (Boolean(feeTo.trim()) && !feeToWhy);
  const sym = symbol.trim().toUpperCase();
  const problem = name || symbol ? launchNameProblem(name, symbol) : null;
  const icon = useMemo(() => `/api/curve/icon?${new URLSearchParams({ s: sym || "?", k: stock, v: "2" })}`, [sym, stock]);
  const words = checkWords({ description, website, x, telegram });
  const typed = Boolean(logo || description || website || x || telegram);
  const counted = [...description.replace(/\s+/g, " ").trim()].length;

  /** POST to the builder; the answer, or why not, in words. */
  const ask = async (body: Record<string, unknown>): Promise<{ ok: true; j: Record<string, unknown> } | { ok: false; why: string }> => {
    try {
      const res = await fetch("/api/curve/tx", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const j = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok || !Array.isArray(j.transactions)) return { ok: false, why: typeof j.error === "string" ? j.error : "It could not be built." };
      return { ok: true, j };
    } catch {
      return { ok: false, why: "The network dropped the request. Nothing was sent." };
    }
  };

  /**
   * A first buy in SOL or USDC is two approvals, each its own transaction: the swap into the stock lands
   * first, and only then is the launch built, buying with the stock really in the wallet. Under one
   * prompt Phantom checked the launch against a wallet that did not yet hold the stock and warned
   * "unsafe" (10 October); apart, each one checks clean.
   */
  const go = async (c: Connected | null) => {
    setWhy(null);
    if (launchNameProblem(name, symbol)) return setWhy(launchNameProblem(name, symbol));
    if (!words.ok) return setWhy(words.why);
    if (!fees) return setWhy(`Launches in ${picked?.name ?? "this stock"} aren't open yet.`);
    if (fees === "someone") {
      if (!feeTo.trim()) return setWhy("Paste the wallet that gets the fees.");
      const problem = feeToProblem(feeTo, c?.account.address ?? null);
      if (problem) return setWhy(problem);
    }
    if (!c) return setPhase("wallet");
    let stockRaw: string | undefined = swapped && swapped.stock === stock ? swapped.raw : undefined;
    if (first > 0 && !stockRaw) {
      setPhase("swapping");
      const swap = await ask({ action: "swap", owner: c.account.address, stock, usd: first, pay });
      if (!swap.ok) {
        setPhase("idle");
        return setWhy(swap.why);
      }
      const sent = await signAndRelay(c, cluster, swap.j.transactions as string[]);
      if (!sent.ok) {
        setPhase("idle");
        return setWhy(sent.why || null);
      }
      stockRaw = String(swap.j.minOut);
      setSwapped({ stock, raw: stockRaw });
    }
    setPhase("building");
    const mint = Keypair.generate();
    const launch = await ask({
      action: "launch",
      owner: c.account.address,
      stock,
      fees,
      ...(fees === "someone" ? { feeTo: feeTo.trim() } : {}),
      name,
      symbol: sym,
      mint: mint.publicKey.toBase58(),
      stockRaw,
      ...(typed ? { words: { description, website, x, telegram }, logo } : {}),
    });
    if (!launch.ok) {
      setPhase("idle");
      return setWhy(stockRaw ? `${launch.why} Your $${first} is already ${picked?.name} in your wallet; launching again uses it.` : launch.why);
    }
    setPhase("signing");
    const sent = await signAndRelay(c, cluster, launch.j.transactions as string[], mint);
    if (!sent.ok) {
      setPhase("idle");
      return setWhy(`${sent.why || "The launch was not approved."}${stockRaw ? ` Your $${first} is already ${picked?.name} in your wallet; launching again uses it.` : ""}`);
    }
    setSwapped(null);
    setPool(String(launch.j.pool));
    setPhase("done");
  };

  if (phase === "done" && pool) {
    return (
      <div className="sp-cv-form">
        <p className="sp-cv-done">
          {sym} is live, priced in {picked?.name}.{" "}
          {fees === "me"
            ? "After Meteora's fifth, every trading fee it pays is now yours: claim it from its page whenever you like."
            : fees === "someone"
              ? `After Meteora's fifth, every trading fee it pays now goes to ${shortKey(feeTo.trim())}, which claims it from ${sym}'s page.`
              : CURVE_SAVERS
                ? "After Meteora's fifth, every trading fee it pays now goes half to you and half to savers."
                : "Half of every trading fee it pays, after Meteora's share, is now yours."}
        </p>
        <div className="sp-cv-actions">
          <CutLink href={`/curve/${pool}`}>Open {sym}</CutLink>
          <Link href="/curve" className="sp-cv-how">
            All launches
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="sp-cv-form">
      <div className="sp-cv-step">
        <span className="sp-label">Priced in</span>
        <div className="sp-cv-chips" role="radiogroup" aria-label="The stock it is priced in">
          {stocks.map((s) => (
            <button key={s.symbol} type="button" role="radio" aria-checked={stock === s.symbol} className={`sp-cv-chip${stock === s.symbol ? " is-on" : ""}`} disabled={!open(s)} onClick={() => setStock(s.symbol)}>
              <StockLogo mint={s.mint} size={28} eager />
              {s.name}
              {open(s) ? null : <small>not open yet</small>}
            </button>
          ))}
        </div>
        <p className="sp-cv-note">
          Every buy pays in {picked?.name ?? "the stock"}, and every trading fee is {picked?.name ?? "the stock"}.{picked ? ` ${picked.issuer}: the issuer can freeze or move it.` : ""}
        </p>
      </div>

      <div className="sp-cv-step">
        <span className="sp-label">Name and symbol</span>
        <div className="sp-cv-pair">
          <input className="sp-cv-input" aria-label="Name" placeholder="Savers' Club" maxLength={32} value={name} onChange={(e) => setName(e.target.value)} />
          <input className="sp-cv-input is-symbol" aria-label="Symbol" placeholder="SAVE" maxLength={10} value={symbol} onChange={(e) => setSymbol(e.target.value.replace(/[^A-Za-z0-9]/g, ""))} />
        </div>
        {problem ? <p className="sp-cv-note">{problem}</p> : null}
      </div>

      <details className="sp-cv-more">
        <summary>
          <span>
            Its logo, description and links<small>optional</small>
          </span>
        </summary>
        <div className="sp-cv-more-body">
          <div className="sp-cv-logo">
            <label className="sp-cv-logo-pick">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {logo ? <img src={logo} alt="" /> : <span>Add a logo</span>}
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                aria-label={logo ? "Change the logo" : "Add a logo"}
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (!file) return;
                  setLogoWhy(null);
                  const squared = await squareLogo(file);
                  if (!squared.ok) return setLogoWhy(squared.why);
                  setLogo(squared.dataUrl);
                }}
              />
            </label>
            <div className="sp-cv-logo-t">
              <span>Square works best: the centre is kept, and wallets may show it as a circle.</span>
              {logo ? (
                <button type="button" onClick={() => setLogo(null)}>
                  Remove the logo
                </button>
              ) : null}
            </div>
          </div>
          {logoWhy ? <p className="sp-cv-why">{logoWhy}</p> : null}

          <label className="sp-cv-field">
            <span className="sp-label">Description</span>
            <textarea className="sp-cv-textarea" placeholder="What your product does, in a sentence or two." value={description} onChange={(e) => setDescription(e.target.value)} />
            <span className={`sp-cv-count${counted > DESCRIPTION_MAX ? " is-over" : ""}`}>
              {counted} of {DESCRIPTION_MAX}
            </span>
          </label>

          <div className="sp-cv-field">
            <span className="sp-label">Links</span>
            <div className="sp-cv-linkset">
              <input className="sp-cv-input is-link" aria-label="Website" placeholder="yourproduct.com" inputMode="url" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={website} onChange={(e) => setWebsite(e.target.value)} />
              <input className="sp-cv-input is-link" aria-label="X account" placeholder="@yourproduct" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={x} onChange={(e) => setX(e.target.value)} />
              <input className="sp-cv-input is-link" aria-label="Telegram" placeholder="t.me/yourgroup" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={telegram} onChange={(e) => setTelegram(e.target.value)} />
            </div>
          </div>
          {typed && !words.ok ? <p className="sp-cv-why">{words.why}</p> : null}

          <p className="sp-cv-note">
            Wallets and this page show them as you wrote them, with one line of Scrip&rsquo;s under the description. They are fixed when you launch: the token
            carries their fingerprint, so nobody can change them later, Scrip included. Scrip hides any that break the law or pretend to be someone else.
          </p>
        </div>
      </details>

      {offered.length > 1 ? (
        <div className="sp-cv-step">
          <span className="sp-label">Who gets the fees</span>
          <div className="sp-cv-kinds" role="radiogroup" aria-label="Who gets the fees">
            {offered.map((c) => {
              const ci = picked!.choices[c]!;
              // The share of every trade once the fee has settled at 1%: the slice's percent of 1%.
              const perTrade = `${(ci.slice.percent / 100).toFixed(1)}%`;
              const [n, d] =
                c === "me"
                  ? ["All to me", `${perTrade} of every trade, once the fee settles at 1%`]
                  : c === "someone"
                    ? ["To someone else", `${perTrade} of every trade to a wallet you choose, which claims it`]
                    : CURVE_SAVERS
                      ? ["Half to me, half to savers", `${perTrade} of every trade to you, ${perTrade} to people saving in ${picked!.name}`]
                      : ["Half to me, half to Scrip", `${perTrade} of every trade to you, ${perTrade} to Scrip`];
              return (
                <button key={c} type="button" role="radio" aria-checked={fees === c} className={`sp-cv-kind${fees === c ? " is-on" : ""}`} onClick={() => setChoice(c)}>
                  <span className="n">{n}</span>
                  <span className="d">{d}</span>
                </button>
              );
            })}
          </div>
          {fees === "someone" ? (
            <label className="sp-cv-field">
              <span className="sp-label">Their wallet</span>
              <input
                className="sp-cv-input is-link"
                aria-label="The wallet that gets the fees"
                placeholder="A Solana wallet address"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                value={feeTo}
                onChange={(e) => setFeeTo(e.target.value)}
              />
            </label>
          ) : null}
          {fees === "someone" ? (
            feeToWhy ? (
              <p className="sp-cv-why">{feeToWhy}</p>
            ) : (
              <p className="sp-cv-note">
                It becomes the launch&rsquo;s fee owner in the same approval. It doesn&rsquo;t sign anything now; it claims every fee from the launch&rsquo;s
                page, and neither you nor Scrip can take them back. Check the address: fees sent to the wrong wallet can&rsquo;t be returned.
              </p>
            )
          ) : null}
        </div>
      ) : null}

      <div className="sp-cv-step">
        <span className="sp-label">First buy, optional</span>
        <div className="sp-cv-amounts">
          {FIRST_BUYS.map((a) => (
            <button key={a} type="button" aria-pressed={first === a} className={`sp-cv-amount${first === a ? " is-on" : ""}`} onClick={() => setFirst(a)}>
              {a === 0 ? "None" : `$${a}`}
            </button>
          ))}
        </div>
        {first > 0 ? (
          <div className="sp-cv-with" role="group" aria-label="Pay with">
            <span className="k">Pay with</span>
            {(["sol", "usdc"] as const).map((p) => (
              <button key={p} type="button" aria-pressed={pay === p} className={`sp-cv-amount${pay === p ? " is-on" : ""}`} onClick={() => setPay(p)}>
                {p === "sol" ? "SOL" : "USDC"}
              </button>
            ))}
          </div>
        ) : null}
        <p className="sp-cv-note">
          {first === 0 ? "Paid in SOL or USDC" : pay === "usdc" ? "Paid in USDC" : `Paid in SOL${solUsd ? `, about ${(first / solUsd).toLocaleString("en-US", { maximumFractionDigits: 4 })} SOL` : ""}`}: your
          wallet asks twice, first to turn it into {picked?.name ?? "the stock"} through Jupiter, then to launch and buy with it. The first buy pays the lowest fee, 1%;
          anyone buying in the first {info?.rush ?? "minute"} after pays more, from 25% falling to 1%.
        </p>
      </div>

      <div className="sp-cv-preview">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={logo ?? icon} alt="" width={64} height={64} />
        <span className="t">
          <b>{sym || "SYMBOL"}</b>
          <span>
            {name.trim() || "Your token"}, priced in {picked?.name}
          </span>
          {words.ok && words.value.description ? <span className="d">{words.value.description}</span> : null}
        </span>
      </div>

      {info ? (
        <div className="sp-cut sp-cv-fee" role="img" aria-label={`Of each trading fee, ${info.slice.percent}% goes to ${info.slice.whose}.`}>
          <span className="sp-cut-slab">
            <span>{info.slice.percent > 50 ? "Fee" : "Each trading fee"}</span>
          </span>
          <span className="sp-cut-slice" style={{ width: `${info.slice.percent}%` }}>
            <span>{info.slice.label}</span>
          </span>
        </div>
      ) : null}

      <p className="sp-cv-note">
        {fees === "me"
          ? `Of every trading fee, Meteora keeps a fifth and the rest is yours, paid in ${picked?.name}: claim it from your launch's page whenever you like. ${info?.size ?? ""} When it graduates, every position in the new Meteora pool is locked to you for good, and you keep claiming its fees.`
          : fees === "someone"
            ? `Of every trading fee, Meteora keeps a fifth and the rest goes to ${feeTo.trim() && !feeToWhy ? shortKey(feeTo.trim()) : "the wallet you paste"}, paid in ${picked?.name}. ${info?.size ?? ""} When it graduates, every position in the new Meteora pool is locked to that wallet for good.`
            : CURVE_SAVERS
              ? `Of every trading fee, Meteora keeps a fifth. Of the rest, half is yours and half goes to savers, into a Scrip Plan in ${picked?.name} that adds it to people's automatic saves. ${info?.size ?? ""} When it graduates, it moves to a Meteora pool, every position locked for good.`
              : `Of every trading fee, Meteora keeps a fifth. Of the rest, half is yours, which you claim from the launch's page, and half is Scrip's. ${info?.size ?? ""} When it graduates, it moves to a Meteora pool, every position locked for good.`}{" "}
        The new accounts cost about 0.03 SOL, from your wallet.
      </p>

      {phase === "wallet" && !connected ? (
        <div className="sp-cv-step">
          <span className="sp-label">Choose your wallet</span>
          {wallets.length > 0 ? (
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
                    void go(c);
                  }}
                >
                  {w.name}
                </CutButton>
              ))}
            </div>
          ) : (
            <div className="sp-cv-wallets">
              {walletBrowseLinks(typeof window === "undefined" ? "https://scrip.work/curve/launch" : window.location.href).map((l) => (
                <CutLink key={l.name} quiet small inline href={l.href}>
                  Open in {l.name}
                </CutLink>
              ))}
            </div>
          )}
        </div>
      ) : null}

      {why ? <p className="sp-cv-err">{why}</p> : null}

      <CutButton disabled={phase === "swapping" || phase === "building" || phase === "signing" || Boolean(problem) || !words.ok || !name || !symbol || !fees || !feeToReady} onClick={() => go(connected)}>
        {phase === "swapping"
          ? `1 of 2: $${first} into ${picked?.name}…`
          : phase === "building"
            ? "Preparing the launch…"
            : phase === "signing"
              ? `${first > 0 ? "2 of 2: " : ""}waiting for your wallet…`
              : `Launch ${sym || "your token"}`}
      </CutButton>
      <p className="sp-cv-fine">
        {connected ? `Signing as ${connected.account.address.slice(0, 4)}…${connected.account.address.slice(-4)}. ` : ""}{first > 0 ? "Your wallet asks twice, each within a minute." : "Your wallet asks once."} A launch is a speculative token,
        not a stock and not a share of one; Scrip makes no claim about its price, only about where its fees go. Not offered to US persons.
      </p>
    </div>
  );
}
