/**
 * THE PALETTE, for the places CSS can't reach: icons, share cards and the web manifest, which are
 * drawn by next/og or read by a phone, not styled by tokens.css. The values are tokens.css's own;
 * palette.test.ts reads both files and fails the moment they differ.
 */
export const PALETTE = {
  plum: "#2e0f33",
  plumDeep: "#1c0720",
  cut: "#ffa06a",
  blush: "#ffd9c2",
  mist: "#f4eff4",
  paper: "#ffffff",
  inkMuted: "#6b5670",
  inkInverseMuted: "#c9b9cc",
  ok: "#0a7a3c",
  err: "#d92d20",
} as const;

/** The tokens.css custom property each value is declared as. */
export const PALETTE_TOKENS: Record<keyof typeof PALETTE, string> = {
  plum: "--plum",
  plumDeep: "--plum-deep",
  cut: "--cut",
  blush: "--blush",
  mist: "--mist",
  paper: "--paper",
  inkMuted: "--ink-muted",
  inkInverseMuted: "--ink-inverse-muted",
  ok: "--ok",
  err: "--err",
};
