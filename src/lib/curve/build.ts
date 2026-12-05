import { CpAmm, getUnClaimLpFee } from "@meteora-ag/cp-amm-sdk";
import {
  ActivationType,
  SwapMode,
  deriveDammV1MigrationMetadataAddress,
  deriveDammV2EventAuthority,
  deriveDammV2MigrationMetadataAddress,
  deriveDammV2PoolAddress,
  deriveDammV2PoolAuthority,
  deriveDammV2TokenVaultAddress,
  deriveDbcEventAuthority,
  deriveDbcPoolAddress,
  deriveDbcPoolAuthority,
  derivePositionAddress,
  derivePositionNftAccount,
  getCurrentPoint,
} from "@meteora-ag/dynamic-bonding-curve-sdk";
import { TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID, createAssociatedTokenAccountIdempotentInstruction, getAssociatedTokenAddressSync } from "@solana/spl-token";
import {
  type AddressLookupTableAccount,
  ComputeBudgetProgram,
  type Connection,
  PublicKey,
  SystemProgram,
  type TransactionInstruction,
  TransactionMessage,
  VersionedTransaction,
} from "@solana/web3.js";
import BN from "bn.js";
import { readSimulation } from "@/lib/intake/preflight";
import * as jup from "@/lib/jupiter/client";
import { type Outcome, held, ok } from "@/lib/outcome";
import { feeToProblem } from "./choice";
import { launchNameProblem } from "./names";
import { curveTable } from "./table";
import { nameOf } from "@/lib/save/names";
import type { ChainLaunch } from "./launches";
import { curveClient, partnerPositionOf } from "./launches";
import { type CurveKind, type CurveStock, DAMM_V2_CUSTOMIZABLE_CONFIG, DAMM_V2_PROGRAM_ID, DBC_PROGRAM_ID, curveQuote, tokenBadge } from "./preset";

export { launchNameProblem };

/**
 * LAUNCH, BUY AND SELL ON SCRIP CURVE, AS TRANSACTIONS A WALLET SIGNS — built on the server with
 * Meteora's own SDK and Jupiter, simulated before the wallet is asked, and never signed here.
 *
 *   launch   a token on a Scrip Curve config in the chosen stock, optionally with a first buy
 *            paid in USDC (Jupiter turns it into the stock first; the curve is bought with the
 *            route's guaranteed minimum, so any surplus stays in the launcher's own wallet as
 *            stock). The new token's mint is a keypair the BROWSER makes and signs with after the
 *            wallet has signed, so the wallet sees the transaction first and can add its checks.
 *            When the launcher sends the fees to someone else, the same transaction ends with
 *            Meteora's `transfer_pool_creator` to that wallet: from then on it owns the launch's
 *            fees and its locked position at graduation, and claims them itself.
 *   buy      USDC into the stock (Jupiter), then the stock into the curve (DBC, partial fill, so a
 *            buy past graduation fills the curve and returns the rest); once graduated, Jupiter
 *            routes USDC to the token directly.
 *   sell     the token back into the curve for the stock, which stays in the seller's wallet.
 *   graduate a full curve into a Meteora DAMM v2 pool, every position locked. Meteora's own
 *            service graduates a stock-priced curve worth $750 or more by itself; anything
 *            smaller (a demonstration) waits for someone to call the migration, and this is that
 *            call, from the launch's page. Its two position NFT mints are keypairs the browser
 *            makes and signs with after the wallet, like a launch's mint.
 *
 * Every answer is ONE transaction, simulated against the wallet as it is now. When a step is too
 * long for one (a launch with its first buy and a Jupiter route), the caller takes two separate
 * approvals: the swap into the stock first, and only once it has landed, the curve, built for the
 * stock really in the wallet. Two dependent transactions under one prompt made Phantom simulate
 * the second against a wallet that did not yet hold the stock, so it warned "unsafe", and the time
 * spent in those warnings let the first one's blockhash run out (10 October). Nothing here holds
 * or moves anything: it describes what the wallet will be asked to sign.
 */

/** What `assemble` answers when the steps do not fit in one transaction: the caller swaps first. */
export const TOO_LONG = "too long for one transaction";

