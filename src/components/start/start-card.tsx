"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { X } from "lucide-react";
import type { WalletAccount } from "@wallet-standard/base";
import type { StartCardProps, StartStock } from "@/lib/start/card";
import { type FirstPayment, firstPayment } from "@/lib/start/first";
import { MILLI_SOL, milliSolText, needFigures } from "@/lib/start/need";
import type { Inflow } from "@/lib/save/amount";
import { signInWith } from "@/lib/session/sign-in";
import { type Sendable, fromBase64, signAndSend } from "@/lib/wallet/client";
import { type FormPhase, useTxToast } from "@/components/toast/use-tx-toast";
import { QrClient } from "@/components/pay/qr-client";
import { CopyText } from "@/components/app/copy-text";
import { AskForMatch } from "@/components/receipt/share";
import { RequestToJoin } from "@/components/plan/request-to-join";
import { StockLogo } from "@/components/stock/stock-logo";
import { CutButton, CutLink } from "@/components/brand/cut-button";
import { ScripMark } from "@/components/brand/scrip-mark";
import { Slab } from "@/components/brand/slab";
import { describeSeconds } from "@/lib/receipt/figures";
import { short, stampUTC } from "@/lib/format";
import { MAINNET_PAUSED, PAUSED_START } from "@/lib/paused";
import {
  isPhone,
  rememberWallet,
  rememberedWallet,
  silentConnect,
  useWallets,
  walletBrowseLinks,
} from "@/components/save/wallets";
import { dayMonth, dollars, solInMoney, unitsText } from "@/components/save/types";
import "@/components/save/save.css";
import { Strip } from "./strip";
import "./start.css";

/**
 * THE START OPENS ON A PAYMENT (the flagship identity, 1 December 2026). The payment is a slab;
 * "Save how much of every payment?" moves the cut on it; "$25 goes into" names the stock as a
 * Market row; one mark-shaped button says what happens.
 *
 * Before a wallet is known the payment is a worked example, stamped EXAMPLE. Once it is known the
 * slab is that wallet's own last payment (`lib/start/first.ts`), and one approval turns saving on
 * with that payment counted as arriving (`lib/start/build.ts`); the card then watches the chain
 * until the first automatic save lands in front of the saver, seconds later, or says plainly what
 * it is waiting for and since when.
 *
 * The wallet is asked twice at most: to connect (and sign in, in the same prompt where the wallet
 * can), then to approve. What a person must know before approving is on the card above the
 * button: the slice and the stock, who issues it, what Scrip can move; what starting sets aside
 * is behind "How it works". Nothing here is a number the chain, the wallet's history or Jupiter
 * did not give, except the example, which says so.
 */
const RATES = [500, 1000, 2000] as const;
/** How long the card watches for the first save before handing over to the savings page. */
const WATCH_MS = 10 * 60_000;
const POLL_MS = 3_000;
/** How long the card waits for a wallet's payment history before using the USDC it holds. */
const PAYMENTS_WAIT_MS = 8_000;
/** The worked example a card opens on before a wallet is known. Stamped EXAMPLE wherever it shows. */
const EXAMPLE_USD = 250;

type Phase = "idle" | "connecting" | "building" | "signing" | "confirming" | "done" | "failed";
type Invite = {
  plan: string;
  sponsorName: string | null;
  matchBps: number;
  monthlyCapUsdc: string;
  stock: string;
  suggestedRateBps: number;
};
type WalletView = {
  saving: {
    rateBps: number;
    enabled: boolean;
    state: string;
    stock: string | null;
    slug: string;
  } | null;
  usdc: string;
  lamports: string;
  needLamports: string;
  /** The parts of `needLamports`, in lamports; null once the wallet has a savings record. */
  needParts?: { saves: string; record: string; usdcAccount: string; room: string } | null;
  invites: Invite[];
};
type Connected = { wallet: Sendable; account: WalletAccount };
type Done = {
  sig: string;
  owner: string;
  settled: boolean;
  rateBps: number;
  stock: StartStock;
  first: { basisUsdc: string; sliceUsdc: string } | null;
  joined: Invite[];
};

