// Playwright UI test harness. Run with: npm run test:e2e
// Uses the installed Microsoft Edge (no browser download). The backend is faked per test
// (e2e/support/mock-api.js), so only the Vue dev server is needed; it is started if not running.
const { defineConfig, devices } = require('@playwright/test');

// E2E_PORT runs the dev server for this checkout on its own port (default 8080), so several
// checkouts (e.g. git worktrees) can run their suites at the same time.
const PORT = Number(process.env.E2E_PORT || 8080);

module.exports = defineConfig({
  testDir: './e2e',
  testMatch: '**/*.spec.js',
  fullyParallel: true,
  workers: 3,
  timeout: 30_000,
  expect: { timeout: 7_000 },
  reporter: [['list']],
  use: {
    baseURL: `http://localhost:${PORT}`,
    channel: 'msedge',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Edge'], channel: 'msedge', viewport: { width: 1366, height: 850 } } },
    { name: 'mobile', use: { ...devices['Pixel 7'], channel: 'msedge' } },
  ],
  webServer: {
    command: `npm run serve -- --port ${PORT}`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: true,
    timeout: 120_000,
  },
});
