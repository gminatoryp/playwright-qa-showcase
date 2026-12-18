# Firestore security-rules tests

The cheapest tier that can catch an authorization bug. These tests evaluate
`firestore.rules` — read from disk, so they can never drift from what gets
deployed — against the Firestore emulator, with no app code and no browser in
the way.

```
npm run test:rules
```

Two prerequisites, both checked up front so a missing one is the first thing
the script says rather than something you dig out of emulator output:

- **A JRE on PATH** — the Firestore emulator is a Java jar. `brew install
  --cask temurin` on macOS, `sudo apt install default-jre` on Debian/Ubuntu.
- **`npm ci`** — vitest and `@firebase/rules-unit-testing` are devDependencies,
  so a `node_modules` from before this suite landed will not have them. Use
  `npm ci` rather than `npm install`: it wipes the tree and installs exactly
  the committed lockfile. Layering an install onto a long-stale `node_modules`
  has produced a half-written `@grpc/grpc-js` here — the Firestore SDK loads it
  for its Node transport, and the suite then fails to import at all with
  `Cannot find module './constants'`. `rm -rf node_modules && npm ci` clears
  that.

That boots the emulator (`firebase-tools emulators:exec --only firestore`) on
the throwaway project `demo-ibc-test` and runs `vitest --config
vitest.rules.config.js` inside it.

## Safety

Nothing here can reach production:

- The project id is `demo-ibc-test`. A `demo-` prefix makes the emulator run
  fully offline — it refuses to contact a real Firebase project even if
  credentials happen to be in the environment.
- `tests/rules/helpers.js` throws unless `FIRESTORE_EMULATOR_HOST` is set, which
  only `emulators:exec` does. A bare `vitest --config vitest.rules.config.js`
  fails loudly rather than pointing at whatever the SDK would default to.

## How the tests are shaped

Every case is one caller doing one operation on one document.

- **Identity.** `dbAs(env, role)` signs in as one of the nine roles from
  `TABS_BY_ROLE`, backed by a real `users/{uid}` document — the same document
  `userRole()` reads inside the rules. `dbAsOwner` is the protected
  `owner@example.com` admin, `dbAsStranger` is a signed-in caller with *no*
  role document (the `exists()` branch of the role helpers), and `dbAnon` is the
  unauthenticated check-in page.
- **Isolation.** `resetAndSeedRoles` clears Firestore and re-seeds the role
  documents before every test, so each test passes alone, in any order, and
  repeated.
- **Both directions.** Every rule has at least one allow test and one deny test,
  and the role-varying cases are table-driven off `ROLES` so a new role cannot
  be added without these tests having an opinion about it.
- **Values, not just verdicts.** An allowed write is read back with the rules
  disabled and its content asserted, so "succeeded" means the data landed.

## The groupings are the rules', not the tab table's

`MANAGER_ROLES` and `COUNTER_ROLES` mirror `isManager()` and `isCounter()` in
`firestore.rules`, which are deliberately broader than the tab sets — `elder`,
for instance, has only the dashboard and reports tabs but is inside
`isManager()` and so can write the roster. The tests assert the rules as
written; where that diverges from what a role can reach in the UI, the UI is the
thing to look at.
