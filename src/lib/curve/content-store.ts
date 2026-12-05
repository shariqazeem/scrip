import "server-only";

import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { PublicKey } from "@solana/web3.js";
import { type Outcome, held, ok } from "@/lib/outcome";
import { cluster } from "@/lib/solana/cluster";
import { connection } from "@/lib/solana/connection";
import { FINGERPRINT_RE, type LaunchWords, fingerprintOf } from "./content";
import { HIDDEN_LAUNCH_CONTENT } from "./hidden";
import { type CurveKind, type CurveStock, DBC_PROGRAM_ID } from "./preset";

/**
 * WHERE A LAUNCH'S OWN PICTURE AND WORDS LIVE — two files per launch, `<fingerprint>.json` and
 * `<fingerprint>.png`, in `var/launch-content.<cluster>/` beside the cache. Not in the cache: the
 * database is rebuilt from the chain whenever it is lost, and these are the one thing the chain
 * cannot give back, only check (the token's address carries their fingerprint). Losing them costs
 * a launch its picture and words, which then fall back to Scrip's drawn picture and line, never
 * money. Back the folder up with the box.
 *
 * Written when a launch is BUILT, before anyone signs; served only once the launch is on chain
 * (`launchExists`), so an upload that never became a launch is never shown to anyone.
 */
export type StoredLaunch = {
  readonly v: 1;
  readonly fingerprint: string;
  readonly mint: string;
  readonly pool: string;
  readonly creator: string;
  readonly stock: CurveStock;
  readonly kind: CurveKind;
  readonly name: string;
  readonly symbol: string;
  readonly description: string;
  readonly website: string | null;
  readonly x: string | null;
  readonly telegram: string | null;
  readonly logo: boolean;
  /** Unix seconds, when it was built. */
  readonly createdAt: number;
};

/** What a page draws: the launcher's own, and where its picture is served. */
export type LaunchContent = LaunchWords & { readonly fingerprint: string; readonly logo: string | null };

export function contentDir(): string {
  const explicit = process.env.SCRIP_LAUNCH_CONTENT_DIR?.trim();
  return explicit || join(process.cwd(), "var", `launch-content.${cluster()}`);
}

const LOGO_SIDE = 512;
/** Decoded bytes. The browser squares the picture to 512 px before it uploads, so this is room, not a target. */
const MAX_UPLOAD_BYTES = 700_000;

function looksLikeImage(b: Buffer): boolean {
  const png = b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;
  const jpeg = b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
  const gif = b.length > 6 && b.subarray(0, 4).toString("latin1") === "GIF8";
  const webp = b.length > 12 && b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP";
  return png || jpeg || gif || webp;
}

/**
 * The launcher's picture, from the data URL the form sends: drawn again by Scrip as a 512 px square
 * PNG, so what is served is always a plain picture Scrip made, whatever was uploaded. Null when
 * there is none.
 */
export async function logoFromDataUrl(input: unknown): Promise<Outcome<Buffer | null>> {
  if (input === undefined || input === null || input === "") return ok(null);
  if (typeof input !== "string") return held("That picture could not be read.");
  const m = /^data:image\/(png|jpeg|webp|gif);base64,([A-Za-z0-9+/]+={0,2})$/.exec(input);
  if (!m) return held("Use a PNG, JPEG, WebP or GIF picture.");
  const buf = Buffer.from(m[2]!, "base64");
  if (buf.byteLength === 0) return held("That picture is empty.");
  if (buf.byteLength > MAX_UPLOAD_BYTES) return held("That picture is too large. Try a smaller one.");
  if (!looksLikeImage(buf)) return held("Use a PNG, JPEG, WebP or GIF picture.");
  try {
    const sharp = (await import("sharp")).default;
    const img = sharp(buf, { limitInputPixels: 40_000_000, animated: false });
    const meta = await img.metadata();
    if (Math.min(meta.width ?? 0, meta.height ?? 0) < 64) return held("That picture is too small: use one at least 64 pixels across.");
    const out = await img.rotate().resize(LOGO_SIDE, LOGO_SIDE, { fit: "cover", position: "centre" }).png({ compressionLevel: 9 }).toBuffer();
    return ok(out);
  } catch {
    return held("That picture could not be read. Try a PNG or a JPEG.");
  }
}

