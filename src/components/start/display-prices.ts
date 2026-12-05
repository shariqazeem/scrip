import "server-only";

/**
 * DISPLAY PRICES — what a stock costs on Jupiter and how far it moved in 24 hours, for the start
 * card's stock row and the front door's Market teaser. For DISPLAY, never for settlement: a save
 * settles against the price the program verifies, and every surface that draws these says so.
 *
 * One request per caller for all its mints, held thirty seconds, so a static page rebuilt every
 * half minute asks Jupiter twice a minute. A stock Jupiter did not answer for is simply absent:
 * the row then shows no price, never a zero.
 */
export type DisplayPrice = {
  /** USD per whole token. */
  readonly usd: number | null;
  /** The move over the last 24 hours, in percent. */
  readonly change24hPct: number | null;
};

const BASE = () => process.env.JUPITER_API_URL?.replace(/\/+$/, "") || (process.env.JUPITER_API_KEY ? "https://api.jup.ag" : "https://lite-api.jup.ag");
const TTL_MS = 30_000;
const held = new Map<string, { at: number; value: Promise<Map<string, DisplayPrice>> }>();

export function displayPrices(mints: readonly string[]): Promise<Map<string, DisplayPrice>> {
  if (mints.length === 0) return Promise.resolve(new Map());
  const key = [...mints].sort().join(",");
  const hit = held.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value;
  const value = read(mints);
  held.set(key, { at: Date.now(), value });
  return value;
}

async function read(mints: readonly string[]): Promise<Map<string, DisplayPrice>> {
  const headers: Record<string, string> = { accept: "application/json" };
  const key = process.env.JUPITER_API_KEY?.trim();
  if (key) headers["x-api-key"] = key;
  const body = await fetch(`${BASE()}/price/v3?ids=${mints.join(",")}`, { headers, cache: "no-store", signal: AbortSignal.timeout(6_000) })
    .then((r) => (r.ok ? (r.json() as Promise<Record<string, Record<string, unknown> | undefined>>) : null))
    .catch(() => null);
  const out = new Map<string, DisplayPrice>();
  if (!body || typeof body !== "object") return out;
  for (const mint of mints) {
    const p = body[mint];
    if (!p) continue;
    const usd = num(p.usdPrice);
    out.set(mint, { usd: usd !== null && usd > 0 ? usd : null, change24hPct: num(p.priceChange24h) });
  }
  return out;
}

function num(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

/** The moves alone, as a plain record a client component can take as a prop. */
export async function displayMoves(mints: readonly string[]): Promise<Record<string, number>> {
  const prices = await displayPrices(mints);
  const out: Record<string, number> = {};
  for (const [mint, p] of prices) if (p.change24hPct !== null) out[mint] = p.change24hPct;
  return out;
}
