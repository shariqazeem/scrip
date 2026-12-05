/**
 * HOW BIG A LAUNCH'S SYMBOL IS DRAWN on its picture (`/api/curve/icon`, v=2): as large as it can be,
 * up to 168 px, while its whole width stays inside 440 of the picture's 512 px.
 *
 * Measured from each letter's own advance width, not a guess per letter: at Archivo's wide 800 a W is
 * 1,213 thousandths of the em and an I is 373, so the flat 0.8 em this replaced drew a seven-letter word well and
 * ran ten W's off the right edge. The tables are read from the font files with fontTools, in
 * thousandths of the em: Archivo 2.001 instanced at wdth 125 and wght 800 (the face `ogFonts` fetches),
 * and Noto Sans 400, which next/og draws with when Google Fonts can't be reached. A symbol is only
 * A to Z and 0 to 9 (the route keeps nothing else), or "?" when it is empty.
 */

export const SYMBOL_ROOM = 440;
export const SYMBOL_MAX = 168;
/** The identity's tracking for wide figures, in ems. */
export const SYMBOL_TRACKING = -0.04;

type Widths = Readonly<Record<string, number>>;

const ARCHIVO_WIDE_800: Widths = {
  A: 933, B: 914, C: 942, D: 933, E: 863, F: 799, G: 1012, H: 989, I: 373, J: 734, K: 951, L: 754, M: 1148,
  N: 988, O: 1013, P: 861, Q: 1013, R: 932, S: 867, T: 848, U: 968, V: 904, W: 1213, X: 940, Y: 918, Z: 857,
  "0": 786, "1": 703, "2": 783, "3": 789, "4": 781, "5": 789, "6": 791, "7": 726, "8": 803, "9": 791, "?": 715,
};

const NOTO_SANS_400: Widths = {
  A: 639, B: 650, C: 632, D: 730, E: 556, F: 519, G: 728, H: 741, I: 339, J: 273, K: 619, L: 524, M: 907,
  N: 760, O: 781, P: 605, Q: 781, R: 622, S: 549, T: 556, U: 731, V: 600, W: 930, X: 586, Y: 566, Z: 572,
  "0": 572, "1": 572, "2": 572, "3": 572, "4": 572, "5": 572, "6": 572, "7": 572, "8": 572, "9": 572, "?": 434,
};

export type SymbolFace = "wide" | "fallback";

const tableFor = (face: SymbolFace) => (face === "wide" ? ARCHIVO_WIDE_800 : NOTO_SANS_400);

/** The symbol's width in ems: every letter's advance, less the tracking between letters. A letter not in the table counts as the widest. */
function ems(symbol: string, face: SymbolFace): number {
  const table = tableFor(face);
  const widest = Math.max(...Object.values(table));
  const letters = [...symbol];
  const advance = letters.reduce((sum, c) => sum + (table[c] ?? widest), 0) / 1000;
  return advance + SYMBOL_TRACKING * Math.max(letters.length - 1, 0);
}

/** The symbol's drawn width in pixels at a font size. */
export function symbolWidth(symbol: string, face: SymbolFace, size: number): number {
  return ems(symbol, face) * size;
}

/** The largest whole font size, up to 168 px, at which the symbol fits in 440 px. */
export function symbolSize(symbol: string, face: SymbolFace): number {
  return Math.min(SYMBOL_MAX, Math.floor(SYMBOL_ROOM / Math.max(ems(symbol, face), 0.01)));
}
