"use client";

import { useState } from "react";
import { CutButton } from "@/components/brand/cut-button";

/**
 * SHARE A RECEIPT — the phone's own share sheet where there is one, the link copied where
 * there is not. The receipt is the thing people post, so its button is the mark itself.
 */
export function ShareReceipt({ title, text, className, label = "Share" }: { title: string; text: string; className?: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <CutButton
      inline
      className={className}
      onClick={async () => {
        const url = window.location.href.split("?")[0]!;
        try {
          if (navigator.share) {
            await navigator.share({ title, text, url });
            return;
          }
        } catch {
          return; // closed the sheet: nothing to say
        }
        try {
          await navigator.clipboard.writeText(url);
          setDone(true);
          setTimeout(() => setDone(false), 1_600);
        } catch {
          // No clipboard either; the address bar still has it.
        }
      }}
    >
      {done ? "Link copied" : label}
    </CutButton>
  );
}

/** "Ask whoever pays you to match it": a message, with a link to /teams that names the saver. */
export function AskForMatch({ from, className, label = "Ask whoever pays you to match it" }: { from: string; className?: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className={className}
      onClick={async () => {
        const url = `${window.location.origin}/teams?from=${encodeURIComponent(from)}`;
        const text = "I save part of what I'm paid into stocks I own, with Scrip. Would you match it? You can add stock straight to my wallet with one signature, and it prints a receipt that says why.";
        try {
          if (navigator.share) {
            await navigator.share({ title: "Would you match my savings?", text, url });
            return;
          }
        } catch {
          return;
        }
        try {
          await navigator.clipboard.writeText(`${text} ${url}`);
          setDone(true);
          setTimeout(() => setDone(false), 2_000);
        } catch {
          // Nothing to copy into.
        }
      }}
    >
      {done ? "Message copied: send it to whoever pays you" : label}
    </button>
  );
}