export const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const MAX_TX_BYTES = 1_232;
/** Room for what a wallet adds to an unsigned transaction (Phantom's Lighthouse checks). */
const WALLET_HEADROOM_BYTES = 200;
const MICRO_LAMPORTS = 50_000;
const SLIPPAGE_BPS = 100;
const CURVE_SLIPPAGE_BPS = 300;

/**
 * The token's metadata address: a page of scrip.work that describes it, built from what was chosen.
 * `v=2` asks for the picture drawn in the 1 December 2026 identity; a launch made before then has no
 * `v` and keeps the picture its holders' wallets already show. `c` is the fingerprint of the
 * launcher's own picture and words when they added any (`lib/curve/fingerprint.ts`): written into
 * the token here, it fixes them for good. `f=all` marks a launch whose launcher keeps every fee, so
 * the line Scrip writes under its description does not say Scrip's share goes to savers: there is
 * none. Metaplex allows 200 characters; the longest name the rules allow makes 173 (measured on
 * 3 December 2026), 179 with `f`.
 */
export function metadataUri(site: string, input: { name: string; symbol: string; stock: CurveStock; content?: string | null; kind?: CurveKind }): string {
  const q = new URLSearchParams({
    n: input.name.trim(),
    s: input.symbol.trim().toUpperCase(),
    k: input.stock,
    v: "2",
    ...(input.content ? { c: input.content } : {}),
    ...(input.kind === "all" ? { f: "all" } : {}),
  });
  return `${site.replace(/\/$/, "")}/api/curve/meta?${q}`;
}

type Group = { ixs: TransactionInstruction[]; alts: AddressLookupTableAccount[] };

/** USDC into a curve stock, landing in the owner's own account: the instructions and the guaranteed minimum. */
async function usdcIntoStock(conn: Connection, owner: PublicKey, stock: CurveStock, usdc: bigint): Promise<Outcome<Group & { minOut: bigint; expectedOut: bigint }>> {
  const quote = curveQuote(stock);
  const q = await jup.quote({ inputMint: USDC_MINT, outputMint: quote.mint, amount: usdc, slippageBps: SLIPPAGE_BPS, maxAccounts: 28 });
  if (!q.ok) return held(q.why);
  const mint = new PublicKey(quote.mint);
  const account = getAssociatedTokenAddressSync(mint, owner, false, TOKEN_2022_PROGRAM_ID);
  const sw = await jup.swapInstructions({ quote: q.value, userPublicKey: owner, destinationTokenAccount: account });
  if (!sw.ok) return held(sw.why);
  const alts = await jup.lookupTables(conn, sw.value.lookupTableAddresses);
  if (!alts.ok) return held(alts.why);
  return ok({
    ixs: [createAssociatedTokenAccountIdempotentInstruction(owner, account, owner, mint, TOKEN_2022_PROGRAM_ID), ...sw.value.setup, sw.value.swap, ...(sw.value.cleanup ? [sw.value.cleanup] : [])],
    alts: alts.value,
    minOut: BigInt(q.value.otherAmountThreshold),
    expectedOut: BigInt(q.value.outAmount),
  });
}

/** An SDK transaction's own instructions, without its compute budget: the caller sets one for the whole. */
function own(ixs: readonly TransactionInstruction[]): TransactionInstruction[] {
  return ixs.filter((ix) => !ix.programId.equals(ComputeBudgetProgram.programId));
}

