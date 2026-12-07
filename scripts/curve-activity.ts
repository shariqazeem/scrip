/**
 * SCRIP CURVE ACTIVITY, READ FROM THE CHAIN — every launch on every Scrip Curve config, every
 * transaction on its curve (and its Meteora pool once graduated), who traded, which way, and how much
 * of the stock moved through the curve's vault. Read-only: it signs nothing and sends nothing.
 *
 *   NEXT_PUBLIC_SOLANA_CLUSTER=mainnet-beta npx tsx --conditions=react-server scripts/curve-activity.ts \
 *     --out <dir> [--count <curve-count.json>] [--rpc URL]
 *
 * `--count` is the strict count's own result (`var/curve-count.<cluster>.json`, written by /curve/count's
 * rounds or `scripts/curve-count.ts`): each buyer's verdict comes from there, never from here, so the
 * report and the public page cannot disagree. Without it, a trader is only "team", "the launcher" or
 * "not checked".
 *
 * Method, so a number can be checked by hand:
 *   - a launch is a DBC pool whose config is one of Scrip Curve's (`deployed.json`);
 *   - a trade is `tradeOf` (the count's own rule): the launch's token moved between the pool and one
 *     owner, the other way round; a fee claim or the graduation is not a trade;
 *   - its size is the stock that entered (a buy) or left (a sale) the curve's own quote vault in that
 *     transaction, so every trade is counted once, whatever route it came by; a buy's size includes
 *     the trading fee (it stays in the vault until claimed), a sale's is what the seller received;
 *   - dollars are that stock at Jupiter's price when the report ran, said beside every total;
 *   - a returning trader traded in two sessions at least an hour apart.
 *
 * Writes `activity.json` (everything) to --out; the reports are drawn from it.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { derivePoolAuthority as dammPoolAuthority } from "@meteora-ag/cp-amm-sdk";
import { ActivationType, SwapMode, deriveDammV2TokenVaultAddress, deriveDbcPoolAuthority, deriveDbcTokenVaultAddress, getCurrentPoint } from "@meteora-ag/dynamic-bonding-curve-sdk";
import { type Connection, PublicKey } from "@solana/web3.js";
import BN from "bn.js";
import { tradeOf } from "@/lib/curve/count";
import { curveClient, launchesOnChain } from "@/lib/curve/launches";
import { type CurveStock, PRESET, SCHEDULE, curveQuote, feeBpsAt } from "@/lib/curve/preset";
import { cluster, rpcUrl } from "@/lib/solana/cluster";
import { makeConnection } from "@/lib/solana/make-connection";
import { type TxView, readTxViewsAll } from "@/lib/solana/tx-view";
import { TEAM, TESTERS } from "@/lib/team";

const SOL_MINT = "So11111111111111111111111111111111111111112";
const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const JUPITER_PROGRAMS = new Set(["JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4", "JUP4Fb2cqiRUcaTHdrPC8h2gNsA2ETXiPDD33WcGuJB"]);

function flag(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type CountVerdict = { wallet: string; kind: string; why: string; sig: string | null; firstBuyAt: number; buys: number; sells: number };
type CountFile = { at: number; launches: Array<{ pool: string; symbol: string | null; builder: string[]; verdicts: CountVerdict[] }> };

type Row = {
  sig: string;
  at: number;
  /** launch | buy | sell | fee-claim | graduation | other */
  kind: string;
  trader: string | null;
  baseRaw: string | null;
  /** The stock into (+) or out of (−) the curve's vault, base units. */
  quoteRaw: string;
  viaJupiter: boolean;
  programs: string[];
  /** The trader's own SOL and USDC change in this transaction, when it traded: the route's other end. */
  traderLamports: number | null;
  traderUsdcRaw: string | null;
  signer: string | null;
};

type PoolOut = {
  symbol: string | null;
  name: string | null;
  pool: string;
  dammPool: string | null;
  mint: string;
  creator: string;
  config: string;
  stock: CurveStock;
  kind: string;
  team: boolean;
  activationUnix: number;
  migrated: boolean;
  quoteReserveRaw: string;
  thresholdRaw: string;
  progressPct: number;
  partnerFeeRaw: string;
  creatorFeeRaw: string;
  feeNowBps: number;
  schedule: { startingFeeBps: number; endingFeeBps: number; decaySeconds: number; periods: number };
  creatorTradingFeePercentage: number;
  rows: Row[];
  quotes: Array<{ usd: number; stockRaw: string; tokensOut: string | null; feeRaw: string | null; feePct: number | null; priceMovePct: number | null; error: string | null }>;
  jupiter: Array<{ usd: number; routable: boolean; priceImpactPct: number | null; route: string | null; error: string | null }>;
  meta: { description: string | null; website: string | null; twitter: string | null; telegram: string | null; image: string | null; error: string | null };
  builder: string[];
  verdicts: CountVerdict[];
};

