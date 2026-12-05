import Link from "next/link";
import type { ReactNode } from "react";
import { StockTile } from "./stock-tile";

/**
 * A PERSON, PAID: who and why on one line, the payment as a plum slab with its slice, and beside
 * it the stock part on its square tile ("$240.00 in Tesla"). The slice's width is decorative
 * (the cut, as on a button); every figure is the caller's real one.
 */
export function PayLine({
  who,
  why,
  label,
  amount,
  stock,
  stockName,
  mint,
  sub,
  extra,
  href,
}: {
  who: ReactNode;
  why?: ReactNode;
  label: string;
  amount: string;
  /** The stock part in dollars, as written; omitted when it is not known. */
  stock?: string | null;
  stockName?: string | null;
  mint?: string | null;
  sub?: ReactNode;
  extra?: ReactNode;
  href?: string;
}) {
  const body = (
    <>
      <div className="sp-payline-top">
        <span className="who">{who}</span>
        {why ? <span className="why">{why}</span> : null}
      </div>
      <div className="sp-payline-body">
        <div className="sp-cut">
          <span className="sp-cut-slab">
            <span className="k">{label}</span>
            <span className="v">{amount}</span>
          </span>
          <span className="sp-cut-slice" aria-hidden="true" />
        </div>
        <div className="sp-stockpart">
          {stockName ? <StockTile mint={mint} name={stockName} /> : null}
          <span className="t">
            {stock ? <b>{stock}{stockName ? ` in ${stockName}` : ""}</b> : null}
            {sub ? <span>{sub}</span> : null}
          </span>
        </div>
      </div>
      {extra}
    </>
  );
  return href ? (
    <Link href={href} className="sp-payline">
      {body}
    </Link>
  ) : (
    <div className="sp-payline">{body}</div>
  );
}
