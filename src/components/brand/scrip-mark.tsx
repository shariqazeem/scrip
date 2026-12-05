import { MARK, MARK_SMALL, cut, points, viewBox } from "@/lib/brand/slice";

/**
 * THE ONE SCRIP MARK: a payment, cut once (the flagship identity, 1 December 2026). The slab
 * takes the text colour of wherever it sits, so it is plum on white and white on plum; the
 * slice takes `--mark-slice`, the cut colour everywhere. `rate` draws a person's own mark at
 * their own 5, 10 or 20%; the public mark is a sign, cut at 30%. Under 64 px the kerf widens.
 *
 * `size` is the mark's height in pixels; its width follows the slab.
 */
export function ScripMark({
  size = 22,
  rate,
  className = "",
  title,
}: {
  size?: number;
  rate?: number;
  className?: string;
  title?: string;
}) {
  const c = rate !== undefined ? cut({ rate, kerf: size < 64 ? 8 : 6 }) : size < 64 ? MARK_SMALL : MARK;
  const width = Math.round(((size * c.box.width) / c.box.height) * 100) / 100;
  return (
    <svg
      width={width}
      height={size}
      viewBox={viewBox(c)}
      className={className}
      role={title ? "img" : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      focusable="false"
      style={{ flex: "none", display: "block" }}
    >
      <polygon points={points(c.slab)} fill="currentColor" />
      {c.slices.map((slice, i) => (
        <polygon
          key={i}
          points={points(slice)}
          fill={i === 0 ? "var(--mark-slice, var(--cut, #ffa06a))" : "var(--mark-added, var(--blush, #ffd9c2))"}
        />
      ))}
    </svg>
  );
}
