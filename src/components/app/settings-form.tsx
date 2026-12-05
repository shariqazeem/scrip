"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, TriangleAlert } from "lucide-react";
import { sol, usd, usdc } from "@/lib/format";
import { DEFAULT_ALLOWANCE_USDC } from "@/lib/rule/slice";
import { signRuleAction } from "./sign-rule";

/**
 * SETTINGS — the allowance the delegate may still move, the float that pays for receipts,
 * and nothing that changes the rate (that is the rule page). Each action is one signature.
 */
export function SettingsForm({ owner, delegatedAmount, floatLamports, sweepsCovered, ruleOn }: { owner: string; delegatedAmount: string; floatLamports: string; sweepsCovered: number; ruleOn: boolean }) {
  const router = useRouter();
  // The form starts at the $200 every trust line promises; raising it is the owner's own choice and signature.
  const [allowance, setAllowance] = useState(String(Number(DEFAULT_ALLOWANCE_USDC) / 1e6));
  const [floatSol, setFloatSol] = useState("0.05");
  const [withdrawSol, setWithdrawSol] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [why, setWhy] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  async function run(label: string, body: Record<string, unknown>, message: string) {
    setBusy(label);
    setWhy(null);
    setDone(null);
    const out = await signRuleAction(owner, body);
    setBusy(null);
    if (!out.ok) {
      if (out.why) setWhy(out.why);
      return;
    }
    setDone(message);
    router.refresh();
  }

  return (
    <div className="sp-set-form">
      <div className="sp-q-row">
        <span className="k sp-label">Limit</span>
        <span className="v">
          <span className="sp-input-wrap">
            <span className="sp-input-prefix">$</span>
            <input className="sp-input is-mono" inputMode="decimal" aria-label="Limit, in dollars" value={allowance} onChange={(e) => setAllowance(e.target.value.replace(/[^0-9.]/g, ""))} />
          </span>
          <button type="button" className="sp-action" disabled={busy !== null || !ruleOn} onClick={() => void run("allowance", { action: "allowance", allowanceUsdc: String(Math.round(Number(allowance || 0) * 1e6)) }, `Limit set to ${usd(Number(allowance || 0))}.`)}>
            {busy === "allowance" ? "Waiting…" : "Set the limit"}
          </button>
        </span>
        <span className="note">
          {usdc(BigInt(delegatedAmount))} left. The most Scrip can move from this wallet in total before you approve again, only into stock in this same wallet. Stop any time.
        </span>
      </div>
      <div className="sp-q-row">
        <span className="k sp-label">Prepaid saves</span>
        <span className="v">
          <span className="sp-input-wrap">
            <span className="sp-input-prefix">◎</span>
            <input className="sp-input is-mono" inputMode="decimal" aria-label="Prepay, in SOL" value={floatSol} onChange={(e) => setFloatSol(e.target.value.replace(/[^0-9.]/g, ""))} />
          </span>
          <button type="button" className="sp-action" disabled={busy !== null} onClick={() => void run("float", { action: "float", lamports: String(Math.round(Number(floatSol || 0) * 1e9)) }, `Added ${sol(BigInt(Math.round(Number(floatSol || 0) * 1e9)))}.`)}>
            {busy === "float" ? "Waiting…" : "Prepay more"}
          </button>
        </span>
        <span className="note">
          {sol(BigInt(floatLamports))} prepaid, about {sweepsCovered} saves. Each automatic save pays a small fee and its receipt&rsquo;s deposit. Withdraw what is unused any time.
        </span>
      </div>
      <div className="sp-q-row">
        <span className="k sp-label">Withdraw prepaid SOL</span>
        <span className="v">
          <span className="sp-input-wrap">
            <span className="sp-input-prefix">◎</span>
            <input className="sp-input is-mono" inputMode="decimal" aria-label="Withdraw, in SOL" placeholder="0.02" value={withdrawSol} onChange={(e) => setWithdrawSol(e.target.value.replace(/[^0-9.]/g, ""))} />
          </span>
          <button type="button" className="sp-action is-quiet" disabled={busy !== null || Number(withdrawSol || 0) <= 0} onClick={() => void run("withdraw", { action: "withdraw", lamports: String(Math.round(Number(withdrawSol || 0) * 1e9)) }, "Withdrawn.")}>
            {busy === "withdraw" ? "Waiting…" : "Withdraw"}
          </button>
        </span>
        <span className="note">Never below the deposit your savings record needs to exist.</span>
      </div>
      {why ? (
        <p className="sp-why is-err">
          <TriangleAlert size={14} strokeWidth={2} aria-hidden /> {why}
        </p>
      ) : null}
      {done ? (
        <p className="sp-why is-ok">
          <Check size={14} strokeWidth={2} aria-hidden /> {done}
        </p>
      ) : null}
    </div>
  );
}

/**
 * STOP AND TAKE BACK THE SOL — one signature that revokes Scrip's permission, turns saving off
 * and closes the savings record, so everything the record holds comes back to this wallet: its
 * deposit, its name's deposit and the prepaid saves not used yet. The stock and every receipt
 * stay. Until 9 October "stop" only paused, and the SOL stayed behind with no button to fetch it.
 */
export function CloseSavings({
  owner,
  returnLamports,
  returnMoney,
}: {
  owner: string;
  returnLamports: string;
  returnMoney: string | null;
}) {
  const [busy, setBusy] = useState(false);
  const [why, setWhy] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const back = sol(BigInt(returnLamports));

  async function close() {
    setBusy(true);
    setWhy(null);
    const out = await signRuleAction(owner, { action: "close" });
    setBusy(false);
    if (!out.ok) {
      if (out.why) setWhy(out.why);
      return;
    }
    // This browser no longer belongs to a saver: the front door shows the start again.
    try {
      localStorage.removeItem("scrip:saving");
    } catch {
      // Nothing to forget.
    }
    setDone(true);
  }

  if (done) {
    return (
      <div className="sp-close is-done">
        <p className="sp-why is-ok">
          <Check size={14} strokeWidth={2} aria-hidden /> Stopped. {back} is back in your
          wallet; your stock and every receipt stay.
        </p>
        <button
          type="button"
          className="sp-action"
          onClick={() => window.location.assign("/app")}
        >
          Back to your savings
        </button>
      </div>
    );
  }
  return (
    <div className="sp-close">
      <p className="sp-close-say">
        Turns saving off, takes back Scrip&rsquo;s permission on your USDC, and closes your
        savings record. <strong>{back}</strong>
        {returnMoney ? ` (${returnMoney})` : ""} comes back to this wallet: the record&rsquo;s
        deposit, its name&rsquo;s deposit, and the prepaid saves you have not used. Your stock
        and every receipt stay where they are, and you can start again any time.
      </p>
      <button type="button" className="sp-action" disabled={busy} onClick={() => void close()}>
        {busy ? "Approve in your wallet…" : `Stop and take back ${back}`}
      </button>
      {why ? (
        <p className="sp-why is-err">
          <TriangleAlert size={14} strokeWidth={2} aria-hidden /> {why}
        </p>
      ) : null}
    </div>
  );
}
