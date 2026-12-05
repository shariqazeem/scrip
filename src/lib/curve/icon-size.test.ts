import { describe, expect, it } from "vitest";
import { SYMBOL_MAX, SYMBOL_ROOM, type SymbolFace, symbolSize, symbolWidth } from "./icon-size";

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
const FACES: SymbolFace[] = ["wide", "fallback"];

describe("a launch's symbol on its picture", () => {
  it("fits inside the picture whatever its letters, up to the ten a symbol may have", () => {
    for (const face of FACES) {
      for (const c of LETTERS) {
        for (const n of [1, 4, 7, 10]) {
          const s = c.repeat(n);
          expect(symbolWidth(s, face, symbolSize(s, face)), `${face} ${s}`).toBeLessThanOrEqual(SYMBOL_ROOM);
        }
      }
      for (const s of ["WWWWWWWWWW", "MWMWMWMWMW", "LANTERN", "SAVE", "?"]) {
        expect(symbolWidth(s, face, symbolSize(s, face)), `${face} ${s}`).toBeLessThanOrEqual(SYMBOL_ROOM);
      }
    }
  });

  it("is drawn as large as it fits: the largest whole size, capped for short ones", () => {
    for (const s of ["LANTERN", "SAVE", "WWWWWWWWWW", "IIIIIIIIII"]) {
      const size = symbolSize(s, "wide");
      if (size < SYMBOL_MAX) expect(symbolWidth(s, "wide", size + 1)).toBeGreaterThan(SYMBOL_ROOM);
    }
    expect(symbolSize("AI", "wide")).toBe(SYMBOL_MAX);
    expect(symbolSize("LANTERN", "wide")).toBe(72);
    expect(symbolSize("WWWWWWWWWW", "wide")).toBe(37);
  });

  it("gives narrow letters more size than wide ones of the same count", () => {
    expect(symbolSize("IIIIIIIIII", "wide")).toBeGreaterThan(symbolSize("WWWWWWWWWW", "wide") * 2);
  });

  it("measures a letter it does not know as the widest", () => {
    expect(symbolSize("é", "wide")).toBe(symbolSize("W", "wide"));
  });
});
