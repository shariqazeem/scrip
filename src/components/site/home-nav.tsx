import Link from "next/link";
import { Wordmark } from "@/components/brand/wordmark";
import { NavAccount, NavLinks, NavMenu, NavStart } from "./nav-account";
import "@/app/front.css";

/**
 * THE PUBLIC NAV — on the front door and every page a stranger reads (the flagship identity,
 * 1 December 2026). The lockup; Savings · Market · Launchpad · Teams · Proof; and the one primary
 * action, "Start saving", as the small mark-shaped button. On a phone: the lockup, the way into
 * your savings (Sign in, or Your savings), and a menu for the rest.
 *
 * On the front door the start is already on the screen, so "Start saving" there puts the focus on
 * the start's own button and never scrolls to an anchor; elsewhere it opens the front door.
 */
export function HomeNav({ front = false }: { front?: boolean } = {}) {
  return (
    <nav className="sp-home-nav" aria-label="Scrip">
      <div className="sp-home-nav-in">
        <Link href="/" className="sp-home-brand" aria-label="Scrip home">
          <Wordmark size={30} />
        </Link>
        <NavLinks />
        <span className="sp-home-nav-spacer" />
        <NavAccount />
        <NavStart front={front} />
        <NavMenu />
      </div>
    </nav>
  );
}
