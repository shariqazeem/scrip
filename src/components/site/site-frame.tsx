import type { ReactNode } from "react";
import "@/app/landing.css";
import { HomeNav } from "./home-nav";
import { SiteFoot } from "./site-foot";
import "./site.css";

/**
 * THE MARKETING FRAME (the flagship identity, 1 December 2026): the public nav, the page on
 * white, the quiet footer. Every page under it is a stranger's page: no session, no owner chrome,
 * the same doors as the front. A label, a wide headline, one lede, then facts as ruled rows.
 */
export function SiteFrame({ eyebrow, title, lede, children, wide = false }: { eyebrow: string; title: string; lede: ReactNode; children: ReactNode; wide?: boolean }) {
  return (
    <div className="sp-landing sp-site">
      <HomeNav />
      <main className={`sp-sec sp-site-main${wide ? " is-wide" : ""}`}>
        <p className="sp-kicker sp-label">{eyebrow}</p>
        <h1 className="sp-site-h1">{title}</h1>
        <p className="sp-lede">{lede}</p>
        <div className="sp-site-body">{children}</div>
      </main>
      <SiteFoot />
    </div>
  );
}

/** A ruled section on a site page: a label, then rows or paragraphs. */
export function SiteSection({ label, aside, children }: { label: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="sp-site-section">
      <p className="sp-section-label">
        <span>{label}</span>
        {aside ? <span>{aside}</span> : null}
      </p>
      {children}
    </section>
  );
}

export function Row({ k, children }: { k: string; children: ReactNode }) {
  return (
    <div className="sp-truth">
      <span className="k">{k}</span>
      <p className="v">{children}</p>
    </div>
  );
}