/** One transaction on the owner's budget, simulated first; `TOO_LONG` when it cannot fit with the wallet's headroom. */
async function assemble(conn: Connection, owner: PublicKey, groups: readonly Group[], units: number, paysWith = "USDC"): Promise<Outcome<{ txs: VersionedTransaction[]; simulated: boolean }>> {
  const { blockhash } = await conn.getLatestBlockhash("confirmed");
  const seen = new Set<string>();
  const tables = groups.flatMap((x) => x.alts).filter((t) => (seen.has(t.key.toBase58()) ? false : (seen.add(t.key.toBase58()), true)));
  let tx: VersionedTransaction;
  try {
    tx = new VersionedTransaction(
      new TransactionMessage({
        payerKey: owner,
        recentBlockhash: blockhash,
        instructions: [ComputeBudgetProgram.setComputeUnitLimit({ units: Math.min(1_400_000, units) }), ComputeBudgetProgram.setComputeUnitPrice({ microLamports: MICRO_LAMPORTS }), ...groups.flatMap((x) => x.ixs)],
      }).compileToV0Message(tables),
    );
    if (tx.serialize().length > MAX_TX_BYTES - WALLET_HEADROOM_BYTES) return held(TOO_LONG);
  } catch {
    // compileToV0Message or serialize throws when the message cannot be encoded at all.
    return held(TOO_LONG);
  }
  try {
    const sim = await conn.simulateTransaction(tx, { sigVerify: false, replaceRecentBlockhash: true, commitment: "confirmed" });
    const refusal = readSimulation(sim.value.err, sim.value.logs);
    if (refusal) {
      if (refusal.kind === "sol") return held("This wallet needs a little more SOL for the network fee and the new accounts.");
      if (refusal.kind === "usdc") return held(`This wallet holds less ${paysWith} than that.`);
      if (refusal.kind === "price") return held("The price moved before it could be checked. Try again.");
      return held(`The chain refused it in a dry run: ${refusal.detail}`);
    }
    return ok({ txs: [tx], simulated: true });
  } catch {
    // A simulation the RPC cannot run never blocks: the wallet still checks.
    return ok({ txs: [tx], simulated: false });
  }
}

export type Built = { readonly transactions: string[]; readonly simulated: boolean };
const b64 = (txs: readonly VersionedTransaction[]) => txs.map((t) => Buffer.from(t.serialize()).toString("base64"));

/** USDC into a curve stock, in the owner's own wallet: the first of two approvals when one transaction cannot carry a step. */
export async function buildSwap(conn: Connection, input: { owner: PublicKey; stock: CurveStock; usdc: bigint }): Promise<Outcome<Built & { minOut: bigint }>> {
  if (input.usdc <= 0n) return held("Choose an amount.");
  const leg = await usdcIntoStock(conn, input.owner, input.stock, input.usdc);
  if (!leg.ok) return leg;
  const built = await assemble(conn, input.owner, [leg.value], 600_000);
  if (!built.ok) return built;
  return ok({ transactions: b64(built.value.txs), simulated: built.value.simulated, minOut: leg.value.minOut });
}

/**
 * Meteora's `transfer_pool_creator`, as its SDK builds it (`transferPoolCreator`) but without
 * reading the pool, which does not exist until the instruction before it runs. The DAMM v1
 * migration metadata goes along as the SDK sends it; the program reads it only once a curve has
 * graduated to DAMM v1, which a Scrip Curve never does.
 */
export async function transferCreatorIx(conn: Connection, input: { pool: PublicKey; config: PublicKey; creator: PublicKey; newCreator: PublicKey }): Promise<TransactionInstruction> {
  return curveClient(conn)
    .creator.program.methods.transferPoolCreator()
    .accountsStrict({ virtualPool: input.pool, config: input.config, creator: input.creator, newCreator: input.newCreator, eventAuthority: deriveDbcEventAuthority(), program: DBC_PROGRAM_ID })
    .remainingAccounts([{ isSigner: false, isWritable: false, pubkey: deriveDammV1MigrationMetadataAddress(input.pool) }])
    .instruction();
}

