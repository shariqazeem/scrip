import Link from "next/link";
import type { ButtonHTMLAttributes, ReactNode } from "react";

type Look = {
  /** Shrinks to its words instead of filling the row. */
  inline?: boolean;
  /** 44 px tall, for a nav or a row. */
  small?: boolean;
  /** Outlined, no slice: the second choice beside a primary one. */
  quiet?: boolean;
  /** On the plum ground: a white slab. */
  onPlum?: boolean;
  className?: string;
};

const cls = ({ inline, small, quiet, onPlum, className }: Look) =>
  ["sp-cutbtn", inline && "is-inline", small && "is-small", quiet && "is-quiet", onPlum && "on-plum", className].filter(Boolean).join(" ");

function Inner({ children }: { children: ReactNode }) {
  return (
    <>
      <span className="sp-cut-slab">{children}</span>
      <span className="sp-cut-slice" aria-hidden="true" />
    </>
  );
}

/**
 * THE PRIMARY BUTTON IS THE MARK (the flagship identity, 1 December 2026): a slab with its slice at
 * the end; pressing it closes the cut. Its words say what happens. One per screen.
 */
export function CutButton({ children, inline, small, quiet, onPlum, className, ...rest }: Look & ButtonHTMLAttributes<HTMLButtonElement> & { children: ReactNode }) {
  return (
    <button type="button" {...rest} className={cls({ inline, small, quiet, onPlum, className })}>
      <Inner>{children}</Inner>
    </button>
  );
}

/** The same, as a link. */
export function CutLink({ href, children, inline, small, quiet, onPlum, className, prefetch }: Look & { href: string; children: ReactNode; prefetch?: boolean }) {
  return (
    <Link href={href} prefetch={prefetch} className={cls({ inline, small, quiet, onPlum, className })}>
      <Inner>{children}</Inner>
    </Link>
  );
}
