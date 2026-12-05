import { describe, expect, it } from "vitest";
import type { TokenBalance, TxView } from "@/lib/solana/tx-view";
import {
  COUNT_METHOD,
  type CountContext,
  type Trade,
  type WalletFacts,
  buildersOf,
  firstFunderOf,
  isHub,
  paidFrom,
  sharedOf,
  sharedSigs,
  ties,
  totalsOf,
  tradeOf,
  verdictsFor,
} from "./count";

const MINT = "Token1111";
const AUTH = "PoolAuthority";
const DAMM_AUTH = "DammAuthority";
const AUTHS = new Set([AUTH, DAMM_AUTH]);
const SCRIP = "ScripProgram";
const DAY = 86_400;

type Bal = { owner: string; mint?: string; pre?: string; post?: string };

/** A transaction as the RPC's parsed view gives it, from the few fields a test means. */
function view(o: { sig?: string; at?: number; signers?: string[]; keys?: string[]; lamports?: Array<[number, number]>; tokens?: Bal[]; programs?: string[]; err?: unknown }): TxView {
  const signers = o.signers ?? ["Payer"];
  const tokens = o.tokens ?? [];
  const keys = o.keys ?? [...signers, ...tokens.map((_, i) => `TokenAccount${i}`)];
  const pre: TokenBalance[] = [];
  const post: TokenBalance[] = [];
  tokens.forEach((t, i) => {
    const accountIndex = 100 + i;
    const mint = t.mint ?? MINT;
    if (t.pre !== undefined) pre.push({ accountIndex, mint, owner: t.owner, uiTokenAmount: { amount: t.pre, decimals: 6 } });
    if (t.post !== undefined) post.push({ accountIndex, mint, owner: t.owner, uiTokenAmount: { amount: t.post, decimals: 6 } });
  });
  return {
    sig: o.sig ?? "sig",
    slot: 1,
    blockTime: o.at ?? 1_000_000,
    err: o.err ?? null,
    fee: 5000,
    keys,
    signers,
    preBalances: (o.lamports ?? []).map(([a]) => a),
    postBalances: (o.lamports ?? []).map(([, b]) => b),
    preTokenBalances: pre,
    postTokenBalances: post,
    instructions: (o.programs ?? []).map((programId) => ({ programId, accounts: [], data: null, parsed: null })),
    inner: [],
    logs: [],
  };
}

describe("reading a trade from a pool's transaction", () => {
  it("names the buyer and the side", () => {
    const buy = view({ sig: "b", at: 10, tokens: [{ owner: AUTH, pre: "1000", post: "900" }, { owner: "Alice", post: "100" }] });
    expect(tradeOf(buy, MINT, AUTHS)).toEqual({ sig: "b", at: 10, trader: "Alice", side: "buy", baseRaw: "100" });
    const sell = view({ sig: "s", tokens: [{ owner: AUTH, pre: "900", post: "960" }, { owner: "Alice", pre: "100", post: "40" }] });
    expect(tradeOf(sell, MINT, AUTHS)).toMatchObject({ trader: "Alice", side: "sell", baseRaw: "60" });
  });

  it("finds the person through an aggregator's route, which nets out inside the transaction", () => {
    const routed = view({ tokens: [{ owner: AUTH, pre: "1000", post: "880" }, { owner: "RouterPda", pre: "0", post: "0" }, { owner: "Bob", pre: "5", post: "125" }] });
    expect(tradeOf(routed, MINT, AUTHS)).toMatchObject({ trader: "Bob", side: "buy", baseRaw: "120" });
  });

  it("is no trade when the pool's side doesn't move the other way", () => {
    const claim = view({ tokens: [{ owner: AUTH, pre: "1000", post: "1000" }, { owner: "Stock", mint: "QQQx", pre: "1", post: "2" }] });
    expect(tradeOf(claim, MINT, AUTHS)).toBeNull();
    const graduation = view({ tokens: [{ owner: AUTH, pre: "1000", post: "0" }, { owner: DAMM_AUTH, post: "1000" }] });
    expect(tradeOf(graduation, MINT, AUTHS)).toBeNull();
    const transfer = view({ tokens: [{ owner: "Alice", pre: "100", post: "0" }, { owner: "Carol", post: "100" }] });
    expect(tradeOf(transfer, MINT, AUTHS)).toBeNull();
    const failed = view({ err: { InstructionError: [0, "Custom"] }, tokens: [{ owner: AUTH, pre: "1000", post: "900" }, { owner: "Alice", post: "100" }] });
    expect(tradeOf(failed, MINT, AUTHS)).toBeNull();
  });
});

