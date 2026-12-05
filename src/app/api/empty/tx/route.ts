import {
  createAssociatedTokenAccountIdempotentInstruction,
  createCloseAccountInstruction,
  createTransferCheckedInstruction,
  getAccountLenForMint,
  getAssociatedTokenAddressSync,
  getMint,
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
} from "@solana/spl-token";
import { ComputeBudgetProgram, PublicKey, SystemProgram, type TransactionInstruction, TransactionMessage, VersionedTransaction } from "@solana/web3.js";
import { NextResponse } from "next/server";
import { USDC_MINT } from "@/lib/assets/registry";
import { catalogue } from "@/lib/save/catalogue";
import { currentOwner } from "@/lib/session/server";
import { connection } from "@/lib/solana/connection";
import { TEAM } from "@/lib/team";

export const dynamic = "force-dynamic";

/**
 * EMPTY ONE OF SCRIP'S OWN TEST WALLETS INTO THE FOUNDER'S, in one approval (15 November 2026, when
 * mainnet was paused and every lamport went home). Phantom cannot close an empty token account, so
 * the rent in those accounts had no way back without this.
 *
 * Only for a signed-in wallet declared in TEAM (`lib/team.ts`) that is not the founder's own: a
 * stranger's wallet is refused, so nobody can be walked into sending their savings here. The
 * transaction closes every empty token account (its rent to the founder), moves any USDC or stock
 * from the catalogue to the founder's matching account and closes it, leaves anything else alone
 * (an LP position NFT, an unknown token), and sends every remaining lamport. It carries its own
 * compute price so the wallet does not add one, which keeps the fee exact: one signature plus a
 * lamport. Simulated before it is returned.
 */
const FOUNDER = new PublicKey("EsWeMEvuLDV2Q4CXigZbETzqXfEQwZntQjwD4Cy8AgY5");
const CU_LIMIT = 200_000;
const FEE = 5_000 + Math.ceil(CU_LIMIT / 1_000_000); // base fee + 1 micro-lamport per unit, rounded up

const fail = (error: string, status = 422) => NextResponse.json({ error }, { status });

export async function POST() {
  const me = await currentOwner();
  if (!me) return fail("Sign in first.", 401);
  if (!TEAM.has(me) || me === FOUNDER.toBase58()) return fail("Only Scrip's own test wallets can be emptied here.", 403);
  const owner = new PublicKey(me);
  const conn = connection();
  const known = new Set<string>([USDC_MINT, ...catalogue().map((s) => s.mint)]);

  try {
    const [balance, legacy, ext] = await Promise.all([
      conn.getBalance(owner, "confirmed"),
      conn.getParsedTokenAccountsByOwner(owner, { programId: TOKEN_PROGRAM_ID }, "confirmed"),
      conn.getParsedTokenAccountsByOwner(owner, { programId: TOKEN_2022_PROGRAM_ID }, "confirmed"),
    ]);
    const ixs: TransactionInstruction[] = [ComputeBudgetProgram.setComputeUnitLimit({ units: CU_LIMIT }), ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 1 })];
    let createRent = 0;
    let closed = 0;
    let moved = 0;
    let rentBack = 0;
    for (const [program, list] of [[TOKEN_PROGRAM_ID, legacy.value], [TOKEN_2022_PROGRAM_ID, ext.value]] as const) {
      for (const { pubkey, account } of list) {
        const info = (account.data as { parsed: { info: { mint: string; tokenAmount: { amount: string; decimals: number } } } }).parsed.info;
        const raw = BigInt(info.tokenAmount.amount);
        const decimals = info.tokenAmount.decimals;
        const mint = new PublicKey(info.mint);
        if (raw > 0n) {
          // An NFT (a locked LP position) or a token Scrip does not know stays where it is.
          if ((decimals === 0 && raw === 1n) || !known.has(info.mint)) continue;
          const destAta = getAssociatedTokenAddressSync(mint, FOUNDER, false, program);
          if (!(await conn.getAccountInfo(destAta, "confirmed"))) {
            const m = await getMint(conn, mint, "confirmed", program);
            createRent += await conn.getMinimumBalanceForRentExemption(getAccountLenForMint(m));
            ixs.push(createAssociatedTokenAccountIdempotentInstruction(owner, destAta, FOUNDER, mint, program));
          }
          ixs.push(createTransferCheckedInstruction(pubkey, mint, destAta, owner, raw, decimals, [], program));
          moved += 1;
        }
        ixs.push(createCloseAccountInstruction(pubkey, FOUNDER, owner, [], program));
        closed += 1;
        rentBack += account.lamports;
      }
    }
    const lamports = balance - FEE - createRent;
    if (lamports > 0) ixs.push(SystemProgram.transfer({ fromPubkey: owner, toPubkey: FOUNDER, lamports }));
    if (ixs.length === 2) return fail("Nothing is left in this wallet to send.");

    const { blockhash } = await conn.getLatestBlockhash("confirmed");
    const tx = new VersionedTransaction(new TransactionMessage({ payerKey: owner, recentBlockhash: blockhash, instructions: ixs }).compileToLegacyMessage());
    const sim = await conn.simulateTransaction(tx, { sigVerify: false, commitment: "confirmed" });
    if (sim.value.err) {
      const line = (sim.value.logs ?? []).filter((l) => /error|failed|insufficient/i.test(l)).slice(-1)[0];
      return fail(`Solana would refuse this (${line ?? JSON.stringify(sim.value.err)}). Nothing was sent.`);
    }
    return NextResponse.json({
      transactionBase64: Buffer.from(tx.serialize()).toString("base64"),
      summary: { closed, moved, lamports: Math.max(0, lamports), rentBack },
    });
  } catch (err) {
    return fail(`Could not read this wallet from Solana (${err instanceof Error ? err.message.slice(0, 120) : "no answer"}). Nothing was sent.`, 503);
  }
}
