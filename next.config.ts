import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import type { NextConfig } from "next";

const __dirname = dirname(fileURLToPath(import.meta.url));

const nextConfig: NextConfig = {
  /**
   * BUILD BESIDE THE RUNNING SERVER, NOT OVER IT.
   *
   * `next build` rewrites `.next` in place while `next dev` (or `next start`) is serving from
   * it, so for the length of a build every page the old process tries to render can miss its
   * manifest — measured here on 2026-09-12: a `npm run build` against a live dev server turned
   * every route into an Internal Server Error until the server was restarted, with
   * `ENOENT: .next/server/app/app/page/build-manifest.json` in the log.
   *
   * `npm run build` now writes to `.next-build` and leaves the serving directory alone. Ported
   * from Sage, where the same thing happened on production during five consecutive deploys.
   *
   * The name of the folder is written into every route module at build time, so a build is served
   * only from the folder it was built in. On the VM, `deploy/vm-web.sh` builds into `.next-a` or
   * `.next-b`, whichever is not being served (the VM served `.next-build` itself until 6 December
   * 2026, and every deploy's build took the site down until the restart).
   */
  distDir: process.env.NEXT_DIST_DIR || ".next",
  // Pin the workspace root so Turbopack never infers it from a stray lockfile
  // elsewhere on the machine.
  turbopack: { root: __dirname },
  // better-sqlite3 is a native module — keep it out of the server bundle.
  serverExternalPackages: ["better-sqlite3"],
  /**
   * Retired pages, kept as addresses. Saving is Scrip's job, done by its servers and checked by
   * the program; nobody using Scrip needs a page about the machinery, so old links land on the
   * page that says what a save is.
   */
  async redirects() {
    return [
      { source: "/docs/keepers", destination: "/docs/how-the-rule-sees-money", permanent: true },
      // One host. A wallet's sign-in names the domain it was asked from, and a session cookie
      // belongs to one host: www and the old sslip.io address would each be a second, broken one.
      ...["www.scrip.work", "scrip.80.225.209.190.sslip.io"].map((host) => ({
        source: "/:path*",
        has: [{ type: "host" as const, value: host }],
        destination: "https://scrip.work/:path*",
        permanent: true,
      })),
    ];
  },
};

export default nextConfig;
