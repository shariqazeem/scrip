import {
  ActivationType,
  BaseFeeMode,
  type BuildCurveBaseParams,
  CollectFeeMode,
  type ConfigParameters,
  DammV2DynamicFeeMode,
  MigratedCollectFeeMode,
  MigrationFeeOption,
  MigrationOption,
  TokenAuthorityOption,
  TokenDecimal,
  TokenType,
  buildCurve,
} from "@meteora-ag/dynamic-bonding-curve-sdk";
import { PublicKey } from "@solana/web3.js";
import { type Asset, assetBySymbol } from "@/lib/assets/registry";

/**
 * SCRIP CURVE — Dynamic Bonding Curve presets priced in a stock, whose fees match savers.
 *
 * A launch on one of these configs is a stock-pair: its quote token is a tokenized stock (the
 * Nasdaq 100, the S&P 500, Tesla or Nvidia, all xStocks), so every buy pays in stock and every
 * trading fee is stock. Each config's fee claimer is Scrip's saving service, and its only use of
 * that is to claim the partner fees TO a Scrip Plan in the same stock: Meteora's own
 * `claim_trading_fee` with the Plan as the receiver moves them from the curve's vault straight
 * into the Plan's escrow (the Plan's own account in that stock), never through a wallet. The
 * Plan, enforced by Scrip's program, matches every member's automatic save from that escrow. At
 * graduation the pool moves to DAMM v2 as launch token / stock, all liquidity locked, and the
 * locked partner position's fees are claimed to the same Plan with `claim_position_fee`.
 *
 * Why each number is what it is:
 *
 *   four stocks           Meteora has created token badges for QQQx, SPYx, TSLAx and NVDAx in both
 *                         DBC and DAMM v2 (read on mainnet, 10 October), so each quote is
 *                         permissionless; and a Plan's escrow holds the same stock, so a fee needs
 *                         no swap to match a saver
 *   fees in the quote     collect-fee mode QuoteToken on the curve and after migration: every fee
 *                         is the stock, the one thing that stock's Plan pays
 *   a decaying fee        starts at 25% and falls to 1% over the first hour on the first preset
 *                         (in a minute since 6 December): a sniper pays, a holder does not
 *   creator share         half on the public preset, so a launcher has a reason to; none on a
 *                         demonstration (every fee goes to savers, none to whoever launched it)
 *   graduation            about $850 of the stock on the public preset at 10 October's prices,
 *                         above the $750 Meteora's own migration keepers need for a stock quote, so
 *                         Meteora graduated a full curve by itself (below it since the stocks fell,
 *                         and anyone graduates it from its page); about $15 on a demonstration
 *   all liquidity locked  partner and creator positions locked for good at graduation: nobody can
 *                         pull the pool, and the locked partner position keeps paying the Plan
 *   immutable token       nobody can mint more or change the metadata after launch
 *
 * Meteora's Dynamic Fee Sharing vault is not used: it accepts only plain mints and refuses an
 * xStock's permanent delegate. The receiver-claim does the same job with fewer moving parts.
 * Nothing here makes a claim about a launch's price; only about its fees.
 *
 * Since 6 December 2026 a launch chooses who gets its fees, the way pump.fun lets a creator:
 *
 *   all     every fee after Meteora's fifth to the launcher, or to a wallet they name (the launch
 *           transaction hands the pool's creator to it with Meteora's `transfer_pool_creator`, and
 *           that wallet claims for itself); every position locked to the creator at graduation
 *   half    half to the launcher, half to savers through the Plans, as the first preset did
 *
 * Both start at about $5,000 of market cap and graduate at about $25,000 (about $7,800 of the
 * stock raised, ten times Meteora's $750), and their fee falls from 25% to 1% in one minute, not
 * one hour: an hour of high fees kept buyers away, while a launch's early bots trade in its first
 * minute, and pay the fee's owners for it. The first preset's two kinds, `public` and
 * `demonstration`, stay readable for the launches made on them; new launches use these.
 */

