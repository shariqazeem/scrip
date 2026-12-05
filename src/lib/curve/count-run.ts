import "server-only";

import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { derivePoolAuthority as dammPoolAuthority } from "@meteora-ag/cp-amm-sdk";
import { deriveDbcPoolAuthority as dbcPoolAuthority } from "@meteora-ag/dynamic-bonding-curve-sdk";
import { type Connection, PublicKey } from "@solana/web3.js";
import { inArray } from "drizzle-orm";
import { db } from "@/lib/db";
import { receipts } from "@/lib/db/schema";
import { type Outcome, held, ok } from "@/lib/outcome";
import { cluster } from "@/lib/solana/cluster";
import { connection } from "@/lib/solana/connection";
import { FIRST_PROGRAM_ID, SCRIP_PROGRAM_ID } from "@/lib/solana/program";
import { type TxView, readTxViewsAll } from "@/lib/solana/tx-view";
import { SAVING_SERVICE, TEAM, TESTERS } from "@/lib/team";
import {
  COUNT_METHOD,
  type CountContext,
  type CountTotals,
  type LaunchCount,
  type SharedTx,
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
import { type ChainLaunch, launchesOnChain } from "./launches";

/**
 * THE COUNT, READ FROM THE CHAIN — the rounds behind /curve/count (`count.ts` holds the rules).
 *
 * A round reads every launch from outside the team and its pool's trades since the last round. Then
 * the signature lists of every launcher, every buyer and every first funder that isn't busy: two
 * wallets are tied when a transaction both lists hold was signed by one of them, so only the few
 * transactions two wallets share are ever read, never whole histories. A wallet's oldest signature
 * gives its age, and that one transaction its first funder. Scrip's own paying wallets are read in
 * full, because a token payment into a token account that already exists never names the receiving
 * wallet; their histories are short. What never changes is kept in
 * `var/curve-count-state.<cluster>.json`, so a later round lists only what is new; the result the page
 * shows is `var/curve-count.<cluster>.json`. Nothing here decides a verdict.
 *
 * It runs inside the web process, one round at a time, every call in turn and spaced, so the pages
 * people are reading keep the rest of the RPC's budget. A round that cannot read something stops and
 * keeps the last count: a count with a hole in it would be a wrong number.
 */

export type CountFile = {
  readonly version: 1;
  readonly method: number;
  /** Unix seconds: when the round that wrote this finished. */
  readonly at: number;
  readonly launches: ReadonlyArray<LaunchCount & { readonly builder: readonly string[] }>;
  readonly totals: CountTotals;
  /** What the round could not read in full, said on the page. */
  readonly notes: readonly string[];
};

/**
 * A wallet's signatures, newest first, at most `historyCap`. `oldest` is the oldest the first listing
 * reached: the wallet's first transaction when `complete`, else the oldest of the newest `historyCap`.
 */
type Hist = { newest: string | null; complete: boolean; oldest: { sig: string; at: number | null } | null; sigs: string[] };
type State = {
  version: 2;
  pools: Record<string, { newest: string | null; trades: Trade[] }>;
  hist: Record<string, Hist>;
  facts: Record<string, WalletFacts>;
  hubs: Record<string, { hub: boolean; at: number }>;
  /** Transactions two tracked wallets share, read once: who signed each. */
  shared: Record<string, SharedTx>;
  /** Scrip's paying wallets, read in full: whom each sent money to, with the transaction. */
  payers: Record<string, { newest: string | null; complete: boolean; paid: Record<string, string> }>;
};

const FRESH_SECONDS = 30 * 60;
const RETRY_AFTER_FAILURE_SECONDS = 5 * 60;
const HUB_RECHECK_SECONDS = 7 * 86_400;
const POOL_CAP = 10_000;
/** The most shared transactions read for one pair of wallets, newest first: one signed by either settles it. */
const SHARED_PER_PAIR = 50;
const SPACING_MS = 300;
const SAVE_EVERY_MS = 15_000;
const PAUSES_MS = [2_000, 5_000, 10_000] as const;
const REFUSED = /too many requests|rate limit|429|overloaded/i;

const dir = () => join(process.cwd(), "var");
const resultPath = () => join(dir(), `curve-count.${cluster()}.json`);
const statePath = () => join(dir(), `curve-count-state.${cluster()}.json`);

async function readJson<T>(path: string): Promise<T | null> {
  try {
    return JSON.parse(await readFile(path, "utf8")) as T;
  } catch {
    return null;
  }
}

async function writeJson(path: string, value: unknown): Promise<void> {
  await mkdir(dir(), { recursive: true });
  const t = `${path}.${process.pid}.tmp`;
  await writeFile(t, JSON.stringify(value));
  await rename(t, path);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let lastCall = 0;

/** One call in turn, spaced, asked again after a pause when the RPC refuses it. */
async function gently<T>(fn: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    const wait = lastCall + SPACING_MS - Date.now();
    if (wait > 0) await sleep(wait);
    lastCall = Date.now();
    try {
      return await fn();
    } catch (err) {
      const pause = PAUSES_MS[attempt];
      if (pause === undefined || !REFUSED.test(err instanceof Error ? err.message : String(err))) throw err;
      await sleep(pause);
    }
  }
}

type Listed = { signature: string; blockTime: number | null; err: unknown };

/**
 * An account's signatures newer than `until`, newest first, at most `cap`. `complete` says the listing
 * reached `until` or the account's first transaction, rather than the cap.
 */
async function listSince(conn: Connection, address: string, until: string | null, cap: number): Promise<{ sigs: Listed[]; complete: boolean }> {
  const key = new PublicKey(address);
  const sigs: Listed[] = [];
  let before: string | undefined;
  while (sigs.length < cap) {
    const limit = Math.min(1000, cap - sigs.length);
    const page = await gently(() => conn.getSignaturesForAddress(key, { before, until: until ?? undefined, limit }, "confirmed"));
    sigs.push(...page.map((p) => ({ signature: p.signature, blockTime: p.blockTime ?? null, err: p.err })));
    if (page.length < limit) return { sigs, complete: true };
    before = page[page.length - 1]!.signature;
  }
  return { sigs, complete: false };
}

/** Every one of these transactions, in the order given, or a thrown error: a hole is never skipped. */
async function readAll(conn: Connection, sigs: readonly string[]): Promise<TxView[]> {
  const out: TxView[] = [];
  for (let i = 0; i < sigs.length; i += 50) {
    const views = await gently(() => readTxViewsAll(conn, sigs.slice(i, i + 50)));
    for (const v of views) if (v) out.push(v);
  }
  return out;
}

function emptyState(): State {
  return { version: 2, pools: {}, hist: {}, facts: {}, hubs: {}, shared: {}, payers: {} };
}

/** The launches the count covers: every launch whose launcher isn't one of Scrip's wallets. */
function outside(launches: readonly ChainLaunch[], team: ReadonlySet<string>): ChainLaunch[] {
  return launches.filter((l) => !team.has(l.creator));
}

async function round(conn: Connection, say: (line: string) => void): Promise<Outcome<CountFile>> {
  const team = new Set<string>([...TEAM.keys(), ...TESTERS.keys()]);
  const loaded = await readJson<State>(statePath());
  const state = loaded?.version === 2 ? loaded : emptyState();
  let savedAt = Date.now();
  const save = async () => {
    await writeJson(statePath(), state);
    savedAt = Date.now();
  };
  const saveSoon = async () => {
    if (Date.now() - savedAt >= SAVE_EVERY_MS) await save();
  };
  const authorities = new Set([dbcPoolAuthority().toBase58(), dammPoolAuthority().toBase58()]);
  const scripPrograms = new Set([SCRIP_PROGRAM_ID.toBase58(), FIRST_PROGRAM_ID.toBase58()]);
  const now = Math.floor(Date.now() / 1000);
  const { historyCap } = COUNT_METHOD;

  const all = await launchesOnChain(conn);
  if (!all.ok) return all;
  const launches = outside(all.value, team);
  say(`${launches.length} launches from outside the team`);

  // ── every trade on every launch, since the last round ───────────────────────────────────
  for (const l of launches) {
    for (const pool of [l.pool, l.dammPool].filter((p): p is string => Boolean(p))) {
      const st = state.pools[pool] ?? { newest: null, trades: [] };
      const listed = await listSince(conn, pool, st.newest, POOL_CAP);
      if (!listed.complete) return held(`${l.symbol ?? "A launch"} has more than ${POOL_CAP.toLocaleString("en-US")} new transactions; nothing was counted, so nothing is skipped.`);
      const known = new Set(st.trades.map((t) => t.sig));
      const views = await readAll(conn, [...listed.sigs].reverse().filter((s) => !s.err).map((s) => s.signature));
      for (const v of views) {
        const t = tradeOf(v, l.baseMint, authorities);
        if (t && !known.has(t.sig)) st.trades.push(t);
      }
      st.newest = listed.sigs[0]?.signature ?? st.newest;
      state.pools[pool] = st;
    }
  }
  await save();

  const tradesOf = (l: ChainLaunch) => [l.pool, l.dammPool].flatMap((p) => (p ? (state.pools[p]?.trades ?? []) : []));
  const launchers = [...new Set(launches.map((l) => l.creator))];
  const buyers = [...new Set(launches.flatMap((l) => tradesOf(l).filter((t) => t.side === "buy" && !team.has(t.trader)).map((t) => t.trader)))];
  say(`${launches.reduce((n, l) => n + tradesOf(l).length, 0)} trades; ${launchers.length} launcher wallets, ${buyers.length} buyers outside the team`);

  /** A wallet's signature list, extended by what is new since the last round. */
  async function track(w: string): Promise<Hist> {
    const h = state.hist[w];
    const listed = await listSince(conn, w, h?.newest ?? null, historyCap);
    const fresh = listed.sigs.map((s) => s.signature);
    const last = listed.sigs[listed.sigs.length - 1];
    const next: Hist = h
      ? { newest: fresh[0] ?? h.newest, complete: h.complete, oldest: h.oldest, sigs: [...fresh, ...h.sigs].slice(0, historyCap) }
      : { newest: fresh[0] ?? null, complete: listed.complete, oldest: last ? { sig: last.signature, at: last.blockTime } : null, sigs: fresh };
    state.hist[w] = next;
    await saveSoon();
    return next;
  }

  /** Its age and first funder, read once: from its first transaction when the history reached it. */
  async function factsOf(w: string, h: Hist): Promise<void> {
    if (state.facts[w]) return;
    if (!h.oldest) {
      state.facts[w] = { firstSig: null, firstAt: null, complete: h.complete, firstFunder: null };
      return;
    }
    if (!h.complete) {
      state.facts[w] = { firstSig: h.oldest.sig, firstAt: h.oldest.at, complete: false, firstFunder: null };
      return;
    }
    const [first] = await readAll(conn, [h.oldest.sig]);
    if (!first) throw new Error(`the first transaction of ${w} could not be read`);
    state.facts[w] = { firstSig: h.oldest.sig, firstAt: h.oldest.at, complete: true, firstFunder: firstFunderOf(first, w) };
  }

  // ── launchers and buyers: their signatures, and each one's first transaction ─────────────
  for (const w of new Set([...launchers, ...buyers])) await factsOf(w, await track(w));
  await save();
  say("launchers' and buyers' histories listed");

  // ── their first funders: a busy one is never a link; the rest are tracked too ────────────
  const funders = new Set<string>();
  for (const w of [...launchers, ...buyers]) {
    const f = state.facts[w]?.firstFunder;
    if (f && !team.has(f)) funders.add(f);
  }
  for (const f of funders) {
    const seen = state.hubs[f];
    if (!seen || now - seen.at >= HUB_RECHECK_SECONDS) {
      const page = await gently(() => conn.getSignaturesForAddress(new PublicKey(f), { limit: COUNT_METHOD.hubTransactions }, "confirmed"));
      state.hubs[f] = { hub: isHub(page.map((p) => p.blockTime ?? 0)), at: now };
    }
    if (!state.hubs[f]!.hub) await track(f);
  }
  await save();
  say(`${funders.size} first funders, ${[...funders].filter((f) => state.hubs[f]?.hub).length} of them busy`);

  // ── ties: a transaction two lists share, signed by one of the two ────────────────────────
  const quiet = [...funders].filter((f) => !state.hubs[f]?.hub);
  const tracked = [...new Set([...launchers, ...buyers, ...quiet])];
  const pairs: Array<{ l: string; x: string; sigs: string[] }> = [];
  for (const l of launchers) {
    for (const x of tracked) {
      if (x === l) continue;
      const sigs = sharedSigs(state.hist[l]?.sigs ?? [], state.hist[x]?.sigs ?? []).slice(0, SHARED_PER_PAIR);
      if (sigs.length > 0) pairs.push({ l, x, sigs });
    }
  }
  const unread = [...new Set(pairs.flatMap((p) => p.sigs))].filter((s) => !state.shared[s]);
  say(`${pairs.length} pairs share a transaction; ${unread.length} shared transactions to read`);
  for (const v of await readAll(conn, unread)) state.shared[v.sig] = sharedOf(v);
  await save();
  const contacts = new Map<string, Map<string, string>>(launchers.map((l) => [l, new Map<string, string>()]));
  for (const p of pairs) {
    const tie = p.sigs.find((s) => {
      const tx = state.shared[s];
      return tx !== undefined && ties(tx, p.l, p.x);
    });
    if (tie) contacts.get(p.l)!.set(p.x, tie);
  }

  // ── whom Scrip's wallets ever sent money to (the saving service moves savers' own money) ─
  for (const p of team) {
    if (SAVING_SERVICE.has(p)) continue;
    const st = state.payers[p] ?? { newest: null, complete: false, paid: {} };
    const listed = await listSince(conn, p, st.newest, historyCap);
    say(`Scrip's wallet ${p.slice(0, 4)}…: ${listed.sigs.length} new transactions to read`);
    for (const v of await readAll(conn, [...listed.sigs].reverse().filter((s) => !s.err).map((s) => s.signature))) {
      for (const to of paidFrom(v, p, scripPrograms)) if (!(to in st.paid)) st.paid[to] = v.sig;
    }
    state.payers[p] = { newest: listed.sigs[0]?.signature ?? st.newest, complete: st.newest === null ? listed.complete : st.complete, paid: st.paid };
    await saveSoon();
  }
  await save();

  // ── the receipts Scrip's wallets paid (payments in stock, gifts, grants) ────────────────
  const scripReceipts = new Map<string, string>();
  try {
    const rows = await db.select({ sig: receipts.sig, recipient: receipts.recipient, payer: receipts.payer }).from(receipts).where(inArray(receipts.kind, ["pay", "gift", "grant", "vest"]));
    for (const r of rows) if (team.has(r.payer) && !scripReceipts.has(r.recipient)) scripReceipts.set(r.recipient, r.sig);
  } catch (err) {
    return held(`The receipts could not be read (${err instanceof Error ? err.message : String(err)}).`);
  }

  // ── the verdicts ─────────────────────────────────────────────────────────────────────────
  const facts = new Map(Object.entries(state.facts));
  const hubs = new Set(Object.entries(state.hubs).filter(([, h]) => h.hub).map(([a]) => a));
  const scripPaid = new Map<string, string>();
  for (const p of Object.values(state.payers)) for (const [to, sig] of Object.entries(p.paid)) if (!scripPaid.has(to)) scripPaid.set(to, sig);
  const builderOf = buildersOf(launchers, { facts, hubs, contacts });
  const ctx: CountContext = { team, facts, hubs, contacts, scripPaid, scripReceipts, builderOf };

  const counted = launches.map((l) => {
    const trades = tradesOf(l);
    const group = new Set(builderOf.get(l.creator) ?? [l.creator]);
    const builder = launches.filter((o) => o.pool !== l.pool && group.has(o.creator)).map((o) => o.symbol ?? `${o.pool.slice(0, 4)}…`);
    return { pool: l.pool, symbol: l.symbol, name: l.name, stock: l.stock, createdUnix: l.activationUnix || null, trades: trades.length, verdicts: verdictsFor(l.creator, trades, ctx), builder };
  });
  counted.sort((a, b) => b.trades - a.trades || (b.createdUnix ?? 0) - (a.createdUnix ?? 0));
  const builders = new Set(launchers.map((w) => (builderOf.get(w) ?? [w]).join(","))).size;

  const cap = historyCap.toLocaleString("en-US");
  const notes: string[] = [];
  const cappedBuyers = buyers.filter((w) => state.facts[w] && !state.facts[w]!.complete).length;
  if (cappedBuyers > 0) {
    notes.push(`${cappedBuyers} ${cappedBuyers === 1 ? "buyer’s history is" : "buyers’ histories are"} longer than ${cap} transactions, so where ${cappedBuyers === 1 ? "its" : "their"} first SOL came from wasn’t read.`);
  }
  const cappedTracked = tracked.filter((w) => state.hist[w] && !state.hist[w]!.complete).length;
  if (cappedTracked > 0) {
    notes.push(`${cappedTracked} ${cappedTracked === 1 ? "wallet has" : "wallets have"} more than ${cap} transactions; ${cappedTracked === 1 ? "its" : "their"} ties were read in the newest ${cap}.`);
  }

  const file: CountFile = { version: 1, method: COUNT_METHOD.version, at: Math.floor(Date.now() / 1000), launches: counted, totals: totalsOf(counted, builders), notes };
  await writeJson(resultPath(), file);
  return ok(file);
}

type Running = { promise: Promise<Outcome<CountFile>>; startedAt: number };
const g = globalThis as typeof globalThis & { __scripCountRound?: Running | null; __scripCountFailedAt?: number };

/**
 * Starts a round unless one is running; the same promise to every caller while it runs. `say` hears
 * each step (the command line prints them; the site stays quiet).
 */
export function countNow(conn: Connection = connection(), say: (line: string) => void = () => undefined): Promise<Outcome<CountFile>> {
  if (g.__scripCountRound) return g.__scripCountRound.promise;
  const promise = round(conn, say)
    .catch((err: unknown) => held(`The count stopped: ${err instanceof Error ? err.message : String(err)}`))
    .then((r) => {
      g.__scripCountRound = null;
      if (!r.ok) {
        g.__scripCountFailedAt = Math.floor(Date.now() / 1000);
        console.warn(`[curve count] ${r.why}`);
      }
      return r;
    });
  g.__scripCountRound = { promise, startedAt: Date.now() };
  return promise;
}

export type CountView = {
  readonly file: CountFile | null;
  /** A round is reading the chain now. */
  readonly counting: boolean;
  /** Whether the page should start one after it answers. */
  readonly due: boolean;
};

/** What the page shows: the last count, and whether a new one is due. Never reads the chain itself. */
export async function countView(): Promise<CountView> {
  const read = await readJson<CountFile>(resultPath());
  const file = read && read.method === COUNT_METHOD.version ? read : null;
  const now = Math.floor(Date.now() / 1000);
  const counting = Boolean(g.__scripCountRound);
  const failedRecently = (g.__scripCountFailedAt ?? 0) > now - RETRY_AFTER_FAILURE_SECONDS;
  const stale = !file || now - file.at >= FRESH_SECONDS;
  return { file, counting, due: stale && !counting && !failedRecently };
}
