#!/bin/sh
# Runs after `npm run build`. dist/ is a symlink into the site repo, so the build already landed there;
# this commits only that folder and pushes it to the site's main branch.
set -e
SITE="$(cd "$(dirname "$0")/../.." && pwd)/danielninetyfourNextjs"
GAME=public/games/city-builder
[ -d "$SITE" ] || { echo "city-builder: site repo not found, skipping publish"; exit 0; }
cd "$SITE"
node app/games/city-builder/page.regression.test.ts
git add -A -- "$GAME"
if git diff --cached --quiet -- "$GAME"; then echo "city-builder: no changes to publish"; exit 0; fi
git commit -m "chore(games): update Tiny Metropolis build" -- "$GAME"
git push origin main
