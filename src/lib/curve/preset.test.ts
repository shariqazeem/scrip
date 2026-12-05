/**
 * @vitest-environment node
 */
import { describe, expect, it } from "vitest";
import { PublicKey } from "@solana/web3.js";
import {
  buildCurveWithMarketCap,
  deriveTokenBadgeAddress,
  getBaseTokenForSwap,
  getMigrationBaseToken,
  getMigrationThresholdPrice,
  getSwapAmountWithBuffer,
  validateConfigParameters,
} from "@meteora-ag/dynamic-bonding-curve-sdk";
import { deriveTokenBadgeAddress as deriveDammBadge } from "@meteora-ag/cp-amm-sdk";
import {
  CURVE_STOCKS,
  DAMM_V2_PROGRAM_ID,
  DBC_PROGRAM_ID,
  LAUNCH_KINDS,
  MARKET_CAP,
  PRESET,
  SCHEDULE,
  THRESHOLD,
  curveBaseParams,
  curveQuote,
  curveStockOfMint,
  feeBpsAt,
  launchMigrationPercent,
  launchRaise,
  partnerShares,
  scripCurveConfig,
  thresholdRaw,
  thresholdUnits,
  tokenBadge,
} from "./preset";
import { launchNameProblem } from "./names";
import { decodeMetadata } from "./launches";
import { configsOf } from "./deployed";

const PRICES_10_OCT: Record<string, number> = { QQQx: 752.17, SPYx: 778.9, TSLAx: 382.53, NVDAx: 230.01 };
const PRICES_6_DEC: Record<string, number> = { QQQx: 650, SPYx: 725, TSLAx: 407, NVDAx: 133.5 };
const ANY = new PublicKey("9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM");