async function listAll(conn: Connection, address: string): Promise<Array<{ signature: string; err: unknown; blockTime: number | null }>> {
  const out: Array<{ signature: string; err: unknown; blockTime: number | null }> = [];
  let before: string | undefined;
  for (;;) {
    const page = await conn.getSignaturesForAddress(new PublicKey(address), { before, limit: 1000 }, "confirmed");
    out.push(...page.map((p) => ({ signature: p.signature, err: p.err, blockTime: p.blockTime ?? null })));
    if (page.length < 1000) return out;
    before = page[page.length - 1]!.signature;
  }
}

async function readAll(conn: Connection, sigs: readonly string[]): Promise<TxView[]> {
  const out: TxView[] = [];
  for (let i = 0; i < sigs.length; i += 25) {
    const views = await readTxViewsAll(conn, sigs.slice(i, i + 25));
    views.forEach((v, j) => {
      if (!v) throw new Error(`transaction ${sigs[i + j]} could not be read`);
      out.push(v);
    });
  }
  return out;
}

function tokenDelta(v: TxView, mint: string, accountKey: string): bigint {
  const i = v.keys.indexOf(accountKey);
  if (i < 0) return 0n;
  const pre = v.preTokenBalances.find((b) => b.accountIndex === i && b.mint === mint);
  const post = v.postTokenBalances.find((b) => b.accountIndex === i && b.mint === mint);
  return BigInt(post?.uiTokenAmount.amount ?? "0") - BigInt(pre?.uiTokenAmount.amount ?? "0");
}

function ownerDelta(v: TxView, mint: string, owner: string): bigint {
  let d = 0n;
  const idx = new Set<number>();
  for (const b of [...v.preTokenBalances, ...v.postTokenBalances]) if (b.mint === mint && b.owner === owner) idx.add(b.accountIndex);
  for (const i of idx) {
    const pre = v.preTokenBalances.find((b) => b.accountIndex === i && b.mint === mint);
    const post = v.postTokenBalances.find((b) => b.accountIndex === i && b.mint === mint);
    d += BigInt(post?.uiTokenAmount.amount ?? "0") - BigInt(pre?.uiTokenAmount.amount ?? "0");
  }
  return d;
}

async function jupiterPrices(mints: readonly string[]): Promise<Map<string, number>> {
  const res = await fetch(`https://lite-api.jup.ag/price/v3?ids=${mints.join(",")}`, { signal: AbortSignal.timeout(10_000) });
  const body = (await res.json()) as Record<string, { usdPrice?: number }>;
  return new Map(mints.map((m) => [m, Number(body[m]?.usdPrice ?? 0)]));
}

async function jupiterQuote(outputMint: string, lamports: bigint): Promise<{ routable: boolean; priceImpactPct: number | null; route: string | null; outAmount: string | null; error: string | null }> {
  const p = new URLSearchParams({ inputMint: SOL_MINT, outputMint, amount: lamports.toString(), slippageBps: "100", restrictIntermediateTokens: "false" });
  try {
    const res = await fetch(`https://lite-api.jup.ag/swap/v1/quote?${p}`, { signal: AbortSignal.timeout(15_000) });
    const body = (await res.json()) as { outAmount?: string; priceImpactPct?: string; routePlan?: Array<{ swapInfo?: { label?: string } }>; error?: string; errorCode?: string };
    if (!res.ok || !body.outAmount) return { routable: false, priceImpactPct: null, route: null, outAmount: null, error: body.error ?? body.errorCode ?? `HTTP ${res.status}` };
    return { routable: true, priceImpactPct: Number(body.priceImpactPct ?? 0) * 100, route: (body.routePlan ?? []).map((r) => r.swapInfo?.label ?? "?").join(" → "), outAmount: body.outAmount, error: null };
  } catch (err) {
    return { routable: false, priceImpactPct: null, route: null, outAmount: null, error: err instanceof Error ? err.message : String(err) };
  }
}

async function launchMeta(uri: string | null): Promise<PoolOut["meta"]> {
  const none = { description: null, website: null, twitter: null, telegram: null, image: null };
  if (!uri) return { ...none, error: "no metadata address" };
  try {
    const res = await fetch(uri, { signal: AbortSignal.timeout(10_000) });
    if (!res.ok) return { ...none, error: `HTTP ${res.status}` };
    const j = (await res.json()) as Record<string, unknown>;
    const ext = (j.extensions ?? {}) as Record<string, unknown>;
    const str = (x: unknown) => (typeof x === "string" && x.trim() ? x.trim() : null);
    return {
      description: str(j.description),
      website: str(j.website) ?? str(ext.website),
      twitter: str(j.twitter) ?? str(ext.twitter) ?? str(j.x) ?? str(ext.x),
      telegram: str(j.telegram) ?? str(ext.telegram),
      image: str(j.image),
      error: null,
    };
  } catch (err) {
    return { ...none, error: err instanceof Error ? err.message : String(err) };
  }
}

