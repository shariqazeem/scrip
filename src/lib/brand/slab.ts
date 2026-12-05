/**
 * THE SLAB ON A RECEIPT, by the slice rule (the flagship kit's `slab(record)`, ported): the payment
 * is a slab, the saver's slice is cut off its end at the saver's rate, a Plan's match and a
 * launch's fees are Blush slices beside it, each one step further up the cut. Waiting for a verified
 * price, the slice is dashed and has not slid. Pure and deterministic: every id is a hash of the record.
 */
import type { Point } from "./slice";

export type SlabRecord = {
  /** Anything that tells receipts apart: a signature, a pool. Only feeds the id. */
  readonly id: string;
  /** What landed, in dollars: the slab. */
  readonly paidUsd: number;
  /** The slice as a share of the payment: a saver's rate (≤ 0.5) or a pay line's stock part (drawn up to 0.95). */
  readonly rate: number;
  readonly added?: { readonly usd: number; readonly by: string } | null;
  readonly launch?: { readonly usd: number; readonly from: string } | null;
  readonly waiting?: boolean;
};

export type SlabPart = { readonly role: "slab" | "slice" | "added" | "launch"; readonly points: readonly Point[]; readonly dashed?: boolean };

export type SlabDrawing = {
  readonly parts: readonly SlabPart[];
  /** The drawing's box: from y = -top to y = height, x from 0 to width. */
  readonly width: number;
  readonly height: number;
  readonly top: number;
  /** Where the dollars may sit, on the slab: x and the room to its right edge. */
  readonly pad: number;
  readonly room: number;
  readonly id: string;
};

const LEAN = 0.2;

/** FNV-1a, base 36: the kit's own id hash. */
export function hash(s: string): string {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

export function drawSlab(rec: SlabRecord, opts: { width?: number; height?: number } = {}): SlabDrawing {
  const W = opts.width ?? 320;
  const H = opts.height ?? 120;
  const kerf = Math.max(3, Math.round(H * 0.05));
  const step = rec.waiting ? 0 : Math.round(H * 0.22);
  // A saver's rate is at most 50%, but a pay line can be mostly or all stock: draw up to 95%, so the slab never vanishes.
  const rate = Number.isFinite(rec.rate) ? Math.min(0.95, Math.max(0.01, rec.rate)) : 0.1;
  const paid = rec.paidUsd > 0 ? rec.paidUsd : 1;
  const slices: { w: number; role: SlabPart["role"] }[] = [{ w: rate * W, role: "slice" }];
  if (rec.added && rec.added.usd > 0) slices.push({ w: Math.max(3, (rec.added.usd / paid) * W), role: "added" });
  if (rec.launch && rec.launch.usd > 0) slices.push({ w: Math.max(3, (rec.launch.usd / paid) * W), role: "launch" });
  const top = step * slices.length;
  const xm = W - slices[0]!.w;
  const xc = (y: number) => xm + LEAN * (H / 2 - y);

  const parts: SlabPart[] = [
    {
      role: "slab",
      points: [
        [0, 0],
        [xc(0) - kerf / 2, 0],
        [xc(H) - kerf / 2, H],
        [0, H],
      ],
    },
  ];
  let base = 0;
  let right = 0;
  slices.forEach((s, i) => {
    const lift = step * (i + 1);
    const dx = LEAN * lift;
    const x0 = xc(0) + kerf / 2 + base;
    const x1 = xc(H) + kerf / 2 + base;
    const p: Point[] = [
      [x0 + dx, -lift],
      [x0 + s.w + dx, -lift],
      [x1 + s.w + dx, H - lift],
      [x1 + dx, H - lift],
    ];
    right = Math.max(right, x0 + s.w + dx);
    if (rec.waiting && i === 0) {
      parts.push({
        role: "slice",
        dashed: true,
        points: [
          [p[0]![0] + 1, 1],
          [p[1]![0] - 1, 1],
          [p[2]![0] - 1, H - 1],
          [p[3]![0] + 1, H - 1],
        ],
      });
    } else parts.push({ role: s.role, points: p });
    base += s.w + kerf;
  });

  const pad = Math.round(H * 0.13);
  return {
    parts,
    width: Math.ceil(right + 1),
    height: H,
    top,
    pad,
    room: xc(H) - kerf / 2 - pad * 2,
    id: `scrip-slab-${hash(JSON.stringify([rec.id, rec.paidUsd, rec.rate, rec.added ?? 0, rec.launch ?? 0, !!rec.waiting, W, H]))}`,
  };
}
