import "server-only";

/**
 * DISPLAY PRICES FOR THE MARKET — Jupiter's price per token and its move over 24 hours, for
 * every mint a table draws. For display only: saving once shows its own quote before anyone
 * approves, and an automatic save settles against a verified price on Solana.
 *
 * The same price API `lib/jupiter/client.ts` (`prices`) and `lib/market` read; this one keeps the
 * 24-hour move beside the price. Asked fifty mints at a time, held thirty seconds across every
 * reader, and a mint Jupiter does not answer for is simply absent: a row then says "no price
 * now", never a zero.
 */
export type DisplayPrice = { readonly usd: number; readonly change24hPct: number | null };
export type DisplayPrices = {
  readonly byMint: Readonly<Record<string, DisplayPrice>>;
  /** Unix seconds of the read; null when Jupiter could not be reached at all. */
  readonly at: number | null;
};

const BASE = () => process.env.JUPITER_API_URL?.replace(/\/+$/, "") || (process.env.JUPITER_API_KEY ? "https://api.jup.ag" : "https://lite-api.jup.ag");
const HOLD_MS = 30_000;
const CHUNK = 50;

type Held = { readonly at: number; readonly key: string; readonly value: Promise<DisplayPrices> };
const g = globalThis as typeof globalThis & { __scripDisplayPrices?: Map<string, Held> };
const held = (g.__scripDisplayPrices ??= new Map<string, Held>());

export function displayPrices(mints: readonly string[]): Promise<DisplayPrices> {
  const unique = [...new Set(mints)].sort();
  if (unique.length === 0) return Promise.resolve({ byMint: {}, at: null });
  const key = unique.join(",");
  const hit = held.get(key);
  if (hit && Date.now() - hit.at < HOLD_MS) return hit.value;
  const value = read(unique);
  held.set(key, { at: Date.now(), key, value });
  // Never more than a handful of lists: the Market's, a wallet's, the registry's.
  if (held.size > 64) for (const k of held.keys()) if (held.size > 32) held.delete(k);
  // A read that got nothing is not held: the next reader asks again.
  void value.then((v) => {
    if (v.at === null && held.get(key)?.value === value) held.delete(key);
  });
  return value;
}

async function read(mints: readonly string[]): Promise<DisplayPrices> {
  const headers: Record<string, string> = { accept: "application/json" };
  const apiKey = process.env.JUPITER_API_KEY?.trim();
  if (apiKey) headers["x-api-key"] = apiKey;
  const chunks: string[][] = [];
  for (let i = 0; i < mints.length; i += CHUNK) chunks.push(mints.slice(i, i + CHUNK));
  const answers = await Promise.all(
    chunks.map((ids) =>
      fetch(`${BASE()}/price/v3?ids=${ids.join(",")}`, { headers, cache: "no-store", signal: AbortSignal.timeout(6_000) })
        .then((r) => (r.ok ? (r.json() as Promise<unknown>) : null))
        .catch(() => null),
    ),
  );
  const byMint: Record<string, DisplayPrice> = {};
  let any = false;
  for (const a of answers) {
    if (!a || typeof a !== "object") continue;
    any = true;
    for (const [mint, row] of Object.entries(a as Record<string, unknown>)) {
      if (!row || typeof row !== "object") continue;
      const r = row as Record<string, unknown>;
      const usd = num(r.usdPrice);
      if (usd === null || usd <= 0) continue;
      byMint[mint] = { usd, change24hPct: num(r.priceChange24h) };
    }
  }
  return { byMint, at: any ? Math.floor(Date.now() / 1000) : null };
}

function num(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}
