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
  getVariableFeeNumerator,
} from "@meteora-ag/dynamic-bonding-curve-sdk";
import {
  ASSOCIATED_TOKEN_PROGRAM_ID,
  NATIVE_MINT,
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  createAssociatedTokenAccountIdempotentInstruction,
  createCloseAccountInstruction,
  createSyncNativeInstruction,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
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
import { CURVE_STOCKS, type CurveKind, type CurveStock, DAMM_V2_CUSTOMIZABLE_CONFIG, DAMM_V2_PROGRAM_ID, DBC_PROGRAM_ID, curveQuote, feeBpsAt, tokenBadge } from "./preset";
import { type BuyQuote, buyFigures } from "./quote";

export { launchNameProblem };

/**
 * LAUNCH, BUY AND SELL ON SCRIP CURVE, AS TRANSACTIONS A WALLET SIGNS — built on the server with
 * Meteora's own SDK and Jupiter, simulated before the wallet is asked, and never signed here.
 *
 *   launch   a token on a Scrip Curve config in the chosen stock, optionally with a first buy
 *            paid in SOL or USDC (Jupiter turns it into the stock first; the curve is bought with the
 *            route's guaranteed minimum, so any surplus stays in the launcher's own wallet as
 *            stock). The new token's mint is a keypair the BROWSER makes and signs with after the
 *            wallet has signed, so the wallet sees the transaction first and can add its checks.
 *            When the launcher sends the fees to someone else, the same transaction ends with
 *            Meteora's `transfer_pool_creator` to that wallet: from then on it owns the launch's
 *            fees and its locked position at graduation, and claims them itself.
 *   buy      SOL or USDC into the stock (Jupiter), then the stock into the curve (DBC, partial
 *            fill, so a buy past graduation fills the curve and returns the rest); once
 *            graduated, Jupiter routes SOL or USDC to the token directly.
 *   sell     the token back into the curve for the stock, which stays in the seller's wallet, or
 *            on into SOL (Jupiter) in the same transaction.
 *   graduate a full curve into a Meteora DAMM v2 pool, every position locked. Meteora's own
 *            service graduates a stock-priced curve worth $750 or more by itself; anything
 *            smaller (a demonstration) waits for someone to call the migration, and this is that
 *            call, from the launch's page. Its two position NFT mints are keypairs the browser
 *            makes and signs with after the wallet, like a launch's mint.
 *
 * SOL is never handed to Jupiter to wrap: the transaction wraps exactly what is paid into the
 * owner's own wrapped-SOL account first and closes that account last, so the wallet starts and
 * ends with plain SOL and the account's rent comes back in the same transaction.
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
export const SOL_MINT = NATIVE_MINT.toBase58();
const MAX_TX_BYTES = 1_232;
/** Room for what a wallet adds to an unsigned transaction (Phantom's Lighthouse checks). */
const WALLET_HEADROOM_BYTES = 200;
const MICRO_LAMPORTS = 50_000;
const SLIPPAGE_BPS = 100;
const CURVE_SLIPPAGE_BPS = 300;
/**
 * The curve's side of a sale into SOL. The route after it spends exactly the curve's guaranteed
 * minimum, so whatever the curve pays above that minimum stays in the seller's wallet as stock:
 * tighter than a sale into the stock, so that sliver stays near half a percent.
 */
const CURVE_TO_SOL_SLIPPAGE_BPS = 50;
/** How many accounts a route may take on its own, as the first of two approvals. */
const ROUTE_ACCOUNTS = 28;
/**
 * How many a SOL route may take beside a curve trade, so the two fit in one approval. Measured on
 * 6 December 2026: buying WILL with SOL took 1,057 bytes with a 28-account route (two hops), over
 * the 1,032 left after the wallet's room, and 1,010 with a 20-account one (Orca's SOL pool
 * direct); a sale into SOL, 937. Quoted the same hour across the four stocks, the smaller route
 * filled at most 0.06% less. A route that still does not fit makes two approvals instead.
 */
const ROUTE_ACCOUNTS_BESIDE_CURVE = 20;
/** The route a buy takes into the stock: SOL beside the curve in one approval, USDC on its own. One rule for the buy and its quote. */
const buyRouteAccounts = (pay: Pay) => ("lamports" in pay ? ROUTE_ACCOUNTS_BESIDE_CURVE : ROUTE_ACCOUNTS);

/** What a buyer pays with: USDC in its base units, or SOL in lamports. */
export type Pay = { readonly usdc: bigint } | { readonly lamports: bigint };

/** The payment a request names, SOL first; null when it names no amount. */
export function payOf(input: { usdc?: bigint; lamports?: bigint }): Pay | null {
  if (input.lamports !== undefined && input.lamports > 0n) return { lamports: input.lamports };
  if (input.usdc !== undefined && input.usdc > 0n) return { usdc: input.usdc };
  return null;
}
const payMint = (p: Pay) => ("lamports" in p ? SOL_MINT : USDC_MINT);
const payAmount = (p: Pay) => ("lamports" in p ? p.lamports : p.usdc);
const payName = (p: Pay) => ("lamports" in p ? "SOL" : "USDC");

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
type Leg = Group & { minOut: bigint; expectedOut: bigint };

/** Exactly `lamports` of the owner's SOL into their own wrapped-SOL account, made if it is missing. */
function wrapSol(owner: PublicKey, lamports: bigint): TransactionInstruction[] {
  const account = getAssociatedTokenAddressSync(NATIVE_MINT, owner);
  return [createAssociatedTokenAccountIdempotentInstruction(owner, account, owner, NATIVE_MINT), SystemProgram.transfer({ fromPubkey: owner, toPubkey: account, lamports }), createSyncNativeInstruction(account)];
}

/** Close the owner's wrapped-SOL account: everything in it, and its rent, back to the wallet as SOL. */
function unwrapSol(owner: PublicKey): TransactionInstruction {
  return createCloseAccountInstruction(getAssociatedTokenAddressSync(NATIVE_MINT, owner), owner, owner);
}

/**
 * A Jupiter route as instructions, landing in the owner's own account of `to`: the instructions,
 * the guaranteed minimum and the expected amount. When SOL is paid, it is wrapped first; when SOL
 * is paid or received, the wrapped-SOL account is closed last, so the wallet only ever holds SOL.
 */
async function routeLeg(conn: Connection, owner: PublicKey, input: { from: string; to: string; amount: bigint; slippageBps: number; maxAccounts: number }): Promise<Outcome<Leg>> {
  const q = await jup.quote({ inputMint: input.from, outputMint: input.to, amount: input.amount, slippageBps: input.slippageBps, maxAccounts: input.maxAccounts });
  if (!q.ok) return held(q.why);
  const mint = new PublicKey(input.to);
  // The four stocks are Token-2022 mints; a launch's own token and wrapped SOL are not.
  const program = isCurveQuoteMint(input.to) ? TOKEN_2022_PROGRAM_ID : TOKEN_PROGRAM_ID;
  const account = getAssociatedTokenAddressSync(mint, owner, false, program);
  const sw = await jup.swapInstructions({ quote: q.value, userPublicKey: owner, destinationTokenAccount: account });
  if (!sw.ok) return held(sw.why);
  const alts = await jup.lookupTables(conn, sw.value.lookupTableAddresses);
  if (!alts.ok) return held(alts.why);
  const paysSol = input.from === SOL_MINT;
  const getsSol = input.to === SOL_MINT;
  // Jupiter's setup opens the same accounts this leg opens itself; once is enough.
  const opened = new Set([account.toBase58(), ...(paysSol ? [getAssociatedTokenAddressSync(NATIVE_MINT, owner).toBase58()] : [])]);
  const setup = sw.value.setup.filter((ix) => !(ix.programId.equals(ASSOCIATED_TOKEN_PROGRAM_ID) && opened.has(ix.keys[1]?.pubkey.toBase58() ?? "")));
  return ok({
    ixs: [
      ...(paysSol ? wrapSol(owner, input.amount) : []),
      createAssociatedTokenAccountIdempotentInstruction(owner, account, owner, mint, program),
      ...setup,
      sw.value.swap,
      ...(sw.value.cleanup ? [sw.value.cleanup] : []),
      ...(paysSol || getsSol ? [unwrapSol(owner)] : []),
    ],
    alts: alts.value,
    minOut: BigInt(q.value.otherAmountThreshold),
    expectedOut: BigInt(q.value.outAmount),
  });
}

const isCurveQuoteMint = (mint: string) => CURVE_STOCKS.some((s) => curveQuote(s).mint === mint);

/** What a buyer pays with, into a curve stock in their own account. */
function payIntoStock(conn: Connection, owner: PublicKey, stock: CurveStock, pay: Pay, maxAccounts = ROUTE_ACCOUNTS): Promise<Outcome<Leg>> {
  return routeLeg(conn, owner, { from: payMint(pay), to: curveQuote(stock).mint, amount: payAmount(pay), slippageBps: SLIPPAGE_BPS, maxAccounts });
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
      if (refusal.kind === "sol") return held(paysWith === "SOL" ? "This wallet holds less SOL than that, counting the network fee and any new accounts." : "This wallet needs a little more SOL for the network fee and the new accounts.");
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

/** SOL or USDC into a curve stock, in the owner's own wallet: the first of two approvals when one transaction cannot carry a buy. */
export async function buildSwap(conn: Connection, input: { owner: PublicKey; stock: CurveStock; usdc?: bigint; lamports?: bigint }): Promise<Outcome<Built & { minOut: bigint }>> {
  const pay = payOf(input);
  if (!pay) return held("Choose an amount.");
  const leg = await payIntoStock(conn, input.owner, input.stock, pay);
  if (!leg.ok) return leg;
  const built = await assemble(conn, input.owner, [leg.value], 600_000, payName(pay));
  if (!built.ok) return built;
  return ok({ transactions: b64(built.value.txs), simulated: built.value.simulated, minOut: leg.value.minOut });
}

/** A curve stock into SOL, from the owner's own wallet: the second of two approvals when one transaction cannot carry a sale into SOL. */
export async function buildStockToSol(conn: Connection, input: { owner: PublicKey; stock: CurveStock; stockRaw: bigint }): Promise<Outcome<Built & { lamportsMin: bigint }>> {
  if (input.stockRaw <= 0n) return held(`There is no ${nameOf(input.stock)} to turn into SOL.`);
  const leg = await routeLeg(conn, input.owner, { from: curveQuote(input.stock).mint, to: SOL_MINT, amount: input.stockRaw, slippageBps: SLIPPAGE_BPS, maxAccounts: ROUTE_ACCOUNTS });
  if (!leg.ok) return leg;
  const built = await assemble(conn, input.owner, [leg.value], 600_000, nameOf(input.stock));
  if (!built.ok) return built;
  return ok({ transactions: b64(built.value.txs), simulated: built.value.simulated, lamportsMin: leg.value.minOut });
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

/** A buy of a launch, paid in SOL or USDC (or in its stock, `stockRaw`). */
export async function buildBuy(conn: Connection, input: { owner: PublicKey; launch: ChainLaunch; table?: string | null; usdc?: bigint; lamports?: bigint; stockRaw?: bigint }): Promise<Outcome<Built & { tokensMin: bigint }>> {
  const { launch } = input;
  if (launch.migrated) {
    // Graduated: the pool is Meteora DAMM v2, which Jupiter routes, from SOL or USDC straight to the token.
    const pay = payOf(input);
    if (!pay) return held("Buy a graduated launch with SOL or USDC.");
    const leg = await routeLeg(conn, input.owner, { from: payMint(pay), to: launch.baseMint, amount: payAmount(pay), slippageBps: CURVE_SLIPPAGE_BPS, maxAccounts: 40 });
    if (!leg.ok) return leg;
    const built = await assemble(conn, input.owner, [leg.value], 600_000, payName(pay));
    if (!built.ok) return built;
    return ok({ transactions: b64(built.value.txs), simulated: built.value.simulated, tokensMin: leg.value.minOut });
  }
  const groups: Group[] = [];
  let amountIn = input.stockRaw ?? 0n;
  const pay = amountIn > 0n ? null : payOf(input);
  if (pay) {
    const leg = await payIntoStock(conn, input.owner, launch.stock, pay, buyRouteAccounts(pay));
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
  const built = await assemble(conn, input.owner, groups, groups.length > 1 ? 700_000 : 300_000, pay ? payName(pay) : nameOf(launch.stock));
  if (!built.ok) return built;
  return ok({ transactions: b64(built.value.txs), simulated: built.value.simulated, tokensMin });
}

/** A curve's config never changes once made, so one read of each is enough for the process. */
const configCache = new Map<string, ReturnType<ReturnType<typeof curveClient>["state"]["getPoolConfig"]>>();

/**
 * WHAT A BUY WOULD DELIVER, read without a wallet: the same route (`SLIPPAGE_BPS`, `buyRouteAccounts`)
 * and the same curve quote (`CURVE_SLIPPAGE_BPS`, partial fill, the route's guaranteed minimum in)
 * that `buildBuy` signs, so the page can show the tokens, the minimum, the price move and the fee
 * before anyone opens a wallet. The clock is this server's, which keeps a block's time to within
 * seconds; the fee schedule only steps in a launch's first minute.
 */
export async function quoteBuy(
  conn: Connection,
  input: { launch: Pick<ChainLaunch, "pool" | "config" | "stock" | "kind" | "migrated" | "activationUnix" | "baseMint">; usdc?: bigint; lamports?: bigint },
): Promise<Outcome<BuyQuote>> {
  const { launch } = input;
  const pay = payOf(input);
  if (!pay) return held("Choose an amount.");
  if (launch.migrated) {
    // Graduated: Jupiter routes straight to the token through its Meteora DAMM v2 pool, as the buy does.
    const q = await jup.quote({ inputMint: payMint(pay), outputMint: launch.baseMint, amount: payAmount(pay), slippageBps: CURVE_SLIPPAGE_BPS, maxAccounts: 40 });
    if (!q.ok) return held(q.why);
    return ok({
      tokensRaw: BigInt(q.value.outAmount),
      tokensMinRaw: BigInt(q.value.otherAmountThreshold),
      stockIntoCurveRaw: 0n,
      stockMarginRaw: 0n,
      feePct: null,
      feeMaxPct: null,
      priceMovePct: Number(q.value.priceImpactPct) * 100,
      partial: false,
    });
  }
  const route = await jup.quote({ inputMint: payMint(pay), outputMint: curveQuote(launch.stock).mint, amount: payAmount(pay), slippageBps: SLIPPAGE_BPS, maxAccounts: buyRouteAccounts(pay) });
  if (!route.ok) return held(route.why);
  const routeMin = BigInt(route.value.otherAmountThreshold);
  const routeOut = BigInt(route.value.outAmount);
  if (routeMin <= 0n) return held("That amount buys no stock.");
  const dbc = curveClient(conn);
  let config = configCache.get(launch.config);
  if (!config) {
    config = dbc.state.getPoolConfig(launch.config);
    configCache.set(launch.config, config);
  }
  try {
    const [virtualPool, poolConfig] = await Promise.all([dbc.state.getPool(launch.pool), config]);
    if (!poolConfig) configCache.delete(launch.config);
    if (!virtualPool || !poolConfig) return held("This launch couldn't be read just now.");
    if (BigInt(virtualPool.poolState.quoteReserve.toString()) >= BigInt(poolConfig.migrationQuoteThreshold.toString())) return held("The curve is full: it graduates next.");
    const now = Math.floor(Date.now() / 1000);
    const q = dbc.pool.swapQuote2({
      virtualPool,
      config: poolConfig,
      swapBaseForQuote: false,
      hasReferral: false,
      eligibleForFirstSwapWithMinFee: false,
      currentPoint: new BN(now),
      slippageBps: CURVE_SLIPPAGE_BPS,
      swapMode: SwapMode.PartialFill,
      amountIn: new BN(routeMin.toString()),
    });
    const big = (x: BN | undefined | null) => BigInt((x ?? new BN(0)).toString());
    const dyn = poolConfig.poolFees.dynamicFee;
    const maxVariable = big(getVariableFeeNumerator(dyn, { volatilityAccumulator: new BN(dyn.maxVolatilityAccumulator) } as Parameters<typeof getVariableFeeNumerator>[1]));
    return ok(
      buyFigures({
        routeOut,
        routeMin,
        q: {
          outputAmount: big(q.outputAmount),
          minimumAmountOut: big(q.minimumAmountOut),
          tradingFee: big(q.tradingFee),
          protocolFee: big(q.protocolFee),
          referralFee: big(q.referralFee),
          amountLeft: big(q.amountLeft),
          sqrtPriceBefore: big(virtualPool.poolState.sqrtPrice),
          sqrtPriceAfter: big(q.nextSqrtPrice),
        },
        baseFeeBps: feeBpsAt(now - launch.activationUnix, launch.kind),
        maxVariableFeeNumerator: maxVariable,
      }),
    );
  } catch (err) {
    return held(`The curve couldn't be quoted just now (${err instanceof Error ? err.message : String(err)}).`);
  }
}

/**
 * A sale of a launch: back into its curve (or, graduated, through its pool) for the stock, which
 * stays in the seller's wallet, or on into SOL in the same transaction (`to: "sol"`). A sale into
 * SOL that one transaction cannot carry answers `TOO_LONG`: the caller sells for the stock first,
 * then turns what arrived into SOL (`buildStockToSol`).
 */
export async function buildSell(conn: Connection, input: { owner: PublicKey; launch: ChainLaunch; table?: string | null; tokensRaw: bigint; to?: "sol" | "stock" }): Promise<Outcome<Built & { stockMin: bigint; lamportsMin: bigint }>> {
  const { launch } = input;
  if (input.tokensRaw <= 0n) return held("Choose an amount to sell.");
  const toSol = input.to === "sol";
  const sells = launch.symbol ?? "of this launch";
  const stockMint = curveQuote(launch.stock).mint;
  if (launch.migrated) {
    const leg = await routeLeg(conn, input.owner, { from: launch.baseMint, to: toSol ? SOL_MINT : stockMint, amount: input.tokensRaw, slippageBps: CURVE_SLIPPAGE_BPS, maxAccounts: 40 });
    if (!leg.ok) return leg;
    const built = await assemble(conn, input.owner, [leg.value], 600_000, sells);
    if (!built.ok) return built;
    return ok({ transactions: b64(built.value.txs), simulated: built.value.simulated, stockMin: toSol ? 0n : leg.value.minOut, lamportsMin: toSol ? leg.value.minOut : 0n });
  }
  const dbc = curveClient(conn);
  let groups: Group[];
  let stockMin: bigint;
  try {
    const [virtualPool, config, currentPoint] = await Promise.all([dbc.state.getPool(launch.pool), dbc.state.getPoolConfig(launch.config), getCurrentPoint(conn, ActivationType.Timestamp)]);
    if (!virtualPool || !config) return held("This launch could not be read.");
    const q = dbc.pool.swapQuote2({ virtualPool, config, swapBaseForQuote: true, hasReferral: false, eligibleForFirstSwapWithMinFee: false, currentPoint, slippageBps: toSol ? CURVE_TO_SOL_SLIPPAGE_BPS : CURVE_SLIPPAGE_BPS, swapMode: SwapMode.ExactIn, amountIn: new BN(input.tokensRaw.toString()) });
    stockMin = BigInt((q.minimumAmountOut ?? new BN(0)).toString());
    const tx = await dbc.pool.swap2({ owner: input.owner, pool: new PublicKey(launch.pool), swapBaseForQuote: true, referralTokenAccount: null, swapMode: SwapMode.ExactIn, amountIn: new BN(input.tokensRaw.toString()), minimumAmountOut: new BN(stockMin.toString()) });
    groups = [{ ixs: own(tx.instructions), alts: await curveTable(conn, input.table) }];
  } catch (err) {
    return held(`The sale could not be built (${err instanceof Error ? err.message : String(err)}).`);
  }
  let lamportsMin = 0n;
  if (toSol) {
    if (stockMin <= 0n) return held(`That sale is too small to turn into SOL. Sell it for ${nameOf(launch.stock)} instead.`);
    // The route spends the curve's guaranteed minimum, which the curve must deliver or the whole sale reverts.
    const leg = await routeLeg(conn, input.owner, { from: stockMint, to: SOL_MINT, amount: stockMin, slippageBps: SLIPPAGE_BPS, maxAccounts: ROUTE_ACCOUNTS_BESIDE_CURVE });
    if (!leg.ok) return leg;
    groups.push(leg.value);
    lamportsMin = leg.value.minOut;
  }
  const built = await assemble(conn, input.owner, groups, toSol ? 700_000 : 300_000, sells);
  if (!built.ok) return built;
  return ok({ transactions: b64(built.value.txs), simulated: built.value.simulated, stockMin, lamportsMin });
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
