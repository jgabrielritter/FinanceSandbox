/**
 * Accounts in a real browser against the real API server and Postgres
 * (playwright.account.config.ts): CORS, the session surviving a reload, the
 * sync code loading on demand, and colour contrast on every account screen.
 */
import { expect, test, type Browser, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const CODES = 'http://127.0.0.1:8798/codes/';
const shots = process.env.SCREENSHOT_DIR;

async function axe(page: Page) {
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
}

async function shot(page: Page, name: string) {
  if (shots) await page.screenshot({ path: `${shots}/${name}-${page.viewportSize()!.width}.png`, fullPage: true });
}

const isMobile = (page: Page) => (page.viewportSize()?.width ?? 1440) < 1024;

/** Where the account and its sync state show: the rail on desktop; Settings > Account on phones and iPad portrait. */
async function accountLine(page: Page) {
  if (isMobile(page)) {
    await page.getByRole('banner').getByRole('link', { name: /settings/i }).click();
    return page.getByRole('region', { name: 'Account' });
  }
  return page.locator('aside');
}

async function startAsGuest(page: Page) {
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.goto('/');
  await page.getByRole('button', { name: 'Skip setup' }).click();
  await expect(page.getByRole('heading', { level: 1, name: /net worth/i })).toBeVisible();
}

async function transfer200(page: Page) {
  await page.goto('/simulations/banking');
  await page.getByRole('button', { name: 'Transfer', exact: true }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Transfer money' });
  await dialog.getByLabel('Amount').fill('200');
  await dialog.getByRole('button', { name: 'Review' }).click();
  await dialog.getByRole('button', { name: 'Confirm and post' }).click();
  await expect(page.getByText('Transfer posted')).toBeVisible();
}

async function enterCode(page: Page, email: string, check = false) {
  await page.getByLabel('Email address').fill(email);
  await page.getByRole('button', { name: 'Email me a code' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Check your email' })).toBeVisible();
  if (check) {
    await axe(page);
    await shot(page, '2-code');
  }
  const { code } = await (await fetch(`${CODES}${encodeURIComponent(email)}`)).json() as { code: string };
  await page.getByLabel('6-digit code').fill(code);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

async function otherDevice(browser: Browser, email: string) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto('/sign-in');
  await enterCode(page, email);
  return { page, close: () => context.close() };
}

test('a guest signs in, brings their simulation, keeps it after a reload, and another device sees it', async ({ page, browser }, testInfo) => {
  const email = `mover-${testInfo.project.name}@example.org`;
  await startAsGuest(page);
  await transfer200(page);

  await page.goto('/settings');
  await expect(page.getByText('You’re using Finance Sandbox without an account.', { exact: false })).toBeVisible();
  await page.getByRole('link', { name: 'Sign in or create an account' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
  await axe(page);
  await shot(page, '1-sign-in');
  await enterCode(page, email, true);

  await expect(page.getByRole('heading', { level: 1, name: 'Bring your simulation to your account?' })).toBeVisible();
  await axe(page);
  await shot(page, '3-choice');
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('heading', { level: 1, name: /net worth/i })).toBeVisible();
  await expect((await accountLine(page)).getByText('Saved to your account')).toBeVisible();

  await page.goto('/simulations/banking');
  await expect(page.getByText('$1,879.79').first()).toBeVisible();
  await page.reload();
  await expect(page.getByText('$1,879.79').first()).toBeVisible();
  await expect((await accountLine(page)).getByText(email, { exact: false })).toBeVisible();

  const phone = await otherDevice(browser, email);
  await expect(phone.page.getByRole('heading', { level: 1, name: /net worth/i })).toBeVisible();
  await phone.page.goto('/simulations/banking');
  await expect(phone.page.getByText('$1,879.79').first()).toBeVisible();
  await phone.close();

  await page.goto('/settings');
  await expect(page.getByRole('heading', { name: 'Account', exact: true })).toBeVisible();
  await axe(page);
  await shot(page, '4-settings');
  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.getByRole('dialog', { name: 'Sign out?' }).getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByText('Signed out', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Sign in or create an account' })).toBeVisible();
  expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('finance-sandbox:sync') || k.startsWith('finance-sandbox:session')))).toEqual([]);
});

test('a learner deletes their account from Settings', async ({ page }, testInfo) => {
  const email = `deleter-${testInfo.project.name}@example.org`;
  await startAsGuest(page);
  await page.goto('/sign-in');
  await enterCode(page, email);
  await expect(page.getByRole('heading', { level: 1, name: /practise real money decisions/i })).toBeVisible(); // a new account's setup
  await page.getByRole('button', { name: 'Skip setup' }).click();
  await page.goto('/settings');
  await page.getByRole('button', { name: 'Delete account' }).click();
  const dialog = page.getByRole('dialog', { name: 'Delete your account?' });
  await dialog.getByLabel('Type DELETE to confirm').fill('DELETE');
  await axe(page);
  await dialog.getByRole('button', { name: 'Delete account' }).click();
  await expect(page.getByText('Account deleted')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Sign in or create an account' })).toBeVisible();
});
