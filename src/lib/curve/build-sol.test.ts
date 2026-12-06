// @vitest-environment node
import {
  NATIVE_MINT,
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  createAssociatedTokenAccountIdempotentInstruction,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import {
  ComputeBudgetProgram,
  type Connection,
  Keypair,
  PublicKey,
  SystemInstruction,
  SystemProgram,
  TransactionInstruction,
  TransactionMessage,
  VersionedTransaction,
} from "@solana/web3.js";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Paying in SOL and selling into SOL (`build.ts`): the transaction wraps exactly what is paid into
 * the owner's own wrapped-SOL account before the route and closes that account after it, so the
 * wallet starts and ends with plain SOL; Jupiter is asked for the right route into the right
 * account; and a USDC payment is built exactly as before, with nothing wrapped or closed.
 */

const JUPITER = new PublicKey("JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4");
const ATA_PROGRAM = new PublicKey("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");
const asked: Array<{
  inputMint: string;
  outputMint: string;
  amount: bigint;
  maxAccounts?: number;
}> = [];
const into: string[] = [];
/** What Jupiter's own setup carries in a test: by default nothing. */
let jupiterSetup: (
  user: PublicKey,
  destination: PublicKey,
) => TransactionInstruction[] = () => [];

vi.mock("@/lib/jupiter/client", () => ({
  quote: vi.fn(
    async (q: {
      inputMint: string;
      outputMint: string;
      amount: bigint;
      slippageBps: number;
    }) => {
      asked.push(q);
      return {
        ok: true,
        value: {
          inputMint: q.inputMint,
          outputMint: q.outputMint,
          inAmount: String(q.amount),
          outAmount: "1000",
          otherAmountThreshold: "990",
          slippageBps: q.slippageBps,
          priceImpactPct: "0",
          routePlan: [],
          raw: {},
        },
      };
    },
  ),
  swapInstructions: vi.fn(
    async (input: { userPublicKey: PublicKey; destinationTokenAccount: PublicKey }) => {
      into.push(input.destinationTokenAccount.toBase58());
      const swap = new TransactionInstruction({
        programId: JUPITER,
        keys: [{ pubkey: input.userPublicKey, isSigner: true, isWritable: true }],
        data: Buffer.from([7]),
      });
      return {
        ok: true,
        value: {
          computeBudget: [],
          setup: jupiterSetup(input.userPublicKey, input.destinationTokenAccount),
          swap,
          cleanup: null,
          lookupTableAddresses: [],
        },
      };
    },
  ),
  lookupTables: vi.fn(async () => ({ ok: true, value: [] })),
}));

const { SOL_MINT, USDC_MINT, buildBuy, buildSell, buildStockToSol, buildSwap, payOf } =
  await import("./build");
const { curveQuote } = await import("./preset");

const conn = {
  getLatestBlockhash: async () => ({
    blockhash: Keypair.generate().publicKey.toBase58(),
    lastValidBlockHeight: 1,
  }),
  simulateTransaction: async () => ({ value: { err: null, logs: [] } }),
} as unknown as Connection;

const owner = Keypair.generate().publicKey;
const wsol = getAssociatedTokenAddressSync(NATIVE_MINT, owner);
const qqq = curveQuote("QQQx").mint;

function instructions(b64: string): TransactionInstruction[] {
  const tx = VersionedTransaction.deserialize(Buffer.from(b64, "base64"));
  return TransactionMessage.decompile(tx.message).instructions.filter(
    (ix) => !ix.programId.equals(ComputeBudgetProgram.programId),
  );
}
const programs = (ixs: readonly TransactionInstruction[]) =>
  ixs.map((ix) => ix.programId.toBase58());

/** A graduated launch, as `launchAt` would read it: only what the route needs. */
const graduated = {
  migrated: true,
  baseMint: Keypair.generate().publicKey.toBase58(),
  stock: "QQQx",
  symbol: "TEST",
} as unknown as Parameters<typeof buildSell>[1]["launch"];

beforeEach(() => {
  asked.length = 0;
  into.length = 0;
  jupiterSetup = () => [];
});

describe("what a request pays with", () => {
  it("is SOL when lamports are named, USDC when only dollars are, and nothing for zero", () => {
    expect(payOf({ lamports: 5n, usdc: 9n })).toEqual({ lamports: 5n });
    expect(payOf({ usdc: 9n })).toEqual({ usdc: 9n });
    expect(payOf({ lamports: 0n, usdc: 0n })).toBeNull();
    expect(payOf({})).toBeNull();
  });
});

describe("paying in SOL", () => {
  it("wraps exactly what is paid before the route, and closes the wrapped account after it", async () => {
    const built = await buildSwap(conn, { owner, stock: "QQQx", lamports: 123_456_789n });
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    const ixs = instructions(built.value.transactions[0]!);
    expect(programs(ixs)).toEqual([
      ATA_PROGRAM.toBase58(), // the wrapped-SOL account, made if missing
      SystemProgram.programId.toBase58(), // the SOL into it
      TOKEN_PROGRAM_ID.toBase58(), // sync
      ATA_PROGRAM.toBase58(), // the stock account, made if missing
      JUPITER.toBase58(),
      TOKEN_PROGRAM_ID.toBase58(), // close
    ]);
    const transfer = SystemInstruction.decodeTransfer(ixs[1]!);
    expect(transfer.fromPubkey.equals(owner)).toBe(true);
    expect(transfer.toPubkey.equals(wsol)).toBe(true);
    expect(transfer.lamports).toBe(123_456_789n);
    // Close: the wrapped account, its SOL and rent to the owner, the owner signing.
    expect(ixs[5]!.keys.map((k) => k.pubkey.toBase58())).toEqual([
      wsol.toBase58(),
      owner.toBase58(),
      owner.toBase58(),
    ]);
    expect(asked).toEqual([
      expect.objectContaining({
        inputMint: SOL_MINT,
        outputMint: qqq,
        amount: 123_456_789n,
        maxAccounts: 28,
      }),
    ]);
    expect(into).toEqual([
      getAssociatedTokenAddressSync(
        new PublicKey(qqq),
        owner,
        false,
        TOKEN_2022_PROGRAM_ID,
      ).toBase58(),
    ]);
    expect(built.value.minOut).toBe(990n);
  });

  it("drops Jupiter's own opens of accounts the leg opens itself, and keeps any other", async () => {
    const stockAccount = getAssociatedTokenAddressSync(
      new PublicKey(qqq),
      owner,
      false,
      TOKEN_2022_PROGRAM_ID,
    );
    const usdcAccount = getAssociatedTokenAddressSync(new PublicKey(USDC_MINT), owner);
    jupiterSetup = (user, destination) => [
      createAssociatedTokenAccountIdempotentInstruction(user, wsol, user, NATIVE_MINT),
      createAssociatedTokenAccountIdempotentInstruction(
        user,
        destination,
        user,
        new PublicKey(qqq),
        TOKEN_2022_PROGRAM_ID,
      ),
      // A middle hop's account, which only Jupiter knows about.
      createAssociatedTokenAccountIdempotentInstruction(
        user,
        usdcAccount,
        user,
        new PublicKey(USDC_MINT),
      ),
    ];
    const built = await buildSwap(conn, { owner, stock: "QQQx", lamports: 1_000_000n });
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    const opens = instructions(built.value.transactions[0]!)
      .filter((ix) => ix.programId.equals(ATA_PROGRAM))
      .map((ix) => ix.keys[1]!.pubkey.toBase58());
    expect(opens).toEqual([wsol.toBase58(), stockAccount.toBase58(), usdcAccount.toBase58()]);
  });

  it("buys a graduated launch from SOL straight into the owner's own token account", async () => {
    const built = await buildBuy(conn, { owner, launch: graduated, lamports: 50_000_000n });
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    const ixs = instructions(built.value.transactions[0]!);
    expect(programs(ixs)[1]).toBe(SystemProgram.programId.toBase58());
    expect(programs(ixs).at(-1)).toBe(TOKEN_PROGRAM_ID.toBase58());
    expect(asked).toEqual([
      expect.objectContaining({
        inputMint: SOL_MINT,
        outputMint: graduated.baseMint,
        amount: 50_000_000n,
      }),
    ]);
    expect(into).toEqual([
      getAssociatedTokenAddressSync(
        new PublicKey(graduated.baseMint),
        owner,
        false,
        TOKEN_PROGRAM_ID,
      ).toBase58(),
    ]);
  });
});

describe("selling into SOL", () => {
  it("routes the stock into the owner's wrapped-SOL account and closes it, wrapping nothing", async () => {
    const built = await buildStockToSol(conn, { owner, stock: "QQQx", stockRaw: 4_200n });
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    const ixs = instructions(built.value.transactions[0]!);
    expect(programs(ixs)).toEqual([
      ATA_PROGRAM.toBase58(),
      JUPITER.toBase58(),
      TOKEN_PROGRAM_ID.toBase58(),
    ]);
    expect(asked).toEqual([
      expect.objectContaining({ inputMint: qqq, outputMint: SOL_MINT, amount: 4_200n }),
    ]);
    expect(into).toEqual([wsol.toBase58()]);
    expect(built.value.lamportsMin).toBe(990n);
  });

  it("sells a graduated launch through its pool into SOL in one transaction", async () => {
    const built = await buildSell(conn, {
      owner,
      launch: graduated,
      tokensRaw: 77n,
      to: "sol",
    });
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    expect(asked).toEqual([
      expect.objectContaining({
        inputMint: graduated.baseMint,
        outputMint: SOL_MINT,
        amount: 77n,
      }),
    ]);
    expect(into).toEqual([wsol.toBase58()]);
    expect(built.value.lamportsMin).toBe(990n);
    expect(built.value.stockMin).toBe(0n);
  });

  it("still sells a graduated launch for the stock when SOL is not asked for", async () => {
    const built = await buildSell(conn, { owner, launch: graduated, tokensRaw: 77n });
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    expect(asked).toEqual([expect.objectContaining({ outputMint: qqq })]);
    expect(programs(instructions(built.value.transactions[0]!))).not.toContain(
      SystemProgram.programId.toBase58(),
    );
    expect(built.value.stockMin).toBe(990n);
  });
});

describe("paying in USDC, as before", () => {
  it("wraps and closes nothing", async () => {
    const built = await buildSwap(conn, { owner, stock: "QQQx", usdc: 25_000_000n });
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    expect(programs(instructions(built.value.transactions[0]!))).toEqual([
      ATA_PROGRAM.toBase58(),
      JUPITER.toBase58(),
    ]);
    expect(asked).toEqual([
      expect.objectContaining({ inputMint: USDC_MINT, outputMint: qqq, amount: 25_000_000n }),
    ]);
  });
});
