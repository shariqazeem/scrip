import { describe, expect, it } from "vitest";
import { DESCRIPTION_MAX, NO_WORDS, checkDescription, checkTelegram, checkWebsite, checkWords, checkX, fingerprintOf, hasWords, websiteLabel } from "./content";

const value = <T>(c: { ok: true; value: T } | { ok: false; why: string }): T => {
  if (!c.ok) throw new Error(c.why);
  return c.value;
};

describe("a launch's own words", () => {
  it("are optional: nothing typed is no words", () => {
    expect(value(checkWords({}))).toEqual(NO_WORDS);
    expect(value(checkWords(null))).toEqual(NO_WORDS);
    expect(hasWords(NO_WORDS)).toBe(false);
  });

  it("keep a description as one paragraph of plain text", () => {
    expect(value(checkDescription("  A lamp\n\n for   every desk.  "))).toBe("A lamp for every desk.");
    // Invisible characters and direction overrides never reach a wallet.
    expect(value(checkDescription("a\u200bb\u202ec\u0007d"))).toBe("a b c d");
  });

  it(`cap a description at ${DESCRIPTION_MAX} characters`, () => {
    expect(checkDescription("a".repeat(DESCRIPTION_MAX)).ok).toBe(true);
    expect(checkDescription("a".repeat(DESCRIPTION_MAX + 1)).ok).toBe(false);
  });

  it("keep links out of the description: they have their own fields", () => {
    for (const d of ["see https://example.org", "visit www.example.org", "claim at scam.xyz now", "join t.me/group", "lanternhq.app"]) {
      expect(checkDescription(d).ok, d).toBe(false);
    }
    for (const d of ["Built with Node.js and love", "U.S. persons excluded, e.g. here", "Version 1.5 is out"]) {
      expect(checkDescription(d).ok, d).toBe(true);
    }
  });

  it("never let a launcher speak as Scrip", () => {
    expect(checkDescription("The official Scrip token").ok).toBe(false);
    expect(checkX("@scrippay").ok).toBe(false);
    expect(checkTelegram("t.me/scripsavers").ok).toBe(false);
    expect(checkWebsite("scrip.work").ok).toBe(false);
    expect(checkWebsite("https://app.scrip.work/x").ok).toBe(false);
  });

  it("read a website as an https address", () => {
    expect(value(checkWebsite("lanternhq.app"))).toBe("https://lanternhq.app");
    expect(value(checkWebsite("https://lanternhq.app/"))).toBe("https://lanternhq.app");
    expect(value(checkWebsite("https://lanternhq.app/about#team"))).toBe("https://lanternhq.app/about");
    expect(value(checkWebsite(""))).toBeNull();
    expect(websiteLabel("https://lanternhq.app/about")).toBe("lanternhq.app/about");
    for (const w of ["http://lanternhq.app", "javascript:alert(1)", "https://user:pw@example.org", "https://localhost", "https://192.168.0.1", "not a site"]) {
      expect(checkWebsite(w).ok, w).toBe(false);
    }
  });

  it("read an X account however it is pasted", () => {
    for (const x of ["@lanternhq", "lanternhq", "x.com/lanternhq", "https://x.com/lanternhq", "https://twitter.com/lanternhq?s=20", "https://mobile.twitter.com/lanternhq/"]) {
      expect(value(checkX(x)), x).toBe("lanternhq");
    }
    expect(checkX("https://x.com/a/b-c").ok).toBe(true);
    expect(checkX("@this_handle_is_too_long").ok).toBe(false);
    expect(checkX("https://evil.com/lantern").ok).toBe(false);
  });

  it("read a Telegram as a username or an invite", () => {
    expect(value(checkTelegram("t.me/lanternhq_chat"))).toBe("lanternhq_chat");
    expect(value(checkTelegram("@lanternhq_chat"))).toBe("lanternhq_chat");
    expect(value(checkTelegram("https://t.me/+AbCdEfGh12"))).toBe("+AbCdEfGh12");
    expect(value(checkTelegram("https://t.me/joinchat/AbCdEfGh12"))).toBe("+AbCdEfGh12");
    expect(checkTelegram("t.me/abc").ok).toBe(false);
    expect(checkTelegram("https://evil.com/lantern").ok).toBe(false);
  });

  it("say the first problem in words", () => {
    const c = checkWords({ description: "fine", website: "http://plain.example", x: "@ok" });
    expect(c.ok).toBe(false);
    if (!c.ok) expect(c.why).toMatch(/https/);
  });
});

describe("the fingerprint in a token's metadata address", () => {
  it("is read only from Scrip Curve's metadata path, and only in its own shape", () => {
    expect(fingerprintOf("https://scrip.work/api/curve/meta?n=Lantern&s=LANTERN&k=SPYx&v=2&c=AbCdEfGhIjKlMn-_")).toBe("AbCdEfGhIjKlMn-_");
    expect(fingerprintOf("https://scrip.work/api/curve/meta?n=Lantern&s=LANTERN&k=SPYx&v=2")).toBeNull();
    expect(fingerprintOf("https://scrip.work/api/curve/meta?c=short")).toBeNull();
    expect(fingerprintOf("https://elsewhere.example/metadata.json?c=AbCdEfGhIjKlMn-_")).toBeNull();
    expect(fingerprintOf(null)).toBeNull();
    expect(fingerprintOf("not a url")).toBeNull();
  });
});
