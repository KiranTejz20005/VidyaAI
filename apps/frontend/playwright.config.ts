import { defineConfig, devices } from '@playwright/test';

/**
 * Two projects:
 *
 *   mocked  Needs no backend, database or secrets. Every API call is answered inside the browser
 *           (e2e/mocked/support.ts). Run it with `npm run test:e2e:mocked`; the config starts its own
 *           dev server.
 *   live    Signs in for real against a running frontend + backend. Set PLAYWRIGHT_BASE_URL and the
 *           E2E_* variables (e2e/live/support.ts), then `npx playwright test --project=live`. It creates
 *           assignments and practice quizzes and uses the AI provider, so point it at a test
 *           environment, never at production. Specs without what they need are skipped.
 *
 * Browsers: `npx playwright install chromium`.
 */
const EXTERNAL_URL = process.env.PLAYWRIGHT_BASE_URL?.trim();
const PORT = Number(process.env.E2E_PORT) || 3100;
const BASE_URL = EXTERNAL_URL || `http://localhost:${PORT}`;

/** Nothing listens here, so a request that a mock misses fails instead of reaching a real API. */
const DEAD_API = 'http://127.0.0.1:59998';

export default defineConfig({
  testDir: './e2e',
  // Generous, because the first visit to a page under `next dev` also compiles it.
  timeout: 120_000,
  expect: { timeout: 45_000 },
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 1 : 2,
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }]],
  use: {
    ...devices['Desktop Chrome'],
    baseURL: BASE_URL,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'mocked', testDir: './e2e/mocked' },
    { name: 'live', testDir: './e2e/live' },
  ],
  // Started only when no running stack was given. Every public variable is set here, because values set in
  // the environment win over .env files: a developer's .env.local cannot point these tests at a hosted API.
  webServer: EXTERNAL_URL
    ? undefined
    : {
        command: `npm run dev -- -p ${PORT}`,
        url: `${BASE_URL}/login`,
        reuseExistingServer: false,
        timeout: 180_000,
        env: {
          NEXT_TELEMETRY_DISABLED: '1',
          NEXT_PUBLIC_API_URL: DEAD_API,
          NEXT_PUBLIC_SOCKET_URL: DEAD_API,
          NEXT_PUBLIC_SUPABASE_URL: '',
          NEXT_PUBLIC_SUPABASE_ANON_KEY: '',
          NEXT_PUBLIC_GOOGLE_CLIENT_ID: '',
          NEXT_PUBLIC_UMAMI_SCRIPT_URL: '',
          NEXT_PUBLIC_UMAMI_WEBSITE_ID: '',
          NEXT_PUBLIC_UMAMI_DOMAINS: '',
        },
      },
});
