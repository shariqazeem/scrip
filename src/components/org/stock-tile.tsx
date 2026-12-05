import { StockLogo } from "@/components/stock/stock-logo";

/** A stock's square tile: its logo when the mint is known, else the first letter of its name. */
export function StockTile({ mint, name, size = 36 }: { mint?: string | null; name?: string | null; size?: number }) {
  return (
    <span className="sp-tile" style={{ width: size, height: size }} aria-hidden="true">
      {mint ? <StockLogo mint={mint} size={size} /> : (name ?? "").slice(0, 1).toUpperCase()}
    </span>
  );
}
