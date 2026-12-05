import type { Metadata } from "next";
import { PublicKey } from "@solana/web3.js";
import { PublicTop } from "@/components/receipt/parts";
import { WholeSlab } from "@/components/stub/stub";
import { nameOf } from "@/lib/save/names";
import { ClaimButton } from "@/components/claim/claim-button";
import { readBookOf } from "@/lib/book/read-book";
import { readPayout } from "@/lib/book/read-payout";
import { short, unitsFromRaw, usdc } from "@/lib/format";
import { cluster } from "@/lib/solana/cluster";
import { connection } from "@/lib/solana/connection";
import { CLAIM_MIN_BALANCE_LAMPORTS } from "@/lib/claim/build";
import { relayerKeypair, sponsorsPayer } from "@/lib/relayer";
import "../../../pay/pay.css";
import "@/styles/app.css";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ payer: string; rid: string }> };

export const metadata: Metadata = { title: "Claim into your wallet" };

/**
 * STOCK PAID TO SOMEONE, WAITING. "$50.00 of Nasdaq 100 is yours to claim", from @shariq. One action:
 * claim into your wallet, sponsored only where SPONSOR_CLAIMS allows it. The claim secret, when there is one, stays in the
 * URL fragment and never reaches this server.
 */
export default async function ClaimPage({ params }: Params) {
  const { payer, rid } = await params;
  const p = await readPayout(payer, rid);
  // Whether the relayer can pay for this claim right now — so the page says "the fee is
  // covered" only when it is. The route decides again at the moment of claiming; this only
  // keeps the words honest before anyone clicks.
  const relayer = relayerKeypair();
  const sponsored = relayer && sponsorsPayer(payer)
    ? await connection()
        .getBalance(relayer.publicKey, "confirmed")
        .then((l) => l >= CLAIM_MIN_BALANCE_LAMPORTS)
        .catch(() => true)
    : false;
  const sponsorBook = (() => {
    try {
      return readBookOf(connection(), new PublicKey(payer));
    } catch {
      return null;
    }
  })();
  const sponsor = sponsorBook ? await sponsorBook : null;
  const from = sponsor && sponsor.ok && sponsor.value ? `@${sponsor.value.slug}` : short(payer);

  return (
    <main className="sp-pay">
      <div className="sp-pay-col">
        <PublicTop cluster={cluster()} />

        {!p.ok ? (
          <>
            <h1 className="sp-pay-h1">This claim could not be read.</h1>
            <p className="sp-pay-lede">{p.why}</p>
          </>
        ) : !p.value ? (
          <>
            <h1 className="sp-pay-h1">Nothing is waiting here.</h1>
            <p className="sp-pay-lede">It was already claimed, taken back after thirty days, or never paid.</p>
          </>
        ) : !p.value.asset_ ? (
          <>
            <h1 className="sp-pay-h1">This stock is not on Scrip&rsquo;s list.</h1>
            <p className="sp-pay-lede">Nothing can be claimed for it here.</p>
          </>
        ) : (
          <>
            <p className="sp-label sp-pub-eyebrow">From {from}, waiting for you</p>
            <h1 className="sp-pay-h1">
              {usdc(p.value.declaredUsdc)} of {nameOf(p.value.asset_.symbol)} is yours to claim.
            </h1>
            <div className="sp-pub-slab">
              <WholeSlab label={`Paid in stock by ${from}`} amount={usdc(p.value.declaredUsdc)} height={116} />
            </div>
            <p className="sp-pub-units">
              {unitsFromRaw(p.value.escrowRaw, p.value.asset_.decimals)} {p.value.asset_.symbol}, held for you until you claim it
            </p>
            <p className="sp-pay-lede">
              Claim it into your own wallet: {sponsored ? "the fee is covered. " : "it costs under 0.009 SOL, most of it deposits on accounts that stay yours. "}
              A savings record opens for you if you have none, and a receipt is written that anyone can open.
            </p>
            <ClaimButton
              payer={payer}
              releaseId={rid}
              recipient={p.value.recipient}
              needsClaimKey={p.value.recipient === null}
              asset={{ symbol: p.value.asset_.symbol, decimals: p.value.asset_.decimals, xstocks: p.value.asset_.issuer.name.includes("xStocks") }}
              cluster={cluster()}
              sponsored={sponsored}
            />
            <p className="sp-pub-note">
              {p.value.asset_.name}, issued by {p.value.asset_.issuer.name}. {p.value.asset_.disclosure}
            </p>
          </>
        )}
      </div>
    </main>
  );
}
