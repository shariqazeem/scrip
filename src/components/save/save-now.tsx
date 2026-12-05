"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Search, X } from "lucide-react";
import type { PickerStock } from "@/lib/save/catalogue";
import { type Sendable, connect, fromBase64, signAndSend } from "@/lib/wallet/client";
import { useTxToast } from "@/components/toast/use-tx-toast";
import { CutButton } from "@/components/brand/cut-button";
import { StockCells, TableHead, YoursHeld } from "@/components/market/stock-table";
import { StockLogo } from "@/components/stock/stock-logo";
import { matchesStock } from "./stock-search";
import { type BuiltBody, type QuoteBody, type WalletBody, dayMonth, dollars, solInMoney, unitsText } from "./types";
import { useLocalMoney } from "./use-local-money";
import { isPhone, rememberWallet, rememberedWallet, silentConnect, useWallets, walletBrowseLinks } from "./wallets";

/**
 * THE MARKET — every stock a save can buy, as a quiet price table with one column that is yours.
 *
 * A row is a stock: its square tile, the name a person says, the token and what it is in small
 * type, a display price with today's move, and YOURS: the dollars this wallet holds in a filled
 * plum cell, units small, or "Save" where it holds none. The search filters every stock in the
 * catalogue. Under the stocks, the launches priced in one.
 *
 * SAVING ONCE is a tap on a row. It opens the same sheet and the same flow as before: an amount
 * (the slice of the wallet's last payment when it has one), Jupiter's live quote, the least it
 * can become, the fee in cents, what the issuer can do, then one approval in the wallet and the
 * receipt. Nothing opens the wallet until the sheet has said all of that in words.
 */

const CHIPS = [5, 10, 25] as const;
/** How many stocks stand in the table before anyone searches or asks for all of them. */
const FIRST = 12;

export type MarketRow = PickerStock & {
  /** What the token is, in two words: "tracker certificate". */
  readonly kind: string;
  /** Jupiter's display price; null when it has none right now. */
  readonly priceUsd: number | null;
  readonly change24hPct: number | null;
  /** What the signed-in wallet holds of it, read from the wallet; null when it holds none. */
  readonly held: { readonly units: string; readonly usd: number | null } | null;
};

export type LaunchRow = { readonly pool: string; readonly symbol: string; readonly line: string };

type Props = {
  /** Every stock, the wallet's own first. */
  readonly rows: readonly MarketRow[];
  readonly defaultMint: string;
  /** A stock to open the sheet on, from `?stock=`. */
  readonly openMint: string | null;
  readonly readAt: string;
  readonly cluster: string;
  /** When the display prices were read, in words; null when Jupiter could not be reached. */
  readonly pricesRead: string | null;
  /** Whether a wallet is signed in, and why its stocks could not be read when they could not. */
  readonly signedIn: boolean;
  readonly holdingsWhy: string | null;
  /** Launches priced in a stock; null when the chain could not be read just now. */
  readonly launches: readonly LaunchRow[] | null;
  /** Disclosures by mint, for the sheet: what the issuer is and can do. */
  readonly disclosures: Readonly<Record<string, string>>;
  /** One line per stock: who issues it and what the mint lets them do. */
  readonly issuerLines?: Readonly<Record<string, string>>;
};

type Amount = { readonly usd: number; readonly source: "chip" | "suggested" | "other" };
type Phase = "idle" | "building" | "signing" | "confirming" | "failed";

