"use client";

import { useState } from "react";
import { Check, TriangleAlert } from "lucide-react";
import { findAccount, fromBase64, signAndSend } from "@/lib/wallet/client";

/**
 * One of Scrip's own test wallets, emptied into the founder's in one approval: its empty token
 * accounts closed, any USDC or stock moved, every lamport sent (`/api/empty/tx`). Settings shows it
 * only to a team wallet that is not the founder's, and the route refuses anyone else.
 */
export function EmptyTestWallet({ owner }: { owner: string }) {
  const [busy, setBusy] = useState(false);
  const [why, setWhy] = useState<string | null>(null);
  const [sig, setSig] = useState<string | null>(null);

  async function go() {
    setBusy(true);
    setWhy(null);
    try {
      const prep = await fetch("/api/chain/prepare", { cache: "no-store" });
      const chain = prep.ok ? ((await prep.json()) as { cluster: string }) : null;
      if (!chain) return setWhy("Could not reach the chain. Nothing was sent.");
      const res = await fetch("/api/empty/tx", { method: "POST" });
      const j = (await res.json()) as { transactionBase64?: string; error?: string };
      if (!res.ok || !j.transactionBase64) return setWhy(j.error ?? "The transaction could not be built. Nothing was sent.");
      const found = findAccount(owner);
      if (!found) return setWhy("This wallet is not connected in this browser.");
      const out = await signAndSend(found.wallet, found.account, fromBase64(j.transactionBase64), chain.cluster);
      if (!out.ok) return setWhy(out.why ?? "The wallet did not send it. Nothing was sent.");
      setSig(out.value);
    } finally {
      setBusy(false);
    }
  }

  if (sig) {
    return (
      <div className="sp-close is-done">
        <p className="sp-why is-ok">
          <Check size={14} strokeWidth={2} aria-hidden /> Sent. This test wallet is empty.{" "}
          <a href={`https://solscan.io/tx/${sig}`} target="_blank" rel="noreferrer">
            See it on Solscan
          </a>
        </p>
      </div>
    );
  }
  return (
    <div className="sp-close">
      <p className="sp-close-say">
        A test wallet of Scrip&rsquo;s own. This closes its empty token accounts, moves any USDC or
        stock, and sends every lamport to the founder&rsquo;s wallet, in one approval.
      </p>
      <button type="button" className="sp-action" disabled={busy} onClick={() => void go()}>
        {busy ? "Approve in your wallet…" : "Empty this test wallet into the founder’s"}
      </button>
      {why ? (
        <p className="sp-why is-err">
          <TriangleAlert size={14} strokeWidth={2} aria-hidden /> {why}
        </p>
      ) : null}
    </div>
  );
}
