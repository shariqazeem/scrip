"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Menu, X } from "lucide-react";
import { CutButton, CutLink } from "@/components/brand/cut-button";
import { useSession } from "@/lib/session/use-session";

/** The five places, in the order the app's own bar keeps them, and where each one is "here". */
const LINKS = [
  { href: "/app", label: "Savings", on: (p: string) => p === "/" || (p.startsWith("/app") && !p.startsWith("/app/save")) },
  { href: "/app/save", label: "Market", on: (p: string) => p.startsWith("/app/save") || p === "/assets" },
  { href: "/curve", label: "Launchpad", on: (p: string) => p.startsWith("/curve") || p === "/builders" },
  { href: "/teams", label: "Teams", on: (p: string) => p === "/teams" || p === "/people" || p === "/grants" },
  { href: "/proof", label: "Proof", on: (p: string) => p === "/proof" || p === "/security" || p === "/ledger" },
] as const;

/** The nav's links on a computer; the one you are in carries the cut beneath it. */
export function NavLinks() {
  const pathname = usePathname() ?? "/";
  return (
    <span className="sp-home-nav-links">
      {LINKS.map((l) => (
        <Link key={l.href} href={l.href} className="sp-home-nav-link" aria-current={l.on(pathname) ? "page" : undefined}>
          {l.label}
        </Link>
      ))}
    </span>
  );
}

/**
 * "START SAVING", the nav's one primary action. On the front door the start is on the screen
 * already: the button brings it into view only if it is not, and puts the focus on its own
 * button. Anywhere else it opens the front door.
 */
export function NavStart({ front }: { front: boolean }) {
  if (!front) {
    return (
      <CutLink href="/" inline small className="sp-home-nav-start">
        Start saving
      </CutLink>
    );
  }
  return (
    <CutButton
      inline
      small
      className="sp-home-nav-start"
      onClick={() => {
        const card = document.getElementById("start") ?? document.querySelector(".sp-home-start");
        if (!card) return;
        card.scrollIntoView({ block: "nearest" });
        (card.querySelector<HTMLElement>(".sp-cutbtn") ?? card.querySelector<HTMLElement>("a, button"))?.focus({ preventScroll: true });
      }}
    >
      Start saving
    </CutButton>
  );
}

/**
 * THE WAY INTO YOUR SAVINGS, on every public page. Signed in, it says where it goes; signed
 * out, it says what it does. Read from the session after mount, because the nav heads pages
 * that must stay static; while the answer is pending the button keeps its width and says
 * nothing, so a signed-in owner never sees "Sign in" flash on their own screen.
 */
export function NavAccount() {
  const session = useSession();
  if (session.loading) {
    return (
      <span className="sp-home-nav-account is-pending" aria-hidden>
        Your savings
      </span>
    );
  }
  return session.owner ? (
    <Link href="/app" className="sp-home-nav-account is-in">
      Your savings
    </Link>
  ) : (
    <Link href="/app" className="sp-home-nav-account">
      Sign in
    </Link>
  );
}

const MENU = [
  { href: "/", label: "Start saving" },
  { href: "/app", label: "Savings" },
  { href: "/app/save", label: "Market" },
  { href: "/curve", label: "Launchpad" },
  { href: "/teams", label: "Teams" },
  { href: "/proof", label: "Proof" },
  { href: "/security", label: "Security" },
  { href: "/docs", label: "Docs" },
] as const;

/**
 * THE PHONE MENU. A phone's nav has room for the mark, the way into your savings and one
 * button; everything else a stranger might want sits one tap behind it. Closes on a choice,
 * on Escape and on a tap outside.
 */
export function NavMenu() {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    const onDown = (e: PointerEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onDown);
    };
  }, [open]);

  return (
    <div className="sp-home-nav-menu" ref={box}>
      <button type="button" className="sp-home-nav-menu-btn" aria-expanded={open} aria-controls="sp-home-menu" aria-label={open ? "Close the menu" : "Open the menu"} onClick={() => setOpen((o) => !o)}>
        {open ? <X size={20} strokeWidth={2} /> : <Menu size={20} strokeWidth={2} />}
      </button>
      {open ? (
        <div id="sp-home-menu" className="sp-home-nav-sheet">
          {MENU.map((m) => (
            <Link key={m.href} href={m.href} className="sp-home-nav-sheet-link" onClick={() => setOpen(false)}>
              {m.label}
            </Link>
          ))}
        </div>
      ) : null}
    </div>
  );
}