export function StartCard({
  stocks,
  defaultMint,
  solUsd,
  cluster,
  openPlan,
  compact = false,
  moves,
}: StartCardProps & {
  compact?: boolean;
  /** Each stock's move over 24 hours on Jupiter, in percent, by mint: display only. */
  moves?: Readonly<Record<string, number>>;
}) {
  const wallets = useWallets();
  const [rateBps, setRateBps] = useState(1000);
  const [rateTouched, setRateTouched] = useState(false);
  const [mint, setMint] = useState(defaultMint);
  const [connected, setConnected] = useState<Connected | null>(null);
  const [view, setView] = useState<WalletView | null>(null);
  const [pay, setPay] = useState<{ inflows: Inflow[]; usdc: bigint } | null>(null);
  const [skipFirst, setSkipFirst] = useState(false);
  const [phase, setPhase] = useState<Phase>("idle");
  const [why, setWhy] = useState<string | null>(null);
  const [sheet, setSheet] = useState(false);
  const [done, setDone] = useState<Done | null>(null);
  const [cached, setCached] = useState<SavingCache | null>(null);
  const sheetRef = useRef<HTMLDialogElement>(null);

  const stock = stocks.find((s) => s.mint === mint) ?? stocks[0]!;
  const pct = rateBps / 100;
  const shortOfSol =
    view && !view.saving ? BigInt(view.lamports) < BigInt(view.needLamports) : false;
  const invite = view?.invites[0] ?? null;
  // The payment the rule starts with, by the same arithmetic the program will do.
  const first = useMemo<FirstPayment | null>(
    () =>
      pay && !skipFirst
        ? firstPayment({
            inflows: pay.inflows,
            usdcBalance: pay.usdc,
            rateBps,
            nowUnix: Math.floor(Date.now() / 1000),
          })
        : null,
    [pay, skipFirst, rateBps],
  );
  const couldFirst = useMemo(
    () =>
      pay
        ? firstPayment({
            inflows: pay.inflows,
            usdcBalance: pay.usdc,
            rateBps,
            nowUnix: Math.floor(Date.now() / 1000),
          }) !== null
        : false,
    [pay, rateBps],
  );

  const toastPhase: FormPhase =
    phase === "connecting" || phase === "idle" ? "idle" : phase === "done" ? "done" : phase;
  useTxToast(toastPhase, `Save ${pct}% of every payment`, { detail: why ?? undefined });

  // ── the wallet, read once it is known ─────────────────────────────────────────────────
  const readWallet = useCallback(async (address: string): Promise<WalletView | null> => {
    // The wallet's state first: it decides what the card says. Its payments follow, and a busy
    // wallet's history must not hold the card: after a few seconds the USDC it holds stands in.
    const payments = fetch(`/api/save/wallet/${address}`, {
      cache: "no-store",
      signal: AbortSignal.timeout(PAYMENTS_WAIT_MS),
    })
      .then((r) =>
        r.ok
          ? (r.json() as Promise<{
              usdc?: string;
              inflows?: Array<{ sig: string; at: number; usdc: string; from: string | null }>;
            }>)
          : null,
      )
      .catch(() => null);
    const v = await fetch(`/api/start/view/${address}`, { cache: "no-store" })
      .then((r) => (r.ok ? (r.json() as Promise<WalletView>) : null))
      .catch(() => null);
    if (v) {
      setView(v);
      rememberSaving(
        v.saving
          ? {
              address,
              rateBps: v.saving.rateBps,
              enabled: v.saving.enabled,
              stock: v.saving.stock,
            }
          : null,
      );
      if (!v.saving) setCached(null);
      settleHold();
    }
    const body = await payments;
    if (body?.usdc !== undefined) {
      setPay({
        usdc: BigInt(body.usdc),
        inflows: (body.inflows ?? []).map((f) => ({
          sig: f.sig,
          at: f.at,
          usdc: BigInt(f.usdc),
          from: f.from,
        })),
      });
    } else if (v) {
      setPay({ usdc: BigInt(v.usdc), inflows: [] });
    }
    return v;
  }, []);

  // A wallet that already trusts this site is known without a prompt.
  useEffect(() => {
    const name = rememberedWallet();
    if (!name) {
      // No wallet this browser remembers: nothing to wait for.
      rememberSaving(null);
      setCached(null);
      settleHold();
      return;
    }
    const w = wallets.find((x) => x.name === name);
    if (!w || connected) return;
    void silentConnect(w).then((address) => {
      const account = address ? w.accounts.find((a) => a.address === address) : undefined;
      if (!account) {
        rememberSaving(null);
        setCached(null);
        settleHold();
        return;
      }
      setConnected({ wallet: w, account });
      void readWallet(account.address);
    });
  }, [wallets, connected, readWallet]);
  // What this browser last knew of its wallet, shown the moment the page wakes and checked
  // against the chain as soon as the wallet answers.
  useEffect(() => {
    setCached(readSaving());
  }, []);
  // A remembered wallet that never answers (the extension removed or locked) must not keep the
  // remembered state on the page: after three seconds the sentence comes back.
  useEffect(() => {
    if (connected || view) return;
    const t = setTimeout(() => {
      setCached(null);
      settleHold();
    }, 3_000);
    return () => clearTimeout(t);
  }, [connected, view]);

  // A sponsor's suggested rate, until the person chooses their own.
  useEffect(() => {
    if (
      invite &&
      !rateTouched &&
      (RATES as readonly number[]).includes(invite.suggestedRateBps)
    )
      setRateBps(invite.suggestedRateBps);
  }, [invite, rateTouched]);

  // While short of SOL, look again every few seconds: the card moves on by itself when it lands.
  useEffect(() => {
    if (!shortOfSol || !connected) return;
    const t = setInterval(() => void readWallet(connected.account.address), 6_000);
    return () => clearInterval(t);
  }, [shortOfSol, connected, readWallet]);

  useEffect(() => {
    const d = sheetRef.current;
    if (!d) return;
    if (sheet && !d.open) d.showModal();
    else if (!sheet && d.open) d.close();
  }, [sheet]);

  // ── the one button ───────────────────────────────────────────────────────────────────
  const connect = async (w: Sendable): Promise<Connected | null> => {
    setPhase("connecting");
    setWhy(null);
    const r = await signInWith(w, { session: "when-free" });
    if (!r.ok) {
      setPhase("idle");
      setWhy(r.why || null);
      return null;
    }
    rememberWallet(w.name);
    const c = { wallet: w, account: r.value.account };
    setConnected(c);
    return c;
  };

  const go = async (picked?: Sendable) => {
    setWhy(null);
    // First tap with no wallet known: connect, read it, and show its own first payment. The
    // approval is the next tap, once the person has seen exactly what it will do.
    if (!connected) {
      const w = picked ?? (wallets.length === 1 ? wallets[0] : undefined);
      if (!w) {
        setSheet(true);
        return;
      }
      setSheet(false);
      const c = await connect(w);
      if (!c) return;
      setPhase("building");
      const v = await readWallet(c.account.address);
      setPhase("idle");
      if (!v)
        setWhy(
          "This wallet could not be read just now. Try again in a moment; nothing was signed.",
        );
      return;
    }
    const c = connected;
    setPhase("building");
    // While the wallet is open, have the stock's price posted, so the first save does not wait for it.
    if (first && stock.ready !== false) {
      void fetch("/api/start/wake", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ mint }),
      }).catch(() => undefined);
    }
    const v = await readWallet(c.account.address);
    if (!v)
      return fail(
        "This wallet could not be read just now. Try again in a moment; nothing was signed.",
      );
    if (v.saving || BigInt(v.lamports) < BigInt(v.needLamports)) {
      // The card now says which, in place: already saving, or a little SOL first.
      setPhase("idle");
      return;
    }
    let built: { transactions: string[]; joins: number; first: Done["first"]; error?: string };
    try {
      const res = await fetch("/api/start/tx", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          owner: c.account.address,
          assetMint: mint,
          rateBps,
          firstUsdc: (first?.basisUsdc ?? 0n).toString(),
          attested: true,
        }),
      });
      built = await res.json();
      if (!res.ok)
        return fail(built.error ?? "Starting could not be prepared. Nothing was signed.");
    } catch {
      return fail("Could not reach Scrip. Nothing was signed.");
    }

    setPhase("signing");
    const sent = await signAndSend(
      c.wallet,
      c.account,
      fromBase64(built.transactions[0]!),
      cluster,
    );
    if (!sent.ok) {
      if (sent.why) return fail(sent.why);
      setPhase("idle");
      return;
    }
    setPhase("confirming");
    const landed = await landedOrNot(sent.value);
    if (landed === "failed")
      return fail("It did not go through, so nothing moved. Try again in a moment.");
    // Scrip's servers look now, not at their next poll: the first save prints while the saver watches.
    void fetch("/api/start/wake", { method: "POST" }).catch(() => undefined);
    try {
      navigator.vibrate?.(24);
    } catch {
      // No haptics here.
    }
    rememberSaving({ address: c.account.address, rateBps, enabled: true, stock: stock.name });
    setDone({
      sig: sent.value,
      owner: c.account.address,
      settled: landed === "confirmed",
      rateBps,
      stock,
      first: built.first,
      joined: built.joins > 0 ? v.invites : [],
    });
    setPhase("done");
  };

  function fail(message: string) {
    setWhy(message);
    setPhase("failed");
  }

  const busy =
    phase === "connecting" ||
    phase === "building" ||
    phase === "signing" ||
    phase === "confirming";

  // ── what the card says, in order of what is true ─────────────────────────────────────
  if (done) return <Started done={done} compact={compact} openPlan={openPlan} />;
  if (view?.saving && connected) return <AlreadySaving saving={view.saving} />;
  // Before the wallet has answered: what this browser last knew, so a saver never sees the start
  // sentence flash up and away. The read above replaces it within a second, either way.
  if (cached && !view && phase === "idle")
    return (
      <AlreadySaving
        saving={{
          rateBps: cached.rateBps,
          enabled: cached.enabled,
          state: "",
          stock: cached.stock,
          slug: "",
        }}
      />
    );

  // ── the payment the card opens on ────────────────────────────────────────────────────
  // The wallet's own last payment once it is known. Until then, and for a wallet with nothing to
  // start from, a worked example: stamped EXAMPLE wherever its figures show.
  const reading = Boolean(connected) && !pay;
  const own = connected ? first : null;
  const paidUsd = own ? Number(own.basisUsdc) / 1e6 : EXAMPLE_USD;
  const sliceUsd = own ? Number(own.sliceUsdc) / 1e6 : (EXAMPLE_USD * rateBps) / 10_000;
  const units = stock.perUnitUsd ? sliceUsd / stock.perUnitUsd : null;
  const headLabel = reading
    ? "Reading this wallet’s last payment"
    : own?.payment
      ? `Your last payment · ${dayMonth(own.payment.at)}`
      : own
        ? "The USDC in your wallet"
        : connected
          ? "Your next payment"
          : "A payment";
  const slabLabel = own?.payment ? "Landed in your wallet" : own ? "In your wallet" : "Lands in your wallet";
  const slabAmount = `${own && !own.payment ? "" : "+"}${money2(paidUsd)}`;

  return (
    <div className={`sp-go${compact ? " is-compact" : ""}`} id="start">
      <p className="sp-go-head">
        <span className="sp-label">{headLabel}</span>
        {own || reading ? null : <span className="sp-stamp">Example</span>}
        {reading ? null : <span className="sp-go-sr">{slabAmount}</span>}
      </p>
      {/* The slab is the payment; the cut moves with the rate, and the slice slides up each time. */}
      <div className={`sp-go-slab${reading ? " is-reading" : ""}`} aria-hidden>
        <Slab
          key={`${rateBps}-${own?.payment?.sig ?? (own ? "held" : "example")}`}
          record={{ id: own?.payment?.sig ?? "start", paidUsd, rate: rateBps / 10_000 }}
          label={slabLabel}
          amount={slabAmount}
          width={400}
          height={128}
          text={!reading}
        />
      </div>

      <p className="sp-go-ask" id="sp-go-ask">
        Save how much of every payment?
      </p>
      <div className="sp-go-rates" role="radiogroup" aria-labelledby="sp-go-ask">
        {RATES.map((bps) => (
          <button
            key={bps}
            type="button"
            role="radio"
            aria-checked={rateBps === bps}
            className={`sp-go-rate${rateBps === bps ? " is-selected" : ""}`}
            onClick={() => {
              setRateBps(bps);
              setRateTouched(true);
            }}
          >
            {bps / 100}%
          </button>
        ))}
      </div>

      <p className="sp-go-into">
        <span className="amt">{reading ? "…" : dollars(sliceUsd)}</span>
        <span className="w">goes into</span>
      </p>
      <StockPicker stocks={stocks} mint={mint} onPick={setMint} moves={moves} />
      <p className="sp-go-issuer">
        {units && !reading ? `About ${approxUnits(units)} ${stock.name} at Jupiter’s display price. ` : ""}
        {stock.issuerLine}
      </p>

      {stock.ready === false ? (
        // Said before anyone approves: a promise of seconds over a price days old is the one
        // sentence that would make Scrip read as broken. The cause is not guessed; the chain
        // only proves the price is old.
        <p className="sp-go-wait">
          Saves into {stock.name} are waiting for a verified price: the newest on Solana is{" "}
          {stock.waited} old. Until a fresh one arrives, your USDC stays in your wallet.
        </p>
      ) : null}
      {own?.capped && own.payment ? (
        <p className="sp-go-note">
          That payment was {dollars(Number(own.payment.usdc) / 1e6)}; a first save takes at most
          $50, so the first one counts {dollars(paidUsd)} of it.
        </p>
      ) : null}
      {connected && pay && !own ? (
        <p className="sp-go-note">
          {skipFirst
            ? "Your first save will be your next payment."
            : "This wallet holds too little USDC to start from, so your first save will be your next payment."}{" "}
          {skipFirst && couldFirst ? (
            <button type="button" className="sp-go-textbtn" onClick={() => setSkipFirst(false)}>
              Start with my last payment instead
            </button>
          ) : null}
        </p>
      ) : null}

      {invite ? (
        <p className="sp-start-match">
          <strong>{invite.sponsorName ?? "Your sponsor"}</strong> adds {invite.matchBps / 100}%
          of every automatic save, up to {dollars(Number(invite.monthlyCapUsdc) / 1e6)} a month,
          in {invite.stock}. Starting joins their Plan.
        </p>
      ) : openPlan && connected && connected.account.address !== openPlan.sponsor ? (
        // Scrip's own Plan while it has room: said before anyone starts, and said as it is — a
        // request after starting, read by a person, not a match that comes with the start.
        <p className="sp-start-offer">
          <strong>Scrip matches its first savers:</strong> {openPlan.matchBps / 100}% of every
          automatic save, up to {dollars(openPlan.capUsd)} a month, in {openPlan.stockName}.
          After you start, ask to join.
        </p>
      ) : null}

      {MAINNET_PAUSED ? (
        <p className="sp-start-paused">{PAUSED_START}</p>
      ) : shortOfSol && connected && view ? (
        <NeedSol
          address={connected.account.address}
          have={BigInt(view.lamports)}
          need={BigInt(view.needLamports)}
          parts={view.needParts ?? null}
          solUsd={solUsd}
        />
      ) : (
        <>
          <p className="sp-go-trust">
            Scrip can move at most $200, only into stock. Stop any time.
          </p>
          <CutButton disabled={busy} onClick={() => void go()}>
            {phase === "connecting"
              ? "Connect in your wallet…"
              : phase === "building"
                ? connected && pay
                  ? "Preparing…"
                  : "Reading your wallet…"
                : phase === "signing"
                  ? "Approve in your wallet…"
                  : phase === "confirming"
                    ? "Starting on Solana…"
                    : phase === "failed"
                      ? "Try again"
                      : connected
                        ? `Save ${pct}% of every payment`
                        : "Connect a wallet to start"}
          </CutButton>
          {why ? <p className="sp-start-why">{why}</p> : null}
          {connected?.wallet.name === "Phantom" && !why ? (
            // Said before the wallet says it, so it reads as expected rather than as an alarm.
            <p className="sp-go-heads">
              Phantom may show a red warning that this site asks to move funds in the future.
              That is the $200 limit above, only into {stock.name}, while Phantom reviews
              scrip.work; you can take it back any time.
            </p>
          ) : null}
          <p className="sp-go-under">
            {connected
              ? "One approval in your wallet."
              : "It opens on your own last payment."}{" "}
            Not offered to US persons; starting confirms you are not one.
          </p>
          <details className="sp-go-more">
            <summary>How it works</summary>
            <p>
              {own
                ? stock.ready === true
                  ? `Seconds after you approve, Scrip saves ${dollars(sliceUsd)} of this the way it will save every payment after: by itself, at a price Pyth verifies, onto a receipt you can open.`
                  : `After you approve, Scrip saves ${dollars(sliceUsd)} of this the way it will save every payment after: by itself, at a price Pyth verifies, onto a receipt you can open.`
                : `Every payment that lands in your wallet saves ${pct}% of itself as ${stock.name}, by itself, at a price Pyth verifies, onto a receipt you can open. Your wallet, never ours.`}
            </p>
            <p>
              Starting sets aside about {costText(view, solUsd)} of SOL: a small deposit for your
              savings record, and prepaid fees for your next automatic saves (each uses about
              0.003 SOL). Whatever is unused comes back when you stop, in Settings.
            </p>
            {own ? (
              <p>
                <button type="button" className="sp-go-textbtn" onClick={() => setSkipFirst(true)}>
                  Start with my next payment instead
                </button>
              </p>
            ) : null}
            {connected ? (
              <p>
                Connected as <span className="mono">{short(connected.account.address)}</span>.{" "}
                <button
                  type="button"
                  className="sp-go-textbtn"
                  onClick={() => {
                    rememberWallet(null);
                    rememberSaving(null);
                    setCached(null);
                    setConnected(null);
                    setView(null);
                    setPay(null);
                    setSkipFirst(false);
                  }}
                >
                  Use another wallet
                </button>
              </p>
            ) : null}
          </details>
        </>
      )}

      <dialog
        ref={sheetRef}
        className="sp-save-dialog sp-save-sheet"
        aria-label="Choose your wallet"
        onClose={() => setSheet(false)}
        onCancel={() => setSheet(false)}
      >
        <div className="sp-save-dialog-head">
          <p className="sp-save-sheet-title">
            {wallets.length ? "Choose your wallet" : "Open in your wallet app"}
          </p>
          <button
            type="button"
            className="sp-save-icon-btn"
            onClick={() => setSheet(false)}
            aria-label="Close"
          >
            <X size={18} strokeWidth={2} aria-hidden />
          </button>
        </div>
        {sheet ? <WalletList wallets={wallets} onPick={(w) => void go(w)} /> : null}
      </dialog>
    </div>
  );
}

