import Link from "next/link";
import { Wordmark } from "@/components/brand/wordmark";

const LINKS = [
  { href: "/app", label: "Savings" },
  { href: "/app/save", label: "Market" },
  { href: "/curve", label: "Launchpad" },
  { href: "/teams", label: "Teams" },
  { href: "/proof", label: "Proof" },
  { href: "/ledger", label: "Ledger" },
  { href: "/security", label: "Security" },
  { href: "/assets", label: "Assets" },
  { href: "/company", label: "Company" },
  { href: "/changelog", label: "Changelog" },
  { href: "/brand", label: "Brand" },
  { href: "/docs", label: "Docs" },
] as const;

/**
 * THE QUIET FOOTER, under every public page: the lockup, the same doors as the nav and the
 * documents behind them, and the four things true of every save. On the front door it closes the
 * plum ground; on a marketing page it sits on white under a rule.
 */
export function SiteFoot({ onPlum = false }: { onPlum?: boolean }) {
  return (
    <footer className={`sp-home-foot${onPlum ? " on-plum" : ""}`}>
      <div className="sp-home-foot-in">
        <Link href="/" className="sp-home-foot-brand" aria-label="Scrip home">
          <Wordmark size={22} />
        </Link>
        <nav className="sp-home-foot-links" aria-label="More of Scrip">
          {LINKS.map((l) => (
            <Link key={l.href} href={l.href}>
              {l.label}
            </Link>
          ))}
        </nav>
        <p className="sp-home-foot-fine">
          Your USDC and your stock stay in your own wallet; Scrip never holds either. Dividends are reinvested, not paid. Stocks go down as well as
          up. Not offered to US persons.
        </p>
      </div>
    </footer>
  );
}