export const DBC_PROGRAM_ID = new PublicKey("dbcij3LWUppWqq96dh6gJWwBifmcGfLSB5D4DuSMaqN");
export const DAMM_V2_PROGRAM_ID = new PublicKey("cpamdpZCGKUy5JxQXB4dcpGPiikHawvSWAd6mEn1sGG");
/** Meteora's DAMM v2 config for a customizable migrated-pool fee (the SDK's last migration address). */
export const DAMM_V2_CUSTOMIZABLE_CONFIG = new PublicKey("A8gMrEPJkacWkcb3DGwtJwTe16HktSEfvwtuDh2MCtck");

/** The stocks a launch can be priced in, each badged by Meteora for DBC and DAMM v2. */
export const CURVE_STOCKS = ["QQQx", "SPYx", "TSLAx", "NVDAx"] as const;
export type CurveStock = (typeof CURVE_STOCKS)[number];

export function isCurveStock(s: unknown): s is CurveStock {
  return typeof s === "string" && (CURVE_STOCKS as readonly string[]).includes(s);
}

/** A curve stock, as the registry and every Plan on it know it. */
export function curveQuote(stock: CurveStock): Asset {
  const a = assetBySymbol(stock);
  if (!a) throw new Error(`the registry has no ${stock}`);
  return a;
}

/** Which curve stock a mint is, if any. */
export function curveStockOfMint(mint: string): CurveStock | null {
  return CURVE_STOCKS.find((s) => curveQuote(s).mint === mint) ?? null;
}

/** The Nasdaq 100: the default, and a demonstration's quote. */
export const CURVE_QUOTE = curveQuote("QQQx");
export const CURVE_QUOTE_MINT = new PublicKey(CURVE_QUOTE.mint);
export const CURVE_QUOTE_DECIMALS = CURVE_QUOTE.decimals;

/** Meteora's token badge for a mint, in either program: `["token_badge", mint]`. */
export function tokenBadge(program: PublicKey, mint: PublicKey): PublicKey {
  return PublicKey.findProgramAddressSync([Buffer.from("token_badge"), mint.toBuffer()], program)[0];
}

export type CurveKind = "public" | "demonstration" | "all" | "half";

/** The kinds a new launch chooses from since 6 December 2026: who gets the fees. */
export const LAUNCH_KINDS = ["all", "half"] as const;
export type LaunchKind = (typeof LAUNCH_KINDS)[number];

export function isLaunchKind(k: unknown): k is LaunchKind {
  return typeof k === "string" && (LAUNCH_KINDS as readonly string[]).includes(k);
}

/** Every kind a config on chain can be, in the order the CLI makes them. */
export const CURVE_KINDS: readonly CurveKind[] = ["public", "demonstration", "all", "half"];

export function isCurveKind(k: unknown): k is CurveKind {
  return typeof k === "string" && (CURVE_KINDS as readonly string[]).includes(k);
}

/**
 * Where the first preset's curves graduate, in units of their stock (not dollars, not raw), set
 * from Jupiter's prices on 10 October 2026: QQQx $752.17, SPYx $778.90, TSLAx $382.53, NVDAx $230.01.
 */
export const THRESHOLD: Readonly<Record<"public" | "demonstration", Readonly<Record<CurveStock, number>>>> = {
  /** About $850 at 10 October's prices, above the $750 Meteora's keepers need; since the stocks fell (QQQx about $650, NVDAx about $133 on 6 December) some are below it, and anyone graduates those from the launch's page. */
  public: { QQQx: 1.15, SPYx: 1.1, TSLAx: 2.25, NVDAx: 3.75 },
  /** About $15: low enough for the founder's own buys to fill and graduate it. */
  demonstration: { QQQx: 0.02, SPYx: 0.02, TSLAx: 0.04, NVDAx: 0.065 },
};

/**
 * Where a launch on `all` or `half` starts and graduates, as market caps in units of its stock:
 * about $5,000 and about $25,000, from Jupiter's prices on 6 December 2026 (QQQx $650, SPYx $725,
 * TSLAx $407, NVDAx $133.50). `launchRaise` turns them into the amount raised at graduation, about
 * $7,780 of the stock for each at those prices. Written once into each config on chain, so these
 * numbers can never change for a config that exists; a new pair would be a new config.
 */
export const MARKET_CAP: Readonly<Record<CurveStock, { readonly start: number; readonly graduate: number }>> = {
  QQQx: { start: 7.7, graduate: 38.5 },
  SPYx: { start: 6.9, graduate: 34.5 },
  TSLAx: { start: 12.3, graduate: 61.5 },
  NVDAx: { start: 37.5, graduate: 187.5 },
};

