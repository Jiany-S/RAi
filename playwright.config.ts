import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/browser',
  outputDir: 'results/browser-artifacts',
  forbidOnly: !!process.env.CI,
  workers: 1,
  retries: 0,
  timeout: 30000,
  use: {
    baseURL: 'http://127.0.0.1:4317',
    trace: 'retain-on-failure',
  },
  // Chromium first: it is the default project for `pnpm test:browser`. Firefox and WebKit run with
  // `pnpm test:browser:all` (or `--project=firefox`).
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
  ],
  webServer: [
    {
      command: 'node scripts/browser-fixture.mjs',
      url: 'http://127.0.0.1:4317/workspace-api/bootstrap',
      reuseExistingServer: false,
      timeout: 60000,
      stdout: 'ignore',
      stderr: 'pipe',
    },
    {
      // The live-Radar demo fixture. The specs never press Run Research Radar, so no request
      // leaves the machine during tests.
      command: 'node scripts/browser-fixture.mjs 4318 --live-radar',
      url: 'http://127.0.0.1:4318/workspace-api/bootstrap',
      reuseExistingServer: false,
      timeout: 60000,
      stdout: 'ignore',
      stderr: 'pipe',
    },
  ],
});
