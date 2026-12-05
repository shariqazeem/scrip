"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { type ReactNode, useEffect, useRef, useState } from "react";
import type { LiveArrival, LiveView } from "@/lib/book/live-types";
import { milestonesFor, nextWholeShare } from "@/lib/book/milestones";
import { InstallPrompt, OfflineNotice } from "./offline";
import { bps, dateUTC, short, since, unitsFromRaw, usd, usdc, usdcAligned } from "@/lib/format";
import { priceWait } from "@/lib/book/waiting";
import { nameOf } from "@/lib/save/names";
import { sweepsCovered } from "@/lib/rule/slice";
import { EmptyStub, GhostStub } from "@/components/stub/stub";
import { StubFromArrival } from "@/components/stub/from-row";
import { ScripMark } from "@/components/brand/scrip-mark";
import { Slab } from "@/components/brand/slab";
import { StockLogo } from "@/components/stock/stock-logo";
import { CopyText } from "./copy-text";
import { PauseResume } from "./pause-resume";
import "./live.css";
import "./savings-home.css";

/**
 * THE MOMENT, LIVE.
 *
 * Polls the live view every four seconds while the tab is in view, and at once when it comes
 * back into view. When the owner's USDC rises above the watermark
 * a ghost stub appears: landed, not yet swept. When a receipt for this owner appears that
 * was not there before, a real stub prints at the top of the register — the one moment of
 * motion the product has. Everything shown is read from the chain or a receipt.
 *
 * Three modes: the owner's home, the public page, and the front door (a short register
 * under the printer, nothing else).
 */
const STATE_LINE: Record<LiveView["state"], string> = {
  on: "saving every payment",
  paused: "stopped: Scrip cannot move your USDC",
  "delegate-replaced": "paused: another app took the permission",
  "allowance-exhausted": "limit used up",
  "float-empty": "prepaid saves used up",
  "no-usdc-account": "no USDC account yet",
  off: "not saving automatically",
};
/** The owner's status, in a word or two a person says. */
const STATE_WORD: Record<LiveView["state"], string> = {
  on: "On",
  paused: "Stopped",
  "delegate-replaced": "Paused",
  "allowance-exhausted": "Limit used up",
  "float-empty": "Prepaid saves used up",
  "no-usdc-account": "No USDC account yet",
  off: "Off",
};

