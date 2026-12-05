import type { TxView } from "@/lib/solana/tx-view";

/**
 * WHO REALLY BOUGHT — the strict count behind /curve/count, written on 5 December 2026, before any
 * new trade (the plan's fix 5). A launch isn't activity; a buyer is.
 *
 * Every wallet that bought a launch from outside the team is read from Solana and given exactly one
 * verdict, the first of these that applies:
 *
 *   1. the launcher: the wallet that launched it, or another wallet of the same builder;
 *   2. Scrip's: one of Scrip's own wallets or a paid tester (`lib/team.ts`, listed on /security);
 *   3. linked to the launcher: its first SOL came from the builder, or from the wallet that first
 *      funded the builder, or from a wallet the builder deals with; or one of them signed a
 *      transaction that names the other;
 *   4. linked to Scrip: its first SOL came from Scrip's wallets or from a wallet Scrip paid; Scrip's
 *      wallets sent it money; or it holds a receipt Scrip paid;
 *   5. in and out: it sold within two minutes of buying;
 *   6. funded with another buyer: its first SOL came from the wallet that funded a buyer of the
 *      same launch counted before it (wallets funded together count once);
 *   7. new: its first transaction was less than three weeks before it bought. Shown apart, never
 *      thrown away;
 *   8. counted.
 *
 * A wallet whose history could not be read this round is "not checked yet", never counted. A busy
 * wallet (a thousand transactions inside a week: an exchange, a market maker) is never a link by
 * itself, because it funds strangers by the thousand. Every verdict carries the transaction it rests
 * on, so a stranger can check it. Pure: the reads are in `count-run.ts`.
 */

export const COUNT_METHOD = {
  /** Written before any new trade; a change to the rules is a new version, dated. */
  version: 1,
  writtenUnix: 1_796_428_800, // 5 Dec 2026, 00:00 UTC
  /** A sale this soon after a buy is a trade in and out, not a holder. */
  flipSeconds: 120,
  /** A wallet younger than this when it first bought is shown apart. */
  newWalletDays: 21,
  /** A wallet with this many transactions inside `hubDays` funds strangers: never a link alone. */
  hubTransactions: 1_000,
  hubDays: 7,
  /** The most of one wallet's history read, newest first. */
  historyCap: 5_000,
} as const;

const DAY = 86_400;

/** One trade on a launch's pool: who, which way, how much of the token, when. */
export type Trade = {
  readonly sig: string;
  readonly at: number;
  readonly trader: string;
  readonly side: "buy" | "sell";
  /** Base units of the launch's token, as a decimal string so it survives JSON. */
  readonly baseRaw: string;
};

/**
 * The trade a transaction made on a pool, or null when it made none.
 *
 * The trader is the owner whose balance of the launch's token moved most, the pool's own authorities
 * left out; the pool's side has to move the other way, so a transfer that merely names the pool, a
 * fee claim (fees are in the stock) or the graduation (pool to pool, both authorities) is no trade.
 * A route through an aggregator nets out inside the transaction, so the trader is the person.
 */
export function tradeOf(v: TxView, baseMint: string, authorities: ReadonlySet<string>): Trade | null {
  if (v.err) return null;
  const owners = new Map<number, string>();
  for (const b of [...v.preTokenBalances, ...v.postTokenBalances]) if (b.mint === baseMint && b.owner) owners.set(b.accountIndex, b.owner);
  const delta = new Map<string, bigint>();
  for (const [i, owner] of owners) {
    const pre = v.preTokenBalances.find((b) => b.accountIndex === i && b.mint === baseMint);
    const post = v.postTokenBalances.find((b) => b.accountIndex === i && b.mint === baseMint);
    const d = BigInt(post?.uiTokenAmount.amount ?? "0") - BigInt(pre?.uiTokenAmount.amount ?? "0");
    delta.set(owner, (delta.get(owner) ?? 0n) + d);
  }
  let pool = 0n;
  let trader: string | null = null;
  let most = 0n;
  for (const [owner, d] of delta) {
    if (authorities.has(owner)) {
      pool += d;
      continue;
    }
    const size = d < 0n ? -d : d;
    if (size > most) {
      most = size;
      trader = owner;
    }
  }
  if (!trader || most === 0n) return null;
  const d = delta.get(trader)!;
  if (pool === 0n || pool > 0n === d > 0n) return null;
  return { sig: v.sig, at: v.blockTime, trader, side: d > 0n ? "buy" : "sell", baseRaw: (d < 0n ? -d : d).toString() };
}

/** Who paid for a wallet's first transaction, when it wasn't the wallet: where its first SOL came from. */
export function firstFunderOf(first: TxView, wallet: string): string | null {
  const payer = first.signers[0] ?? first.keys[0] ?? null;
  return payer && payer !== wallet ? payer : null;
}

