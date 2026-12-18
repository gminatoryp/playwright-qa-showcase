import { defineConfig } from 'vitest/config';

// Firestore security-rules tests. These are a separate project from the unit
// suite because they need a running emulator (`npm run test:rules` boots one),
// and because they share a single Firestore instance: every file clears the
// database between tests, so nothing may run in parallel with anything else.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/rules/**/*.test.js'],
    globals: false,
    // Silences the SDK's logging of the denials these tests provoke on purpose.
    setupFiles: ['tests/rules/setup.js'],
    // Rules evaluation round-trips to the emulator; the default 5s is tight
    // for the table-driven cases that walk all nine roles.
    testTimeout: 20000,
    hookTimeout: 30000,
    fileParallelism: false,
    sequence: { concurrent: false },
    maxWorkers: 1,
    minWorkers: 1,
  },
});
