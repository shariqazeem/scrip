import { drawSlab, type SlabRecord } from "@/lib/brand/slab";
import { points } from "@/lib/brand/slice";

const money = (v: number) => `$${(Math.round(v * 100) / 100).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ",")}`;

/**
 * A PAYMENT, CUT: the slab on a receipt, a payment row, a launch or a pay run (the slice rule,
 * `lib/brand/slab.ts`). The dollars sit on the slab; the slice is the rate; Blush slices are what a
 * Plan or a launch added; a dashed slice is waiting for a verified price. Server-rendered SVG that
 * scales to its container's width.
 */
export function Slab({
  record,
  label = "Paid in",
  amount,
  width = 320,
  height = 120,
  onPlum = false,
  text = true,
  title,
  fluid = false,
  className = "",
}: {
  record: SlabRecord;
  /** The small word above the dollars. */
  label?: string;
  /** The dollars as written; defaults to the payment. */
  amount?: string;
  width?: number;
  height?: number;
  /** On the plum ground the slab is white and the words plum. */
  onPlum?: boolean;
  text?: boolean;
  /** What a screen reader hears, when the default ("…of it became stock") is not true here. */
  title?: string;
  /** Fill the container instead of stopping at the drawing's natural width. */
  fluid?: boolean;
  className?: string;
}) {
  const d = drawSlab(record, { width, height });
  const slabFill = onPlum ? "var(--white, #fff)" : "var(--plum, #2e0f33)";
  const ink = onPlum ? "var(--plum, #2e0f33)" : "var(--white, #fff)";
  const shown = amount ?? money(record.paidUsd);
  const fs = Math.round(Math.min(height * 0.4, d.room / (shown.length * 0.74)));
  const labelSize = Math.max(10, Math.round(height * 0.085));
  const pct = Math.round(record.rate * 100);
  const said =
    `${shown} paid in; ${pct}% of it ${record.waiting ? "is waiting for a verified price" : "became stock"}` +
    (record.added && record.added.usd ? `; ${money(record.added.usd)} added by ${record.added.by}` : "") +
    (record.launch && record.launch.usd ? `; ${money(record.launch.usd)} from ${record.launch.from}` : "");
  return (
    <svg
      className={`sp-slab ${className}`.trim()}
      viewBox={`0 ${-d.top} ${d.width} ${d.height + d.top}`}
      width="100%"
      style={{ display: "block", maxWidth: fluid ? undefined : d.width, height: "auto" }}
      role="img"
      aria-labelledby={d.id}
    >
      <title id={d.id}>{title ?? said}</title>
      {d.parts.map((p, i) =>
        p.role === "slab" ? (
          <polygon key={i} fill={slabFill} points={points(p.points)} />
        ) : p.dashed ? (
          <polygon key={i} fill="none" stroke={onPlum ? "var(--white, #fff)" : "var(--plum, #2e0f33)"} strokeWidth={2} strokeDasharray="6 5" points={points(p.points)} />
        ) : (
          <polygon key={i} fill={p.role === "slice" ? "var(--cut, #ffa06a)" : "var(--blush, #ffd9c2)"} points={points(p.points)} />
        ),
      )}
      {text ? (
        <>
          <text
            x={d.pad}
            y={Math.round((height - d.pad - fs * 0.92) * 100) / 100}
            fill={ink}
            opacity={0.72}
            style={{ font: `700 ${labelSize}px var(--font-sans)`, letterSpacing: "0.12em", textTransform: "uppercase" }}
          >
            {label}
          </text>
          <text
            x={d.pad}
            y={height - d.pad}
            fill={ink}
            style={{ font: `800 ${fs}px var(--font-sans)`, fontStretch: "125%", letterSpacing: "-0.04em", fontFeatureSettings: '"tnum" 1, "lnum" 1' }}
          >
            {shown}
          </text>
        </>
      ) : null}
    </svg>
  );
}