/**
 * The share of supply a launch on `all` or `half` keeps for its pool at graduation, in percent:
 * Meteora's own market-cap formula (`calculateAdjustedPercentageSupplyOnMigration`, with no vesting
 * and no leftover), so the price grows fivefold along the curve, net of the graduation fee.
 */
export function launchMigrationPercent(stock: CurveStock): number {
  const k = Math.sqrt(MARKET_CAP[stock].start / MARKET_CAP[stock].graduate) * (1 - PRESET.migrationFeePercentage / 100);
  return (100 * k) / (1 + k);
}

/**
 * What a launch on `all` or `half` raises before it graduates, in units of its stock, rounded to
 * a hundredth. The rounding matters: Meteora's program rounds the 2% graduation fee UP, and its
 * SDK does not, so an amount whose 98% is not a whole number of raw units leaves the program a
 * fraction of a token short of its own supply check, and it refuses the config (InvalidTokenSupply,
 * found simulating the first of these on 6 December 2026). A hundredth of an 8-decimal stock is a
 * million raw units, whose 98% always is.
 */
export function launchRaise(stock: CurveStock): number {
  const exact = (MARKET_CAP[stock].graduate * launchMigrationPercent(stock)) / (100 - PRESET.migrationFeePercentage);
  return Math.round(exact * 100) / 100;
}

/** A fee schedule: from `startingFeeBps` to `endingFeeBps` in `periods` equal steps over `decaySeconds`. */
export type FeeSchedule = { readonly startingFeeBps: number; readonly endingFeeBps: number; readonly decaySeconds: number; readonly periods: number };

const HOUR: FeeSchedule = { startingFeeBps: 2_500, endingFeeBps: 100, decaySeconds: 3_600, periods: 60 };
const MINUTE: FeeSchedule = { startingFeeBps: 2_500, endingFeeBps: 100, decaySeconds: 60, periods: 6 };

/** Each kind's trading-fee schedule: an hour on the first preset, a minute since 6 December 2026. */
export const SCHEDULE: Readonly<Record<CurveKind, FeeSchedule>> = { public: HOUR, demonstration: HOUR, all: MINUTE, half: MINUTE };

export const PRESET = {
  totalSupply: 1_000_000_000,
  /** The schedule of a new launch (`all`, `half`); the first preset's is `SCHEDULE.public`. */
  startingFeeBps: MINUTE.startingFeeBps,
  endingFeeBps: MINUTE.endingFeeBps,
  /** Of the partner-side trading fee, what the launcher (the pool's creator) keeps. */
  creatorTradingFeePercentage: { public: 50, demonstration: 0, all: 100, half: 50 } as Readonly<Record<CurveKind, number>>,
  /** Of the quote at migration: a fee split between partner (the Plan) and creator. */
  migrationFeePercentage: 2,
  migrationCreatorFeePercentage: { public: 50, demonstration: 0, all: 100, half: 50 } as Readonly<Record<CurveKind, number>>,
  /** Of the liquidity locked at graduation, the creator's share; the partner's is the rest. */
  creatorLockedLiquidityPercentage: { public: 50, demonstration: 50, all: 100, half: 50 } as Readonly<Record<CurveKind, number>>,
  migratedPoolFeeBps: 100,
  /** The first preset's share of supply at migration; `all` and `half` take theirs from their market caps (`launchMigrationPercent`). */
  percentageSupplyOnMigration: 20,
} as const;

/** Meteora's own share of every DBC trading fee: a fifth, set by Meteora, not by this config. */
export const METEORA_PROTOCOL_FEE_PERCENT = 20;

/** Whether a kind sends any of its fee to the partner side (savers through the Plans, or Scrip while they are paused). */
export function partnerShares(kind: CurveKind): boolean {
  return PRESET.creatorTradingFeePercentage[kind] < 100;
}

/**
 * The trading fee, in basis points, `seconds` after a launch on `kind`: 25% falling to 1% in equal
 * steps, the same exponential schedule Meteora charges (`FeeSchedulerExponential`).
 */
