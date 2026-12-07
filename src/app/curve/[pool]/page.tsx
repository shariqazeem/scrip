import type { Metadata } from "next";
import { cache } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CutLink } from "@/components/brand/cut-button";
import { CurveChart } from "@/components/curve/curve-chart";
import { LaunchPicture } from "@/components/curve/launch-picture";
import { type JoinState, LaunchSaversJoin } from "@/components/curve/launch-savers-join";
import { TradePanel } from "@/components/curve/trade-panel";
import { StockLogo } from "@/components/stock/stock-logo";
import { telegramUrl, websiteLabel, xUrl } from "@/lib/curve/content";
import { launchContentFor } from "@/lib/curve/content-store";
import { DEPLOYED } from "@/lib/curve/deployed";
import { launchAt } from "@/lib/curve/launches";
import { type LaunchPlanView, curvePlan, launchPlanView } from "@/lib/curve/read";
import { exchangeFor, marketFor } from "@/lib/curve/market";
import { ownFees } from "@/lib/curve/own-fees";
import { curveShape } from "@/lib/curve/shape";
import { type CurveKind, PRESET, SCHEDULE, curveQuote, feeBpsAt, partnerShares } from "@/lib/curve/preset";
import { dateUTC, short, usd, usdc } from "@/lib/format";
import { prices as jupPrices } from "@/lib/jupiter/client";
import { ok } from "@/lib/outcome";
import { decodeMember } from "@/lib/book/decode";
import { askedAt } from "@/lib/plan/open";
import { memberPda } from "@/lib/plan/instructions";
import { currentOwner } from "@/lib/session/server";
import { bookPda } from "@/lib/solana/program";
import { nameOf } from "@/lib/save/names";
import { cluster, explorerUrl } from "@/lib/solana/cluster";
import { connection } from "@/lib/solana/connection";
import { PublicKey } from "@solana/web3.js";
import { Fact, Facts, FeeSlab, Label, feeSlice, feeSplit } from "../parts";
import "@/styles/app.css";
import "../curve.css";
import { CURVE_SAVERS } from "@/lib/paused";
import { isTeam } from "@/lib/team";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ pool: string }> };

/** The launch, read once per request: the title and the page ask for the same account. */
const launchOf = cache((pool: string) => launchAt(connection(), pool));

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { pool } = await params;
  const found = await launchOf(pool);
  const l = found.ok ? found.value : null;
  if (!l) return { title: "Launchpad" };
  return { title: `${l.symbol ?? "A launch"} on the launchpad`, description: `${l.name ?? "A token"}, priced in ${nameOf(l.stock)}. ${whereFeesGo(l.kind)}` };
}

/** Where a launch's trading fees go, in one sentence, from its kind. */
function whereFeesGo(kind: CurveKind): string {
  if (kind === "all") return "After Meteora's fifth, every trading fee it pays goes to the wallet its launcher chose.";
  if (kind === "demonstration") return CURVE_SAVERS ? "After Meteora's fifth, every trading fee it pays goes to savers." : "Every trading fee it pays is that stock, after Meteora's share.";
  return CURVE_SAVERS ? "After Meteora's fifth, every trading fee it pays goes half to its launcher and half to savers." : "Every trading fee it pays is that stock, and its launcher keeps half after Meteora's share.";
}

const units = (raw: bigint, decimals: number, dp = 4) => (Number(raw) / 10 ** decimals).toFixed(dp);

/**
 * Where the signed-in wallet stands with a launch's own Plan: a member (invited or in), asked, or
 * neither; and whether it already saves every payment. One read of two accounts, then the request
 * queue. Unknown reads as "none": the request itself checks again.
 */
async function joinStateOf(lp: LaunchPlanView, me: string): Promise<{ state: JoinState; askedAt: number | null; saving: boolean }> {
  try {
    const owner = new PublicKey(me);
    const [member, book] = await connection().getMultipleAccountsInfo([memberPda(new PublicKey(lp.address), owner), bookPda(owner)], "confirmed");
    const saving = !!book;
    const m = member ? decodeMember(member.data) : null;
    if (m && m.ok) return { state: m.value.status === "active" ? "active" : "invited", askedAt: null, saving };
    const at = await askedAt(lp.address, me);
    return { state: at ? "asked" : "none", askedAt: at, saving };
  } catch {
    return { state: "none", askedAt: null, saving: false };
  }
}