export function LiveBook({
  initial,
  mode,
  site,
  limit,
  children,
  hideHoldings = false,
  hideHead = false,
  head,
}: {
  initial: LiveView;
  mode: "owner" | "public" | "front";
  site: string;
  limit?: number;
  children?: ReactNode;
  /** The owner's home lists every stock above this; the register's own list would repeat it. */
  hideHoldings?: boolean;
  /** No savings record yet, only stock somebody added: the receipts without the rule's header. */
  hideHead?: boolean;
  /** The owner's home only: what sits between the header strip and the last payment (the total). */
  head?: ReactNode;
}) {
  const [view, setView] = useState<LiveView>(initial);
  const [printing, setPrinting] = useState<string | null>(null);
  const [publishing, setPublishing] = useState(false);
  const seen = useRef<Set<string>>(new Set(initial.arrivals.map((a) => a.id)));
  const router = useRouter();

  useEffect(() => {
    let alive = true;
    const later: ReturnType<typeof setTimeout>[] = [];
    const tick = async () => {
      // A tab nobody is looking at asks nothing. Every poll is a set of chain reads, and one tab
      // left open on a register asked 22,139 times; a hidden tab catches up the moment it is seen.
      if (document.visibilityState === "hidden") return;
      try {
        const res = await fetch(`/api/book/live/${initial.owner}`, { cache: "no-store" });
        if (!res.ok || !alive) return;
        const next = (await res.json()) as LiveView;
        const fresh = next.arrivals.find((a) => !seen.current.has(a.id));
        for (const a of next.arrivals) seen.current.add(a.id);
        setView(next);
        if (fresh) {
          setPrinting(fresh.id);
          setTimeout(() => setPrinting(null), 2_000);
          // Everything else on the owner's page — what the savings are worth, what was saved
          // and matched, the first steps — was read when it opened. A new receipt changes all
          // of it, and a sponsor's match lands a few seconds after the save it matches.
          if (mode === "owner") {
            router.refresh();
            for (const ms of [20_000, 60_000]) later.push(setTimeout(() => alive && router.refresh(), ms));
          }
        }
      } catch {
        // A missed poll is not worth a word; the next one comes in four seconds.
      }
    };
    const t = setInterval(() => void tick(), 4_000);
    const onShow = () => {
      if (document.visibilityState === "visible") void tick();
    };
    document.addEventListener("visibilitychange", onShow);
    return () => {
      alive = false;
      clearInterval(t);
      document.removeEventListener("visibilitychange", onShow);
      for (const l of later) clearTimeout(l);
    };
  }, [initial.owner, mode, router]);

  const asset = view.asset;
  const unswept = BigInt(view.unswept);
  const warn = view.state !== "on" && view.state !== "off";
  const payUrl = view.handle ? `${site}/pay/${view.handle}` : null;
  const publicUrl = view.handle ? `${site}/@${view.handle}` : null;
  const arrivals = limit ? view.arrivals.slice(0, limit) : view.arrivals;
  // From the receipts themselves, so it survives Scrip's servers restarting.
  const lastSave = view.arrivals.find((a) => a.kind === "sweep")?.settledUnix ?? view.keeper.lastSweepAt ?? null;

  async function togglePublish() {
    setPublishing(true);
    try {
      const res = await fetch("/api/book/publish", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ published: !view.published }) });
      if (res.ok) setView({ ...view, published: !view.published });
    } finally {
      setPublishing(false);
    }
  }

  // Why nothing is settling, when the answer is the price rather than the rule. Derived from
  // the payload already polled: an equity has no price around the clock, and a register that
  // says nothing while money sits in it reads as a product that stopped. Computed before the
  // stub stack, because the front door shows the same stub: "a keeper is racing for this now"
  // over money that cannot settle yet was the one sentence a visitor read while it waited.
  const waiting = priceWait({ ruleOn: view.ruleOn, unswept: view.unswept, symbol: asset?.symbol ?? null, lastReason: view.keeper.lastReason });

  const register = (
    <div className={`stub-stack${mode === "front" ? " is-printed" : ""}`}>
      {unswept > 0n ? (
        <GhostStub
          landed={usdc(unswept)}
          line={
            waiting
              ? `no ${asset?.symbol ?? "asset"} price can be verified right now; it stays in the wallet and converts when one returns`
              : view.state === "on"
                ? "saving it now; the receipt prints here in seconds"
                : `nothing is saved while ${STATE_LINE[view.state]}`
          }
          symbol={asset?.symbol ?? "stock"}
          rateBps={view.rateNowBps}
          slice={BigInt(view.sliceNext || "0") > 0n ? usdc(BigInt(view.sliceNext)) : undefined}
          waiting={waiting !== null}
        />
      ) : null}
      {arrivals.length === 0 && unswept === 0n ? (
        <EmptyStub
          title="No automatic saves yet"
          note={view.ruleOn ? "The next USDC payment into this wallet is saved by itself, and its receipt prints here." : "Turn saving every payment back on, and the next USDC payment is saved with a receipt."}
        />
      ) : null}
      {arrivals.map((a: LiveArrival) => (
        <StubFromArrival key={a.id} a={a} handle={view.handle} compact printing={printing === a.id} />
      ))}
    </div>
  );

  if (mode === "front") {
    return (
      <div className="sp-front-book">
        <div className="stub-printer">
          <span className="live">
            <span className="dot" aria-hidden />
            {view.handle ? `@${view.handle}` : short(view.owner)}, live
          </span>
          <span>{waiting ? waiting.chip : view.ruleOn && asset ? `${bps(view.rateNowBps)} becomes ${nameOf(asset.symbol)}` : STATE_LINE[view.state]}</span>
        </div>
        {register}
        {children}
      </div>
    );
  }


  if (mode === "owner") {
    const rate = bps(view.rateNowBps);
    const stock = asset ? nameOf(asset.symbol) : "stock";
    const slice = BigInt(view.sliceNext || "0");
    const last = view.arrivals.find((a) => a.kind === "sweep") ?? null;
    const clock = `${new Date(view.at * 1000).toISOString().slice(11, 16)} UTC`;
    const fresh = view.ruleOn && view.sweeps === 0 && view.arrivals.length === 0 && unswept === 0n;
    const shown = view.arrivals.slice(0, ARRIVED_ROWS);
    const covered = sweepsCovered(BigInt(view.floatLamports));
    return (
      <div className="sp-home">
        {hideHead ? null : (
          <header className="sp-strip">
            <ScripMark size={18} rate={view.ruleOn ? Math.min(0.5, Math.max(0.01, view.rateNowBps / 10_000)) : undefined} />
            {view.ruleOn && asset ? (
              <p className="sp-strip-say">
                <strong>{view.state === "on" ? `Saving ${rate}` : STATE_WORD[view.state]}</strong>
                <span aria-hidden> · </span>
                <span>{stock}</span>
              </p>
            ) : (
              <p className="sp-strip-say">
                <strong>Not saving automatically</strong>
              </p>
            )}
            {view.ruleOn && view.state === "on" ? (
              <Link href="/app/rule#stop" className="sp-strip-act">
                Stop
              </Link>
            ) : !view.ruleOn ? (
              <Link href="/app/rule" className="sp-strip-act">
                Save every payment
              </Link>
            ) : null}
          </header>
        )}

        {hideHead ? null : (
          <>
            {view.ruleOn && view.state !== "on" ? (
              <div className="sp-home-fix">
                <p>
                  {view.state === "delegate-replaced"
                    ? "Another app took the permission on your USDC, which paused saving. Start again to give it back; payments count from today."
                    : view.state === "allowance-exhausted"
                      ? "Your limit is used up, so saving has paused. Your USDC stays where it is."
                      : view.state === "float-empty"
                        ? "Your prepaid saves are used up. Nothing is lost while it waits."
                        : view.state === "no-usdc-account"
                          ? "This wallet has no USDC account yet. The first USDC payment opens it."
                          : "Stopped: Scrip cannot move your USDC. Your stock stays in your wallet."}
                </p>
                <div className="sp-home-fix-act">
                  {view.state === "float-empty" ? (
                    <Link href="/app/settings" className="sp-action">
                      Prepay more saves
                    </Link>
                  ) : view.state === "no-usdc-account" ? null : (
                    <PauseResume state={view.state} />
                  )}
                </div>
              </div>
            ) : null}
            {view.ruleOn && !view.keeper.alive ? <p className="sp-home-why">Automatic saving is paused on Scrip&rsquo;s side right now. Payments that land wait in your wallet; nothing is lost.</p> : null}
            <OfflineNotice at={view.at} />
          </>
        )}

        {head}

        {hideHead ? null : unswept > 0n ? (
          <section className="sp-lastpay" aria-labelledby="sp-lastpay-h">
            <h2 id="sp-lastpay-h" className="sp-label">
              Last payment · {waiting || view.state !== "on" ? "waiting" : "saving now"}
            </h2>
            <div className="sp-lastpay-row">
              <Slab record={{ id: `${view.owner}:${view.unswept}`, paidUsd: Number(unswept) / 1e6, rate: view.rateNowBps / 10_000, waiting: true }} label="Paid in" amount={usdcAligned(unswept)} width={220} height={72} />
              <div className="sp-lastpay-say">
                {slice > 0n ? <p className="fig sp-wide">{usdcAligned(slice)}</p> : null}
                <p className="into">{waiting || view.state !== "on" ? `waiting, for ${stock}` : `going into ${stock}`}</p>
              </div>
            </div>
          </section>
        ) : last ? (
          <section className="sp-lastpay" aria-labelledby="sp-lastpay-h">
            <h2 id="sp-lastpay-h" className="sp-label">
              {last.atStart ? "Your first save" : "Last payment"} · {dayTime(last.settledUnix)}
            </h2>
            <Link href={`/receipt/${last.sig}`} className={`sp-lastpay-row${printing === last.id ? " is-printing" : ""}`} key={last.id}>
              <Slab
                record={{
                  id: last.sig,
                  paidUsd: Number(last.basisUsdc) / 1e6,
                  rate: last.rateBps / 10_000,
                  added: last.match ? { usd: Number(last.match.usdc) / 1e6, by: last.match.by } : null,
                }}
                label={last.atStart ? "At the start" : "Paid in"}
                amount={usdcAligned(BigInt(last.basisUsdc))}
                width={220}
                height={72}
              />
              <div className="sp-lastpay-say">
                <p className="fig sp-wide">{usdcAligned(BigInt(last.paidUsdc))}</p>
                <p className="into">into {nameOf(last.symbol)}</p>
                {last.match ? (
                  <p className="added">
                    + {usdcAligned(BigInt(last.match.usdc))} Added by {last.match.by}
                  </p>
                ) : null}
              </div>
            </Link>
          </section>
        ) : fresh ? (
          <section className="sp-lastpay is-try" aria-labelledby="sp-lastpay-h">
            <h2 id="sp-lastpay-h" className="sp-label">
              See it work now
            </h2>
            <p className="sp-lastpay-try">
              Send any USDC to this wallet. Seconds after it lands, {rate} becomes {stock} by itself, and it arrives below.
            </p>
            <div className="sp-lastpay-addr">
              <span className="addr">{view.owner}</span>
              <CopyText text={view.owner} label="Copy your address" />
            </div>
          </section>
        ) : null}

        <section className="sp-arrived" aria-labelledby="sp-arrived-h">
          <div className="sp-arrived-head">
            <h2 id="sp-arrived-h" className="sp-label">
              Arrived
            </h2>
            {view.arrivals.length > 0 ? (
              <Link href="/app/receipts" className="sp-arrived-all">
                All receipts
              </Link>
            ) : null}
          </div>
          <ul className="sp-arrived-rows">
            {unswept > 0n ? (
              <li className="sp-arrived-row is-waiting">
                <span className="tile" aria-hidden>
                  <svg viewBox="0 0 36 36" width="36" height="36">
                    <polygon points="8,1 35,1 28,35 1,35" fill="none" stroke="currentColor" strokeWidth="1.5" strokeDasharray="4 3" />
                  </svg>
                </span>
                <span className="what">
                  <strong>
                    {waiting && waiting.chip === "waiting for a price"
                      ? `${usdcAligned(slice > 0n ? slice : unswept)} waiting for a verified price`
                      : waiting
                        ? `${usdcAligned(unswept)} waiting for your next payment`
                        : view.state === "on"
                          ? `${usdcAligned(slice > 0n ? slice : unswept)} being saved now`
                          : `${usdcAligned(unswept)} landed and is not saved`}
                  </strong>
                  <span className="sub">
                    {waiting && waiting.chip === "waiting for a price"
                      ? `Of a ${usdcAligned(unswept)} payment, as of ${clock}. It stays in your wallet as USDC.`
                      : waiting
                        ? "Small payments are saved together. It stays in your wallet as USDC."
                        : view.state === "on"
                          ? `Of a ${usdcAligned(unswept)} payment. Its receipt arrives here in seconds.`
                          : `Nothing is saved while ${STATE_LINE[view.state]}.`}
                  </span>
                </span>
              </li>
            ) : null}
            {shown.map((a) => (
              <ArrivedRows key={a.id} a={a} at={view.at} printing={printing === a.id} />
            ))}
          </ul>
          {view.arrivals.length === 0 && unswept === 0n ? (
            <p className="sp-arrived-empty">
              {view.ruleOn ? "Nothing yet. The next USDC payment into this wallet is saved by itself and arrives here." : "Nothing yet. Stock saved or added for you arrives here, each with its receipt."}
            </p>
          ) : null}
          {waiting ? (
            <details className="sp-fold is-inline">
              <summary>How it works</summary>
              <p>{waiting.detail.replace("the rule settles it", "Scrip saves it").replace(" — under ten minutes old, with a confidence band under one percent — ", ", under ten minutes old, ")}</p>
            </details>
          ) : null}
        </section>

        {children}

        <details className="sp-fold">
          <summary>Limits, links and details</summary>
          <div className="sp-fold-body">
            {hideHead ? null : (
              <section className="sp-section">
                <p className="sp-section-label">
                  <span>Every payment</span>
                  <Link href="/app/rule">change</Link>
                </p>
                <div>
                  <Fact k="Status" v={waiting ? "Waiting for a price" : STATE_WORD[view.state]} />
                  {view.ruleOn ? (
                    <>
                      {view.escalateBps > 0 ? <Fact k="Rises" v={`${bps(view.escalateBps)} every three months`} /> : null}
                      <Fact k="Last automatic save" v={lastSave ? since(lastSave, view.at * 1000) : "none yet"} />
                      <Fact k="Scrip can still move" v={usdc(BigInt(view.usdc.delegatedAmount))} />
                      <Fact k="Prepaid" v={`${covered} more save${covered === 1 ? "" : "s"}`} />
                    </>
                  ) : null}
                </div>
                <div className="sp-live-actions">
                  {view.ruleOn ? <PauseResume state={view.state} /> : null}
                  {view.handle ? (
                    <button type="button" className="sp-action" disabled={publishing} onClick={() => void togglePublish()}>
                      {view.published ? "Public page on" : "Make a public page"}
                    </button>
                  ) : null}
                </div>
              </section>
            )}

            <Story view={view} showWorth={!hideHoldings} />

            {view.vesting.length > 0 ? (
              <section className="sp-section">
                <p className="sp-section-label">
                  <span>Vesting to you</span>
                  <Link href="/app/holdings">every grant</Link>
                </p>
                <div>
                  {view.vesting.map((g) => {
                    const total = BigInt(g.totalRaw);
                    const released = BigInt(g.releasedRaw);
                    const pct = total > 0n ? Number((released * 10_000n) / total) / 100 : 0;
                    return (
                      <p key={g.pda} className="sp-fact">
                        <span className="k">
                          <Link href={`/grant/${g.pda}`}>
                            {g.decimals !== null ? unitsFromRaw(total, g.decimals) : g.totalRaw} {g.symbol}
                          </Link>
                          {g.payerHandle ? ` from @${g.payerHandle}` : ""}
                        </span>
                        <span className="v">
                          {pct.toFixed(1)}% vested{view.at < g.startUnix + g.cliffSecs ? `, cliff ${dateUTC(g.startUnix + g.cliffSecs)}` : ""}
                        </span>
                      </p>
                    );
                  })}
                  <p className="sp-fact-note">In an escrow the payer created, that you can see, and that the payer cannot spend. While it vests, dividends reinvest into it.</p>
                </div>
              </section>
            ) : null}

            <StillHeld view={view} />
            <Milestones view={view} mode={mode} site={site} />

            {payUrl ? (
              <section className="sp-section">
                <p className="sp-section-label">
                  <span>Your pay link, for invoices and gifts</span>
                </p>
                <div className="sp-linkline">
                  <span className="sp-url">{payUrl}</span>
                  <CopyText text={payUrl} label="Copy" />
                </div>
                <p className="sp-fact-note">
                  Most money does not need it: USDC sent to your normal address is saved the same way. Add <span className="mono">?amount=50&amp;reason=…</span> to request a sum.
                </p>
              </section>
            ) : null}

            {view.published && publicUrl ? (
              <section className="sp-section">
                <p className="sp-section-label">
                  <span>Your public page</span>
                </p>
                <div className="sp-linkline">
                  <span className="sp-url">{publicUrl}</span>
                  <CopyText text={publicUrl} label="Copy" />
                </div>
                <p className="sp-fact-note">Anyone with the link can watch your saves arrive here. Turn it off any time.</p>
                <InstallPrompt />
              </section>
            ) : null}
          </div>
        </details>
      </div>
    );
  }

  // The public page: the same record, read by a visitor.
  return (
    <div className="sp-live">
      {hideHead ? null : (
        <header className="sp-live-head">
          {view.ruleOn && asset ? (
            <p className="sp-live-rule">
              Saving <span className="n">{bps(view.rateNowBps)}</span> of every payment into <span className="n">{nameOf(asset.symbol)}</span>
              {view.escalateBps > 0 ? `, rising ${bps(view.escalateBps)} every three months` : ""}.
            </p>
          ) : (
            <p className="sp-live-rule is-off">Not saving automatically.</p>
          )}
          <dl className={`sp-live-facts${warn || waiting ? " is-warn" : view.state === "off" ? " is-off" : ""}`}>
            <div className="is-state">
              <dt>Status</dt>
              <dd>
                <span className="dot" aria-hidden />
                {waiting ? "Waiting for a price" : STATE_WORD[view.state]}
              </dd>
            </div>
            {view.ruleOn ? (
              <>
                <div>
                  <dt>Last automatic save</dt>
                  <dd>{lastSave ? since(lastSave, view.at * 1000) : "none yet"}</dd>
                </div>
                <div>
                  <dt>Scrip can still move</dt>
                  <dd>{usdc(BigInt(view.usdc.delegatedAmount))}</dd>
                </div>
                <div>
                  <dt>Prepaid</dt>
                  <dd>
                    {sweepsCovered(BigInt(view.floatLamports))} more save{sweepsCovered(BigInt(view.floatLamports)) === 1 ? "" : "s"}
                  </dd>
                </div>
              </>
            ) : null}
          </dl>
          {waiting ? <p className="sp-live-why">{waiting.detail}</p> : null}
          <OfflineNotice at={view.at} />
        </header>
      )}

      <Story view={view} showWorth={!hideHoldings} />

      <div className="sp-live-grid">
        <section className="sp-section">
          <p className="sp-section-label">
            <span>Arrived, newest first</span>
            {view.arrivals.length > 0 ? <span>{view.arrivals.length}</span> : null}
          </p>
          {register}
        </section>

        <aside className="sp-live-side">
          {view.holdings.length > 0 && !hideHoldings ? (
            <section className="sp-section">
              <p className="sp-section-label">
                <span>In this wallet</span>
                <span>units</span>
              </p>
              <div>
                {view.holdings.map((h) => (
                  <p key={h.mint} className="sp-fact">
                    <span className="k">{nameOf(h.symbol)}</span>
                    <span className="v is-big">
                      {unitsFromRaw(BigInt(h.qtyAdjusted), h.decimals)}
                      <span className="unit">{h.symbol}</span>
                    </span>
                  </p>
                ))}
                {view.holdings.some((h) => h.multiplier !== "1" && h.multiplier !== "unknown") ? (
                  <p className="sp-fact-note">Through the live multiplier. Dividends are reinvested, not paid.</p>
                ) : null}
              </div>
            </section>
          ) : null}

          {view.vesting.length > 0 ? (
            <section className="sp-section">
              <p className="sp-section-label">
                <span>Vesting to this wallet</span>
              </p>
              <div>
                {view.vesting.map((g) => {
                  const total = BigInt(g.totalRaw);
                  const released = BigInt(g.releasedRaw);
                  const pct = total > 0n ? Number((released * 10_000n) / total) / 100 : 0;
                  return (
                    <p key={g.pda} className="sp-fact">
                      <span className="k">
                        <Link href={`/grant/${g.pda}`}>
                          {g.decimals !== null ? unitsFromRaw(total, g.decimals) : g.totalRaw} {g.symbol}
                        </Link>
                        {g.payerHandle ? ` from @${g.payerHandle}` : ""}
                      </span>
                      <span className="v">
                        {pct.toFixed(1)}% vested{view.at < g.startUnix + g.cliffSecs ? `, cliff ${dateUTC(g.startUnix + g.cliffSecs)}` : ""}
                      </span>
                    </p>
                  );
                })}
                <p className="sp-fact-note">In an escrow the payer created, that anyone can see, and that the payer cannot spend. While it vests, dividends reinvest into it.</p>
              </div>
            </section>
          ) : null}

          <StillHeld view={view} />

          <Milestones view={view} mode={mode} site={site} />

          {view.handle ? (
            <section className="sp-section">
              <p className="sp-section-label">
                <span>Pay this wallet</span>
              </p>
              <p className="sp-fact-note">
                Send USDC to <span className="mono">{view.owner}</span> and watch part of it become stock, or{" "}
                <Link href={`/pay/${view.handle}`}>pay @{view.handle} with a reason on the receipt</Link>.
              </p>
            </section>
          ) : null}
        </aside>
      </div>
    </div>
  );
}

