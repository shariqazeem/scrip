"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { type ComponentType, useEffect, useState } from "react";
import { ScripMark } from "@/components/brand/scrip-mark";
import { useSession } from "@/lib/session/use-session";
import { short } from "@/lib/format";
import { DocsGlyph, LaunchGlyph, LedgerGlyph, MarketGlyph, MoreGlyph, ProofGlyph, ReceiptsGlyph, SavingsGlyph, SettingsGlyph, StatementsGlyph, StocksGlyph, TeamsGlyph, WalletGlyph } from "./icons";

/**
 * THE NAVIGATION, IN THE SLICE (1 December 2026).
 *
 * ON A PHONE it is a bar across the bottom of the screen with five tabs: Savings, Market, Every
 * payment (the centre tab, drawn as the mark, because it is the product), Receipts and More. The
 * tab you are on wears a short bar in the cut's colour above it. More opens a sheet: Launchpad,
 * Teams, Proof, Docs, Settings, each with the one line that says what is behind it, then every
 * other page the rail lists, so nothing on a computer is unreachable on a phone.
 *
 * ON A COMPUTER the same destinations stand in a plum rail down the left edge, the mark at the
 * top; it widens to show their names on hover or keyboard focus.
 *
 * `/pay`, `/receipt` and `/claim` are deliberately NOT here: each belongs to somebody who is not
 * the owner, so they are reached from a link or a ledger row, never chrome.
 */
type Glyph = ComponentType<{ size?: number }>;
type Item = { readonly href: string; readonly label: string; readonly say: string; readonly Icon: Glyph | null };

/** The four tabs beside More. `Icon: null` is the centre tab: the mark itself. */
const TABS: readonly Item[] = [
  { href: "/app", label: "Savings", say: "What you own", Icon: SavingsGlyph },
  { href: "/app/save", label: "Market", say: "Every stock, and yours", Icon: MarketGlyph },
  { href: "/app/rule", label: "Every payment", say: "Save a slice of each one", Icon: null },
  { href: "/app/receipts", label: "Receipts", say: "Every save, with its proof", Icon: ReceiptsGlyph },
];

/** The More sheet's five, in its order, each with its one line. */
const MORE_MAIN: readonly Item[] = [
  { href: "/curve", label: "Launchpad", say: "Launch a token priced in a stock", Icon: LaunchGlyph },
  { href: "/app/org", label: "Teams", say: "Pay people partly in stock", Icon: TeamsGlyph },
  { href: "/proof", label: "Proof", say: "What anyone can check", Icon: ProofGlyph },
  { href: "/docs", label: "Docs", say: "How it works", Icon: DocsGlyph },
  { href: "/app/settings", label: "Settings", say: "Your limit, prepaid saves, stop", Icon: SettingsGlyph },
];

/** Everything else the rail carries; on a phone these sit under the five, smaller. */
const MORE_REST: readonly Item[] = [
  { href: "/app/holdings", label: "Your stocks", say: "Every stock in this wallet", Icon: StocksGlyph },
  { href: "/app/statements", label: "Statements", say: "A month as a document", Icon: StatementsGlyph },
  { href: "/ledger", label: "Ledger", say: "Every receipt, in public", Icon: LedgerGlyph },
];

/**
 * A section's second page. The rail's one entry per section lights for these too; a phone has no
 * section tabs, so the More sheet names them outright.
 */
const SHEET_ONLY: readonly Item[] = [
  { href: "/curve/launch", label: "Launch a token", say: "", Icon: null },
  { href: "/app/org/plans", label: "Match savers", say: "", Icon: null },
];

/** The rail on a computer, top to bottom, a rule between groups. */
const RAIL: readonly (readonly Item[])[] = [
  TABS,
  [MORE_REST[0]!, MORE_REST[1]!],
  [MORE_MAIN[0]!, MORE_MAIN[1]!],
  [MORE_MAIN[2]!, MORE_REST[2]!, MORE_MAIN[3]!],
  [MORE_MAIN[4]!],
];

/** Every route the navigation offers — the shell must survive all of them. Held by a test. */
export const RAIL_ROUTES: readonly string[] = [...TABS, ...MORE_MAIN, ...MORE_REST, ...SHEET_ONLY].map((i) => i.href);

