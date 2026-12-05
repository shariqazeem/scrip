import { describe, expect, it } from "vitest";
import { FINGERPRINT_RE, NO_WORDS } from "./content";
import { launchFingerprint } from "./fingerprint";

const MINT = "So11111111111111111111111111111111111111112";
const OTHER = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const words = { description: "A lamp for every desk.", website: "https://lanternhq.app", x: "lanternhq", telegram: null };
const logo = new Uint8Array([137, 80, 78, 71, 1, 2, 3]);

describe("launchFingerprint", () => {
  it("is 16 base64url characters, the same every time for the same launch", () => {
    const a = launchFingerprint(MINT, words, logo);
    expect(a).toMatch(FINGERPRINT_RE);
    expect(launchFingerprint(MINT, { ...words }, new Uint8Array(logo))).toBe(a);
  });

  it("belongs to one token: the same picture and words on another token differ", () => {
    expect(launchFingerprint(OTHER, words, logo)).not.toBe(launchFingerprint(MINT, words, logo));
  });

  it("changes with any word, any link, and any byte of the picture", () => {
    const a = launchFingerprint(MINT, words, logo);
    expect(launchFingerprint(MINT, { ...words, description: "A lamp for every desk!" }, logo)).not.toBe(a);
    expect(launchFingerprint(MINT, { ...words, website: "https://lanternhq.app/a" }, logo)).not.toBe(a);
    expect(launchFingerprint(MINT, { ...words, x: "lantern" }, logo)).not.toBe(a);
    expect(launchFingerprint(MINT, { ...words, telegram: "lanternhq_chat" }, logo)).not.toBe(a);
    expect(launchFingerprint(MINT, words, new Uint8Array([137, 80, 78, 71, 1, 2, 4]))).not.toBe(a);
    expect(launchFingerprint(MINT, words, null)).not.toBe(a);
  });

  it("tells an empty field from a moved one", () => {
    // JSON fields, not a joined string: "ab" + "" is not "a" + "b".
    expect(launchFingerprint(MINT, { ...NO_WORDS, description: "ab" }, null)).not.toBe(launchFingerprint(MINT, { ...NO_WORDS, description: "a", x: "b" }, null));
  });
});