export function feeBpsAt(seconds: number, kind: CurveKind): number {
  const s = SCHEDULE[kind];
  if (seconds < 0) return s.startingFeeBps;
  const period = Math.min(s.periods, Math.floor(seconds / (s.decaySeconds / s.periods)));
  const r = Math.pow(s.endingFeeBps / s.startingFeeBps, 1 / s.periods);
  return Math.max(s.endingFeeBps, s.startingFeeBps * Math.pow(r, period));
}

/** Everything a Scrip Curve config of `kind` in `stock` sets but its size: fees, graduation, liquidity, the token. */
export function curveBaseParams(kind: CurveKind, stock: CurveStock): BuildCurveBaseParams {
  const schedule = SCHEDULE[kind];
  const creatorLocked = PRESET.creatorLockedLiquidityPercentage[kind];
  return {
    token: {
      tokenType: TokenType.SPLToken,
      tokenBaseDecimal: TokenDecimal.SIX,
      tokenQuoteDecimal: curveQuote(stock).decimals,
      tokenAuthorityOption: TokenAuthorityOption.Immutable,
      totalTokenSupply: PRESET.totalSupply,
      leftover: 0,
    },
    fee: {
      baseFeeParams: {
        baseFeeMode: BaseFeeMode.FeeSchedulerExponential,
        feeSchedulerParam: {
          startingFeeBps: schedule.startingFeeBps,
          endingFeeBps: schedule.endingFeeBps,
          numberOfPeriod: schedule.periods,
          totalDuration: schedule.decaySeconds,
        },
      },
      dynamicFeeEnabled: true,
      collectFeeMode: CollectFeeMode.QuoteToken,
      creatorTradingFeePercentage: PRESET.creatorTradingFeePercentage[kind],
      poolCreationFee: 0,
      enableFirstSwapWithMinFee: true,
    },
    migration: {
      migrationOption: MigrationOption.MET_DAMM_V2,
      migrationFeeOption: MigrationFeeOption.Customizable,
      migrationFee: { feePercentage: PRESET.migrationFeePercentage, creatorFeePercentage: PRESET.migrationCreatorFeePercentage[kind] },
      migratedPoolFee: { collectFeeMode: MigratedCollectFeeMode.QuoteToken, dynamicFee: DammV2DynamicFeeMode.Enabled, poolFeeBps: PRESET.migratedPoolFeeBps },
    },
    liquidityDistribution: {
      partnerPermanentLockedLiquidityPercentage: 100 - creatorLocked,
      partnerLiquidityPercentage: 0,
      creatorPermanentLockedLiquidityPercentage: creatorLocked,
      creatorLiquidityPercentage: 0,
    },
    lockedVesting: { totalLockedVestingAmount: 0, numberOfVestingPeriod: 0, cliffUnlockAmount: 0, totalVestingDuration: 0, cliffDurationFromMigrationTime: 0 },
    activationType: ActivationType.Timestamp,
  };
}

/** The config parameters for a Scrip Curve launch config. Pure: the same inputs, the same config. */
export function scripCurveConfig(kind: CurveKind, stock: CurveStock = "QQQx"): ConfigParameters {
  const base = curveBaseParams(kind, stock);
  if (kind === "public" || kind === "demonstration") {
    return buildCurve({ ...base, percentageSupplyOnMigration: PRESET.percentageSupplyOnMigration, migrationQuoteThreshold: THRESHOLD[kind][stock] });
  }
  return buildCurve({ ...base, percentageSupplyOnMigration: launchMigrationPercent(stock), migrationQuoteThreshold: launchRaise(stock) });
}

const thresholds = new Map<string, bigint>();

/** Where a curve of `kind` in `stock` graduates, in raw units of the stock: what its config on chain holds. */
export function thresholdRaw(kind: CurveKind, stock: CurveStock): bigint {
  const key = `${kind}:${stock}`;
  let t = thresholds.get(key);
  if (t === undefined) {
    t = BigInt(scripCurveConfig(kind, stock).migrationQuoteThreshold.toString());
    thresholds.set(key, t);
  }
  return t;
}

/** The same, in units of the stock, for a sentence: 11.97 QQQx. */
export function thresholdUnits(kind: CurveKind, stock: CurveStock): number {
  return Number(thresholdRaw(kind, stock)) / 10 ** curveQuote(stock).decimals;
}