async function main() {
  const out = flag("out");
  if (!out) throw new Error("--out <dir> is required");
  const conn = makeConnection(flag("rpc") ?? rpcUrl());
  const countPath = flag("count");
  const count: CountFile | null = countPath ? (JSON.parse(await readFile(countPath, "utf8")) as CountFile) : null;
  const team = new Set<string>([...TEAM.keys(), ...TESTERS.keys()]);
  const started = Date.now();
  const say = (s: string) => console.log(`${Math.round((Date.now() - started) / 1000)} s · ${s}`);

  say(`reading every Scrip Curve launch on ${cluster()}`);
  const got = await launchesOnChain(conn);
  if (!got.ok) throw new Error(got.why);
  const launches = got.value;
  say(`${launches.length} launches`);

  const stocks = [...new Set(launches.map((l) => l.stock))];
  const prices = await jupiterPrices([...stocks.map((s) => curveQuote(s).mint), SOL_MINT]);
  const priceAt = Math.floor(Date.now() / 1000);
  say(`prices: ${[...prices].map(([m, p]) => `${m.slice(0, 4)} $${p.toFixed(2)}`).join(", ")}`);

  const dbcAuth = deriveDbcPoolAuthority().toBase58();
  const dammAuth = dammPoolAuthority().toBase58();
  const authorities = new Set([dbcAuth, dammAuth]);
  const dbc = curveClient(conn);
  const now = Math.floor(Date.now() / 1000);
  const currentPoint = await getCurrentPoint(conn, ActivationType.Timestamp);

  const pools: PoolOut[] = [];
  for (const l of launches) {
    const q = curveQuote(l.stock);
    const rows: Row[] = [];
    const places: Array<{ address: string; vault: string }> = [{ address: l.pool, vault: deriveDbcTokenVaultAddress(new PublicKey(l.pool), new PublicKey(q.mint)).toBase58() }];
    if (l.dammPool) places.push({ address: l.dammPool, vault: deriveDammV2TokenVaultAddress(new PublicKey(l.dammPool), new PublicKey(q.mint)).toBase58() });
    for (const place of places) {
      const listed = await listAll(conn, place.address);
      const ok = [...listed].reverse().filter((s) => !s.err);
      const views = await readAll(conn, ok.map((s) => s.signature));
      for (const v of views) {
        const t = tradeOf(v, l.baseMint, authorities);
        const quoteRaw = tokenDelta(v, q.mint, place.vault);
        const programs = [...new Set(v.instructions.map((ix) => ix.programId))];
        const viaJupiter = [...v.instructions, ...v.inner].some((ix) => JUPITER_PROGRAMS.has(ix.programId));
        const isLaunch = place.address === l.pool && rows.length === 0 && v.logs.some((x) => /InitializeVirtualPool/i.test(x));
        let kind = t ? t.side : "other";
        if (isLaunch) kind = t ? `launch+${t.side}` : "launch";
        else if (!t && v.logs.some((x) => /MigrationDammV2|MigrateMeteoraDamm|migration_damm_v2/i.test(x))) kind = "graduation";
        else if (!t && quoteRaw < 0n) kind = "fee-claim";
        const trader = t?.trader ?? null;
        let traderLamports: number | null = null;
        let traderUsdcRaw: string | null = null;
        if (trader) {
          const i = v.keys.indexOf(trader);
          if (i >= 0) traderLamports = (v.postBalances[i] ?? 0) - (v.preBalances[i] ?? 0);
          traderUsdcRaw = ownerDelta(v, USDC_MINT, trader).toString();
        }
        rows.push({ sig: v.sig, at: v.blockTime, kind, trader, baseRaw: t?.baseRaw ?? null, quoteRaw: quoteRaw.toString(), viaJupiter, programs, traderLamports, traderUsdcRaw, signer: v.signers[0] ?? null });
      }
      await sleep(200);
    }

    // What a buy of $5, $20 and $100 of the stock would do on the curve now (the curve's own quote).
    const quotes: PoolOut["quotes"] = [];
    const stockUsd = prices.get(q.mint) ?? 0;
    if (!l.migrated && stockUsd > 0) {
      const [virtualPool, config] = await Promise.all([dbc.state.getPool(l.pool), dbc.state.getPoolConfig(l.config)]);
      // The SDK hands back the account as `{ poolState }`; the swap quote takes it as it comes.
      const state = ((virtualPool as unknown as { poolState?: { sqrtPrice: BN } } | null)?.poolState ?? virtualPool) as unknown as { sqrtPrice: BN };
      for (const usd of [5, 20, 100]) {
        const stockRaw = BigInt(Math.floor((usd / stockUsd) * 10 ** q.decimals));
        try {
          const r = dbc.pool.swapQuote2({ virtualPool: virtualPool!, config: config!, swapBaseForQuote: false, hasReferral: false, eligibleForFirstSwapWithMinFee: false, currentPoint, slippageBps: 100, swapMode: SwapMode.PartialFill, amountIn: new BN(stockRaw.toString()) }) as unknown as Record<string, BN | undefined>;
          const fee = (r.tradingFee ?? new BN(0)).add(r.protocolFee ?? new BN(0)).add(r.referralFee ?? new BN(0));
          const before = Number(state.sqrtPrice.toString());
          const after = Number((r.nextSqrtPrice ?? state.sqrtPrice).toString());
          quotes.push({ usd, stockRaw: stockRaw.toString(), tokensOut: r.outputAmount?.toString() ?? null, feeRaw: fee.toString(), feePct: Number(fee.toString()) / Number(stockRaw) * 100, priceMovePct: ((after / before) ** 2 - 1) * 100, error: null });
        } catch (err) {
          quotes.push({ usd, stockRaw: stockRaw.toString(), tokensOut: null, feeRaw: null, feePct: null, priceMovePct: null, error: err instanceof Error ? err.message : String(err) });
        }
      }
    }

    // Whether a wallet can buy it through Jupiter (Phantom, Jupiter's site) without visiting scrip.work.
    const jupiter: PoolOut["jupiter"] = [];
    const solUsd = prices.get(SOL_MINT) ?? 0;
    for (const usd of [5, 20]) {
      if (solUsd <= 0) break;
      const r = await jupiterQuote(l.baseMint, BigInt(Math.floor((usd / solUsd) * 1e9)));
      jupiter.push({ usd, routable: r.routable, priceImpactPct: r.priceImpactPct, route: r.route, error: r.error });
      await sleep(400);
    }

    const c = count?.launches.find((x) => x.pool === l.pool);
    pools.push({
      symbol: l.symbol,
      name: l.name,
      pool: l.pool,
      dammPool: l.dammPool,
      mint: l.baseMint,
      creator: l.creator,
      config: l.config,
      stock: l.stock,
      kind: l.kind,
      team: team.has(l.creator),
      activationUnix: l.activationUnix,
      migrated: l.migrated,
      quoteReserveRaw: l.quoteReserveRaw.toString(),
      thresholdRaw: l.thresholdRaw.toString(),
      progressPct: l.migrated ? 100 : (Number(l.quoteReserveRaw) / Number(l.thresholdRaw)) * 100,
      partnerFeeRaw: l.partnerFeeRaw.toString(),
      creatorFeeRaw: l.creatorFeeRaw.toString(),
      feeNowBps: feeBpsAt(now - l.activationUnix, l.kind),
      schedule: SCHEDULE[l.kind],
      creatorTradingFeePercentage: PRESET.creatorTradingFeePercentage[l.kind],
      rows,
      quotes,
      jupiter,
      meta: await launchMeta(l.uri),
      builder: c?.builder ?? [],
      verdicts: c?.verdicts ?? [],
    });
    say(`${l.symbol ?? l.pool.slice(0, 6)} (${l.stock}, ${l.kind}${team.has(l.creator) ? ", team" : ""}): ${rows.length} transactions, ${rows.filter((r) => r.trader).length} trades`);
  }

  // Each config's dynamic fee, read from the chain: the most it can add to the base fee.
  const configs: Record<string, unknown> = {};
  for (const address of [...new Set(launches.map((l) => l.config))]) {
    const cfg = (await dbc.state.getPoolConfig(address)) as unknown as { poolFees: { baseFee: Record<string, unknown>; dynamicFee: Record<string, unknown> } };
    const bn = (x: unknown) => (x && typeof x === "object" && "toString" in x ? (x as { toString(): string }).toString() : String(x));
    configs[address] = {
      baseFee: Object.fromEntries(Object.entries(cfg.poolFees.baseFee).map(([k, v]) => [k, bn(v)])),
      dynamicFee: Object.fromEntries(Object.entries(cfg.poolFees.dynamicFee).map(([k, v]) => [k, bn(v)])),
    };
  }

  const file = { cluster: cluster(), at: Math.floor(Date.now() / 1000), priceAt, prices: Object.fromEntries(prices), countAt: count?.at ?? null, team: [...team], pools, configs };
  await mkdir(out, { recursive: true });
  await writeFile(join(out, "activity.json"), JSON.stringify(file, null, 1));
  say(`written: ${join(out, "activity.json")}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
