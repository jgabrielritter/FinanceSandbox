import { defineConfig, devices } from '@playwright/test';

const PORT = 4173;

/**
 * WebKit is the engine on iPhone, iPad and Mac, so it gets its own projects.
 * They run only with E2E_WEBKIT=1 (`npm run test:e2e:webkit`, and in CI),
 * because the WebKit build must first be fetched with
 * `npx playwright install --with-deps webkit`, which not every machine can do.
 * Playwright's WebKit is close to Safari but is not Safari or WKWebView: it
 * does not replace a run on real Apple devices (docs/release/beta-acceptance-checklist.md).
 */
const webkit = process.env.E2E_WEBKIT === '1';

export default defineConfig({
  testDir: './e2e',
  // account/ needs the API server (playwright.account.config.ts); app/ is the installed-app test (node --test, npm run test:e2e:app).
  testIgnore: ['account/**', 'app/**'],
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list']],
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: 'off',
  },
  projects: webkit
    ? [
        { name: 'webkit-mac', use: { ...devices['Desktop Safari'], viewport: { width: 1440, height: 900 } } },
        { name: 'webkit-ipad', use: { ...devices['iPad Pro 11'] } },
        // Landscape iPad is wide enough for the sidebar; portrait gets the tab bar.
        { name: 'webkit-ipad-landscape', use: { ...devices['iPad Pro 11 landscape'] } },
        { name: 'webkit-iphone', use: { ...devices['iPhone 15'] } },
      ]
    : [
        { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } },
        { name: 'mobile', use: { ...devices['Pixel 7'] } },
      ],
  webServer: {
    command: `npm run build && npx vite preview --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
  },
});
