/**
 * A LAUNCH'S OWN PICTURE, WORDS AND LINKS (since 3 December 2026) — what a launcher may add when
 * they launch: a logo, a short description, a website, an X account and a Telegram. Until then
 * every launch wore a picture Scrip drew from its symbol and a sentence Scrip wrote, which made a
 * real product's token look like nobody's in a wallet.
 *
 * Fixed at launch, never edited: the token's metadata address carries a fingerprint of all of it
 * (`c=`, `launchFingerprint` in ./fingerprint.ts), and the token is immutable, so Scrip can hide a
 * launch's picture and words (`hidden.ts`) but never change them. Scrip still writes one line of its
 * own under the launcher's words, in every wallet that reads the token.
 *
 * Small and dependency-free: the launch form checks with the same rule the server builds by.
 */

export const DESCRIPTION_MAX = 240;
export const FINGERPRINT_LENGTH = 16;
/** base64url, as `launchFingerprint` writes it: safe in a URL and in a file name. */
export const FINGERPRINT_RE = /^[A-Za-z0-9_-]{16}$/;

export type LaunchWords = {
  /** Plain text, one paragraph, at most DESCRIPTION_MAX characters. Empty when none. */
  readonly description: string;
  /** An https address that is not scrip.work. */
  readonly website: string | null;
  /** An X handle, without the @. */
  readonly x: string | null;
  /** A public Telegram username, or an invite code starting with "+". */
  readonly telegram: string | null;
};

export const NO_WORDS: LaunchWords = { description: "", website: null, x: null, telegram: null };

export function hasWords(w: LaunchWords): boolean {
  return Boolean(w.description || w.website || w.x || w.telegram);
}

type Checked<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly why: string };
const yes = <T>(value: T): Checked<T> => ({ ok: true, value });
const no = (why: string): { ok: false; why: string } => ({ ok: false, why });

// Control characters, zero-width characters and the bidirectional overrides that can make text
// read differently from what it says.
const INVISIBLE = /[\u0000-\u001f\u007f-\u009f\u00ad\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g;
// What reads as a link. Links go in their own fields, where they are checked; a description is words.
const LINKISH = /(:\/\/|\bwww\.|\b[a-z0-9][a-z0-9-]*\.(com|net|org|io|xyz|gg|app|co|me|ly|fi|finance|money|so|sh|dev|gives|work|fun|site|club|info|biz|tv|cc|to|ai|pro|link|live|top|vip|art|sol|lol|chat|social|cash|exchange|page|online|store|shop|tech|cloud|zone|gl|bio)\b)/i;

/** A description: one paragraph of plain text. */
export function checkDescription(input: unknown): Checked<string> {
  const d = String(input ?? "")
    .replace(INVISIBLE, " ")
    .replace(/\s+/g, " ")
    .trim();
  if ([...d].length > DESCRIPTION_MAX) return no(`A description is at most ${DESCRIPTION_MAX} characters.`);
  if (LINKISH.test(d)) return no("Links go in the fields below, not in the description.");
  if (/scrip/i.test(d)) return no("Scrip adds its own line under yours, so leave Scrip out of the description.");
  return yes(d);
}

/** A website: https only, a real host name, and never scrip.work. */
export function checkWebsite(input: unknown): Checked<string | null> {
  const raw = String(input ?? "").trim();
  if (!raw) return yes(null);
  if (raw.length > 120) return no("That website address is too long.");
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    return no("That website address could not be read.");
  }
  if (url.protocol !== "https:") return no("Use your website's https address.");
  if (url.username || url.password) return no("That website address could not be read.");
  const host = url.hostname.toLowerCase();
  if (!/^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{1,62}$/.test(host)) return no("That website address could not be read.");
  if (host === "scrip.work" || host.endsWith(".scrip.work")) return no("Your website is your own, not scrip.work.");
  url.hash = "";
  const out = url.toString();
  return yes(url.pathname === "/" && !url.search ? out.replace(/\/$/, "") : out);
}

/** An X account: @name, name, or its x.com / twitter.com address. */
export function checkX(input: unknown): Checked<string | null> {
  const raw = String(input ?? "").trim();
  if (!raw) return yes(null);
  const m = /^(?:https?:\/\/)?(?:www\.|mobile\.)?(?:x|twitter)\.com\/@?([A-Za-z0-9_]{1,15})(?:[/?#].*)?$/i.exec(raw) ?? /^@?([A-Za-z0-9_]{1,15})$/.exec(raw);
  if (!m) return no("That X account could not be read: use @name or its x.com address.");
  const handle = m[1]!;
  if (/scrip/i.test(handle)) return no("Use your own X account, not Scrip's.");
  return yes(handle);
}

/** A Telegram: @name, name, its t.me address, or an invite link. */
export function checkTelegram(input: unknown): Checked<string | null> {
  const raw = String(input ?? "").trim();
  if (!raw) return yes(null);
  const m = /^(?:https?:\/\/)?(?:www\.)?(?:t|telegram)\.me\/(?:(joinchat\/|\+)([A-Za-z0-9_-]{8,40})|@?([A-Za-z][A-Za-z0-9_]{4,31}))\/?(?:[?#].*)?$/i.exec(raw);
  let name: string | null = null;
  if (m) name = m[2] ? `+${m[2]}` : (m[3] ?? null);
  else if (/^@?[A-Za-z][A-Za-z0-9_]{4,31}$/.test(raw)) name = raw.replace(/^@/, "");
  if (!name) return no("That Telegram could not be read: use @name or its t.me address.");
  if (/scrip/i.test(name)) return no("Use your own Telegram, not Scrip's.");
  return yes(name);
}

/** All four, in the order the form shows them; the first problem, in words. */
export function checkWords(input: { description?: unknown; website?: unknown; x?: unknown; telegram?: unknown } | null | undefined): Checked<LaunchWords> {
  const i = input ?? {};
  const description = checkDescription(i.description);
  if (!description.ok) return description;
  const website = checkWebsite(i.website);
  if (!website.ok) return website;
  const x = checkX(i.x);
  if (!x.ok) return x;
  const telegram = checkTelegram(i.telegram);
  if (!telegram.ok) return telegram;
  return yes({ description: description.value, website: website.value, x: x.value, telegram: telegram.value });
}

export const xUrl = (handle: string) => `https://x.com/${handle}`;
export const telegramUrl = (name: string) => `https://t.me/${name}`;
/** A website as a person reads it: the host, and the path when there is one. */
export const websiteLabel = (url: string) => url.replace(/^https:\/\//, "").replace(/\/$/, "");

/** The fingerprint a token's metadata address carries, when it carries one. */
export function fingerprintOf(uri: string | null | undefined): string | null {
  if (!uri) return null;
  try {
    const u = new URL(uri);
    if (!u.pathname.endsWith("/api/curve/meta")) return null;
    const c = u.searchParams.get("c");
    return c && FINGERPRINT_RE.test(c) ? c : null;
  } catch {
    return null;
  }
}
