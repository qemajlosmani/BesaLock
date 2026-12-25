import { defineConfig } from 'vitest/config';

// The Angular app has its own test run, see apps/web.
export default defineConfig({
  test: {
    // Argon2id is slow on purpose, and slower when everything runs side by side.
    testTimeout: 30_000,
    include: [
      'packages/*/src/**/*.test.ts',
      'apps/{server,cli,extension}/src/**/*.test.ts',
      'tests/**/*.test.ts',
    ],
  },
});
