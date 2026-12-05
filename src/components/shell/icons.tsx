import type { ReactNode } from "react";

/**
 * THE SHELL'S OWN GLYPHS: squares and ruled lines, hard-cornered like everything else, and the
 * one leaning cut where a launch is meant. No coins, no piggy banks, no rockets, no rising curves.
 * Each is drawn on a 20 px grid in the colour of the text beside it.
 */
function Glyph({ size = 20, children }: { size?: number; children: ReactNode }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="square" strokeLinejoin="miter" aria-hidden focusable="false" style={{ flex: "none", display: "block" }}>
      {children}
    </svg>
  );
}
type P = { size?: number };
const solid = { fill: "currentColor", stroke: "none" } as const;

/** Your savings: the slab itself. */
export const SavingsGlyph = ({ size }: P) => (
  <Glyph size={size}>
    <rect x="4" y="4" width="12" height="12" {...solid} />
  </Glyph>
);
/** The Market: a price table. */
export const MarketGlyph = ({ size }: P) => (
  <Glyph size={size}>
    <rect x="3" y="3" width="14" height="14" />
    <path d="M10 3v14M3 10h14" />
  </Glyph>
);
/** Receipts: a slip with two lines on it. */
export const ReceiptsGlyph = ({ size }: P) => (
  <Glyph size={size}>
    <rect x="4" y="3" width="12" height="14" />
    <path d="M7.5 8h5M7.5 12h3" />
  </Glyph>
);
/** More: three squares. */
export const MoreGlyph = ({ size }: P) => (
  <Glyph size={size}>
    <rect x="2.5" y="8.5" width="3.5" height="3.5" {...solid} />
    <rect x="8.25" y="8.5" width="3.5" height="3.5" {...solid} />
    <rect x="14" y="8.5" width="3.5" height="3.5" {...solid} />
  </Glyph>
);
export const CloseGlyph = ({ size }: P) => (
  <Glyph size={size}>
    <path d="M4 10h12" />
  </Glyph>
);
/** Your stocks: the table with its Yours column filled. */
export const StocksGlyph = ({ size }: P) => (
  <Glyph size={size}>
    <rect x="3" y="4" width="14" height="12" />
    <path d="M3 10h8" />
    <rect x="11" y="4" width="6" height="12" {...solid} />
  </Glyph>
);
/** Statements: a page. */
export const StatementsGlyph = ({ size }: P) => (
  <Glyph size={size}>
    <rect x="5" y="3" width="10" height="14" />
    <path d="M8 7h4M8 10h4M8 13h2" />
  </Glyph>
);
/** Settings: two limits, each with its stop. */
export const SettingsGlyph = ({ size }: P) => (
  <Glyph size={size}>
    <path d="M3 7h14M3 13h14" />
    <rect x="11" y="5" width="4" height="4" {...solid} />
    <rect x="5" y="11" width="4" height="4" {...solid} />
  </Glyph>
);
/** The Launchpad: a trading fee, cut, with the larger part sliding to savers. The one leaning line. */
export const LaunchGlyph = ({ size }: P) => (
  <Glyph size={size}>
    <polygon points="2,6 7.6,6 5.6,16 2,16" {...solid} />
    <polygon points="10.4,4 18,4 16,14 8.4,14" />
  </Glyph>
);
/** Teams: two people, as tiles. */
export const TeamsGlyph = ({ size }: P) => (
  <Glyph size={size}>
    <rect x="4" y="3.5" width="4" height="4" {...solid} />
    <rect x="12" y="3.5" width="4" height="4" {...solid} />
    <rect x="3" y="10.5" width="6" height="6" />
    <rect x="11" y="10.5" width="6" height="6" />
  </Glyph>
);
/** Proof: a frame held up to one fact. */
export const ProofGlyph = ({ size }: P) => (
  <Glyph size={size}>
    <path d="M3 7V3h4M13 3h4v4M17 13v4h-4M7 17H3v-4" />
    <rect x="8" y="8" width="4" height="4" {...solid} />
  </Glyph>
);
/** The ledger: every row, in public. */
export const LedgerGlyph = ({ size }: P) => (
  <Glyph size={size}>
    <rect x="3" y="4" width="3" height="3" {...solid} />
    <rect x="3" y="8.5" width="3" height="3" {...solid} />
    <rect x="3" y="13" width="3" height="3" {...solid} />
    <path d="M9 5.5h8M9 10h8M9 14.5h8" />
  </Glyph>
);
/** Docs: an open book. */
export const DocsGlyph = ({ size }: P) => (
  <Glyph size={size}>
    <rect x="3" y="4" width="7" height="12" />
    <rect x="10" y="4" width="7" height="12" />
  </Glyph>
);
/** The wallet that is signed in. */
export const WalletGlyph = ({ size }: P) => (
  <Glyph size={size}>
    <rect x="3" y="5" width="14" height="10" />
    <rect x="12" y="8.5" width="3" height="3" {...solid} />
  </Glyph>
);
