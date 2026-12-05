import type { Connection, VersionedTransactionResponse } from "@solana/web3.js";
import { describe, expect, it } from "vitest";
import { transactionsFor } from "./batch";

const tx = (sig: string, slot: number) => ({ slot, transaction: { signatures: [sig] } }) as unknown as VersionedTransactionResponse;

describe("many transactions in one round trip", () => {
  it("files each answer under its own signature when the batch comes back reordered", async () => {
    const conn = {
      // Answered in reverse, with one the RPC does not know: JSON-RPC allows any order.
      getTransactions: async (sigs: string[]) => [null, ...sigs.filter((s) => s !== "b").map((s, i) => tx(s, i + 1))].reverse(),
    } as unknown as Connection;
    const got = await transactionsFor(conn, ["a", "b", "c"]);
    expect(got.get("a")?.slot).toBe(1);
    expect(got.get("b")).toBeNull();
    expect(got.get("c")?.slot).toBe(2);
  });

  it("asks one by one when a batch cannot be carried, and still files by signature", async () => {
    const conn = {
      getTransactions: async () => {
        throw new Error("Transaction version (1) is not supported");
      },
      getTransaction: async (sig: string) => (sig === "y" ? null : tx(sig, 7)),
    } as unknown as Connection;
    const got = await transactionsFor(conn, ["x", "y"]);
    expect(got.get("x")?.slot).toBe(7);
    expect(got.get("y")).toBeNull();
  });
});
