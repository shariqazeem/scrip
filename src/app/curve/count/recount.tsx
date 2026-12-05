"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/**
 * While a round is reading the chain, the page reads itself again every fifteen seconds, so the new
 * count appears where the old one was. Nothing moves once it's done.
 */
export function Recount({ counting }: { counting: boolean }) {
  const router = useRouter();
  useEffect(() => {
    if (!counting) return;
    const id = setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, 15_000);
    return () => clearInterval(id);
  }, [counting, router]);
  return null;
}
