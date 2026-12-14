import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

/** Waits for the route's content and any entrance animation to settle so measurements reflect the final state. */
async function settled(page: Page) {
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
}

const isMobile = (page: Page) => (page.viewportSize()?.width ?? 1440) < 1024;

async function navigate(page: Page, name: RegExp) {
  if (isMobile(page)) {
    await page.getByRole('button', { name: 'Open navigation menu' }).click();
    await page.getByRole('dialog', { name: 'Navigation menu' }).getByRole('link', { name }).click();
  } else {
    await page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name }).click();
  }
}

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: /net worth/i })).toBeVisible();
});

const PAGES = ['/', '/learn', '/learn/lesson/pf-gross-vs-net', '/simulations', '/simulations/banking', '/simulations/budget', '/challenges', '/challenges/first-paycheck', '/progress', '/settings'];

for (const path of PAGES) {
  test(`axe (WCAG 2.2 A/AA) finds no violations on ${path}`, async ({ page }) => {
    await page.goto(path);
    await settled(page);
    const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
    expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(' | ')}`)).toEqual([]);
  });
}

test('dark theme also passes axe colour contrast on the dashboard and budget', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  for (const path of ['/', '/simulations/budget', '/simulations/banking']) {
    await page.goto(path);
    await settled(page);
    const results = await new AxeBuilder({ page }).withRules(['color-contrast']).analyze();
    expect(results.violations.map((v) => `${path} ${v.id}: ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(' | ')}`)).toEqual([]);
  }
});

test('navigation reaches every primary section', async ({ page }) => {
  for (const [link, heading] of [[/^learn$/i, 'Learn'], [/simulations/i, 'Simulations'], [/challenges/i, 'Challenges'], [/my progress/i, 'My progress'], [/settings/i, 'Settings & account'], [/dashboard/i, /net worth/i]] as const) {
    await navigate(page, link);
    await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
  }
});

test('a transfer posts, persists across reload and keeps the ledger reconciled', async ({ page }) => {
  await page.goto('/simulations/banking');
  await page.getByRole('button', { name: 'Transfer', exact: true }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Transfer money' });
  await dialog.getByLabel('Amount').fill('200');
  await dialog.getByRole('button', { name: 'Review' }).click();
  await dialog.getByRole('button', { name: 'Confirm and post' }).click();
  await expect(page.getByText('Transfer posted')).toBeVisible();
  await expect(page.getByText('$1,879.79').first()).toBeVisible();
  await page.reload();
  await expect(page.getByText('$1,879.79').first()).toBeVisible();
  await page.goto('/settings');
  await expect(page.getByText('Ledger verified')).toBeVisible();
});

test('the first-paycheck challenge runs and shows evaluated results', async ({ page }) => {
  await page.goto('/challenges/first-paycheck');
  await page.getByRole('button', { name: /continue to take-home pay/i }).click();
  await page.getByRole('button', { name: /continue to build the budget/i }).click();
  await page.getByLabel(/shared two-bedroom/i).check();
  await page.getByLabel('Utilities & phone').fill('180');
  await page.getByLabel('Groceries').fill('400');
  await page.getByLabel(/bike \+ occasional rideshare/i).check();
  await page.getByLabel('Emergency savings').fill('600');
  await page.getByLabel('Discretionary spending').fill('500');
  await page.getByRole('button', { name: /continue to emergency fund/i }).click();
  await page.getByRole('button', { name: /continue to reasoning/i }).click();
  await page.getByLabel(/extra \$300 a month/i).check();
  await page.getByLabel(/goes on the credit card/i).check();
  await page.getByLabel(/taxes and payroll deductions are withheld/i).check();
  await page.getByLabel(/what trade-off did you make/i).fill('Sharing an apartment keeps housing low so I can build an emergency fund and pay the loan on time.');
  await page.getByRole('button', { name: /continue to review/i }).click();
  await page.getByRole('button', { name: /run the simulated month/i }).click();
  await expect(page.getByRole('heading', { name: /how your plan was evaluated/i })).toBeVisible();
  await expect(page.getByRole('heading', { name: /what happened during the month/i })).toBeVisible();
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag22aa']).analyze();
  expect(results.violations.map((v) => v.id)).toEqual([]);
});

test('keyboard users can skip to content and operate the transfer dialog', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium');
  await page.goto('/simulations/banking');
  await settled(page);
  await page.keyboard.press('Tab');
  const skip = page.getByRole('link', { name: /skip to main content/i });
  await expect(skip).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('main')).toBeFocused();
  await page.getByRole('button', { name: 'Transfer', exact: true }).first().focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Transfer money' });
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
});

test('layout does not overflow horizontally', async ({ page }) => {
  for (const path of PAGES) {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, `horizontal overflow on ${path}`).toBeLessThanOrEqual(0);
  }
});