describe("what a wallet's transactions say", () => {
  it("takes the first funder from whoever paid for the wallet's first transaction", () => {
    expect(firstFunderOf(view({ signers: ["Exchange"], keys: ["Exchange", "Alice"] }), "Alice")).toBe("Exchange");
    expect(firstFunderOf(view({ signers: ["Alice"], keys: ["Alice"] }), "Alice")).toBeNull();
  });

  it("ties two wallets a transaction names only when one of them signed it", () => {
    const payment = sharedOf(view({ signers: ["Lena"], keys: ["Lena", "Friend", "System"] }));
    expect(ties(payment, "Lena", "Friend")).toBe(true);
    expect(ties(payment, "Friend", "Lena")).toBe(true);
    // A stranger's spam that names a hundred wallets ties none of them to each other.
    const spam = sharedOf(view({ signers: ["Spammer"], keys: ["Spammer", "Lena", "Alice", "Bob"] }));
    expect(ties(spam, "Lena", "Alice")).toBe(false);
    // A failed transaction moved nothing.
    expect(ties(sharedOf(view({ signers: ["Lena"], keys: ["Lena", "Friend"], err: { InstructionError: [0, "Custom"] } })), "Lena", "Friend")).toBe(false);
  });

  it("finds the transactions two histories share, newest first", () => {
    expect(sharedSigs(["a5", "a4", "x3", "a2", "x1"], ["b9", "x3", "b2", "x1"])).toEqual(["x3", "x1"]);
    expect(sharedSigs([], ["x"])).toEqual([]);
  });

  it("finds who a payer sent money to, outside Scrip's own program", () => {
    const sol = view({ signers: ["Founder"], keys: ["Founder", "Alice"], lamports: [[10, 4], [0, 5]] });
    expect(paidFrom(sol, "Founder", new Set([SCRIP]))).toEqual(["Alice"]);
    const usdc = view({ signers: ["Founder"], tokens: [{ owner: "Founder", mint: "USDC", pre: "10", post: "5" }, { owner: "Bob", mint: "USDC", pre: "0", post: "5" }] });
    expect(paidFrom(usdc, "Founder", new Set([SCRIP]))).toEqual(["Bob"]);
    const save = view({ signers: ["Founder"], keys: ["Founder", "Alice"], lamports: [[10, 4], [0, 5]], programs: [SCRIP] });
    expect(paidFrom(save, "Founder", new Set([SCRIP]))).toEqual([]);
    const notSigned = view({ signers: ["Other"], keys: ["Other", "Founder", "Alice"], lamports: [[10, 4], [1, 1], [0, 5]] });
    expect(paidFrom(notSigned, "Founder", new Set([SCRIP]))).toEqual([]);
  });

  it("calls a wallet busy when a thousand transactions fit inside a week", () => {
    const now = 10_000_000;
    expect(isHub(Array.from({ length: 1000 }, (_, i) => now - i * 60))).toBe(true);
    expect(isHub(Array.from({ length: 1000 }, (_, i) => now - i * 3_600))).toBe(false);
    expect(isHub(Array.from({ length: 999 }, () => now))).toBe(false);
  });
});