/** A launch on a Scrip Curve config. `mint` is the new token's address; its keypair stays in the browser. */
export async function buildLaunch(
  conn: Connection,
  input: {
    owner: PublicKey;
    stock: CurveStock;
    kind: CurveKind;
    config: string | null | undefined;
    table?: string | null;
    name: string;
    symbol: string;
    mint: PublicKey;
    site: string;
    firstStockRaw?: bigint;
    content?: string | null;
    /** A wallet that gets the launcher's fees instead: it becomes the pool's creator in the same transaction. */
    feeTo?: string | null;
  },
): Promise<Outcome<Built & { pool: string; firstStockRaw: bigint; feeTo: string | null }>> {
  const problem = launchNameProblem(input.name, input.symbol);
  if (problem) return held(problem);
  const config = input.config ? { address: input.config } : null;
  if (!config) return held(`Scrip Curve is not open in ${nameOf(input.stock)} yet.`);
  const feeTo = input.feeTo?.trim() ? input.feeTo.trim() : null;
  if (feeTo) {
    const why = feeToProblem(feeTo, input.owner.toBase58());
    if (why) return held(why);
  }
  const quoteMint = new PublicKey(curveQuote(input.stock).mint);
  const groups: Group[] = [];
  // Paid from stock the wallet already holds (the swap, when there is one, landed first).
  const first = input.firstStockRaw ?? 0n;
  const name = input.name.trim();
  const symbol = input.symbol.trim().toUpperCase();
  const createPoolParam = {
    name,
    symbol,
    uri: metadataUri(input.site, { name, symbol, stock: input.stock, content: input.content, kind: input.kind }),
    payer: input.owner,
    poolCreator: input.owner,
    config: new PublicKey(config.address),
    baseMint: input.mint,
    // Meteora checks the quote's token badge when the pool is created, not only the config.
    tokenBadge: tokenBadge(DBC_PROGRAM_ID, quoteMint),
  };
  let pool: TransactionInstruction[];
  try {
    const dbc = curveClient(conn);
    const tx =
      first > 0n
        ? await dbc.creator.createPoolWithFirstBuy({
            createPoolParam,
            // In the transaction that creates the pool, nobody can trade ahead of this buy.
            firstBuyParam: { buyer: input.owner, buyAmount: new BN(first.toString()), minimumAmountOut: new BN(0), referralTokenAccount: null },
          })
        : await dbc.creator.createPool(createPoolParam);
    pool = own(tx.instructions);
    if (feeTo) {
      const address = deriveDbcPoolAddress(quoteMint, input.mint, new PublicKey(config.address));
      pool.push(await transferCreatorIx(conn, { pool: address, config: new PublicKey(config.address), creator: input.owner, newCreator: new PublicKey(feeTo) }));
    }
  } catch (err) {
    return held(`The launch could not be built (${err instanceof Error ? err.message : String(err)}).`);
  }
  groups.push({ ixs: pool, alts: await curveTable(conn, input.table) });
  const built = await assemble(conn, input.owner, groups, first > 0n ? 900_000 : 400_000, nameOf(input.stock));
  if (!built.ok) return built;
  return ok({
    transactions: b64(built.value.txs),
    simulated: built.value.simulated,
    pool: deriveDbcPoolAddress(quoteMint, input.mint, new PublicKey(config.address)).toBase58(),
    firstStockRaw: first,
    feeTo,
  });
}

/** A buy of a launch, paid in USDC (or in its stock, `stockRaw`). */
export async function buildBuy(conn: Connection, input: { owner: PublicKey; launch: ChainLaunch; table?: string | null; usdc?: bigint; stockRaw?: bigint }): Promise<Outcome<Built & { tokensMin: bigint }>> {
  const { launch } = input;
  if (launch.migrated) {
    // Graduated: the pool is Meteora DAMM v2, which Jupiter routes, from USDC straight to the token.
    if (!input.usdc) return held("Buy a graduated launch with USDC.");
    const q = await jup.quote({ inputMint: USDC_MINT, outputMint: launch.baseMint, amount: input.usdc, slippageBps: CURVE_SLIPPAGE_BPS, maxAccounts: 40 });
    if (!q.ok) return held(q.why);
    const account = getAssociatedTokenAddressSync(new PublicKey(launch.baseMint), input.owner, false);
    const sw = await jup.swapInstructions({ quote: q.value, userPublicKey: input.owner, destinationTokenAccount: account });
    if (!sw.ok) return held(sw.why);
    const alts = await jup.lookupTables(conn, sw.value.lookupTableAddresses);
    if (!alts.ok) return held(alts.why);
    const ixs = [createAssociatedTokenAccountIdempotentInstruction(input.owner, account, input.owner, new PublicKey(launch.baseMint)), ...sw.value.setup, sw.value.swap, ...(sw.value.cleanup ? [sw.value.cleanup] : [])];
    const built = await assemble(conn, input.owner, [{ ixs, alts: alts.value }], 600_000);
    if (!built.ok) return built;
    return ok({ transactions: b64(built.value.txs), simulated: built.value.simulated, tokensMin: BigInt(q.value.otherAmountThreshold) });
  }
  const groups: Group[] = [];
  let amountIn = input.stockRaw ?? 0n;
  if (!amountIn && input.usdc && input.usdc > 0n) {
    const leg = await usdcIntoStock(conn, input.owner, launch.stock, input.usdc);
    if (!leg.ok) return leg;
    groups.push(leg.value);
    amountIn = leg.value.minOut;
  }
  if (amountIn <= 0n) return held("Choose an amount to buy.");
  const dbc = curveClient(conn);
  let tokensMin = 0n;
  let ixs: TransactionInstruction[];
  try {
    const [virtualPool, config, currentPoint] = await Promise.all([dbc.state.getPool(launch.pool), dbc.state.getPoolConfig(launch.config), getCurrentPoint(conn, ActivationType.Timestamp)]);
    if (!virtualPool || !config) return held("This launch could not be read.");
    const q = dbc.pool.swapQuote2({ virtualPool, config, swapBaseForQuote: false, hasReferral: false, eligibleForFirstSwapWithMinFee: false, currentPoint, slippageBps: CURVE_SLIPPAGE_BPS, swapMode: SwapMode.PartialFill, amountIn: new BN(amountIn.toString()) });
    tokensMin = BigInt((q.minimumAmountOut ?? new BN(0)).toString());
    const tx = await dbc.pool.swap2({ owner: input.owner, pool: new PublicKey(launch.pool), swapBaseForQuote: false, referralTokenAccount: null, swapMode: SwapMode.PartialFill, amountIn: new BN(amountIn.toString()), minimumAmountOut: new BN(tokensMin.toString()) });
    ixs = own(tx.instructions);
  } catch (err) {
    return held(`The buy could not be built (${err instanceof Error ? err.message : String(err)}).`);
  }
  groups.push({ ixs, alts: await curveTable(conn, input.table) });
  const built = await assemble(conn, input.owner, groups, groups.length > 1 ? 700_000 : 300_000, groups.length > 1 ? "USDC" : nameOf(launch.stock));
  if (!built.ok) return built;
  return ok({ transactions: b64(built.value.txs), simulated: built.value.simulated, tokensMin });
}

