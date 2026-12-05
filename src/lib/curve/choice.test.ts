/**
 * @vitest-environment node
 */
import { describe, expect, it } from "vitest";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import { deriveDammV1MigrationMetadataAddress, deriveDbcEventAuthority } from "@meteora-ag/dynamic-bonding-curve-sdk";
import { transferCreatorIx } from "./build";
import { choiceOpen, feeToProblem, isFeeChoice, kindForChoice } from "./choice";
import { DBC_PROGRAM_ID } from "./preset";

const A = { address: "A", createdSig: "s" };

describe("who gets a launch's fees", () => {
  it("launches each choice on its own config, and only where that config exists", () => {
    const before = { configs: { QQQx: { public: A, demonstration: A }, SPYx: { public: A } } };
    expect(kindForChoice(before, "QQQx", "me")).toBeNull();
    expect(kindForChoice(before, "QQQx", "someone")).toBeNull();
    expect(kindForChoice(before, "QQQx", "savers")).toBe("public");
    expect(kindForChoice(before, "TSLAx", "savers")).toBeNull();
    expect(choiceOpen(before)).toBe(false);

    const after = { configs: { QQQx: { public: A, all: A, half: A }, SPYx: { public: A, all: A } } };
    expect(kindForChoice(after, "QQQx", "me")).toBe("all");
    expect(kindForChoice(after, "QQQx", "someone")).toBe("all");
    expect(kindForChoice(after, "QQQx", "savers")).toBe("half");
    // Half to savers on the first preset until the new one exists in that stock.
    expect(kindForChoice(after, "SPYx", "savers")).toBe("public");
    expect(choiceOpen(after)).toBe(true);
  });

  it("knows the three choices and nothing else", () => {
    for (const c of ["me", "someone", "savers"]) expect(isFeeChoice(c)).toBe(true);
    for (const c of ["all", "half", "", null, 1]) expect(isFeeChoice(c)).toBe(false);
  });

  it("gives the fees only to a wallet that can claim them, and never back to the launcher", () => {
    const launcher = Keypair.generate().publicKey.toBase58();
    const other = Keypair.generate().publicKey.toBase58();
    expect(feeToProblem(other, launcher)).toBeNull();
    expect(feeToProblem(` ${other} `, launcher)).toBeNull();
    expect(feeToProblem(launcher, launcher)).toMatch(/your own wallet/);
    expect(feeToProblem("not an address", launcher)).toMatch(/isn't a Solana wallet/);
    expect(feeToProblem(`${other}x`, launcher)).toMatch(/isn't a Solana wallet/);
    expect(feeToProblem("11111111111111111111111111111111", launcher)).not.toBeNull();
    // A program's account (off the curve) cannot sign a claim.
    const pda = PublicKey.findProgramAddressSync([Buffer.from("x")], DBC_PROGRAM_ID)[0].toBase58();
    expect(feeToProblem(pda, launcher)).toMatch(/belongs to a program/);
  });

  it("hands the pool to the new wallet with Meteora's transfer_pool_creator, accounts in its order", async () => {
    const conn = new Connection("http://127.0.0.1:1");
    const [pool, config, creator, newCreator] = [0, 1, 2, 3].map(() => Keypair.generate().publicKey) as [PublicKey, PublicKey, PublicKey, PublicKey];
    const ix = await transferCreatorIx(conn, { pool, config, creator, newCreator });
    expect(ix.programId.equals(DBC_PROGRAM_ID)).toBe(true);
    expect([...ix.data]).toEqual([20, 7, 169, 33, 58, 147, 166, 33]);
    const keys = ix.keys.map((k) => [k.pubkey.toBase58(), k.isSigner, k.isWritable]);
    expect(keys).toEqual([
      [pool.toBase58(), false, true],
      [config.toBase58(), false, false],
      [creator.toBase58(), true, false],
      [newCreator.toBase58(), false, false],
      [deriveDbcEventAuthority().toBase58(), false, false],
      [DBC_PROGRAM_ID.toBase58(), false, false],
      [deriveDammV1MigrationMetadataAddress(pool).toBase58(), false, false],
    ]);
  });
});
