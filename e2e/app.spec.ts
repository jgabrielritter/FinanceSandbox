import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { readFileSync } from 'node:fs';

/** Waits for the route's content and any entrance animation to settle so measurements reflect the final state. */
async function settled(page: Page) {
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
}

const isMobile = (page: Page) => (page.viewportSize()?.width ?? 1440) < 1024;

async function navigate(page: Page, name: RegExp) {
  if (isMobile(page)) {
    // Phones and iPad portrait: five destinations in the bottom tab bar, Settings in the top bar.
    const tab = page.getByRole('navigation', { name: 'Primary tabs' }).getByRole('link', { name });
    if (await tab.count()) await tab.click();
    else await page.getByRole('banner').getByRole('link', { name }).click();
  } else {
    await page.getByRole('navigation', { name: 'Primary' }).getByRole('link', { name }).click();
  }
}

async function freshStart(page: Page) {
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.goto('/');
  await expect(page).toHaveURL(/\/welcome$/);
}

test.beforeEach(async ({ page }, testInfo) => {
  await freshStart(page);
  if (testInfo.title.startsWith('onboarding')) return;
  await page.getByRole('button', { name: 'Skip setup' }).click();
  await expect(page.getByRole('heading', { level: 1, name: /net worth/i })).toBeVisible();
});

const PAGES = ['/welcome', '/', '/learn', '/learn/lesson/pf-gross-vs-net', '/simulations', '/simulations/banking', '/simulations/budget', '/simulations/investing', '/challenges', '/challenges/first-paycheck', '/challenges/card-paydown', '/challenges/portfolio', '/learn/lesson/inv-funds-fees', '/learn/lesson/inv-rebalancing', '/learn/lesson/pf-card-interest', '/simulations/banking?account=pf:card', '/progress', '/settings'];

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
  for (const [link, heading] of [[/^learn$/i, 'Learn'], [/simulations/i, 'Simulations'], [/challenges/i, 'Challenges'], [/progress/i, 'My progress'], [/settings/i, 'Settings & account'], [/^(dashboard|home)$/i, /net worth/i]] as const) {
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

test('the card paydown challenge runs three statement cycles and shows the statements', async ({ page }) => {
  await page.goto('/challenges/card-paydown');
  await page.getByRole('button', { name: /continue to read the statement/i }).click();
  await page.getByRole('button', { name: /continue to payment plan/i }).click();
  await page.getByLabel(/a fixed amount/i).check();
  await page.getByLabel('Monthly payment').fill('600');
  await page.getByLabel(/soon after the statement arrives/i).check();
  await page.getByRole('button', { name: /continue to spending & cushion/i }).click();
  await page.getByLabel(/from checking \(debit\)/i).check();
  await page.getByRole('button', { name: /continue to reasoning/i }).click();
  await page.getByLabel(/leaving part of the statement unpaid ends the grace period/i).check();
  await page.getByLabel(/lower balance for more days of the cycle/i).check();
  await page.getByLabel('60%').check();
  await page.getByLabel(/why this plan/i).fill('Paying $600 soon after each statement lowers the average daily balance while keeping a cushion.');
  // A reload keeps the unsubmitted plan.
  await page.reload();
  await expect(page.getByText('Your draft is restored')).toBeVisible();
  await page.getByRole('button', { name: /continue to review/i }).click();
  await page.getByRole('button', { name: /run three statement cycles/i }).click();
  await expect(page.getByRole('heading', { name: /how your plan was evaluated/i })).toBeVisible();
  const statements = page.getByRole('table', { name: 'Statements during the challenge' });
  await expect(statements.getByRole('row')).toHaveCount(5);
  await settled(page);
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag22aa']).analyze();
  expect(results.violations.map((v) => v.id)).toEqual([]);
  await page.goto('/progress');
  await expect(page.getByText('Card paydown, attempt 1')).toBeVisible();
});

test('the portfolio challenge invests $25,000, rides out the drop and compares responses', async ({ page }) => {
  await page.goto('/challenges/portfolio');
  await page.getByRole('button', { name: /continue to choose investments/i }).click();
  await page.getByLabel('Amount in SBXT').fill('10000');
  await page.getByLabel('Amount in SBXI').fill('5000');
  await page.getByLabel('Amount in SBXB').fill('9000');
  await page.getByLabel('Amount in SBXM').fill('1000');
  await expect(page.getByText('$25,000.00 invested · $0.00 left')).toBeVisible();
  await page.getByRole('button', { name: /continue to plan for a drop/i }).click();
  await expect(page.getByText(/with your mix, the portfolio would be worth/i)).toBeVisible();
  await page.getByLabel(/rebalance back to the starting mix/i).check();
  await page.getByRole('button', { name: /continue to reasoning/i }).click();
  await page.getByLabel(/each company is a tiny slice of the fund/i).check();
  await page.getByLabel(/locks in the loss and risks missing a recovery/i).check();
  await page.getByLabel(/sells some bonds and buys stocks/i).check();
  await page.getByLabel(/why this portfolio/i).fill('A 60/40 mix of index funds fits a moderate profile, and rebalancing keeps the risk level Jordan chose.');
  await page.reload();
  await expect(page.getByText('Your draft is restored')).toBeVisible();
  await page.getByRole('button', { name: /continue to review/i }).click();
  await page.getByRole('button', { name: /run the year/i }).click();
  await expect(page.getByRole('heading', { name: /how your plan was evaluated/i })).toBeVisible();
  await expect(page.getByText('100', { exact: true })).toBeVisible();
  const responses = page.getByRole('table', { name: /under each response to the drop/i });
  await expect(responses.getByRole('row')).toHaveCount(4);
  await settled(page);
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag22aa']).analyze();
  expect(results.violations.map((v) => v.id)).toEqual([]);
  await page.goto('/progress');
  await expect(page.getByText('Diversified portfolio, attempt 1')).toBeVisible();
});

test('investing lessons open with a knowledge check', async ({ page }) => {
  await page.goto('/learn');
  await expect(page.getByRole('heading', { name: 'What You Own When You Invest' })).toBeVisible();
  await page.goto('/learn/lesson/inv-funds-fees');
  await expect(page.getByRole('heading', { level: 1, name: 'Funds, index funds and expense ratios' })).toBeVisible();
  await page.getByRole('radio', { name: '$80', exact: true }).check();
  await page.getByRole('button', { name: /check answer/i }).click();
  await expect(page.getByText(/\$20,000 × 0.004 = \$80 a year/)).toBeVisible();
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
    const { overflow, culprits } = await page.evaluate(() => {
      const width = document.documentElement.clientWidth;
      // Names the elements that stick out, so a failure says where to look.
      const culprits = [...document.querySelectorAll('body *')]
        .filter((el) => el.getBoundingClientRect().right > width + 1)
        .slice(0, 5)
        .map((el) => `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}[${String(el.getAttribute('class') ?? '').slice(0, 60)}] right=${Math.round(el.getBoundingClientRect().right)}`);
      return { overflow: document.documentElement.scrollWidth - width, culprits };
    });
    expect(overflow, `horizontal overflow on ${path}: ${culprits.join('; ')}`).toBeLessThanOrEqual(0);
  }
});