/** A sale of a launch back into its curve: the seller receives the stock. */
export async function buildSell(conn: Connection, input: { owner: PublicKey; launch: ChainLaunch; table?: string | null; tokensRaw: bigint }): Promise<Outcome<Built & { stockMin: bigint }>> {
  const { launch } = input;
  if (input.tokensRaw <= 0n) return held("Choose an amount to sell.");
  if (launch.migrated) {
    const q = await jup.quote({ inputMint: launch.baseMint, outputMint: curveQuote(launch.stock).mint, amount: input.tokensRaw, slippageBps: CURVE_SLIPPAGE_BPS, maxAccounts: 40 });
    if (!q.ok) return held(q.why);
    const mint = new PublicKey(curveQuote(launch.stock).mint);
    const account = getAssociatedTokenAddressSync(mint, input.owner, false, TOKEN_2022_PROGRAM_ID);
    const sw = await jup.swapInstructions({ quote: q.value, userPublicKey: input.owner, destinationTokenAccount: account });
    if (!sw.ok) return held(sw.why);
    const alts = await jup.lookupTables(conn, sw.value.lookupTableAddresses);
    if (!alts.ok) return held(alts.why);
    const ixs = [createAssociatedTokenAccountIdempotentInstruction(input.owner, account, input.owner, mint, TOKEN_2022_PROGRAM_ID), ...sw.value.setup, sw.value.swap, ...(sw.value.cleanup ? [sw.value.cleanup] : [])];
    const built = await assemble(conn, input.owner, [{ ixs, alts: alts.value }], 600_000);
    if (!built.ok) return built;
    return ok({ transactions: b64(built.value.txs), simulated: built.value.simulated, stockMin: BigInt(q.value.otherAmountThreshold) });
  }
  const dbc = curveClient(conn);
  try {
    const [virtualPool, config, currentPoint] = await Promise.all([dbc.state.getPool(launch.pool), dbc.state.getPoolConfig(launch.config), getCurrentPoint(conn, ActivationType.Timestamp)]);
    if (!virtualPool || !config) return held("This launch could not be read.");
    const q = dbc.pool.swapQuote2({ virtualPool, config, swapBaseForQuote: true, hasReferral: false, eligibleForFirstSwapWithMinFee: false, currentPoint, slippageBps: CURVE_SLIPPAGE_BPS, swapMode: SwapMode.ExactIn, amountIn: new BN(input.tokensRaw.toString()) });
    const stockMin = BigInt((q.minimumAmountOut ?? new BN(0)).toString());
    const tx = await dbc.pool.swap2({ owner: input.owner, pool: new PublicKey(launch.pool), swapBaseForQuote: true, referralTokenAccount: null, swapMode: SwapMode.ExactIn, amountIn: new BN(input.tokensRaw.toString()), minimumAmountOut: new BN(stockMin.toString()) });
    const built = await assemble(conn, input.owner, [{ ixs: own(tx.instructions), alts: await curveTable(conn, input.table) }], 300_000, input.launch.symbol ?? "of this launch");
    if (!built.ok) return built;
    return ok({ transactions: b64(built.value.txs), simulated: built.value.simulated, stockMin });
  } catch (err) {
    return held(`The sale could not be built (${err instanceof Error ? err.message : String(err)}).`);
  }
}

