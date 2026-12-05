import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { metadataUri } from "./build";
import { checkWords } from "./content";
import { type StoredLaunch, launchContentFor, logoFromDataUrl, readLaunchContent, readLaunchLogo, saveLaunchContent, servable } from "./content-store";
import { launchFingerprint } from "./fingerprint";
import { HIDDEN_LAUNCH_CONTENT } from "./hidden";

const MINT = "So11111111111111111111111111111111111111112";
const dir = mkdtempSync(join(tmpdir(), "scrip-launch-content-"));

beforeAll(() => {
  process.env.SCRIP_LAUNCH_CONTENT_DIR = dir;
});
afterAll(() => {
  delete process.env.SCRIP_LAUNCH_CONTENT_DIR;
  rmSync(dir, { recursive: true, force: true });
});

const dataUrl = async (width: number, height: number, format: "png" | "jpeg" = "png") => {
  const img = sharp({ create: { width, height, channels: 3, background: { r: 46, g: 15, b: 51 } } });
  const buf = await (format === "png" ? img.png() : img.jpeg()).toBuffer();
  return `data:image/${format};base64,${buf.toString("base64")}`;
};

describe("a launcher's picture", () => {
  it("is drawn again by Scrip as a 512 px square PNG, whatever was sent", async () => {
    const out = await logoFromDataUrl(await dataUrl(900, 600, "jpeg"));
    expect(out.ok).toBe(true);
    if (!out.ok || !out.value) return;
    const meta = await sharp(out.value).metadata();
    expect([meta.format, meta.width, meta.height]).toEqual(["png", 512, 512]);
  });

  it("is optional", async () => {
    expect(await logoFromDataUrl(undefined)).toEqual({ ok: true, value: null });
    expect(await logoFromDataUrl("")).toEqual({ ok: true, value: null });
  });

  it("refuses what is not a picture, or too small to be one", async () => {
    expect((await logoFromDataUrl("data:image/svg+xml;base64,PHN2Zy8+")).ok).toBe(false);
    expect((await logoFromDataUrl(`data:image/png;base64,${Buffer.from("not a png at all").toString("base64")}`)).ok).toBe(false);
    expect((await logoFromDataUrl(await dataUrl(40, 40))).ok).toBe(false);
    expect((await logoFromDataUrl({ not: "a string" })).ok).toBe(false);
  });
});

describe("a launch's stored picture and words", () => {
  it("are kept by fingerprint and shown only for the token they were built for", async () => {
    const words = checkWords({ description: "A lamp for every desk.", website: "lanternhq.app", x: "@lanternhq" });
    if (!words.ok) throw new Error(words.why);
    const logo = await logoFromDataUrl(await dataUrl(600, 600));
    if (!logo.ok || !logo.value) throw new Error("no logo");
    const fingerprint = launchFingerprint(MINT, words.value, logo.value);
    const rec: StoredLaunch = {
      v: 1,
      fingerprint,
      mint: MINT,
      pool: "Pool1111111111111111111111111111111111111111",
      creator: "Crea1111111111111111111111111111111111111111",
      stock: "SPYx",
      kind: "public",
      name: "Lantern",
      symbol: "LANTERN",
      ...words.value,
      logo: true,
      createdAt: 1_796_000_000,
    };
    expect(await saveLaunchContent(rec, logo.value)).toEqual({ ok: true, value: true });
    expect(await readLaunchContent(fingerprint)).toMatchObject({ mint: MINT, description: "A lamp for every desk.", website: "https://lanternhq.app", x: "lanternhq" });
    expect((await readLaunchLogo(fingerprint))?.equals(logo.value)).toBe(true);

    const uri = metadataUri("https://scrip.work", { name: "Lantern", symbol: "LANTERN", stock: "SPYx", content: fingerprint });
    const own = await launchContentFor({ baseMint: MINT, uri });
    expect(own).toMatchObject({ fingerprint, x: "lanternhq", logo: `/api/curve/logo/${fingerprint}` });
    // Another token pointing at the same fingerprint gets nothing of this launch's.
    expect(await launchContentFor({ baseMint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", uri })).toBeNull();
    // A token without a fingerprint has no words of its own.
    expect(await launchContentFor({ baseMint: MINT, uri: metadataUri("https://scrip.work", { name: "Lantern", symbol: "LANTERN", stock: "SPYx" }) })).toBeNull();

    // Hidden by Scrip: kept on disk, shown nowhere.
    (HIDDEN_LAUNCH_CONTENT as Set<string>).add(MINT);
    try {
      expect(await launchContentFor({ baseMint: MINT, uri })).toBeNull();
      expect(await servable(rec)).toBe(false);
    } finally {
      (HIDDEN_LAUNCH_CONTENT as Set<string>).delete(MINT);
    }
  });

  it("are never read from a path a fingerprint could not be", async () => {
    expect(await readLaunchContent("../../etc/passwd")).toBeNull();
    expect(await readLaunchLogo("../../etc/passwd")).toBeNull();
  });
});

describe("the token's metadata address", () => {
  it("carries the fingerprint and stays within Metaplex's 200 characters for the longest name allowed", () => {
    const worst = metadataUri("https://scrip.work", { name: "A'''''''''''''''''''''''''''''''", symbol: "ABCDEFGHIJ", stock: "TSLAx", content: "AbCdEfGhIjKlMn-_" });
    expect(new URL(worst).searchParams.get("c")).toBe("AbCdEfGhIjKlMn-_");
    expect(worst.length).toBeLessThanOrEqual(200);
  });
  it("marks a launch whose launcher keeps every fee, still within the 200 characters", () => {
    const worst = metadataUri("https://scrip.work", { name: "A'", symbol: "ABCDEFGHIJ", stock: "TSLAx", content: "AbCdEfGhIjKlMn-_", kind: "all" });
    expect(new URL(worst).searchParams.get("f")).toBe("all");
    expect(worst.length).toBeLessThanOrEqual(200);
    expect(new URL(metadataUri("https://scrip.work", { name: "Savers", symbol: "SAVE", stock: "QQQx", kind: "half" })).searchParams.get("f")).toBeNull();
  });
});
