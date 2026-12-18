import { defineConfig } from 'vitest/config';

// Unit tests for the pure logic in src/attendance and scripts/. No browser, no
// Firebase — anything that touches the network or the SDK is mocked in the test
// file that needs it.
//
// Timezone matters more here than in most projects: week keys, token expiry and
// the report labels are all built from *local* calendar dates, and the app has
// already shipped one bug where a positive UTC offset moved a week boundary. The
// `test:unit:tz` script runs this whole suite under three zones for that reason.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/unit/**/*.test.js', 'tests/unit/**/*.test.jsx'],
    globals: false,
    coverage: {
      provider: 'v8',
      reporter: ['text-summary', 'html', 'lcov'],
      reportsDirectory: 'coverage',
      // Only the modules this suite actually claims to cover. Measuring the
      // whole tree would report a low number made of components no unit test
      // is meant to reach, and a threshold nobody trusts is a threshold nobody
      // fixes. The write paths in storage.js and every .jsx are covered at the
      // emulator tier instead, where they can talk to Firestore.
      include: [
        'src/attendance/tokenUtils.js',
        'src/attendance/weeks.js',
        'src/attendance/geoUtils.js',
        'src/attendance/photoUtils.js',
        'src/attendance/rememberedIdentity.js',
        'scripts/test-categories.mjs',
      ],
      thresholds: {
        lines: 90,
        functions: 90,
        branches: 85,
      },
    },
  },
});