/**
 * Graduate a full curve: DBC's `migration_dammv2`, exactly as Meteora's SDK builds it
 * (`migrateToDammV2`), but with position NFT mints the browser made, so their keys never pass
 * through here. Anyone may call it once the curve is full; the payer pays the new pool's accounts,
 * 0.0238 SOL when DEMO1's was simulated on mainnet on 10 October.
 */
export async function buildGraduate(conn: Connection, input: { owner: PublicKey; launch: ChainLaunch; table?: string | null; firstNft: PublicKey; secondNft: PublicKey }): Promise<Outcome<Built & { dammPool: string }>> {
  const { launch } = input;
  if (launch.migrated) return held("This launch has already graduated.");
  if (launch.quoteReserveRaw < launch.thresholdRaw) return held("The curve is not full yet; it can graduate once it is.");
  if (input.firstNft.equals(input.secondNft)) return held("The two position keys must differ.");
  const dbc = curveClient(conn);
  let ix: TransactionInstruction;
  let dammPool: PublicKey;
  try {
    const pool = new PublicKey(launch.pool);
    const virtualPool = await dbc.state.getPool(pool);
    if (!virtualPool) return held("This launch could not be read.");
    const s = virtualPool.poolState;
    const config = await dbc.state.getPoolConfig(s.config);
    if (!config) return held("This launch's config could not be read.");
    dammPool = deriveDammV2PoolAddress(DAMM_V2_CUSTOMIZABLE_CONFIG, s.baseMint, config.quoteMint);
    ix = await dbc.migration.program.methods
      .migrationDammV2()
      .accountsStrict({
        virtualPool: pool,
        migrationMetadata: deriveDammV2MigrationMetadataAddress(pool),
        config: s.config,
        poolAuthority: deriveDbcPoolAuthority(),
        pool: dammPool,
        firstPositionNftMint: input.firstNft,
        firstPosition: derivePositionAddress(input.firstNft),
        firstPositionNftAccount: derivePositionNftAccount(input.firstNft),
        secondPositionNftMint: input.secondNft,
        secondPosition: derivePositionAddress(input.secondNft),
        secondPositionNftAccount: derivePositionNftAccount(input.secondNft),
        dammPoolAuthority: deriveDammV2PoolAuthority(),
        ammProgram: DAMM_V2_PROGRAM_ID,
        baseMint: s.baseMint,
        quoteMint: config.quoteMint,
        tokenAVault: deriveDammV2TokenVaultAddress(dammPool, s.baseMint),
        tokenBVault: deriveDammV2TokenVaultAddress(dammPool, config.quoteMint),
        baseVault: s.baseVault,
        quoteVault: s.quoteVault,
        payer: input.owner,
        tokenBaseProgram: config.tokenType === 0 ? TOKEN_PROGRAM_ID : TOKEN_2022_PROGRAM_ID,
        tokenQuoteProgram: config.quoteTokenFlag === 0 ? TOKEN_PROGRAM_ID : TOKEN_2022_PROGRAM_ID,
        token2022Program: TOKEN_2022_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
        dammEventAuthority: deriveDammV2EventAuthority(),
      })
      .remainingAccounts([{ isSigner: false, isWritable: false, pubkey: DAMM_V2_CUSTOMIZABLE_CONFIG }])
      .instruction();
  } catch (err) {
    return held(`The graduation could not be built (${err instanceof Error ? err.message : String(err)}).`);
  }
  const built = await assemble(conn, input.owner, [{ ixs: [ix], alts: await curveTable(conn, input.table) }], 600_000);
  if (!built.ok) return built;
  return ok({ transactions: b64(built.value.txs), simulated: built.value.simulated, dammPool: dammPool.toBase58() });
}