/** What the count keeps of a transaction two wallets share: who signed it. */
export type SharedTx = { readonly signers: readonly string[] };

export function sharedOf(v: TxView): SharedTx {
  // A failed transaction moved nothing, so it ties nobody.
  return { signers: v.err ? [] : [...v.signers] };
}

/**
 * Whether a transaction that names both wallets ties them: one of them signed it. So a payment
 * between two people links them, and a stranger's spam that names a hundred wallets links none.
 */
export function ties(tx: SharedTx, a: string, b: string): boolean {
  return tx.signers.includes(a) || tx.signers.includes(b);
}

/** The signatures two wallets' histories share, newest first (both lists are newest first). */
export function sharedSigs(a: readonly string[], b: readonly string[]): string[] {
  const [small, large] = a.length <= b.length ? [a, b] : [b, a];
  const inSmall = new Set(small);
  return large.filter((s) => inSmall.has(s));
}

/**
 * Who a payer sent money to in one transaction: the accounts whose SOL rose, and the owners whose
 * tokens rose, in a transaction the payer signed that does not run Scrip's program. Scrip's own
 * transactions (a save, a match, a payment in stock) move a person's own money or are written as
 * receipts, which are read from the receipts instead.
 */
export function paidFrom(v: TxView, payer: string, scripPrograms: ReadonlySet<string>): string[] {
  if (v.err || !v.signers.includes(payer)) return [];
  if ([...v.instructions, ...v.inner].some((ix) => scripPrograms.has(ix.programId))) return [];
  const out = new Set<string>();
  v.keys.forEach((k, i) => {
    if (k !== payer && (v.postBalances[i] ?? 0) > (v.preBalances[i] ?? 0)) out.add(k);
  });
  for (const post of v.postTokenBalances) {
    if (!post.owner || post.owner === payer) continue;
    const pre = v.preTokenBalances.find((b) => b.accountIndex === post.accountIndex);
    if (BigInt(post.uiTokenAmount.amount) > BigInt(pre?.uiTokenAmount.amount ?? "0")) out.add(post.owner);
  }
  return [...out];
}

/** A wallet so busy it funds strangers: its newest thousand transactions fit inside a week. */
export function isHub(newestTimes: readonly number[]): boolean {
  const { hubTransactions, hubDays } = COUNT_METHOD;
  if (newestTimes.length < hubTransactions) return false;
  const newest = newestTimes[0] ?? 0;
  const thousandth = newestTimes[hubTransactions - 1] ?? 0;
  return newest - thousandth < hubDays * DAY;
}

/** What one wallet's oldest transaction says about it. */
export type WalletFacts = {
  /** The oldest transaction read, and its time. */
  readonly firstSig: string | null;
  readonly firstAt: number | null;
  /** Whether that is the first transaction the wallet ever made (its history fit under the cap). */
  readonly complete: boolean;
  /** Who paid for it, when not the wallet: where its first SOL came from. Null when unknown. */
  readonly firstFunder: string | null;
};

/** Everything the verdicts read, gathered from the chain and the receipts by `count-run.ts`. */
export type CountContext = {
  /** Scrip's wallets and paid testers. */
  readonly team: ReadonlySet<string>;
  readonly facts: ReadonlyMap<string, WalletFacts>;
  /** Busy wallets: never a link by themselves. */
  readonly hubs: ReadonlySet<string>;
  /** Each launcher wallet → the wallets it shares a transaction with that one of them signed (`ties`), each with that transaction. */
  readonly contacts: ReadonlyMap<string, ReadonlyMap<string, string>>;
  /** Wallets Scrip's wallets sent money to (`paidFrom`), each with the transaction. */
  readonly scripPaid: ReadonlyMap<string, string>;
  /** Wallets holding a receipt a Scrip wallet paid, each with the receipt's transaction. */
  readonly scripReceipts: ReadonlyMap<string, string>;
  /** Every launcher wallet → all the wallets of its builder (`buildersOf`). */
  readonly builderOf: ReadonlyMap<string, readonly string[]>;
};

/**
 * Launcher wallets that are one builder: one signed a transaction naming the other, one first funded
 * the other, or both were first funded by the same wallet that isn't busy. Every launcher wallet maps
 * to its builder's wallets, sorted; a builder of one maps to itself.
 */