test('onboarding: a first-time learner completes setup, passes axe on every step and lands on their first lesson', async ({ page }) => {
  const scan = async () => {
    await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
    const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
    expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(' | ')}`)).toEqual([]);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  };
  await expect(page.getByRole('heading', { level: 1, name: /practise real money decisions/i })).toBeVisible();
  await scan();
  await page.getByRole('button', { name: 'Get started' }).click();
  await page.getByLabel(/what should we call you/i).fill('Riley');
  await scan();
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByLabel(/build a budget i can stick to/i).check();
  await scan();
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('table', { name: /simulated starting accounts/i })).toBeVisible();
  await page.getByRole('button', { name: /use 6 months/i }).click();
  await scan();
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByLabel(/^guided/i)).toBeChecked();
  await scan();
  await page.getByRole('button', { name: 'Finish setup' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'You’re set up, Riley' })).toBeVisible();
  await scan();
  await page.getByRole('link', { name: 'Start this lesson' }).click();
  await expect(page.getByRole('heading', { level: 1, name: /building a monthly budget/i })).toBeVisible();
  // Setup persists: reloading does not send the learner back to setup.
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: /net worth/i })).toBeVisible();
  await expect(page.getByText('Building a monthly budget').first()).toBeVisible();
});

test('onboarding: deep links survive the first-run redirect when setup is skipped', async ({ page }) => {
  await page.goto('/simulations/budget');
  await expect(page).toHaveURL(/\/welcome$/);
  await page.getByRole('button', { name: 'Skip setup' }).click();
  await expect(page).toHaveURL(/\/simulations\/budget$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Budget' })).toBeVisible();
});

test('an unsubmitted challenge plan survives a reload and can be continued from Challenges', async ({ page }) => {
  await page.goto('/challenges/first-paycheck');
  await page.getByRole('button', { name: /continue to take-home pay/i }).click();
  await page.getByRole('button', { name: /continue to build the budget/i }).click();
  await page.getByLabel(/shared two-bedroom/i).check();
  await page.getByLabel('Groceries').fill('400');
  // Reload straight away: the page saves on leave, not only after the autosave delay.
  await page.reload();
  await expect(page.getByText('Your draft is restored')).toBeVisible();
  await expect(page.getByRole('heading', { level: 2, name: 'Build the budget' })).toBeVisible();
  await expect(page.getByLabel('Groceries')).toHaveValue('400.00');
  await expect(page.getByLabel(/shared two-bedroom/i)).toBeChecked();
  await settled(page);
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  expect(results.violations.map((v) => v.id)).toEqual([]);

  await page.goto('/challenges');
  await expect(page.getByText(/unsubmitted plan saved at/i)).toBeVisible();
  await page.getByRole('link', { name: /^Continue your plan/ }).click();
  await expect(page.getByLabel('Groceries')).toHaveValue('400.00');
  await page.goto('/');
  await expect(page.getByText('Finish your plan: Managing Your First Paycheck').first()).toBeVisible();
});

test('saved data from the release before card statements is upgraded on load and backed up', async ({ page }) => {
  // Real data saved by that release (see src/services/migrations/fixtures).
  const v1 = readFileSync(new URL('../src/services/migrations/fixtures/v1-before-card-statements.json', import.meta.url), 'utf8');
  await page.evaluate((text) => localStorage.setItem('finance-sandbox:state:v1', text), v1);
  await page.reload();
  const notice = page.getByText('Saved data upgraded').locator('..');
  await expect(notice).toBeVisible();
  await expect(notice.getByText('Late fee of $30.00 posted to Sandbox Rewards Card, dated Dec 26, 2026')).toBeVisible();
  await settled(page);
  expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations).toEqual([]);

  const stored = await page.evaluate(() => ({
    version: (JSON.parse(localStorage.getItem('finance-sandbox:state:v1') ?? '{}') as { schemaVersion?: number }).schemaVersion,
    backup: (JSON.parse(localStorage.getItem('finance-sandbox:state:backup') ?? '{}') as { reason?: string; content?: string }),
  }));
  expect(stored.version).toBe(3);
  expect(stored.backup.reason).toBe('upgraded');
  expect(stored.backup.content).toBe(v1);

  // The upgrade happens once: after a reload the data is simply restored.
  await page.reload();
  await settled(page);
  await expect(page.getByText('Saved data upgraded')).toHaveCount(0);

  await page.goto('/settings');
  await settled(page);
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download backup' }).click();
  expect((await download).suggestedFilename()).toMatch(/^finance-sandbox-backup-v1-\d{4}-\d{2}-\d{2}\.json$/);
});

test('saved data from a newer version is left untouched', async ({ page }) => {
  const newer = JSON.stringify({ schemaVersion: 99, note: 'from the future' });
  await page.evaluate((text) => localStorage.setItem('finance-sandbox:state:v1', text), newer);
  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: 'This saved simulation is from a newer version' })).toBeVisible();
  await settled(page);
  expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations).toEqual([]);
  expect(await page.evaluate(() => localStorage.getItem('finance-sandbox:state:v1'))).toBe(newer);
});

test('a lesson whose text cannot download shows a recoverable error inside the app', async ({ page }) => {
  // Lesson text for each module is its own chunk; simulate losing the connection for one.
  const lessonText = /\/assets\/creditCards-[\w-]+\.js$/;
  await page.route(lessonText, (route) => route.abort('internetdisconnected'));
  await page.goto('/learn/lesson/pf-card-interest');
  await expect(page.getByRole('heading', { level: 1, name: 'This page couldn’t load' })).toBeVisible();
  await settled(page);
  expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()).violations).toEqual([]);
  await page.unroute(lessonText);
  await page.getByRole('button', { name: 'Reload page' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Interest and the minimum-payment trap' })).toBeVisible();
});
