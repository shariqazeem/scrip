/**
 * THE SLICE: Scrip's mark and every receipt's own drawing, from one rule (the flagship identity,
 * 1 December 2026). A payment is a slab. One cut leans 1 across for every 5 up. The slice is the
 * saver's rate of the slab's width, cut off the right end and slid up the cut. A match ("Added
 * by") or a launch's fees are further slices beside it, each slid one step further.
 *
 * Pure and deterministic: the same figures always draw the same polygons, so the server and the
 * browser agree, and anyone can redraw a receipt's picture from the receipt itself. The slice is a
 * parallelogram with the slab's full height, so its area is exactly `rate` of the slab's.
 */

export type CutInput = {
  /** The saver's slice as a share of the payment: 0.05, 0.10, 0.20 … Clamped to (0, 0.5]. */
  readonly rate: number;
  /** Further slices beside it (a Plan's match, a launch's fees), each as a share of the payment. */
  readonly extras?: readonly number[];
  /** The slab's width and height before the cut. */
  readonly width?: number;
  readonly height?: number;
  /** How far the cut leans: across per unit up. */
  readonly lean?: number;
  /** The gap the cut leaves. */
  readonly kerf?: number;
  /** How far each slice has slid up the cut. */
  readonly slide?: number;
};

export type Point = readonly [number, number];

export type Cut = {
  /** What stays: the payment, less its slice. */
  readonly slab: readonly Point[];
  /** The saver's slice first, then any extras, left to right: there is always at least the one. */
  readonly slices: readonly [readonly Point[], ...(readonly Point[])[]];
  /** The tight box around every polygon. */
  readonly box: { readonly x: number; readonly y: number; readonly width: number; readonly height: number };
};

/** The public mark's proportions: a 140 × 100 slab, the cut leaning 1 in 5, a kerf of 6, slid 25 (a quarter of the height). */
export const MARK_PROPORTIONS = { width: 140, height: 100, lean: 0.2, kerf: 6, slide: 25 } as const;
/**
 * The public mark is a sign, so its slice is drawn at 30%: at 20% it read as a pen beside a card.
 * A person's own mark and every receipt use the true rate.
 */
export const PUBLIC_RATE = 0.3;
/** Below 64 px the kerf widens to 8, so the two pieces never close up. */
export const SMALL_KERF = 8;

const clampRate = (r: number): number => (Number.isFinite(r) ? Math.min(0.5, Math.max(0.001, r)) : PUBLIC_RATE);

export function cut(input: CutInput): Cut {
  const W = input.width ?? MARK_PROPORTIONS.width;
  const H = input.height ?? MARK_PROPORTIONS.height;
  const k = input.lean ?? MARK_PROPORTIONS.lean;
  const g = input.kerf ?? MARK_PROPORTIONS.kerf;
  const s = input.slide ?? MARK_PROPORTIONS.slide;
  const w = clampRate(input.rate) * W;
  // The cut's centre sits where the slice begins, at half height; it leans right going up.
  const xm = W - w;
  const xc = (y: number) => xm + k * (H / 2 - y);
  const dx = k * s;
  const dy = -s;

  const slab: Point[] = [
    [0, 0],
    [xc(0) - g / 2, 0],
    [xc(H) - g / 2, H],
    [0, H],
  ];
  const shift = (pts: Point[], steps: number): Point[] => pts.map(([x, y]) => [x + dx * steps, y + dy * steps] as Point);
  const slices: [Point[], ...Point[][]] = [
    shift(
      [
        [xc(0) + g / 2, 0],
        [xc(0) + g / 2 + w, 0],
        [xc(H) + g / 2 + w, H],
        [xc(H) + g / 2, H],
      ],
      1,
    ),
  ];
  let base = w + g;
  (input.extras ?? []).forEach((share, j) => {
    const we = clampRate(share) * W;
    slices.push(
      shift(
        [
          [xc(0) + g / 2 + base, 0],
          [xc(0) + g / 2 + base + we, 0],
          [xc(H) + g / 2 + base + we, H],
          [xc(H) + g / 2 + base, H],
        ],
        j + 2,
      ),
    );
    base += we + g;
  });

  const all = [slab, ...slices].flat();
  const xs = all.map(([x]) => x);
  const ys = all.map(([, y]) => y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return {
    slab,
    slices,
    box: { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y },
  };
}

/** SVG `points` for a polygon, rounded to hundredths so the server and the browser print the same string. */
export const points = (pts: readonly Point[]): string => pts.map(([x, y]) => `${round(x)},${round(y)}`).join(" ");

/** A viewBox that holds the drawing, padded evenly. */
export function viewBox(c: Cut, pad = 0): string {
  return `${round(c.box.x - pad)} ${round(c.box.y - pad)} ${round(c.box.width + 2 * pad)} ${round(c.box.height + 2 * pad)}`;
}

const round = (n: number): string => {
  const r = Math.round(n * 100) / 100;
  return Object.is(r, -0) ? "0" : String(r);
};

/** The public mark, drawn once, and its small cut. */
export const MARK = cut({ rate: PUBLIC_RATE });
export const MARK_SMALL = cut({ rate: PUBLIC_RATE, kerf: SMALL_KERF });
