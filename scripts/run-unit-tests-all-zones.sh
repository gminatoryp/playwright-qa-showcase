#!/usr/bin/env bash
# Run the unit suite once per timezone.
#
# Week keys, token expiry and the report labels are all built from *local*
# calendar dates. A browser runs in whatever zone the attender's phone is set
# to, the scheduled rotator runs with TZ=America/New_York, and a Netlify
# function runs in UTC — so "passes on my machine" means nothing here. The app
# has already shipped one bug (getWeekStart via toISOString) that was invisible
# at a negative UTC offset and returned the previous week at a positive one.
#
# Asia/Kolkata is in the list because its +05:30 offset is both positive and
# not a whole number of hours, which catches a class of date arithmetic that
# whole-hour zones do not.
#
# Needs Node >= 22.19.0: jsdom and its bundled undici require it (undici calls
# worker_threads.markAsUncloneable, which Node 20 does not have). The deploy
# workflows and the Netlify build still run Node 20 — that is deliberate, and
# this floor applies only to running the tests. It is not declared in
# package.json's `engines` on purpose: Netlify reads that field to choose the
# Node version for the production build.
set -uo pipefail

if ! node -e 'const [maj,min]=process.versions.node.split(".").map(Number); process.exit(maj>22||(maj===22&&min>=19)?0:1)'; then
  echo "This suite needs Node >= 22.19.0 for jsdom; found $(node -v)." >&2
  exit 1
fi

ZONES=("America/New_York" "UTC" "Asia/Kolkata")
failed=()

for zone in "${ZONES[@]}"; do
  echo ""
  echo "──────────────────────────────────────────────"
  echo "  TZ=$zone"
  echo "──────────────────────────────────────────────"
  if ! TZ="$zone" npx vitest run "$@"; then
    failed+=("$zone")
  fi
done

echo ""
if [ ${#failed[@]} -gt 0 ]; then
  echo "Unit tests failed in: ${failed[*]}"
  exit 1
fi
echo "Unit tests passed in all ${#ZONES[@]} zones: ${ZONES[*]}"
