import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { PALETTE, PALETTE_TOKENS } from "./palette";

/** Two lists that drift is the dominant defect shape: tokens.css and the palette for icons and cards. */
describe("the palette agrees with tokens.css", () => {
  const css = readFileSync(join(__dirname, "../../styles/tokens.css"), "utf8");
  for (const [name, token] of Object.entries(PALETTE_TOKENS)) {
    it(`${token} is ${PALETTE[name as keyof typeof PALETTE]}`, () => {
      const m = css.match(new RegExp(`^\\s*${token}:\\s*(#[0-9a-f]{6})\\s*;`, "mi"));
      expect(m, `${token} is declared as a hex in tokens.css`).not.toBeNull();
      expect((m?.[1] ?? "").toLowerCase()).toBe(PALETTE[name as keyof typeof PALETTE]);
    });
  }
});
