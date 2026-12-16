/**
 * Browser tests for accounts: the built app (with VITE_API_URL) against the
 * real API server and a throwaway Postgres database. Needs TEST_DATABASE_URL.
 * Run with `npm run test:e2e:account`.
 */
import { defineConfig, devices } from '@playwright/test';

const APP_PORT = 4174;
const API_PORT = 8799;
const CODES_PORT = 8798;

export default defineConfig({
  testDir: './e2e/account',
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  reporter: [['list']],
  use: { baseURL: `http://localhost:${APP_PORT}`, trace: 'off' },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } },
    { name: 'mobile', use: { ...devices['Pixel 7'] } },
  ],
  webServer: [
    {
      command: `npm run server:build && exec node e2e/account/startStack.mjs`,
      // Lets the helper stop the server and drop its database (the default is SIGKILL).
      gracefulShutdown: { signal: 'SIGTERM', timeout: 10_000 },
      url: `http://127.0.0.1:${CODES_PORT}/ready`,
      env: { API_PORT: String(API_PORT), CODES_PORT: String(CODES_PORT), APP_ORIGIN: `http://localhost:${APP_PORT}` },
      reuseExistingServer: false,
      timeout: 180_000,
    },
    {
      command: `npx vite build --outDir dist-e2e-account && npx vite preview --outDir dist-e2e-account --port ${APP_PORT} --strictPort`,
      url: `http://localhost:${APP_PORT}`,
      env: { VITE_API_URL: `http://127.0.0.1:${API_PORT}` },
      reuseExistingServer: false,
      timeout: 180_000,
    },
  ],
});
