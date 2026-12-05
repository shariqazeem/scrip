/**
 * THE COUNT, NOW — runs one round of /curve/count's strict count and prints it (`src/lib/curve/count.ts`
 * holds the rules, `count-run.ts` the reads). Read-only on chain: it signs nothing and sends nothing. It
 * writes the same files the site reads (`var/curve-count.<cluster>.json` and its state), so the page
 * shows this round at once. For Monday's numbers, or to see a new launch's buyers without waiting.
 *
 *   NEXT_PUBLIC_SOLANA_CLUSTER=mainnet-beta npx tsx --conditions=react-server scripts/curve-count.ts [--rpc URL]
 *
 * Without --rpc it reads through the site's own endpoint (NEXT_PUBLIC_SOLANA_RPC, else Solana's public one).
 */
import { countNow } from "@/lib/curve/count-run";
import { cluster, rpcUrl } from "@/lib/solana/cluster";
import { makeConnection } from "@/lib/solana/make-connection";

function flag(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function main() {
  const conn = makeConnection(flag("rpc") ?? rpcUrl());
  console.log(`Counting on ${cluster()}…`);
  const started = Date.now();
  const got = await countNow(conn, (line) => console.log(`  ${Math.round((Date.now() - started) / 1000)} s · ${line}`));
  if (!got.ok) {
    console.error(`Not counted: ${got.why}`);
    process.exit(1);
  }
  const f = got.value;
  const t = f.totals;
  console.log(`Counted in ${Math.round((Date.now() - started) / 1000)} s, at ${new Date(f.at * 1000).toISOString()}`);
  console.log(`${t.launches} launches from outside the team (${t.builders} builders), ${t.traded} with a trade, ${t.trades} trades`);
  console.log(`${t.buyers} wallets bought · ${t.counted} counted · ${t.newWallets} new, shown apart`);
  console.log("By verdict:", JSON.stringify(t.byKind));
  for (const l of f.launches) {
    if (l.trades === 0) continue;
    console.log(`\n${l.symbol ?? l.pool} (${l.stock}) · ${l.trades} trades${l.builder.length ? ` · same builder as ${l.builder.join(", ")}` : ""}`);
    for (const v of l.verdicts) console.log(`  ${v.wallet}  ${v.kind.padEnd(15)} ${v.why}${v.sig ? `  ${v.sig}` : ""}`);
  }
  const quiet = f.launches.filter((l) => l.trades === 0).map((l) => l.symbol ?? l.pool);
  if (quiet.length) console.log(`\nNo trade yet: ${quiet.join(", ")}`);
  for (const n of f.notes) console.log(`Note: ${n}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
