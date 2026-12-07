// @vitest-environment node
import { type Connection, Keypair, PublicKey, TransactionInstruction } from "@solana/web3.js";
import BN from "bn.js";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The quote and the buy are one route (`quoteBuy` and `buildBuy` in `build.ts`): a page that
 * quoted with another slippage, another route size or another amount into the curve would show a
 * minimum the buy doesn't enforce. Both are run here against the same Jupiter and the same curve,
 * and what each asked for is compared.
 */

const routeAsked: Array<{ inputMint: string; outputMint: string; amount: bigint; slippageBps: number; maxAccounts?: number }> = [];
const curveAsked: Array<{ amountIn: BN; slippageBps?: number; swapMode: number; swapBaseForQuote: boolean; eligibleForFirstSwapWithMinFee: boolean }> = [];

vi.mock("@/lib/jupiter/client", () => ({
  quote: vi.fn(async (q: { inputMint: string; outputMint: string; amount: bigint; slippageBps: number; maxAccounts?: number }) => {
    routeAsked.push(q);
    return {
      ok: true,
      value: { inputMint: q.inputMint, outputMint: q.outputMint, inAmount: String(q.amount), outAmount: "1000", otherAmountThreshold: "990", slippageBps: q.slippageBps, priceImpactPct: "0", routePlan: [], raw: {} },
    };
  }),
  swapInstructions: vi.fn(async (input: { userPublicKey: PublicKey }) => ({
    ok: true,
    value: {
      computeBudget: [],
      setup: [],
      swap: new TransactionInstruction({ programId: new PublicKey("JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4"), keys: [{ pubkey: input.userPublicKey, isSigner: true, isWritable: true }], data: Buffer.from([7]) }),
      cleanup: null,
      lookupTableAddresses: [],
    },
  })),
  lookupTables: vi.fn(async () => ({ ok: true, value: [] })),
}));

const Q64 = new BN(1).shln(64);
const curve = {
  state: {
    getPool: async () => ({ poolState: { quoteReserve: new BN(0), sqrtPrice: Q64 } }),
    getPoolConfig: async () => ({
      migrationQuoteThreshold: new BN(1_000_000_000),
      poolFees: { dynamicFee: { initialized: 1, maxVolatilityAccumulator: 14_460_000, variableFeeControl: 956, binStep: 1, binStepU128: new BN(0), filterPeriod: 10, decayPeriod: 120, reductionFactor: 5000 } },
    }),
  },
  pool: {
    swapQuote2: vi.fn((p: (typeof curveAsked)[number]) => {
      curveAsked.push(p);
      return { outputAmount: new BN(5_000), minimumAmountOut: new BN(4_850), tradingFee: new BN(8), protocolFee: new BN(2), referralFee: new BN(0), amountLeft: new BN(0), nextSqrtPrice: Q64.muln(11).divn(10) };
    }),
    swap2: vi.fn(async () => ({ instructions: [] })),
  },
};
vi.mock("./launches", async (original) => ({ ...(await original<typeof import("./launches")>()), curveClient: () => curve }));

const { buildBuy, quoteBuy } = await import("./build");
const { curveQuote } = await import("./preset");

const conn = {
  getLatestBlockhash: async () => ({ blockhash: Keypair.generate().publicKey.toBase58(), lastValidBlockHeight: 1 }),
  simulateTransaction: async () => ({ value: { err: null, logs: [] } }),
  getSlot: async () => 1,
  getBlockTime: async () => Math.floor(Date.now() / 1000),
} as unknown as Connection;

const launch = {
  pool: Keypair.generate().publicKey.toBase58(),
  config: Keypair.generate().publicKey.toBase58(),
  baseMint: Keypair.generate().publicKey.toBase58(),
  stock: "QQQx",
  kind: "public",
  migrated: false,
  activationUnix: 1_764_000_000,
} as unknown as Parameters<typeof buildBuy>[1]["launch"];

beforeEach(() => {
  routeAsked.length = 0;
  curveAsked.length = 0;
});

describe("the quote and the buy", () => {
  for (const pay of [{ lamports: 400_000_000n }, { usdc: 25_000_000n }] as const) {
    const name = "lamports" in pay ? "paid in SOL" : "paid in USDC";
    it(`ask Jupiter for the same route and put the same stock into the curve, ${name}`, async () => {
      const q = await quoteBuy(conn, { launch, ...pay });
      expect(q.ok).toBe(true);
      const quoted = { route: routeAsked.splice(0), curve: curveAsked.splice(0) };
      await buildBuy(conn, { owner: Keypair.generate().publicKey, launch, table: null, ...pay });
      const built = { route: routeAsked.splice(0), curve: curveAsked.splice(0) };

      expect(quoted.route).toHaveLength(1);
      expect(built.route).toHaveLength(1);
      const strip = (r: (typeof routeAsked)[number]) => ({ inputMint: r.inputMint, outputMint: r.outputMint, amount: r.amount, slippageBps: r.slippageBps, maxAccounts: r.maxAccounts });
      expect(strip(quoted.route[0]!)).toEqual(strip(built.route[0]!));
      expect(quoted.route[0]!.outputMint).toBe(curveQuote("QQQx").mint);

      expect(quoted.curve).toHaveLength(1);
      expect(built.curve).toHaveLength(1);
      const c = (x: (typeof curveAsked)[number]) => ({ amountIn: x.amountIn.toString(), slippageBps: x.slippageBps, swapMode: x.swapMode, swapBaseForQuote: x.swapBaseForQuote, firstSwap: x.eligibleForFirstSwapWithMinFee });
      expect(c(quoted.curve[0]!)).toEqual(c(built.curve[0]!));
      // The route's guaranteed minimum is what goes into the curve.
      expect(quoted.curve[0]!.amountIn.toString()).toBe("990");
    });
  }

  it("show what the curve quoted: the tokens, the minimum, the fee and its ceiling, the move and the margin", async () => {
    const q = await quoteBuy(conn, { launch, lamports: 400_000_000n });
    if (!q.ok) throw new Error(q.why);
    expect(q.value.tokensRaw).toBe(5_000n);
    expect(q.value.tokensMinRaw).toBe(4_850n);
    expect(q.value.stockIntoCurveRaw).toBe(990n);
    expect(q.value.stockMarginRaw).toBe(10n);
    expect(q.value.feePct).toBeCloseTo((10 / 990) * 100, 4);
    expect(q.value.feeMaxPct).toBeCloseTo(1.2, 3);
    expect(q.value.priceMovePct).toBeCloseTo(21, 4);
  });

  it("refuse to quote a full curve: it graduates next", async () => {
    const full = curve.state.getPool;
    curve.state.getPool = async () => ({ poolState: { quoteReserve: new BN(1_000_000_000), sqrtPrice: Q64 } });
    const q = await quoteBuy(conn, { launch, usdc: 5_000_000n });
    curve.state.getPool = full;
    expect(q.ok).toBe(false);
  });
});
