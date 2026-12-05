import { type NextRequest, NextResponse } from "next/server";
import { FINGERPRINT_RE, telegramUrl, xUrl } from "@/lib/curve/content";
import { readLaunchContent, servable } from "@/lib/curve/content-store";
import { launchNameProblem } from "@/lib/curve/names";
import { curveQuote, isCurveStock } from "@/lib/curve/preset";
import { CURVE_SAVERS } from "@/lib/paused";
import { nameOf } from "@/lib/save/names";
import { siteUrl } from "@/lib/site";

export const runtime = "nodejs";

/**
 * A SCRIP CURVE TOKEN'S METADATA — what wallets and explorers read from the token's `uri`, made
 * from the name, symbol and stock the launcher chose (the same three the chain holds).
 *
 * Since 3 December 2026 a launcher may add their own picture, description, website, X and
 * Telegram; the address then carries `c`, their fingerprint, and this answers with them, Scrip's
 * line under the description. Only once the launch is on chain, only while Scrip has not hidden it
 * (`lib/curve/hidden.ts`), and only as built: the fingerprint is on chain, so it cannot be edited.
 * Without `c`, or when the record cannot be had, the picture is drawn by Scrip from the symbol.
 *
 * Scrip serves this text, so a correction reaches every launch, old ones included, as wallets read
 * it again: it is cached for an hour, not marked immutable. Scrip's line must be true of every
 * preset the address can name: on a public or half launch the launcher keeps half of what is left
 * after Meteora's fifth, on a demonstration none, and in each Scrip's share goes into the stock's
 * Plan. Never "every trading fee goes to savers": it does not. A launch whose launcher keeps every
 * fee carries `f=all` (since 6 December 2026), and its line says nothing of savers: Scrip has no share.
 */
export async function GET(req: NextRequest) {
  const p = req.nextUrl.searchParams;
  const name = (p.get("n") ?? "").trim().slice(0, 32);
  const symbol = (p.get("s") ?? "").trim().toUpperCase().slice(0, 10);
  const stock = p.get("k");
  if (!isCurveStock(stock) || launchNameProblem(name, symbol)) return NextResponse.json({ error: "Not a Scrip Curve token." }, { status: 404 });
  const site = siteUrl();
  const priced = nameOf(curveQuote(stock).symbol);
  const keepsAll = p.get("f") === "all";
  const scripLine = `Launched on Scrip Curve, priced in ${priced}.${CURVE_SAVERS && !keepsAll ? " Scrip's share of every trading fee goes to savers, through a Scrip Plan." : ""} A token, not a stock and not a share of one; Scrip makes no claim about its price.`;
  // The picture's version travels with the address: a launch made before the 1 December 2026 identity keeps its own.
  const drawn = `${site}/api/curve/icon?${new URLSearchParams(p.get("v") === "2" ? { s: symbol, k: stock, v: "2" } : { s: symbol, k: stock })}`;
  const plain = (maxAge: number) =>
    NextResponse.json(
      {
        name,
        symbol,
        description: scripLine,
        image: drawn,
        external_url: `${site}/curve`,
        properties: { files: [{ uri: drawn, type: "image/png" }], category: "image" },
      },
      { headers: { "cache-control": `public, max-age=${maxAge}` } },
    );

  const c = p.get("c");
  if (!c || !FINGERPRINT_RE.test(c)) return plain(3600);
  const rec = await readLaunchContent(c);
  // Not on chain yet, hidden, or the record is gone: Scrip's own, asked again in a minute.
  if (!rec || !(await servable(rec))) return plain(60);
  const image = rec.logo ? `${site}/api/curve/logo/${c}` : drawn;
  const links: Record<string, string> = {};
  if (rec.website) links.website = rec.website;
  if (rec.x) links.twitter = xUrl(rec.x);
  if (rec.telegram) links.telegram = telegramUrl(rec.telegram);
  return NextResponse.json(
    {
      name,
      symbol,
      description: rec.description ? `${rec.description}\n\n${scripLine}` : scripLine,
      image,
      external_url: rec.website ?? `${site}/curve/${rec.pool}`,
      // Where launchpads put a token's links, and the token list's shape, which some explorers read instead.
      ...links,
      ...(Object.keys(links).length > 0 ? { extensions: links } : {}),
      properties: { files: [{ uri: image, type: "image/png" }], category: "image" },
    },
    { headers: { "cache-control": "public, max-age=3600" } },
  );
}