/** Store a launch's own picture and words. The picture first, so a record never names a missing file. */
export async function saveLaunchContent(rec: StoredLaunch, logo: Buffer | null): Promise<Outcome<true>> {
  if (!FINGERPRINT_RE.test(rec.fingerprint)) return held("That launch's fingerprint could not be read.");
  const dir = contentDir();
  const tmp = (name: string) => join(dir, `.${name}.${process.pid}.${Date.now()}`);
  try {
    await mkdir(dir, { recursive: true });
    if (logo) {
      const t = tmp(`${rec.fingerprint}.png`);
      await writeFile(t, logo);
      await rename(t, join(dir, `${rec.fingerprint}.png`));
    }
    const t = tmp(`${rec.fingerprint}.json`);
    await writeFile(t, JSON.stringify({ ...rec, logo: Boolean(logo) }, null, 2));
    await rename(t, join(dir, `${rec.fingerprint}.json`));
    remembered.set(rec.fingerprint, { at: Date.now(), rec: { ...rec, logo: Boolean(logo) } });
    return ok(true);
  } catch (err) {
    console.error("[launch-content] could not be saved:", err);
    return held("Your picture and words could not be saved, so nothing was built. Try again.");
  }
}

// Records never change once written, so one read is kept; a miss is asked again after a minute.
const g = globalThis as typeof globalThis & { __scripLaunchContent?: Map<string, { at: number; rec: StoredLaunch | null }>; __scripLaunchSeen?: Map<string, number> };
const remembered = (g.__scripLaunchContent ??= new Map());
const MISS_MS = 60_000;

/** A stored record by its fingerprint, or null. */
export async function readLaunchContent(fingerprint: string): Promise<StoredLaunch | null> {
  if (!FINGERPRINT_RE.test(fingerprint)) return null;
  const hit = remembered.get(fingerprint);
  if (hit && (hit.rec || Date.now() - hit.at < MISS_MS)) return hit.rec;
  let rec: StoredLaunch | null = null;
  try {
    const j = JSON.parse(await readFile(join(contentDir(), `${fingerprint}.json`), "utf8")) as StoredLaunch;
    rec = j && j.v === 1 && j.fingerprint === fingerprint ? j : null;
  } catch {
    rec = null;
  }
  remembered.set(fingerprint, { at: Date.now(), rec });
  return rec;
}

/** The picture's bytes, or null. */
export async function readLaunchLogo(fingerprint: string): Promise<Buffer | null> {
  if (!FINGERPRINT_RE.test(fingerprint)) return null;
  try {
    return await readFile(join(contentDir(), `${fingerprint}.png`));
  } catch {
    return null;
  }
}

const seen = (g.__scripLaunchSeen ??= new Map<string, number>());

/**
 * Is this curve on chain? True once and for good; false is asked again after 30 s; null when the
 * chain could not be read. A record is shown only once its launch exists.
 */
export async function launchExists(pool: string): Promise<boolean | null> {
  const until = seen.get(pool);
  if (until !== undefined && until > Date.now()) return until === Number.POSITIVE_INFINITY;
  try {
    const info = await connection().getAccountInfo(new PublicKey(pool), "confirmed");
    const yes = Boolean(info && info.owner.equals(DBC_PROGRAM_ID));
    seen.set(pool, yes ? Number.POSITIVE_INFINITY : Date.now() + 30_000);
    return yes;
  } catch {
    return null;
  }
}

/** Shown at all: not hidden by Scrip, and its launch is on chain (or the chain could not say otherwise just now). */
export async function servable(rec: StoredLaunch): Promise<boolean> {
  if (HIDDEN_LAUNCH_CONTENT.has(rec.mint)) return false;
  return (await launchExists(rec.pool)) !== false;
}

/**
 * A launch's own picture and words, for a page that read the launch from the chain: only the record
 * its token's address names, and only when that record was built for this very token.
 */
export async function launchContentFor(l: { readonly baseMint: string; readonly uri: string | null }): Promise<LaunchContent | null> {
  const fingerprint = fingerprintOf(l.uri);
  if (!fingerprint || HIDDEN_LAUNCH_CONTENT.has(l.baseMint)) return null;
  const rec = await readLaunchContent(fingerprint);
  if (!rec || rec.mint !== l.baseMint) return null;
  return {
    fingerprint,
    description: rec.description,
    website: rec.website,
    x: rec.x,
    telegram: rec.telegram,
    logo: rec.logo ? `/api/curve/logo/${fingerprint}` : null,
  };
}
