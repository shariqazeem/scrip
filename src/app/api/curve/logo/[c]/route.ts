import { NextResponse } from "next/server";
import { FINGERPRINT_RE } from "@/lib/curve/content";
import { readLaunchContent, readLaunchLogo, servable } from "@/lib/curve/content-store";
import { siteUrl } from "@/lib/site";

export const runtime = "nodejs";

/**
 * A LAUNCH'S OWN PICTURE, by the fingerprint its token's address carries: the 512 px square PNG
 * Scrip drew from what the launcher uploaded. Served only once the launch is on chain and while
 * Scrip has not hidden it; otherwise the picture Scrip draws from the symbol stands in, so a wallet
 * that kept this address never shows a broken image.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ c: string }> }) {
  const { c } = await params;
  if (!FINGERPRINT_RE.test(c)) return NextResponse.json({ error: "Not a launch's picture." }, { status: 404 });
  const rec = await readLaunchContent(c);
  if (!rec || !rec.logo) return NextResponse.json({ error: "Not a launch's picture." }, { status: 404 });
  const logo = (await servable(rec)) ? await readLaunchLogo(c) : null;
  if (!logo) {
    const drawn = `${siteUrl()}/api/curve/icon?${new URLSearchParams({ s: rec.symbol, k: rec.stock, v: "2" })}`;
    return new Response(null, { status: 302, headers: { location: drawn, "cache-control": "public, max-age=60" } });
  }
  return new Response(new Uint8Array(logo), { headers: { "content-type": "image/png", "cache-control": "public, max-age=3600" } });
}