/**
 * What a launcher has waiting, read now: their share of the fee on the curve, and after
 * graduation their locked position's fees in the DAMM v2 pool. Base units of the stock.
 */
export async function creatorFeesWaiting(conn: Connection, launch: ChainLaunch): Promise<{ onCurve: bigint; onPosition: bigint; position: { position: string; nftAccount: string } | null }> {
  let onPosition = 0n;
  let position: { position: string; nftAccount: string } | null = null;
  if (launch.migrated && launch.dammPool) {
    position = await partnerPositionOf(conn, launch.dammPool, launch.creator);
    if (position) {
      try {
        const amm = new CpAmm(conn);
        const [pool, pos] = await Promise.all([amm.fetchPoolState(new PublicKey(launch.dammPool)), amm.fetchPositionState(new PublicKey(position.position))]);
        onPosition = BigInt(getUnClaimLpFee(pool, pos).feeTokenB.toString());
      } catch {
        onPosition = 0n;
      }
    }
  }
  return { onCurve: launch.creatorFeeRaw, onPosition, position };
}

/**
 * The launcher's share of the fees, claimed to their own wallet: DBC's `claim_creator_trading_fee`
 * for what waits on the curve and, once graduated, DAMM v2's `claim_position_fee` on their locked
 * position, in one transaction the launcher signs. Only the wallet that launched it can; nothing
 * here can send a fee anywhere but to that wallet.
 */
export async function buildClaimCreator(conn: Connection, input: { owner: PublicKey; launch: ChainLaunch; table?: string | null; planEscrow?: string | null }): Promise<Outcome<Built & { amountRaw: bigint; toSavers: boolean }>> {
  const { launch } = input;
  if (launch.creator !== input.owner.toBase58()) return held("Only the wallet that launched it can claim its share of the fees.");
  const waiting = await creatorFeesWaiting(conn, launch);
  const amountRaw = waiting.onCurve + waiting.onPosition;
  if (amountRaw <= 0n) return held("Nothing is waiting for you yet. Your share arrives as the launch trades.");
  // A demonstration promised every fee to savers: after graduation the pool's fees split between
  // the two locked positions, so the launcher's claim goes to the Plan too, never to their wallet.
  const toSavers = launch.kind === "demonstration" && Boolean(input.planEscrow);
  const receiver = toSavers ? new PublicKey(input.planEscrow!) : input.owner;
  const ixs: TransactionInstruction[] = [];
  try {
    if (waiting.onCurve > 0n) {
      const tx = await curveClient(conn).creator.claimCreatorTradingFee({ creator: input.owner, payer: input.owner, pool: new PublicKey(launch.pool), maxBaseAmount: new BN(0), maxQuoteAmount: new BN(waiting.onCurve.toString()), receiver });
      ixs.push(...own(tx.instructions));
    }
    if (waiting.onPosition > 0n && launch.dammPool && waiting.position) {
      const amm = new CpAmm(conn);
      const pool = await amm.fetchPoolState(new PublicKey(launch.dammPool));
      const programOf = (flag: number) => (flag === 1 ? TOKEN_2022_PROGRAM_ID : TOKEN_PROGRAM_ID);
      const tx = await amm.claimPositionFee2({
        receiver,
        owner: input.owner,
        feePayer: input.owner,
        pool: new PublicKey(launch.dammPool),
        position: new PublicKey(waiting.position.position),
        positionNftAccount: new PublicKey(waiting.position.nftAccount),
        tokenAVault: pool.tokenAVault,
        tokenBVault: pool.tokenBVault,
        tokenAMint: pool.tokenAMint,
        tokenBMint: pool.tokenBMint,
        tokenAProgram: programOf(pool.tokenAFlag),
        tokenBProgram: programOf(pool.tokenBFlag),
      });
      ixs.push(...own(tx.instructions));
    }
  } catch (err) {
    return held(`The claim could not be built (${err instanceof Error ? err.message : String(err)}).`);
  }
  const built = await assemble(conn, input.owner, [{ ixs, alts: await curveTable(conn, input.table) }], 300_000, nameOf(launch.stock));
  if (!built.ok) return built;
  return ok({ transactions: b64(built.value.txs), simulated: built.value.simulated, amountRaw, toSavers });
}
