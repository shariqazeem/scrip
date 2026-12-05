import { describe, expect, it } from "vitest";
import { initialOf, logoFirst, progressOf } from "./board";

describe("the launch board's order", () => {
  it("puts launches with their own picture first and keeps the order within each group", () => {
    const launches = ["TROYS", "TMRO", "GTA", "CMPND", "DIVA", "BDNSBEJ", "DHOOM"];
    const withLogo = new Set(["TMRO", "CMPND", "DIVA"]);
    expect(logoFirst(launches, (s) => withLogo.has(s))).toEqual(["TMRO", "CMPND", "DIVA", "TROYS", "GTA", "BDNSBEJ", "DHOOM"]);
  });

  it("leaves nothing off and adds nothing", () => {
    const launches = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
    const ordered = logoFirst(launches, (n) => n % 3 === 0);
    expect([...ordered].sort((a, b) => a - b)).toEqual(launches);
    expect(logoFirst([], () => true)).toEqual([]);
  });

  it("can decide by position, for pictures read beside the list", () => {
    const pictures = [null, "/a.png", null, "/b.png"];
    expect(logoFirst(["W", "X", "Y", "Z"], (_, i) => Boolean(pictures[i]))).toEqual(["X", "Z", "W", "Y"]);
  });
});

describe("how far a launch is along its curve", () => {
  const T = 1_360_000_00n;

  it("says graduated, and full, whatever the curve holds", () => {
    expect(progressOf({ migrated: true, quoteReserveRaw: 0n, thresholdRaw: T })).toEqual({ perMille: 1000, started: true, state: "graduated", label: "Graduated" });
    expect(progressOf({ migrated: false, quoteReserveRaw: T, thresholdRaw: T })).toEqual({ perMille: 1000, started: true, state: "full", label: "Full, ready to graduate" });
    expect(progressOf({ migrated: false, quoteReserveRaw: T + 5n, thresholdRaw: T }).state).toBe("full");
  });

  it("never rounds a first buy up, or down to nothing", () => {
    expect(progressOf({ migrated: false, quoteReserveRaw: 0n, thresholdRaw: T })).toEqual({ perMille: 0, started: false, state: "filling", label: "0% to graduation" });
    expect(progressOf({ migrated: false, quoteReserveRaw: 1n, thresholdRaw: T })).toEqual({ perMille: 0, started: true, state: "filling", label: "Under 1% to graduation" });
    expect(progressOf({ migrated: false, quoteReserveRaw: T / 500n, thresholdRaw: T }).label).toBe("Under 1% to graduation");
    expect(progressOf({ migrated: false, quoteReserveRaw: T / 100n, thresholdRaw: T }).label).toBe("1% to graduation");
    expect(progressOf({ migrated: false, quoteReserveRaw: (T * 129n) / 1000n, thresholdRaw: T })).toMatchObject({ perMille: 129, label: "12% to graduation" });
    expect(progressOf({ migrated: false, quoteReserveRaw: T - 1n, thresholdRaw: T }).label).toBe("99% to graduation");
  });

  it("draws nothing for a curve with no threshold rather than dividing by zero", () => {
    expect(progressOf({ migrated: false, quoteReserveRaw: 5n, thresholdRaw: 0n })).toEqual({ perMille: 0, started: false, state: "filling", label: "0% to graduation" });
  });
});

describe("the letter a launch without its own picture is drawn with", () => {
  it("is the symbol's first letter or digit, upper case", () => {
    expect(initialOf("TROYS")).toBe("T");
    expect(initialOf("gta")).toBe("G");
    expect(initialOf("1INCH")).toBe("1");
    expect(initialOf("…AbC")).toBe("A");
  });

  it("is a question mark when there is nothing to draw", () => {
    expect(initialOf("")).toBe("?");
    expect(initialOf(null)).toBe("?");
    expect(initialOf("…")).toBe("?");
  });
});
