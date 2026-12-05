#!/usr/bin/env bash
#
# Build the web app on the VM and serve it, without taking scrip.work down while it builds.
#
#   bash deploy/vm-web.sh            build into the folder not being served, then serve it
#   bash deploy/vm-web.sh rollback   serve the other folder again: the previous build
#
# Next writes its build folder's name into every route module (`distDir:".next-build"`), and
# `next build` empties that folder before it writes. Until 6 December 2026 the VM served the
# folder `npm run build` writes, so every page answered 500 for the whole length of every
# deploy's build, measured that day. Two folders take turns: a build goes into the one not being
# served, and the web app is restarted onto it only once the build exits 0. The other keeps the
# previous build, so a rollback is a restart. `var/web-build` names the folder being served, and
# deploy/ecosystem.vm.cjs reads it; `src/lib/build-dirs.test.ts` holds the two lists together.
set -euo pipefail

FOLDERS=".next-a .next-b"

cd /home/ubuntu/scrip
# shellcheck disable=SC1091
source "$HOME/.nvm/nvm.sh" >/dev/null
nvm use 22 >/dev/null

serving=$(cat var/web-build 2>/dev/null || true)
if [ "$serving" = ".next-a" ]; then other=.next-b; else other=.next-a; fi

serve() {
  echo "$1" > var/web-build
  # The config rsync brings is copied fresh before anything is deleted: on 23 September a missing
  # ecosystem.config.cjs made `pm2 start` fail after `pm2 delete` had stopped the site.
  cp deploy/ecosystem.vm.cjs ecosystem.config.cjs
  pm2 delete scrip-web >/dev/null 2>&1 || true
  pm2 start ecosystem.config.cjs --only scrip-web >/dev/null
  pm2 save >/dev/null
  echo "scrip-web serves $1"
}

if [ "${1:-}" = "rollback" ]; then
  [ -f "$other/BUILD_ID" ] || { echo "no build in $other to roll back to" >&2; exit 1; }
  serve "$other"
  exit 0
fi

# Type declarations are for the build's own type check; a running server never reads them. Every
# folder's routes.d.ts declares the global PageProps, so only the new build may have one.
for d in $FOLDERS .next-build; do rm -rf "$d/types"; done

NEXT_DIST_DIR="$other" npx next build
serve "$other"
