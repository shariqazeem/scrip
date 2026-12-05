/**
 * MAINNET PAUSED, from 15 November to 1 December 2026 (off since the redeploy: `FIRST_PROGRAM_ID` in
 * `lib/solana/program.ts`). Kept as a switch: true puts back every sentence and refusal below.
 *
 * Scrip's program on mainnet was closed and its deposit returned to the founder. Every receipt it
 * wrote stays on chain, readable by anyone, and the site keeps showing them. Nothing that needs the
 * program can run, so the surfaces say so before anyone signs, and each route that would build such
 * a transaction answers with PAUSED_ERROR instead of handing a wallet something that can only fail.
 *
 * Still built: whatever returns money to its owner (closing a register or a Plan, selling a launch's
 * tokens, a launcher's claim). Saving once is a plain swap into the saver's own wallet, needs no
 * program, and still works.
 */
export const MAINNET_PAUSED = false;

export const PAUSED_ERROR = "Scrip is paused on mainnet, so this can't be started right now. Every receipt stays readable on chain.";
export const PAUSED_PILL = "Mainnet paused: every receipt stays on chain";
export const PAUSED_START = "Saving every payment is paused on mainnet for now. Every receipt Scrip wrote stays readable on chain.";
export const PAUSED_LAUNCHES = "Saving is paused on mainnet, so Scrip's share of each fee no longer goes into a Plan for savers: it stays with Scrip.";

/**
 * SCRIP CURVE STAYS LIVE (15 Nov 2026). Launches run on Meteora's own programs and Scrip's five configs, which the
 * wind-down did not touch. What a launch can no longer do is pay savers: their share went into Plans, which lived in
 * Scrip's program. So the partner's share of each fee stays with Scrip (the configs' fee claimer, keeper 1's key),
 * the launch form offers only the public preset (half of each fee, after Meteora's, to the launcher), a launcher's
 * claim goes to their own wallet, and no surface says a launch pays savers. True brings every savers sentence back.
 */
export const CURVE_SAVERS = true;
