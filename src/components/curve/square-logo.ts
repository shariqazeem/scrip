import { PALETTE } from "@/lib/brand/palette";

/**
 * A LAUNCHER'S LOGO, SQUARED IN THE BROWSER — the centre square of the picture they chose, at 512 px,
 * as a data URL small enough to upload (scrip.work takes a request of at most 1 MB). The server draws
 * it again as a PNG before anything is kept, so this only has to be small and square, not safe.
 */
export type Squared = { readonly ok: true; readonly dataUrl: string } | { readonly ok: false; readonly why: string };

const SIDE = 512;
const MAX_FILE_BYTES = 10_000_000;
/** Decoded; the server takes 700 KB, and a JPEG of a photograph at 512 px is far below it. */
const PNG_LIMIT = 600_000;

function toBlob(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

function toDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

export async function squareLogo(file: File): Promise<Squared> {
  if (!/^image\/(png|jpeg|webp|gif)$/.test(file.type)) return { ok: false, why: "Use a PNG, JPEG, WebP or GIF picture." };
  if (file.size > MAX_FILE_BYTES) return { ok: false, why: "That picture is over 10 MB. Try a smaller one." };
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    return { ok: false, why: "That picture could not be read. Try a PNG or a JPEG." };
  }
  const side = Math.min(bitmap.width, bitmap.height);
  if (side < 64) return { ok: false, why: "That picture is too small: use one at least 64 pixels across." };
  const canvas = document.createElement("canvas");
  canvas.width = SIDE;
  canvas.height = SIDE;
  const ctx = canvas.getContext("2d");
  if (!ctx) return { ok: false, why: "This browser could not prepare the picture." };
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, SIDE, SIDE);
  bitmap.close();
  let blob = await toBlob(canvas, "image/png");
  if (!blob || blob.size > PNG_LIMIT) {
    // A photograph: a JPEG keeps it under the upload limit. JPEG has no transparency, so white goes behind.
    const flat = document.createElement("canvas");
    flat.width = SIDE;
    flat.height = SIDE;
    const f = flat.getContext("2d");
    if (!f) return { ok: false, why: "This browser could not prepare the picture." };
    f.fillStyle = PALETTE.paper;
    f.fillRect(0, 0, SIDE, SIDE);
    f.drawImage(canvas, 0, 0);
    blob = await toBlob(flat, "image/jpeg", 0.9);
  }
  if (!blob) return { ok: false, why: "This browser could not prepare the picture." };
  return { ok: true, dataUrl: await toDataUrl(blob) };
}
