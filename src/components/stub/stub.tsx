import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import { Slab } from "@/components/brand/slab";
import { StockLogo } from "@/components/stock/stock-logo";
import type { SlabRecord } from "@/lib/brand/slab";
import "./stub.css";

/**
 * THE RECEIPT OBJECT — a payment, cut (the flagship identity, 1 December 2026).
 *
 * The payment is a slab; the slice is the part that became stock, as wide as the rate; a Plan's
 * match is a Blush slice one step further up the cut; waiting for a verified price, the slice is
 * dashed and has not slid. The dollars lead, the units sit small beneath. The component is still
 * called Stub and takes what it always took, so every page that draws one follows at once.
 *
 * No state. Every value it prints was read from a receipt account or the transaction that wrote
 * it; it never invents a figure. The waiting and example variants say what they are.
 */
export type StubRow = { readonly k: string; readonly v: ReactNode; readonly tone?: "ok" | "warn" | "muted" };
export type StubSection = { readonly title?: string; readonly rows: readonly StubRow[] };

/** The words a wallet's tag wears: the team's own wallet and a paid tester are never a stranger. */
export function tagWords(tag: string | undefined | null): string | null {
  if (!tag) return null;
  if (tag === "team") return "Scrip team’s wallet";
  if (tag === "paid tester") return "Paid tester";
  return tag;
}

/**
 * ALL OF IT BECAME STOCK: a save made once, a payment in stock, a gift, a vest. By the slice rule
 * the slice is as wide as the rate, so at the whole payment the slab is all slice: one leaning
 * block in the cut's colour, with the dollars on it.
 */
export function WholeSlab({ label, amount, height = 120, children }: { label?: string; amount?: string; height?: number; children?: ReactNode }) {
  return (
    <div className="stub-whole" style={{ "--h": `${height}px` } as CSSProperties}>
      {children ?? (
        <>
          {label ? <span className="l">{label}</span> : null}
          <strong>{amount}</strong>
        </>
      )}
    </div>
  );
}

/** A slab in CSS that carries words: the fallback where a caller has no numbers to draw from. */
function WordSlab({ children, pct, waiting = false, height }: { children: ReactNode; pct: number; waiting?: boolean; height: number }) {
  const w = Math.min(50, Math.max(1, pct));
  return (
    <div className={`sp-cut stub-cut${waiting ? " is-waiting" : ""}`} style={{ "--h": `${height}px` } as CSSProperties}>
      <div className="sp-cut-slab stub-cut-words">{children}</div>
      <div className="sp-cut-slice" style={{ width: `calc(${w}% + var(--h) * var(--lean))` }} aria-hidden />
    </div>
  );
}

const pctOf = (became: string): number | null => {
  const m = /^([\d.]+)\s*%/.exec(became);
  const n = m ? Number(m[1]) : NaN;
  return Number.isFinite(n) && n > 0 ? n : null;
};

export function Stub({
  landed,
  became,
  units,
  symbol,
  when,
  where,
  whereName,
  sections,
  href,
  compact = false,
  printing = false,
  kicker = "Settled on Solana",
  foot,
  tag,
  dollars,
  name,
  mint,
  slab,
  whole,
}: {
  landed: ReactNode;
  became: string;
  units: string;
  symbol: string;
  when: ReactNode;
  where?: string;
  whereName?: string;
  sections?: readonly StubSection[];
  href?: string;
  compact?: boolean;
  printing?: boolean;
  kicker?: string;
  foot?: ReactNode;
  /** "team" on a receipt to the team's own wallet, "paid tester" on a tester's. */
  tag?: string;
  /** The dollars that became stock, as written: the headline. Without it the slab's own figure leads. */
  dollars?: string;
  /** The stock's name as a person says it ("Nasdaq 100"). */
  name?: string;
  /** The stock's mint, for its logo tile. */
  mint?: string;
  /** The payment's own record, drawn by the slice rule. */
  slab?: { readonly record: SlabRecord; readonly label?: string; readonly amount?: string };
  /** The whole payment became stock: one block in the cut's colour. */
  whole?: { readonly label: string; readonly amount: string };
}) {
  const h = compact ? 88 : 116;
  const pct = pctOf(became);
  const stamp = tagWords(tag);
  const picture = slab ? (
    <Slab record={slab.record} label={slab.label} amount={slab.amount} width={compact ? 300 : 380} height={h} fluid />
  ) : whole ? (
    <WholeSlab label={whole.label} amount={whole.amount} height={h} />
  ) : pct !== null ? (
    <WordSlab pct={pct} height={h}>
      {landed}
    </WordSlab>
  ) : (
    <WholeSlab height={h}>{landed}</WholeSlab>
  );
  const body = (
    <>
      <div className="stub-head">
        <span className="sp-label">{kicker}</span>
        {stamp ? <span className="sp-stamp is-solid">{stamp}</span> : null}
      </div>
      {dollars ? (
        <div className="stub-figure">
          {mint ? <StockLogo mint={mint} size={compact ? 40 : 56} /> : null}
          <p>
            <span className="stub-dollars">{dollars}</span>
            <span className="stub-of">of {name ?? symbol}</span>
          </p>
        </div>
      ) : null}
      <div className="stub-picture">{picture}</div>
      {dollars ? (
        <p className="stub-small">
          {units} {symbol} · {when}
        </p>
      ) : (
        <>
          <p className="stub-became sp-label">{became}</p>
          <p className="stub-units">
            {units}
            <span className="sym">{symbol}</span>
          </p>
          <p className="stub-small">{when}</p>
        </>
      )}
      {where ? (
        <p className="stub-where">
          {where} {whereName ? <span className="name">{whereName}</span> : null}
        </p>
      ) : null}
      {sections?.map((s, i) => (
        <div key={i} className="stub-rows">
          {s.title ? <p className="stub-section sp-label">{s.title}</p> : null}
          {s.rows.map((r, j) => (
            <p key={j} className="stub-row">
              <span className="k">{r.k}</span>
              <span className={`v${r.tone ? ` is-${r.tone}` : ""}`}>{r.v}</span>
            </p>
          ))}
        </div>
      ))}
      {foot ? <p className="stub-foot">{foot}</p> : null}
    </>
  );
  const cls = `stub${compact ? " is-compact" : ""}${printing ? " is-printing" : ""}`;
  if (href) {
    return (
      <Link href={href} className={cls}>
        {body}
      </Link>
    );
  }
  return <article className={cls}>{body}</article>;
}

