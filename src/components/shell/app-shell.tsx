"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { ServiceWorker } from "@/components/app/offline";
import { AppRail } from "./app-rail";
import { NetworkChip } from "./network-chip";
import { isAppRoute } from "./routes";
import "./app-shell.css";

/**
 * The one global app shell: the navigation (a bar on a phone, a plum rail on a computer), the
 * section's pages where a section has more than one, and the network's stamp. Mounted once in the
 * root layout and shown only on app routes. Sets `html[data-app-shell="on"]` so page content
 * clears the fixed chrome.
 *
 * YOUR SAVINGS NEEDS NO SECOND ROW: the bar and the rail already carry its every page. For teams
 * and the launchpad, whose one entry stands for two pages, a pair of hard-cornered tabs names them
 * on a computer; on a phone each page carries its own way to the other and the More sheet lists both.
 */
type Seg = { href: string; label: string; on: boolean };
type Section = "savings" | "teams" | "launchpad";

export function sectionOf(pathname: string): Section {
  if (pathname === "/curve" || pathname.startsWith("/curve/")) return "launchpad";
  if (pathname === "/app/org" || pathname.startsWith("/app/org/")) return "teams";
  return "savings";
}

function segmentsFor(pathname: string): Seg[] {
  const section = sectionOf(pathname);
  if (section === "launchpad") {
    const launching = pathname.startsWith("/curve/launch");
    return [
      { href: "/curve", label: "All launches", on: !launching },
      { href: "/curve/launch", label: "Launch a token", on: launching },
    ];
  }
  if (section === "teams") {
    const plans = pathname.startsWith("/app/org/plans");
    return [
      { href: "/app/org", label: "Pay in stock", on: !plans },
      { href: "/app/org/plans", label: "Match savers", on: plans },
    ];
  }
  return [];
}

function SectionTabs({ pathname }: { pathname: string }) {
  const segs = segmentsFor(pathname);
  if (segs.length === 0) return null;
  return (
    <div className="mode-pill" role="group" aria-label="This section">
      {segs.map(({ href, label, on }) => (
        <Link key={href} href={href} className={`mode-seg${on ? " on" : ""}`} aria-current={on ? "page" : undefined}>
          {label}
        </Link>
      ))}
    </div>
  );
}

export function AppShell() {
  const pathname = usePathname() ?? "";
  const active = isAppRoute(pathname);

  const section = sectionOf(pathname);

  useEffect(() => {
    const el = document.documentElement;
    if (active) {
      el.dataset.appShell = "on";
      // The page clears the section's tabs only where a section has them.
      el.dataset.appSection = section;
    } else {
      delete el.dataset.appShell;
      delete el.dataset.appSection;
    }
    return () => {
      delete el.dataset.appShell;
      delete el.dataset.appSection;
    };
  }, [active, section]);

  if (!active) return null;
  return (
    <>
      <ServiceWorker />
      <AppRail />
      <SectionTabs pathname={pathname} />
      <div className="ctx-pills">
        <NetworkChip />
      </div>
    </>
  );
}
