import { MARK, MARK_SMALL, SMALL_KERF, cut, points, viewBox } from "@/lib/brand/slice";
import { PALETTE } from "@/lib/brand/palette";

/**
 * The mark as plain SVG with literal colours, for next/og (icons and share cards), where CSS
 * variables don't exist. The same rule as <ScripMark>: the slab, then the slice, then any extras.
 */
export function MarkImage({
  height,
  rate,
  extras,
  slab = PALETTE.plum,
  slice = PALETTE.cut,
  added = PALETTE.blush,
  dashed = false,
}: {
  height: number;
  rate?: number;
  extras?: readonly number[];
  slab?: string;
  slice?: string;
  added?: string;
  /** Waiting for a verified price: the slice is drawn as an outline until it lands. */
  dashed?: boolean;
}) {
  const small = height < 64;
  const c = rate === undefined && !extras ? (small ? MARK_SMALL : MARK) : cut({ rate: rate ?? 0.3, extras, kerf: small ? SMALL_KERF : undefined });
  const width = Math.round((height * c.box.width) / c.box.height);
  return (
    <svg width={width} height={height} viewBox={viewBox(c)}>
      <polygon points={points(c.slab)} fill={slab} />
      {c.slices.map((p, i) =>
        dashed && i === 0 ? (
          <polygon key={i} points={points(p)} fill="none" stroke={slice} strokeWidth={4} strokeDasharray="8 6" />
        ) : (
          <polygon key={i} points={points(p)} fill={i === 0 ? slice : added} />
        ),
      )}
    </svg>
  );
}
