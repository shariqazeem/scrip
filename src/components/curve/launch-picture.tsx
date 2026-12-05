import type { CSSProperties } from "react";
import { initialOf } from "@/lib/curve/board";

/**
 * A LAUNCH'S PICTURE on the launchpad: its launcher's own, when they added one (served from Scrip's
 * files by `/api/curve/logo/<fingerprint>`), or else a plum tile with its symbol's first letter
 * above the cut's band, after the picture Scrip draws for it (`/api/curve/icon`). Never the stock's
 * logo, which drew a launch as if it were the stock it is priced in. Decorative: the symbol is
 * always beside it.
 */
export function LaunchPicture({ logo, symbol, size, eager = false }: { logo: string | null; symbol: string; size: number; eager?: boolean }) {
  if (logo) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img className="sp-cv-own" src={logo} alt="" width={size} height={size} loading={eager ? "eager" : "lazy"} decoding="async" />
    );
  }
  return (
    <span className="sp-cv-tile" style={{ "--size": `${size}px` } as CSSProperties} aria-hidden="true">
      <span className="i">{initialOf(symbol)}</span>
    </span>
  );
}