/**
 * /CURVE/[POOL] — one launch, read from the chain: what it is priced in, how far its curve is to
 * graduation, the fee at this moment, what is waiting for savers, and the way to buy or sell it
 * from this page — or, once the curve is full, to graduate it. Anyone's launch on a Scrip Curve
 * config has one; anything else is not found.
 *
 * Since 1 December 2026 in the flagship identity: the launch's picture (its launcher's own, or its
 * symbol's letter on a plum tile since 3 December, never the stock's logo) and the name, a trading fee as a
 * slab with the savers' slice cut from it (computed from the preset for this launch's own kind),
 * the strip TRADES · TO SAVERS · CURVE, the facts, the chart, and the trade beside it. Addresses
 * and instructions sit behind "See the proof".
 */
export default async function LaunchPage({ params }: Params) {
  const { pool } = await params;
  const found = await launchOf(pool);
  if (!found.ok) throw new Error(found.why);
  const l = found.value;
  if (!l) notFound();
  const q = curveQuote(l.stock);
  const stockName = nameOf(l.stock);
  const symbol = l.symbol || short(l.baseMint);
  const pct = l.migrated ? 100 : Math.min(100, Math.floor(Number((l.quoteReserveRaw * 1000n) / (l.thresholdRaw || 1n)) / 10));
  // Full but not yet graduated: DBC stops trading on the curve until someone graduates it.
  const full = !l.migrated && l.quoteReserveRaw >= l.thresholdRaw;
  const now = Math.floor(Date.now() / 1000);
  const fee = l.migrated ? null : feeBpsAt(now - l.activationUnix, l.kind);
  const falls = l.activationUnix + SCHEDULE[l.kind].decaySeconds;
  // A minute's schedule is told to the second; the first preset's hour to the minute.
  const fallsAt = new Date(falls * 1000).toISOString().slice(11, SCHEDULE[l.kind].decaySeconds < 3_600 ? 19 : 16);
  // Savers share this launch's fees unless its launcher kept them all.
  const toSavers = CURVE_SAVERS && partnerShares(l.kind);
  const plan = DEPLOYED.plans[l.stock];
  // The Plan, the curve's history and the launcher's words are three different reads: side by side, not in a row.
  const [planView, shape, own, ownPlan, me] = await Promise.all([
    curvePlan(l.stock),
    curveShape(connection(), l),
    launchContentFor(l),
    CURVE_SAVERS && (l.kind === "public" || l.kind === "half") ? launchPlanView(l) : Promise.resolve(ok<LaunchPlanView | null>(null)),
    currentOwner(),
  ]);
  // Since 5 Dec 2026 a launch may have its own Plan (`lib/curve/launch-plan.ts`): every fee of it goes there.
  const lp = ownPlan.ok ? ownPlan.value : null;
  const [join, px] = lp ? await Promise.all([me ? joinStateOf(lp, me) : Promise.resolve(null), jupPrices([q.mint]).catch(() => null)]) : [null, null];
  // Without a Plan of its own, whether its launcher asked for one (`lib/curve/plan-asks.ts`).
  const lpPrice = px && px.ok ? (px.value.get(q.mint) ?? null) : null;
  const lpHeldUsd = lp && lp.escrowRaw !== null && lpPrice !== null ? (Number(lp.escrowRaw) / 10 ** q.decimals) * lpPrice : null;
  // Every launch priced in this stock pays into the same Plan, so what reached it is counted for all of them.
  const intoPlan = (planView?.inflows ?? []).slice();
  const intoPlanRaw = intoPlan.reduce((n, f) => n + f.raw, 0n);
  const planLink = plan ? <a href={explorerUrl("address", plan.address)}>{stockName} Plan</a> : <>{stockName} Plan</>;
  const intoLink = lp ? (
    <>
      its <a href={explorerUrl("address", lp.address)}>own Plan</a>
    </>
  ) : (
    <>the {planLink}</>
  );

  // Who launched it and who owns its fees: the same wallet unless the launch handed its fees away.
  const launcher = shape.ok ? shape.value.launcher : null;
  const handedOff = launcher !== null && launcher !== l.creator;
  const owner = handedOff ? short(l.creator) : "its launcher";
  const slice = feeSlice(l.kind, owner);
  const split = feeSplit(l.kind);
  const trades = shape.ok ? shape.value.marks.length : null;
  // The line that speaks for this launch alone: its own fees, never another launch's in the same Plan.
  const latest = CURVE_SAVERS ? ((lp ? lp.inflows[0] : ownFees(intoPlan, l)[0]) ?? null) : null;
  const tiny = (raw: bigint) => units(raw, q.decimals, 6);
  return (
    <main className="sp-page sp-cv">
      <header className="sp-cv-top">
        <Link href="/curve" className="sp-cv-back">
          <span aria-hidden>‹</span> Launchpad
        </Link>
        <span className="sp-stamp is-solid">{l.kind === "demonstration" ? "A demonstration" : "Real launch"}</span>
      </header>

      <div className="sp-cv-one">
        <div className="sp-cv-about">
          <div className="sp-cv-head">
            <LaunchPicture logo={own?.logo ?? null} symbol={symbol} size={72} eager />
            <div className="t">
              <h1 className="sym">{symbol}</h1>
              <span className="in">
                <span className="sp-cv-inline">
                  <StockLogo mint={q.mint} size={20} />
                  priced in {stockName}
                </span>
              </span>
            </div>
          </div>

          <div className="sp-cv-jump">
            <CutLink href="#trade" small quiet>
              {full ? `Graduate ${symbol}` : `Buy ${symbol}`}
            </CutLink>
          </div>

          {own && (own.description || own.website || own.x || own.telegram) ? (
            <div className="sp-cv-words">
              {own.description ? <p className="d">{own.description}</p> : null}
              {own.website || own.x || own.telegram ? (
                <p className="links">
                  {own.website ? (
                    <a href={own.website} target="_blank" rel="noopener noreferrer nofollow ugc">
                      {websiteLabel(own.website)}
                    </a>
                  ) : null}
                  {own.x ? (
                    <a href={xUrl(own.x)} target="_blank" rel="noopener noreferrer nofollow ugc">
                      @{own.x}
                    </a>
                  ) : null}
                  {own.telegram ? (
                    <a href={telegramUrl(own.telegram)} target="_blank" rel="noopener noreferrer nofollow ugc">
                      Telegram
                    </a>
                  ) : null}
                </p>
              ) : null}
              <p className="by">In its launcher&rsquo;s words, fixed when it launched. Scrip checks where the fees go, not these claims.</p>
            </div>
          ) : null}

          <FeeSlab kind={l.kind} height={88} owner={owner} />

          <div className="sp-cv-strip">
            <div>
              <span className="sp-label">Trades</span>
              <b className="v">{trades !== null ? trades : "—"}</b>
              {trades === null ? <span className="s">couldn&rsquo;t be read just now</span> : <span className="s">on its curve</span>}
            </div>
            <div className="is-cut">
              <span className="sp-label">To {slice.whose}</span>
              <b className="v">{slice.percent}%</b>
              <span className="s">of each trading fee</span>
            </div>
            <div>
              <span className="sp-label">Curve</span>
              <b className="v">{pct}%</b>
              <span className="s">{l.migrated ? "graduated" : full ? "full, ready to graduate" : "of the way to graduation"}</span>
            </div>
          </div>

          <Facts>
            {toSavers ? (
              <Fact k="Latest to savers">
                {latest ? (
                  <a href={explorerUrl("tx", latest.sig)}>
                    +{tiny(latest.raw)} {q.symbol} into {lp ? "its own Plan" : `the ${stockName} Plan`}, {dateUTC(latest.at)}
                  </a>
                ) : lp ? (
                  lp.inflowsComplete ? (
                    "None into its own Plan yet"
                  ) : (
                    "None in its own Plan’s recent history"
                  )
                ) : planView ? (
                  planView.inflowsComplete ? (
                    "None from this launch yet"
                  ) : (
                    "None from this launch in the Plan’s recent history"
                  )
                ) : (
                  "Couldn’t be read just now"
                )}
              </Fact>
            ) : null}
            <Fact k="Fees are paid in">
              <span className="sp-cv-inline">
                <StockLogo mint={q.mint} size={20} />
                {stockName}
              </span>
            </Fact>
            <Fact k="Trading fee now">
              {full
                ? "None while the curve is full"
                : fee === null
                  ? `About ${PRESET.migratedPoolFeeBps / 100}%, in its graduated pool`
                  : `${(fee / 100).toFixed(2)}%${now < falls ? `, falling to ${SCHEDULE[l.kind].endingFeeBps / 100}% at ${fallsAt} UTC` : ""}`}
            </Fact>
            <Fact k={l.migrated ? "Graduated at" : "Graduates at"}>
              {units(l.thresholdRaw, q.decimals)} {q.symbol}
              {l.migrated || full ? "" : `, ${units(l.quoteReserveRaw, q.decimals)} in so far`}
            </Fact>
            <Fact k="Supply">Fixed at launch</Fact>
            <Fact k="Launched">
              {dateUTC(l.activationUnix)}
              {launcher ? (
                <>
                  , by <a href={explorerUrl("address", launcher)}>{short(launcher)}</a>
                </>
              ) : null}
            </Fact>
            {split.launcher > 0 ? (
              <Fact k="Its fees go to">
                <a href={explorerUrl("address", l.creator)}>{short(l.creator)}</a>
                {handedOff ? ", the wallet its launcher chose" : launcher ? ", its launcher" : ""}: {split.launcher}% of each trading fee
                {toSavers ? `, and ${split.partner}% to savers` : ""}
              </Fact>
            ) : null}
          </Facts>

          {CURVE_SAVERS && (l.kind === "public" || l.kind === "half") ? (
            <section className="sp-planm sp-cv-savers" aria-label="This launch's savers">
              <span className="sp-label">This launch&rsquo;s savers</span>
              {lp ? (
                <>
                  <p className="sp-planm-big">{lp.name ?? `${symbol}’s savers`}</p>
                  <p className="sp-planm-p">
                    Scrip&rsquo;s share of every {symbol} trading fee goes to this Plan. When a member saves part of a payment, it adds {lp.matchBps / 100}% of
                    that save in {stockName}, up to {usdc(lp.monthlyCapUsdc)} a month, and their receipt says &ldquo;Added by {symbol}&rsquo;s trades&rdquo;.
                  </p>
                  <Facts>
                    <Fact k="Members">{lp.members}</Fact>
                    <Fact k="In the Plan now">
                      {lp.escrowRaw === null
                        ? "Couldn’t be read just now"
                        : `${lpHeldUsd !== null ? `About ${usd(lpHeldUsd)} · ` : ""}${tiny(lp.escrowRaw)} ${q.symbol}`}
                    </Fact>
                    <Fact k="Added so far">
                      {lp.matches === 0 ? "Nothing yet" : `${usdc(lp.matchedUsdc)} to ${lp.matches} save${lp.matches === 1 ? "" : "s"}`}
                    </Fact>
                  </Facts>
                  <LaunchSaversJoin plan={lp.address} signedIn={!!me} state={join?.state ?? "none"} askedAt={join?.askedAt ?? null} saving={join?.saving ?? false} />
                  <p className="sp-planm-p">
                    A person reads every request and invites by hand, one launch&rsquo;s Plan per wallet. The fees reach it because Scrip&rsquo;s servers name it
                    on every claim; Scrip&rsquo;s wallet holds the Plan, so its launcher can&rsquo;t take the stock out.
                  </p>
                </>
              ) : ownPlan.ok ? (
                <p className="sp-planm-p">
                  Its savers&rsquo; share goes to the {stockName} Plan, shared with the other launches priced in {stockName} that pay savers, which adds it
                  to people&rsquo;s automatic saves.
                </p>
              ) : (
                <p className="sp-planm-p">Couldn&rsquo;t be read just now.</p>
              )}
            </section>
          ) : null}

          {shape.ok ? <CurveChart shape={shape.value} stockName={stockName} symbol={symbol} migrated={l.migrated} exchange={exchangeFor(l)} market={marketFor(l)} /> : null}
        </div>

        <div className="sp-cv-act" id="trade">
          <TradePanel pool={l.pool} symbol={symbol} stock={l.stock} stockName={stockName} cluster={cluster()} kind={l.kind} savers={toSavers} full={full} migrated={l.migrated} />
          <p className="sp-cv-fine">
            {isTeam(launcher) || isTeam(l.creator) ? "Its launcher’s token." : "Its launcher’s token, not Scrip’s."} Scrip makes no claim about its price, only about where
            its fees go.
          </p>
        </div>
      </div>

      <details className="sp-cv-more">
        <summary>See the proof</summary>
        <div className="sp-cv-more-body">
          <Label>This launch, from the chain</Label>
          <Facts prose>
            <Fact k="The split">
              Of each trading fee Meteora keeps {split.meteora}%.{" "}
              {l.kind === "all"
                ? `The other ${split.launcher}% goes to ${handedOff ? "the wallet its launcher chose" : "its launcher"}, and none to savers or to Scrip. At graduation every position in the new pool is locked to that wallet, which keeps claiming its fees.`
                : l.kind === "public" || l.kind === "half"
                  ? `Its launcher keeps ${split.launcher}% and ${CURVE_SAVERS ? "savers get" : "Scrip keeps"} ${split.partner}%.`
                  : CURVE_SAVERS
                    ? `Its launcher keeps none, so savers get ${split.partner}%.`
                    : `Its launcher keeps none. The other ${split.partner}% went to savers until saving was paused on mainnet, and now stays with Scrip.`}
            </Fact>
            {!partnerShares(l.kind) ? null : CURVE_SAVERS ? (
              <Fact k="For savers">
                {l.migrated ? (
                  <>
                    Its graduated pool&rsquo;s trading fees are {stockName}, split between its two locked positions: the savers&rsquo;, which Scrip&rsquo;s saving
                    service claims into {intoLink} every half hour, and the launcher&rsquo;s
                    {l.kind === "demonstration" ? ", which on a demonstration goes to the Plan as well" : ""}. The savers&rsquo; share of the graduation fee went
                    the same way.
                  </>
                ) : l.partnerFeeRaw > 0n ? (
                  <>
                    {tiny(l.partnerFeeRaw)} {q.symbol} of fee waiting on the curve; Scrip&rsquo;s saving service moves it into {intoLink} every half hour,
                    where it matches savers&rsquo; automatic saves.
                  </>
                ) : (
                  <>
                    No fee waiting on the curve right now: Scrip&rsquo;s saving service has moved every one so far into {intoLink}, where it matches
                    savers&rsquo; automatic saves.
                  </>
                )}
              </Fact>
            ) : (
              <Fact k="Scrip's share">
                {l.migrated ? (
                  <>Its graduated pool&rsquo;s trading fees are {stockName}, split between its two locked positions: the launcher&rsquo;s and Scrip&rsquo;s.</>
                ) : l.partnerFeeRaw > 0n ? (
                  <>
                    {tiny(l.partnerFeeRaw)} {q.symbol} of fee waiting on the curve for Scrip.
                  </>
                ) : (
                  <>No fee of Scrip&rsquo;s waiting on the curve right now.</>
                )}
              </Fact>
            )}
            {CURVE_SAVERS && intoPlan.length > 0 ? (
              <Fact k="In the Plan from launches">
                {tiny(intoPlanRaw)} {q.symbol} in {intoPlan.length} fee{intoPlan.length === 1 ? "" : "s"}, from launches priced in {stockName}. The latest:{" "}
                <a href={explorerUrl("tx", intoPlan[0]!.sig)}>{short(intoPlan[0]!.sig)}</a>, from {intoPlan[0]!.from}.
              </Fact>
            ) : null}
            <Fact k="The curve">
              <a href={explorerUrl("address", l.pool)}>{short(l.pool)}</a>, on Meteora DBC
            </Fact>
            <Fact k="The token">
              {l.name ?? "A token"}, <a href={explorerUrl("address", l.baseMint)}>{short(l.baseMint)}</a>, immutable, no mint authority
            </Fact>
            {l.dammPool ? (
              <Fact k="Graduated pool">
                <a href={explorerUrl("address", l.dammPool)}>{short(l.dammPool)}</a>, Meteora DAMM v2, every position locked
              </Fact>
            ) : null}
            {launcher ? (
              <Fact k="Launched by">
                <a href={explorerUrl("address", launcher)}>{short(launcher)}</a>, who signed the transaction that created the curve
              </Fact>
            ) : null}
            <Fact k="Fee owner">
              <a href={explorerUrl("address", l.creator)}>{short(l.creator)}</a>
              {split.launcher > 0
                ? `, the curve's creator on Meteora: it claims ${split.launcher}% of each trading fee after Meteora's share, here or with Meteora's own tools${handedOff ? ". The launch handed it the fees in the transaction that created the curve" : ""}`
                : ", the curve's creator on Meteora, who keeps none of the fee"}
            </Fact>
          </Facts>
        </div>
      </details>

      {toSavers ? (
        <p className="sp-cv-note">
          Its fees are added to people&rsquo;s automatic saves. Save part of every USDC payment you receive into stocks, by itself, and Plans funded by
          launches can add to it. <Link href="/">Start saving</Link>
        </p>
      ) : null}

      <p className="sp-cv-fine">
        <strong>
          {symbol} is a speculative token, not {stockName} and not a share of it.
        </strong>{" "}
        It belongs to whoever launched it. {q.symbol} is issued by Backed (xStocks): the issuer can freeze or move it. Not offered to US persons.
      </p>
    </main>
  );
}