describe("builders", () => {
  const facts = (m: Record<string, string | null>) => new Map(Object.entries(m).map(([w, f]) => [w, { firstSig: `${w}-first`, firstAt: 0, complete: true, firstFunder: f } satisfies WalletFacts]));

  it("joins launcher wallets that deal with each other or share a funder that isn't busy", () => {
    const groups = buildersOf(["Gta", "Dhoom", "Troys", "Will", "Tst", "Payping", "Jamie"], {
      facts: facts({ Gta: "Exchange", Dhoom: "Gta", Troys: "Exchange", Will: "Exchange", Tst: "Friend", Payping: "Friend", Jamie: null }),
      hubs: new Set(["Exchange"]),
      contacts: new Map([["Troys", new Map([["Gta", "swap-sig"]])]]),
    });
    expect(groups.get("Dhoom")).toEqual(["Dhoom", "Gta", "Troys"]);
    expect(groups.get("Tst")).toEqual(["Payping", "Tst"]);
    expect(groups.get("Will")).toEqual(["Will"]);
    expect(groups.get("Jamie")).toEqual(["Jamie"]);
  });
});

describe("the verdicts", () => {
  const T0 = 2_000_000_000;
  const buy = (trader: string, at: number, sig = `${trader}-buy-${at}`): Trade => ({ sig, at, trader, side: "buy", baseRaw: "100" });
  const sell = (trader: string, at: number): Trade => ({ sig: `${trader}-sell-${at}`, at, trader, side: "sell", baseRaw: "100" });
  const old = (funder: string | null): WalletFacts => ({ firstSig: "first", firstAt: T0 - 400 * DAY, complete: true, firstFunder: funder });

  function ctx(over: Partial<CountContext> = {}): CountContext {
    return {
      team: new Set(["Founder"]),
      facts: new Map(),
      hubs: new Set(["Exchange"]),
      contacts: new Map(),
      scripPaid: new Map(),
      scripReceipts: new Map(),
      builderOf: new Map([["Lena", ["Lena", "LenaTwo"]]]),
      ...over,
    };
  }

  it("gives every buyer exactly one verdict, the first that applies, in the order they bought", () => {
    const facts = new Map<string, WalletFacts>([
      ["FundedByLena", old("Lena")],
      ["FundedLikeLena", old("LenasFunder")],
      ["LenasFriend", old("Exchange")],
      ["ViaFriend", old("Middle")],
      ["FundedByScrip", old("Founder")],
      ["PaidByScrip", old("Exchange")],
      ["ViaPaid", old("Paid")],
      ["Bot", old("Exchange")],
      ["First", old("Shared")],
      ["Second", old("Shared")],
      ["Fresh", { firstSig: "fresh-first", firstAt: T0 - 3 * DAY, complete: true, firstFunder: "Exchange" }],
      ["Real", old("Exchange")],
      ["Lena", old("LenasFunder")],
      ["LenaTwo", old("Lena")],
    ]);
    const c = ctx({
      facts,
      contacts: new Map([
        ["Lena", new Map([["LenasFriend", "friend-sig"], ["Middle", "middle-sig"]])],
        ["LenaTwo", new Map<string, string>()],
      ]),
      scripPaid: new Map([["PaidByScrip", "paid-sig"], ["Paid", "paid-2-sig"]]),
    });
    const trades = [
      buy("Lena", T0),
      buy("LenaTwo", T0 + 1),
      buy("Founder", T0 + 2),
      buy("FundedByLena", T0 + 3),
      buy("FundedLikeLena", T0 + 4),
      buy("LenasFriend", T0 + 5),
      buy("ViaFriend", T0 + 6),
      buy("FundedByScrip", T0 + 7),
      buy("PaidByScrip", T0 + 8),
      buy("ViaPaid", T0 + 9),
      buy("Bot", T0 + 10),
      sell("Bot", T0 + 44),
      buy("First", T0 + 20),
      buy("Second", T0 + 21),
      buy("Fresh", T0 + 22),
      buy("Unread", T0 + 23),
      buy("Real", T0 + 24),
      sell("Real", T0 + 24 + 3_600),
    ];
    const got = verdictsFor("Lena", trades, c).map((v) => [v.wallet, v.kind]);
    expect(got).toEqual([
      ["Lena", "launcher"],
      ["LenaTwo", "launcher"],
      ["Founder", "scrip"],
      ["FundedByLena", "linked-launcher"],
      ["FundedLikeLena", "linked-launcher"],
      ["LenasFriend", "linked-launcher"],
      ["ViaFriend", "linked-launcher"],
      ["FundedByScrip", "linked-scrip"],
      ["PaidByScrip", "linked-scrip"],
      ["ViaPaid", "linked-scrip"],
      ["Bot", "flipped"],
      ["First", "counted"],
      ["Second", "same-funder"],
      ["Fresh", "new"],
      ["Unread", "unchecked"],
      ["Real", "counted"],
    ]);
  });

  it("never lets a busy wallet link strangers, and says why a wallet counts", () => {
    const facts = new Map<string, WalletFacts>([
      ["A", old("Exchange")],
      ["B", old("Exchange")],
    ]);
    const c = ctx({ facts, contacts: new Map([["Lena", new Map([["Exchange", "withdrawal-sig"]])]]) });
    const v = verdictsFor("Lena", [buy("A", T0), buy("B", T0 + 1)], c);
    expect(v.map((x) => x.kind)).toEqual(["counted", "counted"]);
    expect(v[0]!.why).toBe("Its first transaction was 400 days before it bought, and nothing links it.");
  });

  it("reads a sniper in and out as exactly that, with the sale it rests on", () => {
    const c = ctx({ facts: new Map([["Sniper", old("Exchange")]]) });
    const [v] = verdictsFor("Lena", [buy("Sniper", T0 + 11), sell("Sniper", T0 + 45)], c);
    expect(v).toMatchObject({ kind: "flipped", why: "Sold 34 seconds after buying.", sig: `Sniper-sell-${T0 + 45}`, buys: 1, sells: 1 });
  });

  it("shows a wallet whose history is too long to read to its start as new only when what was read is young", () => {
    const busy: WalletFacts = { firstSig: "oldest-read", firstAt: T0 - 2 * DAY, complete: false, firstFunder: null };
    const aged: WalletFacts = { firstSig: "oldest-read", firstAt: T0 - 90 * DAY, complete: false, firstFunder: null };
    const since: WalletFacts = { firstSig: "oldest-read", firstAt: T0 + 5 * DAY, complete: false, firstFunder: null };
    const timeless: WalletFacts = { firstSig: "first", firstAt: null, complete: true, firstFunder: null };
    const c = ctx({ facts: new Map([["Busy", busy], ["Aged", aged], ["Since", since], ["Timeless", timeless]]) });
    const v = verdictsFor("Lena", [buy("Busy", T0), buy("Aged", T0 + 1), buy("Since", T0 + 2), buy("Timeless", T0 + 3)], c);
    const cap = COUNT_METHOD.historyCap.toLocaleString("en-US");
    expect(v.map((x) => [x.kind, x.why])).toEqual([
      ["new", `Over ${cap} transactions, the oldest read 2 days before it bought.`],
      ["counted", "An old wallet, and nothing links it."],
      ["new", `Over ${cap} transactions since it bought, so its age couldn’t be read.`],
      ["new", "Its first transaction carries no time on chain, so its age couldn’t be read."],
    ]);
  });

  it("counts people once across launches, and keeps new wallets apart from the count", () => {
    const facts = new Map<string, WalletFacts>([
      ["Real", old("Exchange")],
      ["Fresh", { firstSig: "f", firstAt: T0 - DAY, complete: true, firstFunder: "Exchange" }],
    ]);
    const c = ctx({ facts });
    const one = { pool: "P1", symbol: "ONE", name: null, stock: "QQQx", createdUnix: T0, trades: 2, verdicts: verdictsFor("Lena", [buy("Real", T0), buy("Fresh", T0 + 1)], c) };
    const two = { pool: "P2", symbol: "TWO", name: null, stock: "QQQx", createdUnix: T0, trades: 1, verdicts: verdictsFor("Mo", [buy("Real", T0 + 5)], { ...c, builderOf: new Map() }) };
    const quiet = { pool: "P3", symbol: "THREE", name: null, stock: "SPYx", createdUnix: T0, trades: 0, verdicts: [] };
    const t = totalsOf([one, two, quiet], 3);
    expect(t).toMatchObject({ launches: 3, builders: 3, traded: 2, trades: 3, buyers: 2, counted: 1, newWallets: 1 });
    expect(t.byKind.counted).toBe(2);
  });
});
