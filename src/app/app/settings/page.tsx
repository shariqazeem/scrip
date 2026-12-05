import type { Metadata } from "next";
import Link from "next/link";
import { SignInPanel } from "@/components/app/savings-home";
import { PageFrame } from "@/components/app/page-frame";
import { CloseSavings, SettingsForm } from "@/components/app/settings-form";
import { EmptyTestWallet } from "@/components/app/empty-wallet";
import { SignOut } from "@/components/auth/connect";
import { PublishToggle } from "@/components/org/publish-toggle";
import { TelegramLink } from "@/components/app/telegram-link";
import { PublicKey } from "@solana/web3.js";
import { solInMoney } from "@/components/save/types";
import { liveView } from "@/lib/book/live";
import { solUsd } from "@/lib/market";
import { connection } from "@/lib/solana/connection";
import { bookPda, handlePda } from "@/lib/solana/program";
import { currentOwner } from "@/lib/session/server";
import { siteUrl } from "@/lib/site";
import { isTeam } from "@/lib/team";
import "@/components/app/live.css";
import "@/components/app/rule.css";

export const metadata: Metadata = { title: "Settings" };
export const dynamic = "force-dynamic";

/** SETTINGS — allowance, float, the public page, notifications, the handle. */
export default async function SettingsPage() {
  const owner = await currentOwner();
  if (!owner) {
    return (
      <PageFrame eyebrow="Settings" title="Settings">
        <SignInPanel lead="Sign in with the Solana wallet you save from to change its limit, its prepaid saves and its public page. It is a signature, not a transaction." />
      </PageFrame>
    );
  }
  const v = await liveView(owner, { refresh: false });
  const view = v.ok ? v.value : null;
  // What closing returns, read from the two accounts it closes: never an estimate.
  const [held, price] = await Promise.all([
    view?.handle
      ? connection()
          .getMultipleAccountsInfo([bookPda(new PublicKey(owner)), handlePda(view.handle)], "confirmed")
          .then((infos) => infos.reduce((n, i) => n + (i?.lamports ?? 0), 0))
          .catch(() => null)
      : Promise.resolve(null),
    solUsd().catch(() => null),
  ]);
  const bot = process.env.TELEGRAM_BOT_USERNAME?.trim() || null;
  return (
    <PageFrame eyebrow={view?.handle ? `@${view.handle}` : "Your wallet"} title="Settings" actions={<SignOut />}>
      <div className="sp-set">
        {isTeam(owner) && owner !== "EsWeMEvuLDV2Q4CXigZbETzqXfEQwZntQjwD4Cy8AgY5" ? (
          <section className="sp-set-section" aria-labelledby="set-empty">
            <div className="sp-set-head">
              <h2 id="set-empty" className="sp-label">
                Empty this test wallet
              </h2>
            </div>
            <EmptyTestWallet owner={owner} />
          </section>
        ) : null}
        {!view?.handle ? (
          <p className="sp-register-empty">
            This wallet is not saving automatically yet. <Link href="/app/rule">Save every payment</Link> to start.
          </p>
        ) : (
          <>
            <section className="sp-set-section" aria-labelledby="set-limit">
              <div className="sp-set-head">
                <h2 id="set-limit" className="sp-label">
                  Limit and prepaid saves
                </h2>
                <Link href="/app/rule">Change how much you save</Link>
              </div>
              <SettingsForm owner={owner} delegatedAmount={view.usdc.delegatedAmount} floatLamports={view.floatLamports} sweepsCovered={view.sweepsCovered} ruleOn={view.ruleOn} />
            </section>
            <section className="sp-set-section" aria-labelledby="set-public">
              <div className="sp-set-head">
                <h2 id="set-public" className="sp-label">
                  Your public page
                </h2>
              </div>
              <PublishToggle published={view.published} url={`${siteUrl()}/@${view.handle}`} kind="person" />
            </section>
            <section className="sp-set-section" aria-labelledby="set-notify">
              <div className="sp-set-head">
                <h2 id="set-notify" className="sp-label">
                  When a save lands
                </h2>
              </div>
              <TelegramLink owner={owner} bot={bot} />
            </section>
            <section className="sp-set-section" aria-labelledby="set-name">
              <div className="sp-set-head">
                <h2 id="set-name" className="sp-label">
                  Your name
                </h2>
              </div>
              <div>
                <p className="sp-fact">
                  <span className="k">Name</span>
                  <span className="v">@{view.handle}</span>
                </p>
                <p className="sp-fact">
                  <span className="k">Wallet</span>
                  <span className="v is-code">{owner}</span>
                </p>
                <p className="sp-fact">
                  <span className="k">Pay link</span>
                  <span className="v is-code">
                    {siteUrl()}/pay/{view.handle}
                  </span>
                </p>
              </div>
              <p className="sp-fact-note">A name is one account on chain and cannot be renamed. One per wallet.</p>
            </section>
            {held ? (
              <section className="sp-set-section" aria-labelledby="set-stop">
                <div className="sp-set-head">
                  <h2 id="set-stop" className="sp-label">
                    Stop and take back your SOL
                  </h2>
                </div>
                <CloseSavings owner={owner} returnLamports={String(held)} returnMoney={solInMoney(held, price)} />
              </section>
            ) : null}
          </>
        )}
      </div>
    </PageFrame>
  );
}
