import type { CSSProperties, ReactNode } from "react";
import { METEORA_PROTOCOL_FEE_PERCENT, PRESET, type CurveKind, partnerShares } from "@/lib/curve/preset";
import { CURVE_SAVERS } from "@/lib/paused";

/**
 * THE LAUNCHPAD'S OWN PARTS — a launch drawn by the slice rule: the slab is a trading fee, the
 * slice is the part of it that leaves for savers. The split is computed from the preset every
 * launch's config is built from (`PRESET`, Meteora's own fifth), never written as a number, so a
 * page and a config cannot disagree.
 */
export type FeeSplit = {
  /** Meteora's own share of each trading fee, in percent. */
  readonly meteora: number;
  /** What the launcher keeps, in percent of each trading fee. */
  readonly launcher: number;
  /** The other side: savers while the Plans exist, Scrip otherwise. */
  readonly partner: number;
};

export function feeSplit(kind: CurveKind): FeeSplit {
  const rest = 100 - METEORA_PROTOCOL_FEE_PERCENT;
  const launcher = (rest * PRESET.creatorTradingFeePercentage[kind]) / 100;
  return { meteora: METEORA_PROTOCOL_FEE_PERCENT, launcher, partner: rest - launcher };
}

/**
 * The slice a launch's slab shows: how much of each fee, and whose it is. Where savers share it,
 * theirs; where the launcher keeps every fee, the fee owner's (`owner` names it when the launch
 * handed its fees to another wallet).
 */
export function feeSlice(kind: CurveKind, owner = "its launcher"): { readonly percent: number; readonly whose: string; readonly label: string } {
  const s = feeSplit(kind);
  if (CURVE_SAVERS && partnerShares(kind)) return { percent: s.partner, whose: "savers", label: `${s.partner}% to savers` };
  if (s.launcher > 0) return { percent: s.launcher, whose: owner, label: `${s.launcher}% to ${owner}` };
  return { percent: s.partner, whose: "Scrip", label: `${s.partner}% to Scrip` };
}

/** A trading fee, cut: the slice's width is its share of the fee. */
export function FeeSlab({ kind, height = 56, owner }: { kind: CurveKind; height?: number; owner?: string }) {
  const slice = feeSlice(kind, owner);
  return (
    <div className="sp-cut sp-cv-fee" style={{ "--h": `${height}px` } as CSSProperties} role="img" aria-label={`Of each trading fee, ${slice.percent}% goes to ${slice.whose}.`}>
      <span className="sp-cut-slab">
        <span>{slice.percent > 50 ? "Fee" : "Each trading fee"}</span>
      </span>
      <span className="sp-cut-slice" style={{ width: `${slice.percent}%` }}>
        <span>{slice.label}</span>
      </span>
    </div>
  );
}

/** Ruled facts: a name on the left, what the chain says on the right. */
export function Facts({ children, prose = false }: { children: ReactNode; prose?: boolean }) {
  return <dl className={`sp-cv-facts${prose ? " is-prose" : ""}`}>{children}</dl>;
}

export function Fact({ k, children }: { k: ReactNode; children: ReactNode }) {
  return (
    <div className="sp-cv-fact">
      <dt>{k}</dt>
      <dd>{children}</dd>
    </div>
  );
}

/** A section's label, with what was read beside it. */
export function Label({ children, aside, id }: { children: ReactNode; aside?: ReactNode; id?: string }) {
  return (
    <p className="sp-cv-label" id={id}>
      <span className="sp-label">{children}</span>
      {aside ? <span className="sp-label">{aside}</span> : null}
    </p>
  );
}