// ── the stock: a Market row that opens the list ─────────────────────────────────────────

function Move({ pct }: { pct: number | null }) {
  if (pct === null) return null;
  const down = pct < 0;
  return (
    <span className={down ? "sp-down" : "sp-up"}>
      {down ? "▼" : "▲"} {Math.abs(pct).toFixed(2)}%
    </span>
  );
}

function StockPicker({
  stocks,
  mint,
  onPick,
  moves,
}: {
  stocks: readonly StartStock[];
  mint: string;
  onPick: (mint: string) => void;
  moves?: Readonly<Record<string, number>>;
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const stock = stocks.find((s) => s.mint === mint) ?? stocks[0]!;
  // Those that can save now first; the rest say they wait for a price.
  const ordered = useMemo(
    () => [...stocks].sort((a, b) => Number(b.ready !== false) - Number(a.ready !== false)),
    [stocks],
  );
  // "Saves now" is news only while some stocks wait; on an ordinary day every row would say it.
  const mixed = stocks.some((s) => s.ready === false) && stocks.some((s) => s.ready === true);

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  return (
    <div className="sp-go-pickbox" ref={box}>
      <button
        type="button"
        className="sp-go-pick"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`Into ${stock.name}. Change the stock`}
        onClick={() => setOpen((o) => !o)}
      >
        <StockLogo mint={stock.mint} size={44} eager />
        <span className="txt">
          <span className="name">{stock.name}</span>
          <span
            className="px"
            title="Jupiter's display price and its move over 24 hours. A save settles against a verified price."
          >
            {stock.perUnitUsd ? money2(stock.perUnitUsd) : stock.ticker}{" "}
            <Move pct={moves?.[stock.mint] ?? null} />
          </span>
        </span>
        <span className="chg">Change</span>
      </button>
      {open ? (
        <div className="sp-go-menu" role="listbox" aria-label="Into which stock">
          {ordered.map((s) => (
            <button
              key={s.mint}
              type="button"
              role="option"
              aria-selected={s.mint === mint}
              className={`sp-go-opt${s.mint === mint ? " is-selected" : ""}`}
              onClick={() => {
                onPick(s.mint);
                setOpen(false);
              }}
            >
              <StockLogo mint={s.mint} size={36} />
              <span className="txt">
                <span className="name">
                  {s.name} <span className="tick">{s.ticker}</span>
                </span>
                <span className={`note${s.ready === false ? " is-waiting" : ""}`}>
                  {s.ready === false
                    ? `Waiting for a verified price, the newest is ${s.waited} old`
                    : mixed && s.ready
                      ? `Saves now. ${s.issuerLine.split(".")[0]}`
                      : s.issuerLine.split(".")[0]}
                </span>
              </span>
              {s.perUnitUsd ? <span className="px">{money2(s.perUnitUsd)}</span> : null}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/** Dollars to the cent, always: a price or a payment on a slab. */
function money2(usd: number): string {
  return `$${usd.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/**
 * THIS BROWSER'S WALLET ALREADY SAVES — remembered, so the next visit's front door can hold the
 * start sentence back before first paint (the head script in `app/layout.tsx` reads it) instead
 * of flashing it for the second it takes to read the wallet and say "you save 10% of every
 * payment". `data-known` releases the hold once the card knows either way; CSS also releases it
 * after three seconds, whatever happens here.
 */
const SAVING_KEY = "scrip:saving";
type SavingCache = {
  readonly address: string;
  readonly rateBps: number;
  readonly enabled: boolean;
  readonly stock: string | null;
};
function readSaving(): SavingCache | null {
  try {
    const j = JSON.parse(
      localStorage.getItem(SAVING_KEY) ?? "null",
    ) as Partial<SavingCache> | null;
    return j && typeof j.address === "string" && typeof j.rateBps === "number"
      ? {
          address: j.address,
          rateBps: j.rateBps,
          enabled: j.enabled !== false,
          stock: j.stock ?? null,
        }
      : null;
  } catch {
    return null;
  }
}
function rememberSaving(saving: SavingCache | null): void {
  try {
    if (saving) localStorage.setItem(SAVING_KEY, JSON.stringify(saving));
    else localStorage.removeItem(SAVING_KEY);
  } catch {
    // Storage refused: the next visit simply shows the sentence first.
  }
  const root = document.documentElement;
  if (saving) root.setAttribute("data-saving", "1");
  else root.removeAttribute("data-saving");
}
function settleHold(): void {
  document.documentElement.setAttribute("data-known", "1");
}

/** Units at Jupiter's display price, short: an illustration of the slice, never a settlement. */
function approxUnits(n: number): string {
  if (n >= 0.01)
    return n.toLocaleString("en-US", { minimumFractionDigits: 4, maximumFractionDigits: 4 });
  return n.toLocaleString("en-US", { maximumSignificantDigits: 3 });
}

/** Ask the chain until it answers, for at most a minute and a half. */
async function landedOrNot(sig: string): Promise<"confirmed" | "failed" | "pending"> {
  for (let i = 0; i < 60; i += 1) {
    const r = await fetch(`/api/tx/${sig}`, { cache: "no-store" })
      .then((x) => x.json() as Promise<{ state?: string }>)
      .catch(() => null);
    if (r?.state === "confirmed") return "confirmed";
    if (r?.state === "failed") return "failed";
    await new Promise((res) => setTimeout(res, 1_500));
  }
  return "pending";
}

function costText(view: WalletView | null, solUsd: number | null): string {
  // Before a wallet is known: the sum for a new wallet, about 0.026 SOL.
  const lamports =
    view && !view.saving ? Number(view.needLamports) - 890_880 - 3_200_000 : 23_400_000;
  const money = solInMoney(lamports, solUsd);
  return `${(lamports / 1e9).toFixed(3)} SOL${money ? ` (${money})` : ""}`;
}

/**
 * Short of SOL to start: what starting needs in total, what the wallet has, the difference, and
 * where each part goes, so nobody is asked for an amount without its reason (a builder's
 * feedback, 7 December: "it will be better if it just shows how much will be needed").
 */
function NeedSol({
  address,
  have,
  need,
  parts,
  solUsd,
}: {
  address: string;
  have: bigint;
  need: bigint;
  parts: { saves: string; record: string; usdcAccount: string; room: string } | null;
  solUsd: number | null;
}) {
  // The network fee and Solana's minimum stays last: `needFigures` lets the last part take what
  // rounding left, so the rows add up to the total as written.
  const labels = [
    { k: "Prepaid fees for your next saves", note: "about 0.003 SOL a save; unused fees come back when you stop" },
    { k: "Your savings record's deposit", note: "comes back when you stop" },
    { k: "This wallet's USDC account", note: "a deposit in an account you own" },
    { k: "Network fee and Solana's minimum", note: "most of it stays in your wallet" },
  ];
  const lamports = parts ? [parts.saves, parts.record, parts.usdcAccount, parts.room].map((v) => BigInt(v)) : null;
  const f = needFigures(need, have, lamports);
  const money = solInMoney(Number(f.send * MILLI_SOL), solUsd);
  const rows =
    f.parts && lamports
      ? labels.map((l, i) => ({ ...l, v: f.parts![i]!, lamports: lamports[i]! })).filter((r) => r.lamports > 0n)
      : [];
  return (
    <div className="sp-start-sol" role="status">
      <p className="title">Starting needs {milliSolText(f.total)} SOL</p>
      <p>
        This wallet has {milliSolText(f.have)} SOL. Send <strong>{milliSolText(f.send)} SOL</strong>
        {money ? ` (${money})` : ""} more to it.
      </p>
      {rows.length > 0 ? (
        <dl className="sp-start-need">
          {rows.map((r) => (
            <div key={r.k}>
              <dt>
                {r.k}
                <span>{r.note}</span>
              </dt>
              <dd>{milliSolText(r.v)} SOL</dd>
            </div>
          ))}
        </dl>
      ) : null}
      <div className="addr">
        <QrClient text={`solana:${address}`} size={112} label="This wallet's address" />
        <div>
          <p className="mono">{address}</p>
          <CopyText text={address} label="Copy the address" />
        </div>
      </div>
      <p className="checking">This card moves on by itself when the SOL arrives.</p>
    </div>
  );
}

function AlreadySaving({ saving }: { saving: NonNullable<WalletView["saving"]> }) {
  return (
    <div className="sp-start sp-start-done">
      <p className="sp-start-done-title">
        {saving.enabled ? <ScripMark size={26} rate={saving.rateBps / 10_000} /> : null}
        {saving.enabled
          ? `Saving ${saving.rateBps / 100}% of every payment`
          : "Saving every payment is stopped"}
      </p>
      <p className="sp-start-done-sub">
        {saving.enabled
          ? `Into ${saving.stock ?? "your stock"}, by itself, as payments land.`
          : "Turn it back on whenever you like."}
      </p>
      <div className="sp-start-done-actions">
        <CutLink href="/app">Open your savings</CutLink>
        <Link href={saving.enabled ? "/app/save" : "/app/rule"} className="sp-start-secondary">
          {saving.enabled ? "Save more now" : "Turn it back on"}
        </Link>
      </div>
    </div>
  );
}

// ── after the approval: watching the first save happen ──────────────────────────────────

type Watch = {
  ruleOn: boolean;
  enabledUnix: number;
  unswept: string;
  sliceNext: string;
  waitingForPrice: boolean;
  first: {
    sig: string;
    basisUsdc: string;
    paidUsdc: string;
    amountRaw: string;
    settledUnix: number;
    seconds: number;
    match: { by: string; usdc: string; amountRaw: string } | null;
  } | null;
  asset: { symbol: string; name: string; decimals: number } | null;
};

function useWatch(
  owner: string,
  on: boolean,
): { watch: Watch | null; elapsed: number; over: boolean } {
  const [watch, setWatch] = useState<Watch | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [t0] = useState(() => Date.now());
  const over = now - t0 > WATCH_MS;
  const printed = Boolean(watch?.first);

  useEffect(() => {
    if (!on || over) return;
    let stop = false;
    let woke = false;
    const look = async () => {
      const r = await fetch(`/api/start/watch/${owner}`, { cache: "no-store" }).catch(
        () => null,
      );
      if (stop || !r?.ok) return;
      const w = (await r.json().catch(() => null)) as Watch | null;
      if (!w) return;
      setWatch(w);
      // Money waiting with no receipt half a minute in: ask Scrip's servers to look again.
      if (!w.first && BigInt(w.sliceNext || "0") > 0n && Date.now() - t0 > 30_000 && !woke) {
        woke = true;
        void fetch("/api/start/wake", { method: "POST" }).catch(() => undefined);
      }
    };
    void look();
    // After the first receipt, a little longer, for a sponsor's match landing seconds behind it.
    const t = setInterval(() => void look(), printed ? POLL_MS * 2 : POLL_MS);
    const stopAfter = printed ? setTimeout(() => clearInterval(t), 60_000) : null;
    return () => {
      stop = true;
      clearInterval(t);
      if (stopAfter) clearTimeout(stopAfter);
    };
  }, [owner, on, over, printed, t0]);

  useEffect(() => {
    if (printed || over) return;
    const t = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(t);
  }, [printed, over]);

  return { watch, elapsed: Math.max(0, Math.floor((now - t0) / 1000)), over };
}

function Started({
  done,
  compact,
  openPlan,
}: {
  done: Done;
  compact: boolean;
  openPlan: StartCardProps["openPlan"];
}) {
  const { watch, elapsed, over } = useWatch(done.owner, true);
  const [t0] = useState(() => Math.floor(Date.now() / 1000));
  // Scrip's own Plan, for somebody who did not just join one and is not its sponsor.
  const offer =
    openPlan && done.joined.length === 0 && done.owner !== openPlan.sponsor ? openPlan : null;
  const pct = done.rateBps / 100;
  const rate = done.rateBps / 10_000;
  const name = done.stock.name;
  const f = watch?.first ?? null;
  const decimals = watch?.asset?.decimals ?? done.stock.decimals;
  const waitingSlice = watch ? BigInt(watch.sliceNext || "0") : 0n;
  const expected = done.first ? BigInt(done.first.sliceUsdc) : waitingSlice;
  const basisUsd = done.first
    ? Number(done.first.basisUsdc) / 1e6
    : Number(watch?.unswept ?? "0") / 1e6;
  // The fact and its time: since saving was turned on, or since this card began to watch.
  const since = clock(done.first && watch?.enabledUnix ? watch.enabledUnix : t0);

  return (
    <div className={`sp-start sp-start-done${compact ? " is-compact" : ""}`} role="status">
      <p className="sp-start-done-title">
        <ScripMark size={26} rate={rate} />
        Saving {pct}% of every payment
      </p>
      <p className="sp-start-done-sub">
        Into {name}, by itself, as payments land.{" "}
        {done.settled
          ? ""
          : "Solana is still confirming it; your savings page shows it the moment it lands."}
      </p>

      {f ? (
        <div className="sp-watch-got">
          <Link href={`/receipt/${f.sig}`} className="sp-watch-fig">
            <StockLogo mint={done.stock.mint} size={56} eager />
            <span className="txt">
              <span className="amt">{dollars(Number(f.paidUsdc) / 1e6)}</span>
              <span className="of">of {name}</span>
              <span className="u">
                {unitsText(f.amountRaw, decimals)} {name} · {stampUTC(f.settledUnix)}
              </span>
            </span>
          </Link>
          {/* The success is the object: the slice slides up the cut and locks. */}
          <div className="sp-go-slab" aria-hidden>
            <Slab
              key={f.sig}
              record={{
                id: f.sig,
                paidUsd: Number(f.basisUsdc) / 1e6,
                rate,
                added: f.match ? { usd: Number(f.match.usdc) / 1e6, by: f.match.by } : null,
              }}
              width={400}
              height={112}
            />
          </div>
          <Strip
            paid={dollars(Number(f.basisUsdc) / 1e6)}
            slice={`${pct}%`}
            later={describeSeconds(f.seconds)}
            laterNote={done.first ? "after saving was turned on" : "after the payment landed"}
          />
          {f.match ? (
            <p className="sp-watch-added">
              + {dollars(Number(f.match.usdc) / 1e6)} Added by {f.match.by}
              <span className="u">
                {unitsText(f.match.amountRaw, decimals)} {name}
              </span>
            </p>
          ) : null}
          <p className="sp-start-next">
            <strong>That is what every payment does now.</strong> When USDC lands in this
            wallet, {pct}% of it becomes {name} like this, with its own receipt.{" "}
            <Link href={`/receipt/${f.sig}`}>Open the receipt</Link>
          </p>
        </div>
      ) : done.first || waitingSlice > 0n ? (
        <div className="sp-watch" aria-live="polite">
          <div className="sp-go-slab" aria-hidden>
            <Slab
              record={{ id: done.sig, paidUsd: basisUsd > 0 ? basisUsd : 1, rate, waiting: true }}
              label={done.first ? "Counted as your first payment" : "Landed in your wallet"}
              width={400}
              height={112}
              text={basisUsd > 0}
            />
          </div>
          {watch?.waitingForPrice ? (
            <p className="sp-watch-line is-wait">
              {dollars(Number(expected) / 1e6)} waiting for a verified price since {since}. It
              stays in your wallet as USDC until then.
            </p>
          ) : over ? (
            <p className="sp-watch-line is-wait">
              {dollars(Number(expected) / 1e6)} into {name} has been waiting since {since},
              longer than usual. Your savings page shows it the moment it lands.
            </p>
          ) : (
            <p className="sp-watch-line">
              <span>
                Saving {dollars(Number(expected) / 1e6)} into {name}, by itself
              </span>
              <span className="secs">{elapsed} s</span>
            </p>
          )}
        </div>
      ) : (
        <>
          <p className="sp-watch-line">
            Waiting for your next payment. Send any USDC to this wallet, from anywhere, and
            watch it save itself here.
          </p>
          <div className="sp-watch-addr">
            <QrClient text={`solana:${done.owner}`} size={104} label="This wallet's address" />
            <div>
              <p className="mono">{done.owner}</p>
              <CopyText text={done.owner} label="Copy the address" />
            </div>
          </div>
        </>
      )}

      {done.joined.map((j) => (
        <p key={j.plan} className="sp-start-match">
          <strong>{j.sponsorName ?? "Your sponsor"}</strong> adds {j.matchBps / 100}% of every
          automatic save, up to {dollars(Number(j.monthlyCapUsdc) / 1e6)} a month. You joined
          their Plan.
        </p>
      ))}
      {offer ? <RequestToJoin plan={offer} compact /> : null}
      {done.joined.length === 0 && !offer && f ? (
        <p className="sp-start-next">
          Whoever pays you can add to every automatic save, in stock, with a Plan the program
          enforces. Ask them: the message carries a link that shows them how.
        </p>
      ) : null}
      <div className="sp-start-done-actions">
        {/* A full load, so the page reads the new session and the new record for certain. */}
        <CutButton onClick={() => window.location.assign("/app")}>Open your savings</CutButton>
        {done.joined.length === 0 ? (
          <AskForMatch
            from={short(done.owner)}
            className="sp-start-secondary"
            label="Ask whoever pays you to match it"
          />
        ) : null}
      </div>
    </div>
  );
}

/** The reader's own clock, to the minute: "10:15". */
function clock(unix: number): string {
  return new Date(unix * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function WalletList({
  wallets,
  onPick,
}: {
  wallets: readonly Sendable[];
  onPick: (w: Sendable) => void;
}) {
  if (wallets.length === 0) {
    const here = typeof window === "undefined" ? "https://scrip.work/" : window.location.href;
    return (
      <div className="sp-save-sheet-body">
        {isPhone() ? (
          <>
            <p className="sp-save-sheet-say">
              Open Scrip inside your wallet app, where starting takes one approval.
            </p>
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
            Scrip uses a Solana wallet you already have. Install{" "}
            <a href="https://phantom.app">Phantom</a>,{" "}
            <a href="https://solflare.com">Solflare</a> or{" "}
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
          <button
            key={w.name}
            type="button"
            className="sp-save-wallet"
            onClick={() => onPick(w)}
          >
            {w.icon ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={w.icon} alt="" width={22} height={22} />
            ) : null}
            {w.name}
          </button>
        ))}
      </div>
    </div>
  );
}