function isActive(href: string, pathname: string): boolean {
  if (href === "/app") return pathname === "/app";
  // A section's entry lights up for every page in it.
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function AppRail() {
  const pathname = usePathname() ?? "";
  const [more, setMore] = useState(false);
  const session = useSession();
  useEffect(() => setMore(false), [pathname]);
  // The sheet closes on Escape; a tap on the dimmed page behind it closes it too.
  useEffect(() => {
    if (!more) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setMore(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [more]);
  const moreOn = [...MORE_MAIN, ...MORE_REST].some((i) => isActive(i.href, pathname));

  return (
    <>
      {/* ── a computer: the plum rail ── */}
      <nav className="app-rail" aria-label="Scrip">
        <Link href="/" className="app-rail-brand" aria-label="Scrip, the front door">
          <span className="app-rail-ic">
            <ScripMark size={22} />
          </span>
          <span className="app-rail-label">scrip</span>
        </Link>
        <div className="app-rail-list">
          {RAIL.map((group, g) => (
            <div key={g} className="app-rail-group">
              {group.map(({ href, label, Icon }) => {
                const on = isActive(href, pathname);
                return (
                  <Link key={href} href={href} className={`app-rail-item${on ? " on" : ""}`} title={label} aria-current={on ? "page" : undefined}>
                    <span className="app-rail-ic">{Icon ? <Icon /> : <ScripMark size={16} />}</span>
                    <span className="app-rail-label">{label}</span>
                  </Link>
                );
              })}
            </div>
          ))}
        </div>
        {session.loading ? (
          <div className="app-rail-item app-rail-user" aria-hidden>
            <span className="app-rail-ic">
              <WalletGlyph />
            </span>
            <span className="app-rail-label">…</span>
          </div>
        ) : session.owner ? (
          <div className="app-rail-item app-rail-user" title={session.owner}>
            <span className="app-rail-ic">
              <WalletGlyph />
            </span>
            <span className="app-rail-label">
              <span className="addr">{short(session.owner)}</span>
              <span className="app-rail-sub">Signed in</span>
            </span>
          </div>
        ) : (
          <Link className="app-rail-item app-rail-user" href="/app" title="Sign in">
            <span className="app-rail-ic">
              <WalletGlyph />
            </span>
            <span className="app-rail-label">Sign in</span>
          </Link>
        )}
      </nav>

      {/* ── a phone: the bar, and More ── */}
      <nav className="app-bar" aria-label="Scrip">
        {TABS.map(({ href, label, Icon }) => {
          const on = isActive(href, pathname) && !more;
          return (
            <Link key={href} href={href} className={`app-bar-tab${on ? " on" : ""}${Icon ? "" : " is-mark"}`} aria-current={on ? "page" : undefined}>
              <span className="app-bar-ic">{Icon ? <Icon /> : <ScripMark size={20} />}</span>
              <span className="app-bar-word">{label}</span>
            </Link>
          );
        })}
        <button type="button" className={`app-bar-tab${moreOn || more ? " on" : ""}`} aria-expanded={more} aria-controls="app-more" onClick={() => setMore((m) => !m)}>
          <span className="app-bar-ic">
            <MoreGlyph />
          </span>
          <span className="app-bar-word">More</span>
        </button>
      </nav>

      {more ? (
        <>
          <button type="button" className="app-more-scrim" aria-label="Close" tabIndex={-1} onClick={() => setMore(false)} />
          <div id="app-more" className="app-more" role="dialog" aria-label="More">
            <span className="app-more-grab" aria-hidden />
            <ul className="app-more-main">
              {MORE_MAIN.map(({ href, label, say }) => {
                const on = isActive(href, pathname);
                return (
                  <li key={href}>
                    <Link href={href} className={`app-more-row${on ? " on" : ""}`} aria-current={on ? "page" : undefined} onClick={() => setMore(false)}>
                      <span className="t">{label}</span>
                      <span className="d">{say}</span>
                      <span className="go" aria-hidden>
                        ›
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
            <ul className="app-more-rest" aria-label="Also">
              {[...MORE_REST, ...SHEET_ONLY].map(({ href, label }) => (
                <li key={href}>
                  <Link href={href} className={pathname === href ? "on" : undefined} onClick={() => setMore(false)}>
                    {label}
                  </Link>
                </li>
              ))}
            </ul>
            <p className="app-more-who">
              {session.owner ? (
                <>
                  Signed in as <span className="addr">{short(session.owner)}</span>
                </>
              ) : session.loading ? (
                " "
              ) : (
                <Link href="/app" onClick={() => setMore(false)}>
                  Sign in
                </Link>
              )}
            </p>
          </div>
        </>
      ) : null}
    </>
  );
}
