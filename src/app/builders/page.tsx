import type { Metadata } from "next";
import Link from "next/link";
import { PublicKey } from "@solana/web3.js";
import { CutLink } from "@/components/brand/cut-button";
import { SiteFrame } from "@/components/site/site-frame";
import { decodeBook } from "@/lib/book/decode";
import { BUILDERS } from "@/lib/builders";
import { type ChainLaunch } from "@/lib/curve/launches";
import { choiceOpen } from "@/lib/curve/choice";
import { DEPLOYED } from "@/lib/curve/deployed";
import { METEORA_PROTOCOL_FEE_PERCENT, PRESET, SCHEDULE } from "@/lib/curve/preset";
import { readCurve } from "@/lib/curve/read";
import { dateUTC, short } from "@/lib/format";
import { nameOf } from "@/lib/save/names";
import { connection } from "@/lib/solana/connection";
import { SCRIP_PROGRAM_ID, bookPda } from "@/lib/solana/program";
import { isTeam, isTester } from "@/lib/team";
import { Fact, Facts, Label } from "../curve/parts";
import "../curve/curve.css";
import "../curve/curve-home.css";

// The entries are launches read from the chain, held a minute like /curve's.
export const dynamic = "force-static";
export const revalidate = 60;

export const metadata: Metadata = {
  title: "Builders' week",
  description:
    "$20 each, paid in S&P 500, to the first 5 builders who launch their product's token on Scrip, priced in Tesla, Nvidia, the S&P 500 or the Nasdaq 100, and start saving. Entries close Friday 11 December 2026.",
};

const { opens: OPENS, closes: CLOSES, winners: WINNERS, prizeUsd: PRIZE_USD } = BUILDERS;
/** Entries reviewed and confirmed as real products, by pool, in the order they qualified. */
const CONFIRMED: readonly string[] = [
  "9jJeA7QmS9mKyhup4iFv1BP9Duxoaq6iVYAny9iWEFmN", // WILL, Will Studio: launched, saving, quoted from its own account (confirmed 3 Dec 2026)
];

type Entry = {
  readonly pool: string;
  readonly symbol: string;
  readonly name: string | null;
  readonly stock: ChainLaunch["stock"];
  readonly at: number;
  /** Whether the launching wallet saves every payment with Scrip: null when it could not be read. */
  readonly saving: boolean | null;
};

/** Every launch since the contest opened, from wallets outside the team, with whether each one saves. */
async function entries(): Promise<Entry[] | null> {
  const read = await readCurve().launches;
  if (!read) return null;
  const fresh = read.list.filter((l) => l.activationUnix >= OPENS && l.activationUnix <= CLOSES && !isTeam(l.creator) && !isTester(l.creator));
  if (fresh.length === 0) return [];
  const infos = await connection()
    .getMultipleAccountsInfo(
      fresh.map((l) => bookPda(new PublicKey(l.creator))),
      "confirmed",
    )
    .catch(() => null);
  return fresh
    .map((l, i) => {
      const info = infos?.[i];
      let saving: boolean | null = infos ? false : null;
      if (info && info.owner.equals(SCRIP_PROGRAM_ID)) {
        const b = decodeBook(info.data);
        saving = b.ok ? b.value.rule.enabled : false;
      }
      return { pool: l.pool, symbol: l.symbol || short(l.baseMint), name: l.name, stock: l.stock, at: l.activationUnix, saving };
    })
    .sort((a, b) => a.at - b.at);
}

/**
 * /BUILDERS — Builders' week (1–11 December 2026): to celebrate 3rd of 205 in Meteora's DBC track
 * and 2nd in the Pakistan track at Colosseum's Crypto World's Fair, $20 each, paid in S&P 500
 * through Scrip's own pay in stock, to the first five builders who launch their product's token on
 * Scrip Curve and save every payment from the same wallet. The entries are read from the chain;
 * whether a product is real is a person's review, recorded in CONFIRMED.
 */
