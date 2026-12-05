import { createHash } from "node:crypto";
import { FINGERPRINT_LENGTH, type LaunchWords } from "./content";

/**
 * THE FINGERPRINT OF A LAUNCH'S OWN PICTURE AND WORDS — written into the token's metadata address
 * (`c=`) when it is launched, so it is on chain for good. It covers the token's own address, every
 * word and link, and the exact bytes of the picture Scrip serves, so the same picture and words on
 * another token have another fingerprint, and Scrip cannot change what a launch shows without the
 * address no longer matching it. Anyone can recompute it from what the metadata serves.
 *
 * 16 base64url characters: 96 bits of SHA-256, 19 bytes in the launch transaction.
 */
export function launchFingerprint(mint: string, words: LaunchWords, logo: Uint8Array | null): string {
  const picture = logo ? createHash("sha256").update(logo).digest("hex") : "";
  const body = JSON.stringify(["scrip-launch-content/1", mint, words.description, words.website ?? "", words.x ?? "", words.telegram ?? "", picture]);
  return createHash("sha256").update(body).digest("base64url").slice(0, FINGERPRINT_LENGTH);
}
