import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * THE BUILD DIRECTORY IS WRITTEN IN FOUR PLACES, AND THEY DRIFT.
 *
 * `npm run build` writes beside the directory a dev server is serving from, because building
 * over it turns every route into a 500 until restart (measured here, 2026-09-12). That means
 * a second output directory exists, and it has to be named in the build script, .gitignore,
 * .prettierignore and the ESLint ignores.
 *
 * It was named in two of them. ESLint then walked 20 files of generated bundle output and
 * reported 562 errors in code nobody wrote — which is not a small annoyance: a lint run that
 * reports 5,828 problems is a lint run nobody reads, and the next real error hides in it.
 */
const root = join(__dirname, "..", "..");
const read = (p: string) => readFileSync(join(root, p), "utf8");

describe("every build output directory is ignored everywhere", () => {
  const script = JSON.parse(read("package.json")).scripts.build as string;
  const match = /NEXT_DIST_DIR=([^\s]+)/.exec(script);
  const dirs = [".next", ...(match ? [match[1]!] : [])];

  it("names a distinct build directory so a build cannot clobber a running server", () => {
    expect(match, "npm run build no longer sets NEXT_DIST_DIR").toBeTruthy();
    expect(match![1]).not.toBe(".next");
  });

  for (const dir of dirs) ignoredEverywhere(dir);
});

/**
 * THE VM'S BUILD TAKES TURNS IN TWO MORE FOLDERS, NAMED IN THE SCRIPT AND IN THE PROCESS CONFIG.
 *
 * Next writes its build folder's name into every route module, and `next build` empties that
 * folder first. The VM served `.next-build`, the folder `npm run build` writes, so every page
 * answered 500 for the length of every deploy's build until 6 December 2026. deploy/vm-web.sh
 * builds into whichever of two folders is not being served; deploy/ecosystem.vm.cjs serves only
 * a folder on its own list. A folder the config does not know would be served as `.next-build`.
 */
describe("the VM's two build folders agree between the script and the process config", () => {
  const script = read("deploy/vm-web.sh");
  const folders = /^FOLDERS="([^"]+)"$/m.exec(script)?.[1]?.split(/\s+/) ?? [];
  const config = /const BUILD_FOLDERS = \[([^\]]*)\]/.exec(read("deploy/ecosystem.vm.cjs"))?.[1] ?? "";
  const served = [...config.matchAll(/"([^"]+)"/g)].map((m) => m[1]);

  it("names two folders, neither of them a folder anything else builds into", () => {
    expect(folders).toHaveLength(2);
    expect(new Set(folders).size).toBe(2);
    for (const f of folders) expect([".next", ".next-build"]).not.toContain(f);
  });

  it("the process config serves exactly the folders the script builds into", () => {
    expect(served).toEqual(folders);
  });

  for (const dir of folders) {
    ignoredEverywhere(dir);

    it(`${dir}'s types are in tsconfig's include, so a build there never rewrites tsconfig.json`, () => {
      expect(JSON.parse(read("tsconfig.json")).include).toContain(`${dir}/types/**/*.ts`);
    });
  }
});

function ignoredEverywhere(dir: string): void {
  it(`${dir} is in .gitignore`, () => {
    expect(read(".gitignore")).toMatch(new RegExp(`^${escape(dir)}/?$`, "m"));
  });

  it(`${dir} is in the ESLint ignores`, () => {
    expect(read("eslint.config.mjs")).toContain(`"${dir}/**"`);
  });

  it(`${dir} is in .prettierignore`, () => {
    expect(read(".prettierignore")).toMatch(new RegExp(`^${escape(dir)}$`, "m"));
  });
}

function escape(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
