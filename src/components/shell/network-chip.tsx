import { MAINNET_PAUSED } from "@/lib/paused";
import { clusterConfig } from "@/lib/solana/cluster";

/**
 * Names the settlement cluster. A devnet build is labelled as such, in `--warn`, because a
 * devnet balance is a real on-chain number worth nothing and a product that lets that read as
 * money is lying in the corner of every screen. Mainnet while it is paused (`lib/paused.ts`) wears
 * the same colour and says so.
 *
 * It is a stamp, like EXAMPLE and REAL SAVE. The mark beside it is deliberately NOT green: green
 * means a settled payment here, and a network status light is not a money outcome.
 */
export function NetworkChip() {
  const { label, isMainnet } = clusterConfig();
  const paused = isMainnet && MAINNET_PAUSED;
  const text = paused ? "Mainnet paused" : label;
  return (
    <span className={`ctx-pill${isMainnet && !paused ? "" : " is-test"}`} title={text}>
      <span className="ctx-dot" aria-hidden />
      {text}
    </span>
  );
}