export function buildersOf(
  launchers: readonly string[],
  ctx: Pick<CountContext, "facts" | "hubs" | "contacts">,
): Map<string, string[]> {
  const ws = [...new Set(launchers)];
  const parent = new Map(ws.map((w) => [w, w]));
  const find = (w: string): string => {
    let r = w;
    while (parent.get(r) !== r) r = parent.get(r)!;
    parent.set(w, r);
    return r;
  };
  const tied = (a: string, b: string): boolean => {
    if (ctx.contacts.get(a)?.has(b) || ctx.contacts.get(b)?.has(a)) return true;
    const fa = ctx.facts.get(a)?.firstFunder ?? null;
    const fb = ctx.facts.get(b)?.firstFunder ?? null;
    if (fa === b || fb === a) return true;
    return fa !== null && fa === fb && !ctx.hubs.has(fa);
  };
  for (let i = 0; i < ws.length; i++) {
    for (let j = i + 1; j < ws.length; j++) {
      if (tied(ws[i]!, ws[j]!)) parent.set(find(ws[i]!), find(ws[j]!));
    }
  }
  const groups = new Map<string, string[]>();
  for (const w of ws) {
    const r = find(w);
    groups.set(r, [...(groups.get(r) ?? []), w]);
  }
  const out = new Map<string, string[]>();
  for (const g of groups.values()) {
    const sorted = [...g].sort();
    for (const w of g) out.set(w, sorted);
  }
  return out;
}

export type VerdictKind = "launcher" | "scrip" | "linked-launcher" | "linked-scrip" | "flipped" | "same-funder" | "new" | "unchecked" | "counted";

export type BuyerVerdict = {
  readonly wallet: string;
  readonly kind: VerdictKind;
  /** What the chain shows, in a sentence a stranger reads. */
  readonly why: string;
  /** The transaction it rests on, when one does. */
  readonly sig: string | null;
  readonly firstBuyAt: number;
  readonly buys: number;
  readonly sells: number;
};

const days = (s: number) => Math.max(0, Math.floor(s / DAY));
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * Every buyer of one launch, in the order they first bought, each with its one verdict.
 * `trades` is the launch's whole history; `creator` the wallet that launched it.
 */
