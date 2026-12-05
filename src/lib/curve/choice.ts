import { PublicKey, SystemProgram } from "@solana/web3.js";
import type { Deployed } from "./deployed";
import type { CurveKind, CurveStock } from "./preset";

/**
 * WHO GETS A LAUNCH'S FEES — the launcher's choice on /curve/launch since 6 December 2026, the way
 * pump.fun lets a creator choose:
 *
 *   me        every fee after Meteora's fifth to the launcher             config kind "all"
 *   someone   the same, to a wallet the launcher names; the launch        config kind "all", plus
 *             transaction makes it the pool's creator, so it claims        `transfer_pool_creator`
 *             for itself and nobody can take the fees back
 *   savers    half to the launcher, half to savers through the Plans      config kind "half" (the first
 *                                                                          preset's "public" until it exists)
 *
 * A choice is offered in a stock only once its config is on chain (`deployed.json`). This module
 * names kinds by type only, so the form can use it without bringing Meteora's SDK to the browser.
 */
export const FEE_CHOICES = ["me", "someone", "savers"] as const;
export type FeeChoice = (typeof FEE_CHOICES)[number];

export function isFeeChoice(x: unknown): x is FeeChoice {
  return typeof x === "string" && (FEE_CHOICES as readonly string[]).includes(x);
}

/** The config kind a choice launches on in a stock, or null while that stock does not offer it. */
export function kindForChoice(d: Pick<Deployed, "configs">, stock: CurveStock, choice: FeeChoice): CurveKind | null {
  const c = d.configs[stock];
  if (choice === "savers") return c?.half ? "half" : c?.public ? "public" : null;
  return c?.all ? "all" : null;
}

/**
 * Why a wallet cannot be given a launch's fees, or null when it can: the form says it as the
 * address is typed, and the server refuses by the same rule before building. It must be a wallet
 * that can sign (an address on the curve, not a program's account), because claiming takes the fee
 * owner's signature, and it cannot be the launcher's own (that is "All to me").
 */
export function feeToProblem(feeTo: string, launcher: string | null): string | null {
  const t = feeTo.trim();
  let key: PublicKey;
  try {
    key = new PublicKey(t);
  } catch {
    return "That isn't a Solana wallet address.";
  }
  if (key.toBase58() !== t) return "That isn't a Solana wallet address.";
  if (key.equals(SystemProgram.programId)) return "That isn't a wallet anyone can claim with.";
  if (!PublicKey.isOnCurve(key.toBytes())) return "That address belongs to a program, not a wallet that can claim. Paste a wallet's address.";
  if (launcher && t === launcher) return "That's your own wallet. Choose “All to me” instead.";
  return null;
}

/** Whether any stock offers the fee choice yet: its configs exist once `curve.ts fee-configs` has run. */
export function choiceOpen(d: Pick<Deployed, "configs">): boolean {
  return Object.values(d.configs).some((kinds) => Boolean(kinds?.all));
}
