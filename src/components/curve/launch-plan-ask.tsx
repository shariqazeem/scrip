"use client";

import { useState } from "react";
import { Check, TriangleAlert } from "lucide-react";
import { ConnectWallet } from "@/components/auth/connect";
import { CutButton } from "@/components/brand/cut-button";
import "@/components/plan/plan.css";

const day = (unix: number) => new Date(unix * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

/**
 * ASK FOR A LAUNCH'S OWN PLAN — on a launch's page, while its savers' share goes to its stock's
 * Plan. Only the wallet that launched it can ask, signed in (`/api/curve/plan-ask`); everyone sees
 * that it asked. A person opens every Plan by hand, so the copy promises a reading, never a date.
 */
export function LaunchPlanAsk({
  pool,
  symbol,
  stockName,
  askedAt,
  signedIn,
  isLauncher,
}: {
  pool: string;
  symbol: string;
  stockName: string;
  askedAt: number | null;
  signedIn: boolean;
  isLauncher: boolean;
}) {
  const [at, setAt] = useState<number | null>(askedAt);
  const [busy, setBusy] = useState(false);
  const [why, setWhy] = useState<string | null>(null);

  async function ask() {
    setBusy(true);
    setWhy(null);
    try {
      const res = await fetch("/api/curve/plan-ask", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ pool }) });
      const j = (await res.json().catch(() => ({}))) as { askedAt?: number; error?: string };
      if (res.ok && j.askedAt) setAt(j.askedAt);
      else setWhy(j.error ?? "That did not go through. Try again in a moment.");
    } catch {
      setWhy("Scrip could not be reached. Try again in a moment.");
    } finally {
      setBusy(false);
    }
  }

  if (at) {
    return (
      <p className="sp-planask-done" role="status">
        <Check size={16} strokeWidth={2} aria-hidden /> Its launcher asked for a Plan of its own on {day(at)}. A person reads every ask and opens it by hand;
        until then the savers&rsquo; share goes to the {stockName} Plan.
      </p>
    );
  }
  if (isLauncher) {
    return (
      <>
        <div className="sp-plan-join-act">
          <CutButton type="button" disabled={busy} onClick={() => void ask()}>
            {busy ? "Asking…" : `Ask for ${symbol}’s own Plan`}
          </CutButton>
        </div>
        {why ? (
          <p className="sp-why">
            <TriangleAlert size={14} strokeWidth={2} aria-hidden /> {why}
          </p>
        ) : null}
      </>
    );
  }
  if (!signedIn) {
    return (
      <div className="sp-plan-join-act">
        <p className="sp-planm-p">Launched it? Sign in with that wallet to ask. Nothing moves and nothing is signed but the sign-in.</p>
        <ConnectWallet compact />
      </div>
    );
  }
  return <p className="sp-planm-p">Its launcher can ask for one here, signed in with the wallet that launched it.</p>;
}