export function verdictsFor(creator: string, trades: readonly Trade[], ctx: CountContext): BuyerVerdict[] {
  const { flipSeconds, newWalletDays, historyCap } = COUNT_METHOD;
  const sorted = [...trades].sort((a, b) => a.at - b.at || a.sig.localeCompare(b.sig));
  const byWallet = new Map<string, Trade[]>();
  for (const t of sorted) byWallet.set(t.trader, [...(byWallet.get(t.trader) ?? []), t]);
  const buyers = [...byWallet.entries()].filter(([, ts]) => ts.some((t) => t.side === "buy"));

  const group = new Set(ctx.builderOf.get(creator) ?? [creator]);
  const groupFunders = new Set<string>();
  for (const w of group) {
    const f = ctx.facts.get(w)?.firstFunder;
    if (f && !ctx.hubs.has(f) && !group.has(f)) groupFunders.add(f);
  }
  const groupContacts = new Map<string, string>();
  for (const w of group) for (const [c, sig] of ctx.contacts.get(w) ?? []) if (!groupContacts.has(c)) groupContacts.set(c, sig);

  const seenFunders = new Set<string>();
  const out: BuyerVerdict[] = [];
  for (const [wallet, ts] of buyers) {
    const firstBuy = ts.find((t) => t.side === "buy")!;
    const base = { wallet, firstBuyAt: firstBuy.at, buys: ts.filter((t) => t.side === "buy").length, sells: ts.filter((t) => t.side === "sell").length };
    const verdict = (kind: VerdictKind, why: string, sig: string | null): BuyerVerdict => ({ ...base, kind, why, sig });
    const facts = ctx.facts.get(wallet) ?? null;
    const f = facts?.firstFunder ?? null;
    const busy = f !== null && ctx.hubs.has(f);

    if (group.has(wallet)) {
      out.push(verdict("launcher", wallet === creator ? "The wallet that launched it." : "Another wallet of the same builder.", firstBuy.sig));
      continue;
    }
    if (ctx.team.has(wallet)) {
      out.push(verdict("scrip", "One of Scrip’s own wallets.", firstBuy.sig));
      continue;
    }
    if (f && group.has(f)) {
      out.push(verdict("linked-launcher", "Its first SOL came from the launcher’s wallet.", facts?.firstSig ?? null));
      continue;
    }
    if (f && groupFunders.has(f)) {
      out.push(verdict("linked-launcher", "Its first SOL came from the wallet that first funded the launcher.", facts?.firstSig ?? null));
      continue;
    }
    const met = groupContacts.get(wallet);
    if (met) {
      out.push(verdict("linked-launcher", "It’s in a transaction with the launcher’s wallet.", met));
      continue;
    }
    const metFunder = f && !busy ? groupContacts.get(f) : undefined;
    if (metFunder) {
      out.push(verdict("linked-launcher", "Its first SOL came from a wallet in a transaction with the launcher’s.", metFunder));
      continue;
    }
    if (f && ctx.team.has(f)) {
      out.push(verdict("linked-scrip", "Its first SOL came from one of Scrip’s wallets.", facts?.firstSig ?? null));
      continue;
    }
    const paid = ctx.scripPaid.get(wallet) ?? ctx.scripReceipts.get(wallet);
    if (paid) {
      out.push(verdict("linked-scrip", ctx.scripPaid.has(wallet) ? "Scrip’s wallet sent it money." : "It holds a receipt Scrip paid.", paid));
      continue;
    }
    const paidFunder = f && !busy ? ctx.scripPaid.get(f) : undefined;
    if (paidFunder) {
      out.push(verdict("linked-scrip", "Its first SOL came from a wallet Scrip paid.", paidFunder));
      continue;
    }
    let flip: { seconds: number; sig: string } | null = null;
    for (const s of ts) {
      if (s.side !== "sell") continue;
      const before = ts.filter((b) => b.side === "buy" && b.at <= s.at && s.at - b.at <= flipSeconds);
      if (before.length > 0) {
        flip = { seconds: s.at - before[before.length - 1]!.at, sig: s.sig };
        break;
      }
    }
    if (flip) {
      out.push(verdict("flipped", `Sold ${plural(flip.seconds, "second")} after buying.`, flip.sig));
      continue;
    }
    if (!facts) {
      out.push(verdict("unchecked", "Its history couldn’t be read this round. It isn’t counted until it is.", null));
      continue;
    }
    if (f && !busy && seenFunders.has(f)) {
      out.push(verdict("same-funder", "Its first SOL came from the wallet that funded another buyer. Counted once.", facts.firstSig));
      continue;
    }
    if (f && !busy) seenFunders.add(f);
    const age = facts.firstAt === null ? null : firstBuy.at - facts.firstAt;
    if (age === null || age < newWalletDays * DAY) {
      // Shown apart whenever its age can't be shown to be three weeks or more.
      const cap = historyCap.toLocaleString("en-US");
      const why =
        age === null
          ? "Its first transaction carries no time on chain, so its age couldn’t be read."
          : facts.complete
            ? `Its first transaction was ${plural(days(age), "day")} before it bought.`
            : age >= 0
              ? `Over ${cap} transactions, the oldest read ${plural(days(age), "day")} before it bought.`
              : `Over ${cap} transactions since it bought, so its age couldn’t be read.`;
      out.push(verdict("new", why, facts.firstSig));
      continue;
    }
    out.push(verdict("counted", facts.complete ? `Its first transaction was ${plural(days(age ?? 0), "day")} before it bought, and nothing links it.` : "An old wallet, and nothing links it.", firstBuy.sig));
  }
  return out;
}

export type LaunchCount = {
  readonly pool: string;
  readonly symbol: string | null;
  readonly name: string | null;
  readonly stock: string;
  readonly createdUnix: number | null;
  readonly trades: number;
  readonly verdicts: readonly BuyerVerdict[];
};

export type CountTotals = {
  readonly launches: number;
  readonly builders: number;
  readonly traded: number;
  readonly trades: number;
  /** Distinct wallets that bought any launch. */
  readonly buyers: number;
  /** Distinct wallets counted on at least one launch. */
  readonly counted: number;
  /** Distinct wallets new on at least one launch and counted on none: shown apart. */
  readonly newWallets: number;
  /** Per verdict, distinct (launch, wallet) pairs. */
  readonly byKind: Readonly<Record<VerdictKind, number>>;
};

export function totalsOf(launches: readonly LaunchCount[], builders: number): CountTotals {
  const byKind: Record<VerdictKind, number> = { launcher: 0, scrip: 0, "linked-launcher": 0, "linked-scrip": 0, flipped: 0, "same-funder": 0, new: 0, unchecked: 0, counted: 0 };
  const buyers = new Set<string>();
  const counted = new Set<string>();
  const fresh = new Set<string>();
  for (const l of launches) {
    for (const v of l.verdicts) {
      byKind[v.kind] += 1;
      buyers.add(v.wallet);
      if (v.kind === "counted") counted.add(v.wallet);
      if (v.kind === "new") fresh.add(v.wallet);
    }
  }
  for (const w of counted) fresh.delete(w);
  return {
    launches: launches.length,
    builders,
    traded: launches.filter((l) => l.trades > 0).length,
    trades: launches.reduce((s, l) => s + l.trades, 0),
    buyers: buyers.size,
    counted: counted.size,
    newWallets: fresh.size,
    byKind,
  };
}