/** How many arrivals Your savings lists before "All receipts". */
const ARRIVED_ROWS = 8;

/** "9 Oct, 10:15 UTC": fixed month names and UTC, so the server and the browser write the same thing. */
function dayTime(unix: number): string {
  const d = new Date(unix * 1000);
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${d.getUTCDate()} ${months[d.getUTCMonth()]!}, ${d.toISOString().slice(11, 16)} UTC`;
}

/**
 * ONE ARRIVAL, as Your savings lists it: the dollars that became stock and where they came from,
 * then, on its own line, what a Plan added to it. Each links to its receipt. `at` is the view's own
 * read time, so "2 h ago" is the same on the server and in the browser.
 */
function ArrivedRows({ a, at, printing }: { a: LiveArrival; at: number; printing: boolean }) {
  const name = nameOf(a.symbol);
  const paid = usdcAligned(BigInt(a.paidUsdc));
  const sub =
    a.kind === "sweep"
      ? a.atStart
        ? `${bps(a.rateBps)} of ${usdcAligned(BigInt(a.basisUsdc))}, when saving was turned on`
        : `${bps(a.rateBps)} of a ${usdcAligned(BigInt(a.basisUsdc))} payment, saved by itself`
      : a.kind === "pay"
        ? `Paid in stock by ${short(a.payer)}${a.reason ? `, for “${a.reason}”` : ""}`
        : a.kind === "gift"
          ? `A gift from ${short(a.payer)}${a.reason ? `, for “${a.reason}”` : ""}`
          : a.kind === "vest"
            ? `Vested from a grant${a.reason ? `, for “${a.reason}”` : ""}`
            : `Granted by ${short(a.payer)}, vesting to you`;
  return (
    <>
      <li>
        <Link href={`/receipt/${a.sig}`} className={`sp-arrived-row${printing ? " is-printing" : ""}`}>
          <span className="tile" aria-hidden>
            <StockLogo mint={a.asset} size={36} />
          </span>
          <span className="what">
            <strong>
              {a.kind === "grant" ? "" : "+"}
              {paid} of {name}
            </strong>
            <span className="sub">{sub}</span>
          </span>
          <span className="when">{since(a.settledUnix, at * 1000)}</span>
        </Link>
      </li>
      {a.match ? (
        <li>
          <Link href={`/receipt/${a.sig}`} className={`sp-arrived-row is-added${printing ? " is-printing" : ""}`}>
            <span className="tile" aria-hidden>
              <span className="blush" />
            </span>
            <span className="what">
              <strong>
                +{usdcAligned(BigInt(a.match.usdc))} Added by {a.match.by}
              </strong>
              <span className="sub">Their Plan, on your {paid} save</span>
            </span>
            <span className="when">{since(a.settledUnix, at * 1000)}</span>
          </Link>
        </li>
      ) : null}
    </>
  );
}

/**
 * THE STORY OF THIS WALLET, from its receipts: what landed, what became stock, what it is
 * worth today, and the staircase of ownership rising with every arrival. Every point is a
 * receipt; the price is Jupiter's, for display.
 */
function Story({ view, showWorth = true }: { view: LiveView; showWorth?: boolean }) {
  const sweeps = view.arrivals.filter((a) => a.kind === "sweep");
  const all = view.arrivals;
  if (all.length === 0) return null;
  const landed = sweeps.reduce((n, a) => n + BigInt(a.basisUsdc), 0n);
  const paid = all.reduce((n, a) => n + BigInt(a.paidUsdc), 0n);
  const asset = view.asset;
  const mine = asset ? all.filter((a) => a.asset === asset.mint) : [];
  const units = mine.reduce((n, a) => n + BigInt(a.amountRaw), 0n);
  const first = Math.min(...all.map((a) => a.settledUnix));
  const worth = asset && view.priceUsd !== null && asset.decimals !== null ? (Number(units) / 10 ** asset.decimals) * view.priceUsd : null;

  return (
    <section className="sp-story">
      <p className="sp-section-label">
        <span>Since {dateUTC(first)}</span>
        <span>{all.length} receipt{all.length === 1 ? "" : "s"}</span>
      </p>
      <div className="sp-story-grid">
        <div className="sp-story-facts">
          {landed > 0n ? <Fact k="Paid in while saving every payment" v={usdc(landed)} /> : null}
          <Fact k="Became stock" v={usdc(paid)} />
          {asset && asset.decimals !== null ? <Fact k={`${nameOf(asset.symbol)} from receipts`} v={unitsFromRaw(units, asset.decimals)} big /> : null}
          {worth !== null && showWorth ? <Fact k="Worth today, on Jupiter" v={usd(worth)} note={worth >= Number(paid) / 1e6 ? "above what went in" : "below what went in"} tone={worth >= Number(paid) / 1e6 ? "ok" : "err"} /> : null}
        </div>
        {asset && asset.decimals !== null && mine.length > 0 ? <Staircase arrivals={mine} decimals={asset.decimals} symbol={asset.symbol} now={view.at} /> : null}
      </div>
    </section>
  );
}

/**
 * WHAT ALREADY HAPPENED, and the one honest sentence about what has not. A milestone is a
 * fact crossed by a receipt, with the receipt named; the next-share line is arithmetic on
 * this register's own receipts, labelled as arithmetic and promising nothing. No badges,
 * no streaks, no confetti: the card is the stub with one line above it.
 */
function Milestones({ view, mode, site }: { view: LiveView; mode: "owner" | "public" | "front"; site: string }) {
  const reached = milestonesFor(view);
  const next = nextWholeShare(view);
  if (reached.length === 0 && !next) return null;
  const share = mode !== "front" && view.handle && view.published;
  return (
    <section className="sp-section">
      <p className="sp-section-label">
        <span>Moments</span>
        <span>from receipts</span>
      </p>
      <div className="sp-moments">
        {reached.map((m) => (
          <p key={m.id} className="sp-moment">
            <span className="k">
              <Link href={`/receipt/${m.sig}`}>{m.line}</Link>
              {share ? (
                <>
                  {" "}
                  <a className="sp-moment-share" href={`${site}/m/@${view.handle}/${m.id}`}>
                    share
                  </a>
                </>
              ) : null}
            </span>
            <span className="v">{dateUTC(m.atUnix)}</span>
          </p>
        ))}
        {next ? (
          <p className="sp-moment is-next">
            <span className="k">{next.line}</span>
            <span className="v">{next.sub}</span>
          </p>
        ) : null}
      </div>
    </section>
  );
}

function Fact({ k, v, note, big, tone }: { k: string; v: string; note?: string; big?: boolean; tone?: "ok" | "err" }) {
  return (
    <p className="sp-fact">
      <span className="k">{k}</span>
      <span className={`v${big ? " is-big" : ""}${tone ? ` is-${tone}` : ""}`}>
        {v}
        {note ? <span className="unit">{note}</span> : null}
      </span>
    </p>
  );
}

/** Cumulative units over time, one step per receipt. Server-free SVG from real points. */
/** `now` is the view's own read time, so the server and the browser draw the same picture. */
function Staircase({ arrivals, decimals, symbol, now }: { arrivals: readonly LiveArrival[]; decimals: number; symbol: string; now: number }) {
  const pts = [...arrivals].sort((a, b) => a.settledUnix - b.settledUnix);
  const W = 320;
  const H = 120;
  const t0 = pts[0]!.settledUnix;
  const t1 = Math.max(pts[pts.length - 1]!.settledUnix, t0 + 1);
  const tEnd = Math.max(t1, now);
  const span = Math.max(tEnd - t0, 1);
  let acc = 0n;
  const total = pts.reduce((n, a) => n + BigInt(a.amountRaw), 0n);
  const x = (t: number) => 8 + ((t - t0) / span) * (W - 16);
  const y = (v: bigint) => H - 8 - (total > 0n ? (Number(v) / Number(total)) * (H - 24) : 0);
  let d = `M ${x(t0).toFixed(1)} ${y(0n).toFixed(1)}`;
  const ticks: Array<{ x: number; y: number }> = [];
  for (const p of pts) {
    const px = x(p.settledUnix);
    d += ` L ${px.toFixed(1)} ${y(acc).toFixed(1)}`;
    acc += BigInt(p.amountRaw);
    d += ` L ${px.toFixed(1)} ${y(acc).toFixed(1)}`;
    ticks.push({ x: Math.round(px * 10) / 10, y: Math.round(y(acc) * 10) / 10 });
  }
  d += ` L ${x(tEnd).toFixed(1)} ${y(acc).toFixed(1)}`;
  return (
    <figure className="sp-stairs">
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" height={H} role="img" aria-label={`${unitsFromRaw(total, decimals)} ${symbol} accumulated over ${pts.length} receipts`}>
        <path d={d} fill="none" stroke="currentColor" strokeWidth="1.5" />
        {ticks.map((t, i) => (
          <circle key={i} cx={t.x} cy={t.y} r="2.5" fill="currentColor" />
        ))}
      </svg>
      <figcaption>
        <span>{dateUTC(t0)}</span>
        <span>
          {unitsFromRaw(total, decimals)} {symbol}
        </span>
        <span>today</span>
      </figcaption>
    </figure>
  );
}

/** Of what arrived, still held: receipts' units against the balance, per asset, in raw units. */
function StillHeld({ view }: { view: LiveView }) {
  const delivered = new Map<string, bigint>();
  for (const a of view.arrivals) delivered.set(a.asset, (delivered.get(a.asset) ?? 0n) + BigInt(a.amountRaw));
  const rows = [...delivered.entries()].map(([mint, total]) => {
    const h = view.holdings.find((x) => x.mint === mint);
    const bal = h ? BigInt(h.qtyRaw) : 0n;
    const kept = bal < total ? bal : total;
    const sym = h?.symbol ?? view.arrivals.find((a) => a.asset === mint)?.symbol ?? short(mint);
    return { mint, sym, bps: total > 0n ? Number((kept * 10_000n) / total) : 0 };
  });
  if (rows.length === 0) return null;
  return (
    <section className="sp-section">
      <p className="sp-section-label">
        <span>Of what arrived, still held</span>
        <Link href="/docs/keep-rate">how it is measured</Link>
      </p>
      <div>
        {rows.map((r) => (
          <p key={r.mint} className="sp-fact">
            <span className="k">{r.sym}</span>
            <span className="v is-big">{bps(r.bps)}</span>
          </p>
        ))}
        <p className="sp-fact-note">Receipts against the balance now, in raw units. The chain records it at 7 and 30 days.</p>
      </div>
    </section>
  );
}