describe("the Scrip Curve presets, priced in four stocks", () => {
  for (const stock of CURVE_STOCKS) {
    for (const kind of ["public", "demonstration"] as const) {
      it(`builds a ${kind} config in ${stock} that Meteora's own validator accepts`, () => {
        const c = scripCurveConfig(kind, stock);
        expect(() => validateConfigParameters({ ...c, leftoverReceiver: ANY } as never)).not.toThrow();
        // Fees in the quote, so every claim is the stock, the one thing that stock's Plan pays.
        expect(c.collectFeeMode).toBe(0);
        expect(c.creatorTradingFeePercentage).toBe(PRESET.creatorTradingFeePercentage[kind]);
        // Migration at the threshold, in the stock's base units (8 decimals).
        expect(c.migrationQuoteThreshold.toString()).toBe(String(Math.round(THRESHOLD[kind][stock] * 10 ** curveQuote(stock).decimals)));
        expect(thresholdRaw(kind, stock)).toBe(BigInt(Math.round(THRESHOLD[kind][stock] * 10 ** curveQuote(stock).decimals)));
        // The first preset's hour: sixty one-minute steps, written into the config.
        expect(c.poolFees.baseFee.firstFactor).toBe(60);
        expect(c.poolFees.baseFee.secondFactor.toString()).toBe("60");
        // Everything locked at graduation: nobody can pull the pool.
        expect(c.partnerPermanentLockedLiquidityPercentage + c.creatorPermanentLockedLiquidityPercentage).toBe(100);
        expect(c.partnerLiquidityPercentage + c.creatorLiquidityPercentage).toBe(0);
      });
    }

    for (const kind of LAUNCH_KINDS) {
      it(`builds an ${kind} config in ${stock} that Meteora's own validator accepts, with its fee falling in a minute`, () => {
        const c = scripCurveConfig(kind, stock);
        expect(() => validateConfigParameters({ ...c, leftoverReceiver: ANY } as never)).not.toThrow();
        expect(c.collectFeeMode).toBe(0);
        expect(c.creatorTradingFeePercentage).toBe(kind === "all" ? 100 : 50);
        expect(c.migrationFee.creatorFeePercentage).toBe(kind === "all" ? 100 : 50);
        // Everything locked at graduation; on "all" every position is the creator's.
        expect(c.partnerPermanentLockedLiquidityPercentage + c.creatorPermanentLockedLiquidityPercentage).toBe(100);
        expect(c.creatorPermanentLockedLiquidityPercentage).toBe(kind === "all" ? 100 : 50);
        expect(c.partnerLiquidityPercentage + c.creatorLiquidityPercentage).toBe(0);
        // 25% to 1% in six ten-second steps: a minute, not an hour.
        expect(c.poolFees.baseFee.cliffFeeNumerator.toString()).toBe("250000000");
        expect(c.poolFees.baseFee.firstFactor).toBe(6);
        expect(c.poolFees.baseFee.secondFactor.toString()).toBe("10");
        expect(c.enableFirstSwapWithMinFee).toBe(true);
        expect(thresholdRaw(kind, stock).toString()).toBe(c.migrationQuoteThreshold.toString());
      });
    }

    for (const kind of [...LAUNCH_KINDS, "public", "demonstration"] as const) {
      it(`passes Meteora's PROGRAM supply check for ${kind} in ${stock}, which rounds the graduation fee up`, () => {
        // The SDK's own validator rounds the fee down and passed configs the program refused
        // (InvalidTokenSupply, 6 December 2026); this is the program's arithmetic
        // (process_create_config: swap with its buffer, plus the migration base, within the supply).
        const c = scripCurveConfig(kind, stock);
        const sqrtMigration = getMigrationThresholdPrice(c.migrationQuoteThreshold, c.sqrtStartPrice, c.curve);
        const swap = getBaseTokenForSwap(c.sqrtStartPrice, sqrtMigration, c.curve);
        const swapWithBuffer = getSwapAmountWithBuffer(swap, c.sqrtStartPrice, c.curve);
        const keep = 100 - PRESET.migrationFeePercentage;
        const quoteRoundedUp = c.migrationQuoteThreshold.muln(keep).addn(99).divn(100);
        const migrationBase = getMigrationBaseToken(quoteRoundedUp, sqrtMigration, c.migrationOption);
        const supply = c.tokenSupply!.preMigrationTokenSupply;
        expect(swap.add(migrationBase).lte(c.tokenSupply!.postMigrationTokenSupply)).toBe(true);
        expect(swapWithBuffer.add(migrationBase).lte(supply)).toBe(true);
        // The fee on the threshold is a whole number of raw units, so no rounding is left to differ.
        expect(c.migrationQuoteThreshold.muln(keep).modn(100)).toBe(0);
      });
    }

    it(`raises in ${stock} what Meteora's own market-cap builder would, to a hundredth of the stock`, () => {
      const sdk = buildCurveWithMarketCap({
        ...curveBaseParams("all", stock),
        initialMarketCap: MARKET_CAP[stock].start,
        migrationMarketCap: MARKET_CAP[stock].graduate,
      });
      const sdkUnits = Number(sdk.migrationQuoteThreshold.toString()) / 10 ** curveQuote(stock).decimals;
      expect(Math.abs(launchRaise(stock) - sdkUnits)).toBeLessThanOrEqual(0.005);
      expect(launchRaise(stock) * 100).toBe(Math.round(launchRaise(stock) * 100));
      expect(launchMigrationPercent(stock)).toBeGreaterThan(30);
      expect(launchMigrationPercent(stock)).toBeLessThan(31);
    });

    it(`starts a new ${stock} launch near $5,000 and graduates it near $25,000, after about $7,800 raised`, () => {
      const p = PRICES_6_DEC[stock]!;
      expect(MARKET_CAP[stock].start * p).toBeGreaterThan(4_900);
      expect(MARKET_CAP[stock].start * p).toBeLessThan(5_100);
      expect(MARKET_CAP[stock].graduate).toBeCloseTo(MARKET_CAP[stock].start * 5, 6);
      for (const kind of LAUNCH_KINDS) {
        // Ten times the $750 Meteora's own service needs to graduate a stock-quoted curve by itself.
        expect(thresholdUnits(kind, stock) * p).toBeGreaterThan(7_500);
        expect(thresholdUnits(kind, stock) * p).toBeLessThan(8_100);
      }
      expect(thresholdRaw("all", stock)).toBe(thresholdRaw("half", stock));
    });

    it(`graduates a public ${stock} curve above the $750 Meteora's keepers need, and a demonstration near $15`, () => {
      const p = PRICES_10_OCT[stock]!;
      expect(THRESHOLD.public[stock] * p).toBeGreaterThan(800);
      expect(THRESHOLD.public[stock] * p).toBeLessThan(900);
      expect(THRESHOLD.demonstration[stock] * p).toBeGreaterThan(12);
      expect(THRESHOLD.demonstration[stock] * p).toBeLessThan(18);
    });

    it(`knows ${stock} from the registry, Token-2022, 8 decimals, and back from its mint`, () => {
      const q = curveQuote(stock);
      expect(q.symbol).toBe(stock);
      expect(q.program).toBe("token-2022");
      expect(q.decimals).toBe(8);
      expect(curveStockOfMint(q.mint)).toBe(stock);
    });

    it(`derives Meteora's ${stock} token badges exactly as Meteora's SDKs do`, () => {
      const mint = new PublicKey(curveQuote(stock).mint);
      expect(tokenBadge(DBC_PROGRAM_ID, mint).toBase58()).toBe(deriveTokenBadgeAddress(mint).toBase58());
      expect(tokenBadge(DAMM_V2_PROGRAM_ID, mint).toBase58()).toBe(deriveDammBadge(mint).toBase58());
    });
  }

  it("gives a demonstration's whole partner-side fee to savers, none to whoever launched it", () => {
    expect(scripCurveConfig("demonstration").creatorTradingFeePercentage).toBe(0);
    expect(PRESET.migrationCreatorFeePercentage.demonstration).toBe(0);
  });

  it("falls from 25% to 1% over an hour on the first preset, in sixty one-minute steps, and stays there", () => {
    expect(feeBpsAt(0, "public")).toBe(2500);
    expect(feeBpsAt(59, "public")).toBe(2500);
    expect(feeBpsAt(60, "public")).toBeLessThan(2500);
    expect(feeBpsAt(1800, "public")).toBeGreaterThan(100);
    expect(feeBpsAt(1800, "public")).toBeLessThan(2500);
    expect(Math.round(feeBpsAt(3600, "public"))).toBe(100);
    expect(Math.round(feeBpsAt(86_400, "demonstration"))).toBe(100);
    for (let t = 0; t < 3600; t += 60) expect(feeBpsAt(t + 60, "public")).toBeLessThanOrEqual(feeBpsAt(t, "public"));
  });

  it("falls from 25% to 1% in a minute on a new launch, in six ten-second steps", () => {
    for (const kind of LAUNCH_KINDS) {
      expect(SCHEDULE[kind].decaySeconds).toBe(60);
      expect(feeBpsAt(0, kind)).toBe(2500);
      expect(feeBpsAt(9, kind)).toBe(2500);
      expect(feeBpsAt(10, kind)).toBeLessThan(2500);
      expect(feeBpsAt(30, kind)).toBeGreaterThan(400);
      expect(feeBpsAt(30, kind)).toBeLessThan(600);
      expect(Math.round(feeBpsAt(60, kind))).toBe(100);
      expect(Math.round(feeBpsAt(3_600, kind))).toBe(100);
      for (let t = 0; t < 60; t += 10) expect(feeBpsAt(t + 10, kind)).toBeLessThan(feeBpsAt(t, kind));
    }
  });

  it("sends a partner share only where the launcher does not keep everything", () => {
    expect(partnerShares("all")).toBe(false);
    expect(partnerShares("half")).toBe(true);
    expect(partnerShares("public")).toBe(true);
    expect(partnerShares("demonstration")).toBe(true);
  });

  it("refuses a curve stock it does not have", () => {
    expect(curveStockOfMint("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v")).toBeNull();
  });

  it("lists every config the record holds, flat", () => {
    for (const c of configsOf({ cluster: "x", feeClaimer: null, plans: {}, configs: { QQQx: { public: { address: "A", createdSig: "s" }, demonstration: { address: "B", createdSig: "s" } }, TSLAx: { public: { address: "C", createdSig: "s" } } }, launches: [] })) {
      expect(["A", "B", "C"]).toContain(c.address);
    }
  });
});