export function SaveNow({ rows, defaultMint, openMint, readAt, cluster, pricesRead, signedIn, holdingsWhy, launches, disclosures, issuerLines }: Props) {
  const router = useRouter();
  const wallets = useWallets();
  const money = useLocalMoney();
  const byMint = useMemo(() => new Map(rows.map((s) => [s.mint, s] as const)), [rows]);

  const [mint, setMint] = useState(openMint && byMint.has(openMint) ? openMint : defaultMint);
  const [amount, setAmount] = useState<Amount>({ usd: 5, source: "chip" });
  const [touched, setTouched] = useState(false);
  const [otherText, setOtherText] = useState("");
  const [quote, setQuote] = useState<QuoteBody | null>(null);
  const [quoteWhy, setQuoteWhy] = useState<string | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [account, setAccount] = useState<{ wallet: Sendable; address: string } | null>(null);
  const [pay, setPay] = useState<WalletBody | null>(null);
  const [sheet, setSheet] = useState<null | "wallets" | "confirm">(openMint && byMint.has(openMint) ? "confirm" : null);
  const [q, setQ] = useState("");
  const [all, setAll] = useState(false);
  const [phase, setPhase] = useState<Phase>("idle");
  const [why, setWhy] = useState<string | null>(null);
  const sheetRef = useRef<HTMLDialogElement>(null);

  const stock = byMint.get(mint) ?? byMint.get(defaultMint)!;
  const spendable = pay ? BigInt(pay.usdc) : null;
  const suggestion = pay?.suggestion ?? null;
  const usdLabel = dollars(amount.usd);

  useTxToast(phase === "idle" ? "idle" : phase, `Save ${usdLabel}`, { detail: why ?? undefined });

  // A wallet that already trusts this site reconnects without a popup.
  useEffect(() => {
    if (account) return;
    const name = rememberedWallet();
    const w = name ? wallets.find((x) => x.name === name) : undefined;
    if (!w) return;
    let live = true;
    void silentConnect(w).then((address) => {
      if (live && address) setAccount({ wallet: w, address });
    });
    return () => {
      live = false;
    };
  }, [wallets, account]);

  // What this wallet was paid lately, and what it can spend.
  useEffect(() => {
    if (!account) {
      setPay(null);
      return;
    }
    let live = true;
    fetch(`/api/save/wallet/${account.address}`, { cache: "no-store" })
      .then((r) => (r.ok ? (r.json() as Promise<WalletBody>) : null))
      .then((body) => {
        if (!live || !body) return;
        setPay(body);
        // Open on income: the slice of the latest payment, unless an amount was chosen by hand.
        if (body.suggestion && !touched) setAmount({ usd: Number(body.suggestion.saveUsdc) / 1e6, source: "suggested" });
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [account, touched]);

  // The live quote: what this amount becomes in this stock, right now. Asked only while the
  // sheet is open, so reading the Market costs Jupiter nothing.
  const sheetOpen = sheet !== null;
  useEffect(() => {
    if (!sheetOpen) return;
    if (!(amount.usd >= 1)) {
      setQuote(null);
      return;
    }
    let live = true;
    setQuoting(true);
    const t = setTimeout(() => {
      const owner = account ? `&owner=${account.address}` : "";
      fetch(`/api/save/quote?mint=${mint}&usd=${amount.usd}${owner}`, { cache: "no-store" })
        .then(async (r) => ({ ok: r.ok, body: (await r.json()) as QuoteBody & { error?: string } }))
        .then(({ ok, body }) => {
          if (!live) return;
          if (ok) {
            setQuote(body);
            setQuoteWhy(null);
          } else {
            setQuote(null);
            setQuoteWhy(body.error ?? "The route is unavailable right now.");
          }
        })
        .catch(() => live && setQuoteWhy("Could not reach the quote."))
        .finally(() => live && setQuoting(false));
    }, 300);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [mint, amount.usd, account, sheetOpen]);

  // The sheet is a native dialog: focus is trapped, Escape closes it.
  useEffect(() => {
    const d = sheetRef.current;
    if (!d) return;
    if (sheet && !d.open) d.showModal();
    else if (!sheet && d.open) d.close();
  }, [sheet]);

  const choose = (usd: number, source: Amount["source"]) => {
    setTouched(source !== "suggested");
    setAmount({ usd, source });
    if (phase === "failed") setPhase("idle");
    setWhy(null);
  };

  const connectWith = useCallback(async (w: Sendable) => {
    setWhy(null);
    const a = await connect(w);
    if (!a.ok) {
      if (a.why) setWhy(a.why);
      return false;
    }
    rememberWallet(w.name);
    setAccount({ wallet: w, address: a.value.address });
    return true;
  }, []);

  /** A tap on a row: the sheet for that stock. The wallet is asked for only from inside it. */
  const open = (m: string) => {
    setMint(m);
    setWhy(null);
    setQuoteWhy(null);
    setPhase("idle");
    setSheet("confirm");
  };

  const connectFirst = async () => {
    setWhy(null);
    if (wallets.length === 1) {
      await connectWith(wallets[0]!);
      return;
    }
    setSheet("wallets");
  };

  const approve = async () => {
    if (!account) return;
    setWhy(null);
    setPhase("building");
    let built: BuiltBody & { error?: string };
    try {
      const res = await fetch("/api/save/tx", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ owner: account.address, mint, usd: amount.usd }),
      });
      built = (await res.json()) as typeof built;
      if (!res.ok) {
        setPhase("failed");
        setWhy(built.error ?? "The save could not be prepared. Nothing moved.");
        return;
      }
    } catch {
      setPhase("failed");
      setWhy("Could not reach Scrip. Nothing moved.");
      return;
    }
    setPhase("signing");
    const wa = account.wallet.accounts.find((a) => a.address === account.address);
    if (!wa) {
      setPhase("failed");
      setWhy("The wallet no longer offers this account. Connect it again; nothing moved.");
      return;
    }
    const sent = await signAndSend(account.wallet, wa, fromBase64(built.transactionBase64), cluster);
    if (!sent.ok) {
      setPhase(sent.why ? "failed" : "idle");
      setWhy(sent.why || null);
      return;
    }
    setPhase("confirming");
    try {
      navigator.vibrate?.(24);
    } catch {
      // No haptics on this device.
    }
    router.push(`/receipt/${sent.value}?saved=1`);
  };

  const busy = phase === "building" || phase === "signing" || phase === "confirming";
  // A quote counts only for the stock and the amount on screen; a stale one is never shown.
  const wantUsdc = (BigInt(Math.round(amount.usd * 100)) * 10_000n).toString();
  const fresh = quote && quote.quote.mint === mint && quote.quote.inUsdc === wantUsdc ? quote : null;
  const units = fresh ? unitsText(fresh.quote.outRaw, stock.decimals) : null;
  const fits = spendable === null || BigInt(Math.round(amount.usd * 100)) * 10_000n <= spendable;

  // The table: the search looks through every stock; without one, the wallet's own and the first few.
  const query = q.trim();
  const found = useMemo(() => (query ? rows.filter((r) => matchesStock(r, query)) : rows), [rows, query]);
  const heldCount = rows.filter((r) => r.held).length;
  const shown = query || all ? found : found.slice(0, Math.max(FIRST, heldCount));

  return (
    <div className="sp-mk sp-save" id="save">
      <label className="sp-mk-search">
        <Search size={16} strokeWidth={2} aria-hidden />
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Search ${rows.length} stocks`} aria-label={`Search ${rows.length} stocks by company or ticker`} />
      </label>

      <section className="sp-mk-table" aria-label="Stocks">
        <TableHead />
        <ul className="sp-mk-rows">
          {shown.map((r, i) => (
            <li key={r.mint}>
              <button type="button" className="sp-mk-row" onClick={() => open(r.mint)} aria-label={`${r.name}. Save once`}>
                <StockCells mint={r.mint} name={r.name} sub={`${r.symbol} · ${r.kind}`} priceUsd={r.priceUsd} change24hPct={r.change24hPct} eager={i < 6} />
                {r.held ? <YoursHeld usd={r.held.usd} units={r.held.units} symbol={r.symbol} /> : <span className="sp-mk-yours is-act">Save</span>}
              </button>
            </li>
          ))}
        </ul>
        {shown.length === 0 ? <p className="sp-mk-empty">No stock by that name routes cleanly right now.</p> : null}
        {!query && !all && found.length > shown.length ? (
          <button type="button" className="sp-mk-all" onClick={() => setAll(true)}>
            Show all {rows.length} stocks
          </button>
        ) : null}
      </section>

      {holdingsWhy ? (
        <p className="sp-mk-note">Your wallet could not be read just now, so the Yours column is empty rather than wrong. Your stock is safe in your wallet.</p>
      ) : !signedIn ? (
        <p className="sp-mk-note">
          <Link href="/app" className="sp-mk-link">
            Sign in
          </Link>{" "}
          to see what is yours in each stock.
        </p>
      ) : null}

      <section className="sp-mk-section" aria-labelledby="mk-launches">
        <p id="mk-launches" className="sp-label">
          Launches · priced in a stock
        </p>
        {launches === null ? (
          <p className="sp-mk-note">Solana couldn&rsquo;t be read just now. Every launch shows here again the moment it can be.</p>
        ) : launches.length === 0 ? (
          <p className="sp-mk-note">
            No launch yet.{" "}
            <Link href="/curve/launch" className="sp-mk-link">
              Launch a token priced in a stock
            </Link>
            .
          </p>
        ) : (
          <div className="sp-mk-table">
            <ul className="sp-mk-rows is-launches">
              {launches.map((l) => (
                <li key={l.pool}>
                  <Link href={`/curve/${l.pool}`} className="sp-mk-row is-launch">
                    <span className="sp-mk-tile" aria-hidden>
                      {l.symbol.slice(0, 1).toUpperCase()}
                    </span>
                    <span className="sp-mk-id">
                      <span className="sp-mk-name">{l.symbol}</span>
                      <span className="sp-mk-sub">{l.line}</span>
                    </span>
                    <span />
                    <span className="sp-mk-yours is-act">Open</span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      <p className="sp-mk-note" id="prices">
        <strong>How prices work.</strong> {pricesRead ? `Prices are from Jupiter, for display, read ${pricesRead}.` : "Jupiter could not be reached just now, so no price is shown rather than an old one."} Today&rsquo;s move is the
        last 24 hours. Saving once shows its own quote before you approve; an automatic save settles against a verified price. These are tracker certificates and notes
        from their issuers, not shares, and each save says what its issuer can do. {rows.length} stocks from xStocks, Backpack and Ondo, read {readAt}. Not offered to US
        persons. Stocks go down as well as up.
      </p>

      <dialog
        ref={sheetRef}
        className="sp-save-dialog sp-save-sheet"
        aria-label={sheet === "wallets" ? "Choose a wallet" : `Save once into ${stock.name}`}
        onClose={() => !busy && setSheet(null)}
        onCancel={(e) => {
          if (busy) e.preventDefault();
          else setSheet(null);
        }}
      >
        <div className="sp-save-dialog-head">
          <p className="sp-save-sheet-title">{sheet === "wallets" ? (wallets.length ? "Choose your wallet" : "Open in your wallet app") : "Save once"}</p>
          <button type="button" className="sp-save-icon-btn" onClick={() => setSheet(null)} aria-label="Close" disabled={busy}>
            <X size={18} strokeWidth={2} aria-hidden />
          </button>
        </div>

        {sheet === "wallets" ? (
          <WalletChoice wallets={wallets} why={why} onPick={async (w) => (await connectWith(w)) && setSheet("confirm")} />
        ) : sheet === "confirm" ? (
          <>
            <div className="sp-save-sheet-body">
              <div className="sp-save-into">
                <StockLogo mint={stock.mint} size={48} eager />
                <p>
                  <span className="n">{stock.name}</span>
                  <span className="s">
                    {stock.symbol} · {stock.kind}
                    {stock.priceUsd !== null ? ` · display price $${stock.priceUsd.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : ""}
                  </span>
                </p>
              </div>

              {suggestion ? (
                <button type="button" className={`sp-save-income${amount.source === "suggested" ? " is-selected" : ""}`} aria-pressed={amount.source === "suggested"} onClick={() => choose(Number(suggestion.saveUsdc) / 1e6, "suggested")}>
                  <span className="line">
                    You received {dollars(Number(suggestion.usdc) / 1e6)} on {dayMonth(suggestion.at)}.
                  </span>
                  <span className="ask">
                    Save {suggestion.rateBps / 100}%: {dollars(Number(suggestion.saveUsdc) / 1e6)}
                  </span>
                </button>
              ) : null}

              <fieldset className="sp-save-group">
                <legend className="sp-label">{suggestion ? "Or an amount" : "How much"}</legend>
                <div className="sp-save-chips">
                  {CHIPS.map((usd) => {
                    const can = spendable === null || BigInt(usd) * 1_000_000n <= spendable;
                    const on = amount.source === "chip" && amount.usd === usd;
                    return (
                      <button key={usd} type="button" className={`sp-save-chip${on ? " is-selected" : ""}`} aria-pressed={on} disabled={!can} onClick={() => choose(usd, "chip")}>
                        ${usd}
                      </button>
                    );
                  })}
                  <label className={`sp-save-chip is-other${amount.source === "other" ? " is-selected" : ""}`}>
                    <span aria-hidden>$</span>
                    <input
                      inputMode="decimal"
                      placeholder="Other"
                      aria-label="Another amount in dollars"
                      value={otherText}
                      onChange={(e) => {
                        const t = e.target.value.replace(/[^0-9.]/g, "").slice(0, 8);
                        setOtherText(t);
                        const n = Number(t);
                        if (Number.isFinite(n) && n >= 1) choose(Math.round(n * 100) / 100, "other");
                      }}
                    />
                  </label>
                </div>
                {pay && spendable !== null ? (
                  <p className="sp-save-held">
                    This wallet holds {dollars(Number(spendable) / 1e6)} of USDC{spendable < 1_000_000n ? ". Scrip saves from USDC: add some, then come back." : "."}
                  </p>
                ) : null}
              </fieldset>

              {/* The outcome, dollars first; the units small beneath. */}
              <div className="sp-save-outcome" aria-live="polite">
                <p className="sp-label">Becomes</p>
                <p className="fig">
                  {usdLabel} <span className="of">of {stock.name}</span>
                </p>
                <p className="sub">
                  {quoteWhy && !fresh ? (
                    quoteWhy
                  ) : units ? (
                    <>
                      about {units} {stock.symbol}, into this same wallet
                      {money ? <span className="local"> · {money.format(amount.usd)}</span> : null}
                    </>
                  ) : quoting ? (
                    "Asking Jupiter for a price…"
                  ) : (
                    "\u00a0"
                  )}
                </p>
              </div>

              <dl className="sp-save-facts">
                {fresh ? (
                  <div>
                    <dt>At the least</dt>
                    <dd>
                      {unitsText(fresh.quote.minOutRaw, stock.decimals)} {stock.symbol}. If the price moves more than {fresh.quote.slippageBps / 100}% first, nothing happens
                      and only the network fee is spent.
                    </dd>
                  </div>
                ) : null}
                <div>
                  <dt>Network fee</dt>
                  <dd>{fresh ? (solInMoney(fresh.cost.feeLamports, fresh.solUsd) ?? "a fraction of a cent, in SOL") : "…"}</dd>
                </div>
                {fresh && fresh.cost.depositLamports > 0 ? (
                  <div>
                    <dt>First time only</dt>
                    <dd>
                      {(fresh.cost.depositLamports / 1e9).toFixed(4)} SOL{solInMoney(fresh.cost.depositLamports, fresh.solUsd) ? ` (${solInMoney(fresh.cost.depositLamports, fresh.solUsd)})` : ""} opens your {stock.name}{" "}
                      account. A deposit, not a fee: it comes back if you close the account.
                    </dd>
                  </div>
                ) : null}
                <div>
                  <dt>The issuer</dt>
                  <dd>
                    {issuerLines?.[mint] ?? disclosures[mint] ?? "Read the issuer's terms before saving."}
                    {issuerLines?.[mint] && disclosures[mint] ? (
                      <details className="sp-save-more">
                        <summary>Everything about {stock.name}</summary>
                        <span>{disclosures[mint]}</span>
                      </details>
                    ) : null}
                  </dd>
                </div>
              </dl>
              {stock.auto ? (
                <p className="sp-save-fine">
                  Or let it happen by itself:{" "}
                  <Link href={`/app/rule?asset=${stock.mint}`} className="sp-mk-link">
                    save a slice of every payment into {stock.name}
                  </Link>
                  .
                </p>
              ) : null}
              {why ? <p className="sp-save-why">{why}</p> : null}
            </div>
            {/* Pinned: the trust line directly above the one button, wherever the sheet is scrolled. */}
            <div className="sp-save-sheet-foot">
              {!fits && spendable !== null ? (
                <p className="sp-save-why">
                  This wallet holds {dollars(Number(spendable) / 1e6)} of USDC, less than {usdLabel}. Add USDC to it, or choose a smaller amount.
                </p>
              ) : null}
              <p className="sp-save-trust">Your stock goes to this wallet, never to Scrip. Not offered to US persons. Stocks go down as well as up.</p>
              {account ? (
                <CutButton onClick={() => void approve()} disabled={busy || !fresh || !fits}>
                  {phase === "building" ? "Preparing…" : phase === "signing" ? "Approve in your wallet…" : phase === "confirming" ? "Saving on Solana…" : phase === "failed" ? "Try again" : `Approve ${usdLabel} in wallet`}
                </CutButton>
              ) : (
                <CutButton onClick={() => void connectFirst()} disabled={amount.usd < 1}>
                  Connect a wallet to save
                </CutButton>
              )}
              {account ? (
                <p className="sp-save-under">
                  From <span className="addr">{account.address.slice(0, 4)}…{account.address.slice(-4)}</span>.{" "}
                  <button
                    type="button"
                    className="sp-save-textbtn"
                    disabled={busy}
                    onClick={() => {
                      rememberWallet(null);
                      setAccount(null);
                      setTouched(false);
                      setAmount({ usd: 5, source: "chip" });
                    }}
                  >
                    Use another wallet
                  </button>
                </p>
              ) : null}
            </div>
          </>
        ) : null}
      </dialog>
    </div>
  );
}