/** Before any receipt exists: what will fill it, in words. Never a sample row. */
export function EmptyStub({ title = "Nothing has been saved yet", note }: { title?: string; note: string }) {
  return (
    <article className="stub is-empty">
      <div className="stub-head">
        <span className="sp-label">{title}</span>
      </div>
      <p className="stub-empty-line">The next real receipt appears here.</p>
      <p className="stub-foot">{note}</p>
    </article>
  );
}

/**
 * MONEY THAT LANDED AND HAS NOT BEEN SAVED YET. The cut is made and dashed; nothing has slid.
 * The dollars are knowable to the cent (`slice` is the program's own computeSlice over this rule's
 * cap, floor and minimum), so they are what the eye lands on; the units are not known until it
 * settles, and the line says exactly that.
 */
export function GhostStub({
  landed,
  line,
  symbol,
  rateBps,
  slice,
  waiting = false,
}: {
  landed: string;
  line: string;
  symbol: string;
  rateBps: number;
  slice?: string;
  /** No price the program would accept exists right now: say so, never "saving now". */
  waiting?: boolean;
}) {
  return (
    <article className="stub is-ghost is-compact" aria-live="polite">
      <div className="stub-head">
        <span className="sp-label">{waiting ? "Landed, waiting for a verified price" : "Landed, saving now"}</span>
      </div>
      {slice ? (
        <div className="stub-figure">
          <p>
            <span className="stub-dollars">{slice}</span>
            <span className="stub-of">of {symbol}, {waiting ? "waiting" : "on its way"}</span>
          </p>
        </div>
      ) : null}
      <div className="stub-picture">
        <WordSlab pct={rateBps / 100} waiting height={88}>
          <strong>{landed}</strong> landed
        </WordSlab>
      </div>
      <p className="stub-small">
        {rateBps / 100}% of it becomes {symbol}. {line}
      </p>
    </article>
  );
}

/**
 * A WORKED EXAMPLE, drawn as the same object and stamped EXAMPLE.
 *
 * The rate and the units are props so the page that asks "what would this do for me?" can
 * recompute them as the person moves the rate. The units come from a display price, never from a
 * settlement, and the foot says so.
 */
export function ExampleStub({
  landedUsd = 500,
  rateBps = 1_000,
  units = "0.0654",
  symbol = "SPYx",
  when = "in the same wallet, seconds later",
  foot = "Arithmetic at the default rate. The first real receipt replaces this.",
}: {
  landedUsd?: number;
  rateBps?: number;
  units?: string;
  symbol?: string;
  when?: string;
  foot?: string;
} = {}) {
  const usd = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const slice = (landedUsd * rateBps) / 10_000;
  return (
    <article className="stub is-example">
      <div className="stub-head">
        <span className="sp-label">A payment</span>
        <span className="sp-stamp">Example</span>
      </div>
      <div className="stub-figure">
        <p>
          <span className="stub-dollars">{usd(slice)}</span>
          <span className="stub-of">of {symbol}</span>
        </p>
      </div>
      <div className="stub-picture">
        <Slab record={{ id: `example-${landedUsd}-${rateBps}`, paidUsd: landedUsd, rate: rateBps / 10_000 }} label="Paid in" amount={usd(landedUsd)} width={380} height={116} />
      </div>
      <p className="stub-small">
        {units} {symbol} · {when}
      </p>
      <div className="stub-rows">
        <p className="stub-row">
          <span className="k">Slice</span>
          <span className="v">{rateBps / 100}%</span>
        </p>
        <p className="stub-row">
          <span className="k">Stays USDC</span>
          <span className="v">{usd(landedUsd - slice)}, yours to spend</span>
        </p>
        <p className="stub-row">
          <span className="k">Held after 7 and 30 days</span>
          <span className="v is-muted">measured from the wallet itself</span>
        </p>
      </div>
      <p className="stub-foot">{foot}</p>
    </article>
  );
}
