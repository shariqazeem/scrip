import { afterEach, describe, expect, it, vi } from "vitest";
import { exchangeFor, marketFor } from "./market";

afterEach(() => vi.unstubAllEnvs());

describe("exchangeFor", () => {
  it("links the token's page on Meteora's exchange on mainnet, by its mint, whatever the curve has done", () => {
    vi.stubEnv("NEXT_PUBLIC_SOLANA_CLUSTER", "mainnet-beta");
    expect(exchangeFor({ baseMint: "BHT7puN3ZyXwAQMuHBweRjBLC51Tik1FgabKn2bACZCo" })).toBe(
      "https://www.meteora.ag/exchange/BHT7puN3ZyXwAQMuHBweRjBLC51Tik1FgabKn2bACZCo",
    );
  });

  it("links nothing off mainnet, where Meteora's exchange has no page", () => {
    vi.stubEnv("NEXT_PUBLIC_SOLANA_CLUSTER", "devnet");
    expect(exchangeFor({ baseMint: "BHT7puN3ZyXwAQMuHBweRjBLC51Tik1FgabKn2bACZCo" })).toBeNull();
  });
});

describe("marketFor", () => {
  it("names the graduated pool once there is one, else the curve, on Solscan", () => {
    expect(marketFor({ pool: "curveF", dammPool: "dammF", migrated: true })).toContain("solscan.io/account/dammF");
    expect(marketFor({ pool: "curveG", dammPool: null, migrated: false })).toContain("solscan.io/account/curveG");
  });
});