describe("what a launch may be called", () => {
  it("accepts a plain name and symbol", () => {
    expect(launchNameProblem("Savers' Club", "SAVE")).toBeNull();
    expect(launchNameProblem("Savings Demonstration One", "DEMO1")).toBeNull();
  });
  it("never calls a launch a Scrip token", () => {
    expect(launchNameProblem("Scrip Token", "SAVE")).not.toBeNull();
    expect(launchNameProblem("Savers", "SCRIP")).not.toBeNull();
  });
  it("never names a launch like a stock it could be mistaken for", () => {
    expect(launchNameProblem("Tesla Moon", "MOON")).not.toBeNull();
    expect(launchNameProblem("Nasdaq Club", "CLUB")).not.toBeNull();
    expect(launchNameProblem("Savers", "TSLA")).not.toBeNull();
    expect(launchNameProblem("Savers", "QQQX")).not.toBeNull();
    expect(launchNameProblem("Free shares", "FREE")).not.toBeNull();
  });
  it("keeps names short and plain", () => {
    expect(launchNameProblem("A", "AB")).not.toBeNull();
    expect(launchNameProblem("Name", "WAYTOOLONGSYM")).not.toBeNull();
    expect(launchNameProblem("Bad <script>", "BAD")).not.toBeNull();
    expect(launchNameProblem("Fine", "S-1")).not.toBeNull();
  });
});

describe("a token's Metaplex metadata", () => {
  it("decodes the name, symbol and uri, padding removed", () => {
    const str = (s: string, pad: number) => {
      const b = Buffer.alloc(4 + pad);
      b.writeUInt32LE(pad, 0);
      Buffer.from(s).copy(b, 4);
      return b;
    };
    const data = Buffer.concat([Buffer.from([4]), Buffer.alloc(64), str("Savers' Club", 32), str("SAVE", 10), str("https://scrip.work/api/curve/meta?n=x", 200)]);
    expect(decodeMetadata(data)).toEqual({ name: "Savers' Club", symbol: "SAVE", uri: "https://scrip.work/api/curve/meta?n=x" });
  });
  it("answers null for anything that is not metadata", () => {
    expect(decodeMetadata(Buffer.alloc(10))).toBeNull();
  });
});
