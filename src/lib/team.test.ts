import { describe, expect, it } from "vitest";
import { PublicKey } from "@solana/web3.js";
import { SAVING_SERVICE, TEAM, TESTERS, isStranger, isTeam, moneyOf, outsideTeam, paidByScrip, walletTag } from "./team";

describe("the team's wallets", () => {
  it("are all real addresses", () => {
    for (const a of TEAM.keys()) expect(() => new PublicKey(a)).not.toThrow();
  });
  it("name the saving service's two wallets, from the one list", () => {
    expect([...SAVING_SERVICE].sort()).toEqual(["9zzN2FkbG2AwHZCH1cnH6Wxo4V7YzFoKKqJXRvLATohJ", "E73zEBRtVvRKQNGmU5ABEgsq4ufQ8WhsC6vktTEqoJ8s"]);
    for (const a of SAVING_SERVICE) expect(TEAM.has(a)).toBe(true);
  });

  it("count only the others as people reached", () => {
    const save = (recipient: string) => ({ recipient, kind: "sweep", payer: "" });
    const rows = [save("BbDN31Q4qK53ddNuJnvpvWfC5UFMi87HGxQmuJobUv3q"), save("11111111111111111111111111111112"), save("11111111111111111111111111111112"), save("SysvarRent111111111111111111111111111111111")];
    expect(outsideTeam(rows)).toEqual({ receipts: 3, wallets: 2, scripReceipts: 0, scripWallets: 0, testerReceipts: 0, testers: 0 });
    expect(isTeam(null)).toBe(false);
    expect(isTeam("EsWeMEvuLDV2Q4CXigZbETzqXfEQwZntQjwD4Cy8AgY5")).toBe(true);
  });

  it("file a receipt under whose money it moved, so a wallet Scrip paid never reads as a user", () => {
    const founder = "EsWeMEvuLDV2Q4CXigZbETzqXfEQwZntQjwD4Cy8AgY5";
    const stranger = "11111111111111111111111111111112";
    const other = "SysvarRent111111111111111111111111111111111";
    const ownSave = { recipient: stranger, kind: "sweep", payer: "" };
    const gift = { recipient: stranger, kind: "gift", payer: founder };
    const paid = { recipient: other, kind: "pay", payer: stranger };
    const teamSave = { recipient: founder, kind: "sweep", payer: "" };
    expect([ownSave, gift, paid, teamSave].map(moneyOf)).toEqual([stranger, founder, stranger, founder]);
    expect([ownSave, gift, paid, teamSave].map(paidByScrip)).toEqual([false, true, false, true]);
    expect(outsideTeam([ownSave, gift, paid, teamSave])).toEqual({ receipts: 2, wallets: 2, scripReceipts: 1, scripWallets: 1, testerReceipts: 0, testers: 0 });
  });
});

import { MAINNET_SINCE_UNIX, mainnetDay } from "@/lib/solana/cluster";

describe("day N on mainnet", () => {
  it("is day 1 on 21 September 2026 and day 3 on the 23rd", () => {
    expect(mainnetDay(MAINNET_SINCE_UNIX, "mainnet-beta")).toBe(1);
    expect(mainnetDay(MAINNET_SINCE_UNIX + 2 * 86_400 + 3600, "mainnet-beta")).toBe(3);
  });
  it("is nothing off mainnet, or before it", () => {
    expect(mainnetDay(MAINNET_SINCE_UNIX + 86_400, "devnet")).toBeNull();
    expect(mainnetDay(MAINNET_SINCE_UNIX - 1, "mainnet-beta")).toBeNull();
  });
});

describe("who counts as someone Scrip reached", () => {
  const STRANGER = "64fcNUtAAockLpMJZ1DudHCMHJhLRBmgrmGvbrwmQzQw";
  const TEAM_WALLET = [...TEAM.keys()][0]!;

  it("is never the team, and never a paid tester", () => {
    expect(isStranger(STRANGER)).toBe(true);
    expect(isStranger(TEAM_WALLET)).toBe(false);
    for (const tester of TESTERS.keys()) expect(isStranger(tester)).toBe(false);
    expect(isStranger(null)).toBe(false);
  });

  it("tags the team's stubs, and leaves a stranger's unmarked", () => {
    expect(walletTag(TEAM_WALLET)).toBe("team");
    expect(walletTag(STRANGER)).toBeUndefined();
  });

  it("lists paid testers as real addresses, never also on the team", () => {
    for (const a of TESTERS.keys()) {
      expect(() => new PublicKey(a)).not.toThrow();
      expect(TEAM.has(a)).toBe(false);
    }
  });
});