export default async function BuildersPage() {
  const list = await entries();
  // Since 6 December 2026 a launcher may keep every fee ("all"); before the configs exist, half ("public").
  const keepKind = choiceOpen(DEPLOYED) ? "all" : "public";
  const launcherShare = ((100 - METEORA_PROTOCOL_FEE_PERCENT) * PRESET.creatorTradingFeePercentage[keepKind]) / 100;
  const perTrade = ((SCHEDULE[keepKind].endingFeeBps / 100) * launcherShare) / 100;
  const firstHour = ((SCHEDULE[keepKind].startingFeeBps / 100) * launcherShare) / 100;
  // "Saving" is read from the chain; "confirmed" is the review, so it shows even when the chain can't be read.
  const saving = list ? list.filter((e) => e.saving === true).length : null;
  const confirmedCount = Math.min(CONFIRMED.length, WINNERS);
  return (
    <SiteFrame
      eyebrow="Builders' week"
      title="Launch your product's token. Get paid in stock."
      lede={`$${PRIZE_USD} each, paid in S&P 500, to the first ${WINNERS} builders who launch their product's token on Scrip and start saving. Entries close Friday 11 December.`}
    >
      <div className="sp-cv sp-cv-builders">
        <div className="sp-cv-strip">
          <div className="is-cut">
            <span className="sp-label">Prize</span>
            <b className="v">${PRIZE_USD}</b>
            <span className="s">each, in S&amp;P 500</span>
          </div>
          <div>
            <span className="sp-label">Winners</span>
            <b className="v">{WINNERS}</b>
            <span className="s">the first real products</span>
          </div>
          <div>
            <span className="sp-label">Confirmed</span>
            <b className="v">{confirmedCount}</b>
            <span className="s">
              of {WINNERS} · closes {dateUTC(CLOSES)}
            </span>
          </div>
        </div>

        <section className="sp-cv-sec">
          <Label>Three steps</Label>
          <ol className="sp-cv-steps">
            <li>
              <span className="t">Launch your token</span>
              <span className="s">
                Price it in Tesla, Nvidia, the S&amp;P 500 or the Nasdaq 100, name it after your product, sign once. You keep {keepKind === "all" ? "up to " : ""}
                {perTrade}% of every trade, paid in that stock, and up to {firstHour}% of the earliest trades while the fee falls from{" "}
                {SCHEDULE[keepKind].startingFeeBps / 100}%{keepKind === "all" ? ", or send the fees to any wallet, or share half with savers" : ""}.
              </span>
              <Link className="go" href="/curve/launch">
                Launch a token
              </Link>
            </li>
            <li>
              <span className="t">Start saving</span>
              <span className="s">From the same wallet, say yes once: a slice of every USDC payment you receive becomes stock in your own wallet, by itself.</span>
              <Link className="go" href="/">
                Start saving
              </Link>
            </li>
            <li>
              <span className="t">Tell us</span>
              <span className="s">Quote our post on X with your coin&rsquo;s link, from your project&rsquo;s own account.</span>
              <a className="go" href={BUILDERS.post}>
                Our post on X
              </a>
            </li>
          </ol>
        </section>

        <section className="sp-cv-sec">
          <Label aside={saving !== null ? `${saving} saving · ${confirmedCount} confirmed` : `${confirmedCount} confirmed`}>Entries, read from the chain</Label>
          {list === null ? (
            <p className="sp-cv-empty">Solana couldn&rsquo;t be read just now. Every entry shows here again the moment it can be.</p>
          ) : list.length === 0 ? (
            <p className="sp-cv-empty">No entry yet. A launch shows here the moment it is on chain, with whether the wallet that launched it saves.</p>
          ) : (
            <Facts prose>
              {list.map((e) => {
                const confirmed = CONFIRMED.indexOf(e.pool);
                return (
                  <Fact key={e.pool} k={e.symbol}>
                    <Link href={`/curve/${e.pool}`}>{e.name || e.symbol}</Link>, priced in {nameOf(e.stock)}, launched {dateUTC(e.at)}.{" "}
                    {confirmed >= 0
                      ? `Confirmed: winner ${confirmed + 1} of ${WINNERS}.`
                      : e.saving === true
                        ? "Saving every payment, in review. The last step is quoting our post from your project’s own account."
                        : e.saving === false
                          ? "Not saving yet: start saving from the launching wallet to enter."
                          : "Whether it saves could not be read just now."}
                  </Fact>
                );
              })}
            </Facts>
          )}
        </section>

        <details className="sp-cv-more">
          <summary>The prize, the cost and the rules</summary>
          <div className="sp-cv-more-body">
            <Facts prose>
              <Fact k="The prize">
                To celebrate 3rd of 205 in Meteora&rsquo;s DBC track and 2nd in the Pakistan track at Colosseum&rsquo;s Crypto World&rsquo;s Fair. Paid through
                Scrip&rsquo;s own pay in stock within two days of entries closing: one signature pays every winner, and every payout prints a public receipt
                with its reason. Every launch that qualifies is also shared from @scrippay.
              </Fact>
              <Fact k="What it costs you">
                About 0.055 SOL in all: about 0.024 to start saving (0.0034 of deposits that come back if you ever stop, and 0.02 that prepays your automatic
                saves), and about 0.03 for your coin&rsquo;s accounts. Network fees are a fraction of a cent.
              </Fact>
              <Fact k="Who can enter">
                One entry per product and per person. A real product is something live: an app, a site, a repo, or a community with its own account. Every
                entry is reviewed, and Scrip decides what counts. Scrip&rsquo;s team and paid testers are excluded. Not open to US persons.
              </Fact>
              <Fact k="What disqualifies">Wash trading, or holders who are really one person.</Fact>
              <Fact k="Before you launch">
                Launching a token is your own decision. A launch is a speculative token, not a stock and not a share of one, and Scrip makes no claim about any
                token&rsquo;s price. The stocks are issued by Backed (xStocks): tracker certificates, not shares, and the issuer can freeze or move them.
              </Fact>
            </Facts>
          </div>
        </details>

        <div className="sp-cv-actions">
          <CutLink href="/curve/launch">Launch a token</CutLink>
          <Link href="/" className="sp-cv-how">
            Start saving
          </Link>
        </div>
      </div>
    </SiteFrame>
  );
}
