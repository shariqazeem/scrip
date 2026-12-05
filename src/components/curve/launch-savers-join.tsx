"use client";

import { useState } from "react";
import { Check, TriangleAlert } from "lucide-react";
import { ConnectWallet } from "@/components/auth/connect";
import { CutButton, CutLink } from "@/components/brand/cut-button";
import "@/components/plan/plan.css";

const day = (unix: number) => new Date(unix * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

export type JoinState = "none" | "asked" | "invited" | "active";

/**
 * ASK TO JOIN A LAUNCH'S SAVERS — on a launch's page, under its own Plan. One tap records the
 * request against the signed-in wallet (`/api/plan/request`); a person invites by hand. A wallet
 * that does not save yet may ask too: once invited, its one approval to start saving joins the
 * Plan as well, so its first save is matched. Nothing moves here, and the copy says so.
 */
export function LaunchSaversJoin({
  plan,
  signedIn,
  state,
  askedAt,
  saving,
}: {
  plan: string;
  signedIn: boolean;
  state: JoinState;
  askedAt: number | null;
  /** Whether the signed-in wallet already saves every payment. */
  saving: boolean;
}) {
  const [at, setAt] = useState<number | null>(state === "asked" ? askedAt : null);
  const [busy, setBusy] = useState(false);
  const [why, setWhy] = useState<string | null>(null);

  async function ask() {
    setBusy(true);
    setWhy(null);
    try {
      const res = await fetch("/api/plan/request", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ plan }) });
      const j = (await res.json().catch(() => ({}))) as { askedAt?: number; error?: string };
      if (res.ok && j.askedAt) setAt(j.askedAt);
      else setWhy(j.error ?? "That did not go through. Try again in a moment.");
    } catch {
      setWhy("Scrip could not be reached. Try again in a moment.");
    } finally {
      setBusy(false);
    }
  }

  if (state === "active") {
    return (
      <p className="sp-planask-done" role="status">
        <Check size={16} strokeWidth={2} aria-hidden /> You&rsquo;re in. Your automatic saves are matched from this launch&rsquo;s trading fees.
      </p>
    );
  }
  if (state === "invited") {
    return (
      <div className="sp-plan-join-act">
        <p className="sp-planm-p">You&rsquo;re invited. {saving ? "Join with one signature on your savings page." : "Start saving and the same approval joins the Plan."}</p>
        <CutLink href={saving ? "/app" : "/"}>{saving ? "Join on your savings page" : "Start saving"}</CutLink>
      </div>
    );
  }
  if (at) {
    return (
      <p className="sp-planask-done" role="status">
        <Check size={16} strokeWidth={2} aria-hidden /> Asked on {day(at)}. A person reads every request. Once you&rsquo;re invited,{" "}
        {saving ? "you join with one signature on your savings page." : "your one approval to start saving joins the Plan too."}
      </p>
    );
  }
  if (!signedIn) {
    return (
      <div className="sp-plan-join-act">
        <p className="sp-planm-p">Sign in with your wallet to ask. Nothing moves and nothing is signed but the sign-in.</p>
        <ConnectWallet compact />
      </div>
    );
  }
  return (
    <>
      <div className="sp-plan-join-act">
        <CutButton type="button" disabled={busy} onClick={() => void ask()}>
          {busy ? "Asking…" : "Ask to join"}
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
