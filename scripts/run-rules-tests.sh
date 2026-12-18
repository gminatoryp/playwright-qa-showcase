#!/usr/bin/env bash
# Runs the Firestore security-rules suite against the emulator.
#
# The rules are loaded from firestore.rules verbatim and evaluated against the
# throwaway project demo-ibc-test. A "demo-" project id makes the emulator run
# fully offline — it will not reach a real Firebase project even if credentials
# happen to be present — and tests/rules/helpers.js additionally refuses to run
# unless FIRESTORE_EMULATOR_HOST is set, which only emulators:exec does.
set -euo pipefail

PROJECT=demo-ibc-test

# The Firestore emulator is a Java jar, so this suite needs a JRE on PATH.
# firebase-tools does check, but only after npm's own output and after it has
# started tearing emulators down, so the real cause scrolls past. Say it first,
# and say what to install.
if ! java -version >/dev/null 2>&1; then
  echo "✖ The Firestore emulator needs Java, and none was found on PATH." >&2
  echo "  The rules suite runs inside the emulator, so it cannot start without one." >&2
  echo "" >&2
  echo "  macOS:         brew install --cask temurin" >&2
  echo "  Debian/Ubuntu: sudo apt install default-jre" >&2
  echo "" >&2
  echo "  Any JRE 11 or newer will do. Re-run once \`java -version\` prints a version." >&2
  exit 1
fi

# vitest and the rules-testing library come from devDependencies, and a stale
# node_modules is easy to end up with after a pull that changed package.json.
# Check before starting the emulator rather than after: emulators:exec downloads
# a 137MB jar and boots it, and only then does vitest fail to resolve itself.
missing=()
[ -d node_modules/vitest ] || missing+=("vitest")
[ -d node_modules/@firebase/rules-unit-testing ] || missing+=("@firebase/rules-unit-testing")
if [ ${#missing[@]} -gt 0 ]; then
  echo "✖ Missing from node_modules: ${missing[*]}" >&2
  echo "  Run \`npm ci\` and try again." >&2
  echo "  Prefer \`npm ci\` over \`npm install\` here: it installs exactly the" >&2
  echo "  committed lockfile into a fresh tree, rather than layering onto a" >&2
  echo "  stale one and risking a half-populated package." >&2
  exit 1
fi

# The emulator serves plain HTTP on loopback. An outbound proxy in the
# environment must not be consulted for it, or the rules-unit-testing REST
# calls (load rules, clear data) fail with a proxy error that reads like a
# rules failure.
export NO_PROXY="localhost,127.0.0.1,::1${NO_PROXY:+,$NO_PROXY}"
export no_proxy="$NO_PROXY"

npx -y firebase-tools emulators:exec --only firestore --project "$PROJECT" '
  set -e
  HTTP_PROXY= HTTPS_PROXY= http_proxy= https_proxy= \
    npx vitest run --config vitest.rules.config.js
'
