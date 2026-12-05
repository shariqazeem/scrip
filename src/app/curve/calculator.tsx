"use client";

import { useState } from "react";
import { StockLogo } from "@/components/stock/stock-logo";

/**
 * WHAT A LAUNCH PAYS ITS LAUNCHER — arithmetic on the preset, labelled as such. A launch's volume
 * is the one number Scrip cannot know, so the reader picks it, and who gets the fees (all to the
 * launcher, or half to savers); everything else is the config's own terms (passed in from `PRESET`,
 * so the page and the config cannot disagree) and, for the stock's units, Jupiter's price right
 * now. Not a forecast of any launch.
 */
export type CalcStock = { readonly symbol: string; readonly name: string; readonly mint: string; readonly perUnitUsd: number | null };
export type CalcTerms = {
  /** The fee once the opening fee has fallen, in basis points. */
  readonly feeBps: number;
  /** The fee a launch opens at, in basis points. */
  readonly openingFeeBps: number;
  /** How long the opening fee takes to fall, in words: "a minute", "an hour". */
  readonly rush: string;
  /** Meteora's own share of every fee, in percent. */
  readonly meteoraPercent: number;
  /** Of the curve's stock at graduation, in percent. */
  readonly migrationFeePercent: number;
};
/** A fee choice the reader can try: of what Meteora leaves, the launcher's share in percent. */
export type CalcChoice = { readonly key: string; readonly label: string; readonly launcherPercent: number };

const VOLUMES = [10_000, 100_000, 1_000_000] as const;
const short = (v: number) => (v >= 1_000_000 ? `$${v / 1_000_000}M` : `$${v / 1_000}K`);
const usd = (v: number) => (v >= 100 ? `$${Math.round(v).toLocaleString("en-US")}` : `$${v.toFixed(2)}`);
const units = (v: number) => (v >= 10 ? v.toFixed(1) : v >= 1 ? v.toFixed(2) : v.toFixed(4));

/**
 * `savers` false (since 15 Nov 2026, when saving was paused on mainnet and the Plans closed): the partner's half is
 * Scrip's, and nothing says savers.
 */
export function FeeCalculator({ stocks, terms, choices, savers: toSavers = true }: { stocks: readonly CalcStock[]; terms: CalcTerms; choices: readonly CalcChoice[]; savers?: boolean }) {
  const [symbol, setSymbol] = useState(stocks[0]?.symbol ?? "");
  const [volume, setVolume] = useState<number>(100_000);
  const [key, setKey] = useState(choices[0]?.key ?? "");
  const stock = stocks.find((s) => s.symbol === symbol) ?? stocks[0];
  const choice = choices.find((c) => c.key === key) ?? choices[0];
  const launcherPercent = choice?.launcherPercent ?? 0;
  const fee = (volume * terms.feeBps) / 10_000;
  const meteora = (fee * terms.meteoraPercent) / 100;
  const launcher = ((fee - meteora) * launcherPercent) / 100;
  const rest = fee - meteora - launcher;
  const inStock = stock?.perUnitUsd ? launcher / stock.perUnitUsd : null;
  const restWho = toSavers ? "savers" : "Scrip";

  return (
    <section className="sp-cv-panel sp-cv-calc" aria-labelledby="sp-cv-calc-h">
      <p className="sp-cv-label" id="sp-cv-calc-h">
        <span className="sp-label">What a launch pays you</span>
        <span className="sp-stamp">Example</span>
      </p>
      <div className="sp-cv-ask">
        <span className="w">Say a launch trades</span>
        <div className="sp-cv-seg" role="radiogroup" aria-label="How much the launch trades">
          {VOLUMES.map((v) => (
            <button key={v} type="button" role="radio" aria-checked={volume === v} className={`sp-cv-segbtn${volume === v ? " is-on" : ""}`} onClick={() => setVolume(v)}>
              {short(v)}
            </button>
          ))}
        </div>
      </div>
      {choices.length > 1 ? (
        <div className="sp-cv-ask">
          <span className="w">with the fees</span>
          <div className="sp-cv-seg" role="radiogroup" aria-label="Who gets the fees">
            {choices.map((c) => (
              <button key={c.key} type="button" role="radio" aria-checked={c.key === choice?.key} className={`sp-cv-segbtn${c.key === choice?.key ? " is-on" : ""}`} onClick={() => setKey(c.key)}>
                {c.label}
              </button>
            ))}
          </div>
        </div>
      ) : null}
      <div className="sp-cv-ask">
        <span className="w">priced in</span>
        <div className="sp-cv-chips" role="radiogroup" aria-label="The stock it is priced in">
          {stocks.map((s) => (
            <button
              key={s.symbol}
              type="button"
              role="radio"
              aria-checked={s.symbol === stock?.symbol}
              className={`sp-cv-chip is-small${s.symbol === stock?.symbol ? " is-on" : ""}`}
              onClick={() => setSymbol(s.symbol)}
            >
              <StockLogo mint={s.mint} size={22} eager />
              {s.name}
            </button>
          ))}
        </div>
      </div>
      <div className="sp-cv-out" aria-live="polite">
        <p className="big">
          <span className="v">{usd(launcher)}</span>
          <span className="of">of {stock?.name} to you</span>
        </p>
        <p className="sub">
          {inStock !== null ? `About ${units(inStock)} ${stock?.symbol} at Jupiter's display price now, ` : ""}claimed to your own wallet from the
          launch&rsquo;s page{rest > 0 ? `, and ${usd(rest)} to ${restWho}` : ""}.
        </p>
        <dl className="sp-cv-facts">
          <div className="sp-cv-fact">
            <dt>The fee, {terms.feeBps / 100}% of every trade</dt>
            <dd>{usd(fee)}</dd>
          </div>
          <div className="sp-cv-fact">
            <dt>Meteora&rsquo;s share, {terms.meteoraPercent}%</dt>
            <dd>{usd(meteora)}</dd>
          </div>
          <div className="sp-cv-fact">
            <dt>{launcherPercent >= 100 ? <>Yours, all of the rest</> : <>Yours, half of the rest</>}</dt>
            <dd>{usd(launcher)}</dd>
          </div>
          {rest > 0 ? (
            <div className={`sp-cv-fact${toSavers ? " is-savers" : ""}`}>
              <dt>{toSavers ? <>The savers&rsquo; half</> : <>Scrip&rsquo;s half</>}</dt>
              <dd>{usd(rest)}</dd>
            </div>
          ) : null}
        </dl>
      </div>
      <p className="sp-cv-fine">
        Arithmetic on the preset, not a forecast of any launch. After its first {terms.rush.replace(/^an? /, "")} a launch charges {terms.feeBps / 100}% of
        every trade; in the first {terms.rush.replace(/^an? /, "")} it charges up to {terms.openingFeeBps / 100}%. At graduation a further{" "}
        {terms.migrationFeePercent}% of the curve&rsquo;s stock goes {launcherPercent >= 100 ? "to you" : `half to you and half to ${restWho}`}.
      </p>
    </section>
  );
}
