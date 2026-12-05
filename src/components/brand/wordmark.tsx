import { MARK, MARK_PROPORTIONS, points } from "@/lib/brand/slice";
import { WORDMARK } from "@/lib/brand/wordmark-path";

/**
 * THE LOCKUP: the mark, then "scrip" (the flagship identity, 1 December 2026). The slab stands on the
 * wordmark's baseline and is as tall as the dot of the i; the gap is three tenths of the slab's
 * height. One SVG, outlines only, so it never waits for a font. The slab and the word take the text
 * colour of wherever they sit (plum on white, white on plum); the slice is always the cut.
 *
 * `size` is roughly the cap height it replaces in a line of text; `withMark={false}` draws the word alone.
 */
export function Wordmark({ size = 22, withMark = true }: { size?: number; withMark?: boolean }) {
  const H = MARK_PROPORTIONS.height;
  const sc = H / WORDMARK.top;
  const gap = H * 0.3;
  const wx = withMark ? MARK.box.x + MARK.box.width + gap : 0;
  const x0 = withMark ? MARK.box.x : 0;
  const y0 = withMark ? MARK.box.y : 0;
  const x1 = wx + WORDMARK.width * sc;
  const y1 = H + WORDMARK.bottom * sc;
  const k = (size * 0.78) / H;
  const r = (v: number) => Math.round(v * 100) / 100;
  const [vx, vy, vw, vh] = [r(x0), r(y0), r(x1 - x0), r(y1 - y0)];
  return (
    <svg
      className="sp-lockup"
      viewBox={`${vx} ${vy} ${vw} ${vh}`}
      width={r(vw * k)}
      height={r(vh * k)}
      role="img"
      aria-label="Scrip"
      focusable="false"
      style={{ display: "block", flex: "none" }}
    >
      {withMark ? (
        <>
          <polygon points={points(MARK.slab)} fill="currentColor" />
          <polygon points={points(MARK.slices[0])} fill="var(--mark-slice, var(--cut, #ffa06a))" />
        </>
      ) : null}
      <path fill="currentColor" transform={`translate(${Math.round(wx * 100) / 100} ${H}) scale(${Math.round(sc * 100000) / 100000})`} d={WORDMARK.d} />
    </svg>
  );
}