function WalletChoice({ wallets, why, onPick }: { wallets: readonly Sendable[]; why: string | null; onPick: (w: Sendable) => void }) {
  if (wallets.length === 0) {
    const here = typeof window === "undefined" ? "https://scrip.work/" : window.location.href;
    return (
      <div className="sp-save-sheet-body">
        {isPhone() ? (
          <>
            <p className="sp-save-sheet-say">Open Scrip inside your wallet app, where saving works in one tap.</p>
            <div className="sp-save-wallets">
              {walletBrowseLinks(here).map((l) => (
                <a key={l.name} href={l.href} className="sp-save-wallet">
                  Open in {l.name}
                </a>
              ))}
            </div>
          </>
        ) : (
          <p className="sp-save-sheet-say">
            Scrip uses a Solana wallet you already have. Install <a href="https://phantom.app">Phantom</a>, <a href="https://solflare.com">Solflare</a> or{" "}
            <a href="https://backpack.app">Backpack</a>, then come back to this page.
          </p>
        )}
      </div>
    );
  }
  return (
    <div className="sp-save-sheet-body">
      <div className="sp-save-wallets">
        {wallets.map((w) => (
          <button key={w.name} type="button" className="sp-save-wallet" onClick={() => onPick(w)}>
            {w.icon ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={w.icon} alt="" width={22} height={22} />
            ) : null}
            {w.name}
          </button>
        ))}
      </div>
      {why ? <p className="sp-save-why">{why}</p> : null}
      <p className="sp-save-fine">Connecting moves nothing. The next screen says exactly what a save will do before your wallet asks you to approve it.</p>
    </div>
  );
}
