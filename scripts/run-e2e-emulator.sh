#!/usr/bin/env bash
# Boots the Firebase emulators, seeds fixtures, serves the app in emulator
# mode, and runs the emulator e2e specs — all against a throwaway local
# project (demo-ibc-test). Never touches production.
set -euo pipefail

# App (Vite) env for emulator mode. A "demo-" project runs the emulator fully
# offline; the API key/app id just need to be non-empty for the SDK to init.
export VITE_USE_EMULATOR=true
export VITE_FIREBASE_PROJECT_ID=demo-ibc-test
export VITE_FIREBASE_API_KEY=demo-key
export VITE_FIREBASE_AUTH_DOMAIN=localhost
export VITE_FIREBASE_STORAGE_BUCKET=demo-ibc-test.appspot.com
export VITE_FIREBASE_MESSAGING_SENDER_ID=000000000000
export VITE_FIREBASE_APP_ID="1:000000000000:web:demo"

# The e2e dev server gets its own port so a developer's own `npm run dev` on 5173
# can never be mistaken for it.
#
# This previously ran on 5173 with no guard, and the "never touches production"
# promise above quietly depended on that port being free. When it wasn't, Vite
# printed "Port 5173 is in use, trying another one..." and moved to 5174 while
# BASE_URL stayed on 5173 — so the readiness curl was satisfied by the *other*
# server, and these specs (which create records and users) ran against whatever
# held 5173: normally a dev server wired to the production project.
export E2E_PORT="${E2E_PORT:-5273}"

if lsof -ti:"$E2E_PORT" -sTCP:LISTEN >/dev/null 2>&1; then
  echo "✖ Port $E2E_PORT is already in use — refusing to start." >&2
  echo "  These specs write to Firestore; running them against an unknown server is unsafe." >&2
  echo "  Free the port, or re-run with E2E_PORT=<free port>." >&2
  exit 1
fi

# emulators:exec starts the emulators, exports FIRESTORE_EMULATOR_HOST /
# FIREBASE_AUTH_EMULATOR_HOST to the child, runs the command, then tears down.
npx firebase-tools emulators:exec --only firestore,auth --project demo-ibc-test '
  set -e
  node scripts/seed-emulator.mjs
  # --strictPort: fail loudly instead of silently sliding to the next free port.
  npx vite dev --port "$E2E_PORT" --strictPort >/tmp/vite-e2e.log 2>&1 &
  VITE_PID=$!
  # Kill the dev server however this block leaves — set -e aborting on a failed
  # seed or QR capture used to skip the kill at the bottom, leaving vite holding
  # the port so the *next* run tripped the port guard and refused to start.
  trap "kill $VITE_PID 2>/dev/null" EXIT
  echo "Waiting for dev server on port $E2E_PORT ..."
  for i in $(seq 1 60); do curl -sf "http://localhost:$E2E_PORT" >/dev/null 2>&1 && break; sleep 1; done

  # Confirm our own server is actually answering before pointing write-performing
  # specs at it. Without this the suite would happily test someone else`s server.
  if ! kill -0 $VITE_PID 2>/dev/null || ! curl -sf "http://localhost:$E2E_PORT" >/dev/null 2>&1; then
    echo "✖ Emulator dev server did not come up on $E2E_PORT — aborting." >&2
    tail -5 /tmp/vite-e2e.log >&2 || true
    kill $VITE_PID 2>/dev/null
    exit 1
  fi

  # The ICF check-in page can only be reached by scanning its QR, so the
  # emulator-camera project needs a video of one to feed to the fake camera
  # device in Chromium. It is captured from the display page of the app itself,
  # which is why this runs after the dev server is up rather than at seed time.
  # (No apostrophes in this block: it is one single-quoted shell string.)
  HTTPS_PROXY= node scripts/make-qr-video.mjs "http://localhost:$E2E_PORT" e2e/.qr-video

  set +e
  # Every emulator-backed project: the write flows, the role walkthrough, the
  # camera-driven ICF specs, and the read-only accessibility pass.
  HTTPS_PROXY= BASE_URL="http://localhost:$E2E_PORT" npx playwright test --project=emulator --project=emulator-camera --project=emulator-camera-sunday --project=a11y
  CODE=$?
  kill $VITE_PID 2>/dev/null
  exit $CODE
'
