import { assetByMint } from "@/lib/assets/registry";
import type { LiveArrival } from "@/lib/book/live-types";
import type { receipts } from "@/lib/db/schema";
import { bps, cap, dateUTC, measuresOn, short, stampUTC, unitsFromRaw, usdc } from "@/lib/format";
import { nameOf } from "@/lib/save/names";
import { startedWith } from "@/lib/start/memo";
import { walletTag } from "@/lib/team";
import { measuredReading } from "@/lib/keep-rate";
import { type StubSection, Stub } from "./stub";

type Row = typeof receipts.$inferSelect;

/** A cached receipt row, as the plain shape the live screen polls. */
export type AssetLabel = { readonly mint: string; readonly symbol: string; readonly decimals: number };

export function rowToArrival(r: Row, resolve?: (mint: string) => AssetLabel | null | undefined): LiveArrival {
  const a = assetByMint(r.asset) ?? resolve?.(r.asset) ?? null;
  return {
    id: r.id,
    sig: r.sig,
    kind: r.kind as LiveArrival["kind"],
    basisUsdc: String(r.basisUsdc),
    paidUsdc: String(r.paidUsdc),
    rateBps: r.rateBps,
    amountRaw: String(r.amountRaw),
    asset: r.asset,
    symbol: a?.symbol ?? null,
    decimals: a?.decimals ?? null,
    settledUnix: r.settledUnix,
    reason: r.reason,
    payer: r.payer,
    measured7dAt: r.measured7dAt,
    measured7dRaw: String(r.measured7dRaw),
    measured30dAt: r.measured30dAt,
    measured30dRaw: String(r.measured30dRaw),
    atStart: r.kind === "sweep" && startedWith(r.attributedJson),
  };
}

/** Units for an arrival: through the registry's decimals, or raw and labelled when unknown. */
export function arrivalUnits(a: LiveArrival): { units: string; symbol: string } {
  if (a.decimals !== null && a.symbol) return { units: unitsFromRaw(BigInt(a.amountRaw), a.decimals), symbol: a.symbol };
  return { units: BigInt(a.amountRaw).toLocaleString("en-US"), symbol: `raw · ${short(a.asset)}` };
}

/**
 * "Held after 7 days", in words: Yes when all of it was still in the wallet the day the program
 * measured it, the share when part was, No when none was; before that, the day it is measured.
 */
export function heldWords(at: number, balanceRaw: string | bigint, amountRaw: string | bigint, dueUnix: number): { v: string; tone: "ok" | "warn" | "muted" } {
  if (!at) return { v: measuresOn(dueUnix), tone: "muted" };
  const bal = BigInt(balanceRaw);
  const m = measuredReading(bal, BigInt(amountRaw));
  if (m.tone === "ok") return { v: `Yes, on ${dateUTC(at)}`, tone: "ok" };
  return { v: bal === 0n ? `No, on ${dateUTC(at)}` : `${cap(m.share ?? "part of it")}, on ${dateUTC(at)}`, tone: "warn" };
}

/**
 * A stub from an arrival — for the landing, the ledger, the home screen and the public page,
 * where the cache is the source of speed and every row mirrors an account anyone can open.
 */
export function StubFromArrival({
  a,
  handle,
  compact = true,
  printing = false,
  showHeld = false,
  team = false,
}: {
  a: LiveArrival;
  handle?: string | null;
  compact?: boolean;
  printing?: boolean;
  showHeld?: boolean;
  /** The recipient is the team's own wallet or a paid tester's (src/lib/team.ts): say so on the stub. */
  team?: "team" | "paid tester" | boolean;
}) {
  const { units, symbol } = arrivalUnits(a);
  const isSweep = a.kind === "sweep";
  const sections: StubSection[] = [];
  if (a.match) {
    const matched = a.decimals !== null ? unitsFromRaw(BigInt(a.match.amountRaw), a.decimals) : a.match.amountRaw;
    sections.push({ rows: [{ k: `Added by ${a.match.by}`, v: `${usdc(BigInt(a.match.usdc))} → ${matched} ${symbol}`, tone: "ok" }] });
  }
  if (showHeld) {
    sections.push({
      rows: [
        { k: "Held after 7 days", ...heldWords(a.measured7dAt, a.measured7dRaw, a.amountRaw, a.settledUnix + 7 * 86_400) },
        { k: "Held after 30 days", ...heldWords(a.measured30dAt, a.measured30dRaw, a.amountRaw, a.settledUnix + 30 * 86_400) },
      ],
    });
  }
  const paid = BigInt(a.paidUsdc);
  const basis = BigInt(a.basisUsdc);
  const name = a.symbol ? nameOf(a.symbol) : symbol;
  const kindWord = a.kind === "gift" ? "A gift, claimed" : a.kind === "grant" ? "Granted, vesting" : a.kind === "vest" ? "Vested" : "Paid in stock";
  if (!isSweep && a.reason) sections.unshift({ rows: [{ k: "For", v: `“${a.reason}”` }] });
  return (
    <Stub
      href={`/receipt/${a.sig}`}
      compact={compact}
      printing={printing}
      kicker={isSweep ? "Saved automatically" : kindWord}
      landed={
        isSweep ? (
          <>
            <strong>{usdc(basis)}</strong> {a.atStart ? "at the start" : "paid in"}
          </>
        ) : (
          <>
            <strong>{usdc(paid)}</strong> {a.kind === "vest" ? "vested" : "paid"}
          </>
        )
      }
      became={isSweep ? `${bps(a.rateBps)} became` : kindWord}
      dollars={paid > 0n ? usdc(paid) : undefined}
      name={name}
      mint={a.asset}
      slab={
        isSweep && basis > 0n && a.rateBps > 0
          ? {
              record: {
                id: a.sig,
                paidUsd: Number(basis) / 1e6,
                rate: a.rateBps / 10_000,
                added: a.match ? { usd: Number(a.match.usdc) / 1e6, by: a.match.by } : null,
              },
              label: a.atStart ? "At the start" : "Paid in",
              amount: usdc(basis),
            }
          : undefined
      }
      whole={!isSweep && paid > 0n ? { label: a.kind === "vest" ? "Vested" : a.kind === "grant" ? "Granted" : a.kind === "gift" ? "A gift" : "Paid", amount: usdc(paid) } : undefined}
      units={units}
      symbol={symbol}
      when={stampUTC(a.settledUnix)}
      where={handle ? "in" : undefined}
      whereName={handle ? `@${handle}’s wallet` : undefined}
      sections={sections}
      tag={team === true ? "team" : team || undefined}
    />
  );
}

/** The same, from a database row. */
export function StubFromRow(props: { row: Row; handle?: string | null; compact?: boolean; printing?: boolean; showHeld?: boolean; resolve?: (mint: string) => AssetLabel | null | undefined }) {
  return <StubFromArrival a={rowToArrival(props.row, props.resolve)} handle={props.handle} compact={props.compact} printing={props.printing} showHeld={props.showHeld} team={walletTag(props.row.recipient)} />;
}
