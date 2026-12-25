import { defineConfig } from '@playwright/test';
import { NO_LEAK_SERVICE } from './tests/e2e/leaks.ts';

// Runs against the built apps, so call `pnpm build` first. Uses the installed Edge.
export default defineConfig({
  testDir: 'tests/e2e',
  testMatch: '**/*.e2e.ts',
  outputDir: 'tests/e2e/results',
  timeout: 60_000,
  workers: 2,
  use: {
    channel: 'msedge',
    locale: 'en-GB',
    actionTimeout: 8_000,
    launchOptions: { args: [NO_LEAK_SERVICE] },
  },
});
