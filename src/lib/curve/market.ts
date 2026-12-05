import { cluster } from "@/lib/solana/cluster";

/**
 * WHERE A LAUNCH'S MARKET IS SEEN. Since 4 December 2026 a launch's page links to Meteora's own
 * exchange (meteora.ag/exchange, launched 3 December 2026). It has a page for every token from the
 * moment it launches: before the first trade, the token and its bonding curve's progress; after it, a
 * chart of every trade, buy and sell, and the graduated pool once there is one. Read off it that
 * morning: WILL with no trade, DHOOM with two, DEMO1 graduated.
 *
 * GeckoTerminal, linked until then, listed a pool only after its first trade and then dropped pages
 * its API still listed (both of DEMO1's, 1 Dec 2026), so every launch page had to ask it first and
 * often linked nothing. Meteora's page is addressed by the token's mint, so the link is made, never
 * asked for. Mainnet only: on any other cluster the market is the pool on Solscan.
 */
const EXCHANGE = "https://www.meteora.ag/exchange/";

/** The launch's page on Meteora's exchange, by its token's mint: null off mainnet. */
export function exchangeFor(launch: { readonly baseMint: string }): string | null {
  return cluster() === "mainnet-beta" ? EXCHANGE + launch.baseMint : null;
}

/**
 * Where anyone can see a launch's market on any cluster: Solscan names the pool
 * ("Meteora (DEMO1-QQQx) Market") and lists its trades, its graduation and its fee claims.
 */
export function marketFor(launch: { readonly pool: string; readonly dammPool: string | null; readonly migrated: boolean }): string {
  const at = launch.migrated && launch.dammPool ? launch.dammPool : launch.pool;
  return `https://solscan.io/account/${at}${cluster() === "mainnet-beta" ? "" : "?cluster=devnet"}`;
}
