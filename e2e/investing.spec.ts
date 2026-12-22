import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

async function settled(page: Page) {
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
}

async function axe(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  return results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(' | ')}`);
}

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.goto('/');
  await page.getByRole('button', { name: 'Skip setup' }).click();
  await expect(page.getByRole('heading', { level: 1, name: /net worth/i })).toBeVisible();
});

async function openAndFund(page: Page, amount: string) {
  await page.goto('/simulations/investing');
  await page.getByRole('button', { name: 'Open a brokerage account' }).click();
  await expect(page.getByText('Brokerage account opened')).toBeVisible();
  await page.getByRole('button', { name: 'Add money', exact: true }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Add money to invest' });
  await dialog.getByLabel('Amount').fill(amount);
  await dialog.getByRole('button', { name: 'Add money' }).click();
  await expect(page.getByText('Money added to your brokerage account')).toBeVisible();
}

test('investing: open an account, fund it, buy a fund and see it in holdings after a reload', async ({ page }) => {
  await openAndFund(page, '1000');
  await page.getByRole('button', { name: 'Trade SBXT' }).click();
  const ticket = page.getByRole('dialog', { name: 'Buy an investment' });
  await ticket.getByLabel('Shares').fill('2');
  await expect(ticket.getByText('$229.70')).toBeVisible(); // 2 × $114.85, the latest close
  await ticket.getByRole('button', { name: 'Review order' }).click();
  await ticket.getByRole('button', { name: 'Confirm order' }).click();
  await expect(page.getByText('Bought 2 SBXT')).toBeVisible();

  const holdings = page.getByRole('table', { name: /investments you hold/i });
  await expect(holdings.getByRole('rowheader', { name: /SBXT/ })).toBeVisible();
  await expect(page.getByText('$770.30').first()).toBeVisible(); // available to invest
  await page.reload();
  await expect(page.getByRole('table', { name: /investments you hold/i }).getByRole('rowheader', { name: /SBXT/ })).toBeVisible();
  await page.goto('/settings');
  await expect(page.getByText('Ledger verified')).toBeVisible();
});

test('investing: a limit order far from the market stays open, holds cash back, and can be cancelled', async ({ page }) => {
  await openAndFund(page, '500');
  await page.getByRole('button', { name: 'Trade', exact: true }).first().click();
  const ticket = page.getByRole('dialog', { name: 'Buy an investment' });
  await ticket.getByLabel('Investment').selectOption('LRKS');
  await ticket.getByLabel('Order type').selectOption('limit');
  await ticket.getByLabel('Shares').fill('3');
  await ticket.getByLabel('Limit price per share').fill('10');
  await ticket.getByRole('button', { name: 'Review order' }).click();
  await ticket.getByRole('button', { name: 'Confirm order' }).click();
  await expect(page.getByText('Order ord-1 is open')).toBeVisible();
  await expect(page.getByText('$30.00 held for open orders')).toBeVisible();
  await page.getByRole('button', { name: /cancel order ord-1/i }).click();
  await expect(page.getByText('Order ord-1 cancelled')).toBeVisible();
  await expect(page.getByText('Cancelled', { exact: true })).toBeVisible();
});

test('investing: the ticket explains a refusal next to the field', async ({ page }) => {
  await openAndFund(page, '100');
  await page.getByRole('button', { name: 'Trade SBXL' }).click();
  const ticket = page.getByRole('dialog', { name: 'Buy an investment' });
  await ticket.getByLabel('Shares').fill('1');
  await ticket.getByRole('button', { name: 'Review order' }).click();
  await ticket.getByRole('button', { name: 'Confirm order' }).click();
  await expect(ticket.getByText(/available to invest/).last()).toBeVisible();
  await expect(ticket.getByLabel('Shares')).toHaveAttribute('aria-invalid', 'true');
});

test('investing: the watchlist star moves an investment to the top of the market list', async ({ page }) => {
  await page.goto('/simulations/investing');
  const star = page.getByRole('button', { name: 'Watch LRKS' });
  await expect(star).toHaveAttribute('aria-pressed', 'false');
  await star.click();
  await expect(star).toHaveAttribute('aria-pressed', 'true');
  const firstRows = page.getByRole('table', { name: /fictional investments/i }).getByRole('rowheader');
  await expect(firstRows.nth(2)).toContainText('LRKS');
});

test('investing: a security page charts synthetic prices and its range buttons work', async ({ page }) => {
  await page.goto('/simulations/investing/LRKS');
  await settled(page);
  await expect(page.getByRole('heading', { level: 1, name: /LRKS · Larkspur Robotics/ })).toBeVisible();
  await expect(page.getByText('$38.75').first()).toBeVisible();
  await page.getByRole('button', { name: '1 year' }).click();
  await expect(page.getByRole('button', { name: '1 year' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText(/closing price, 1 year/).first()).toBeVisible();
  await page.goto('/simulations/investing/NOPE');
  await expect(page.getByRole('heading', { level: 1, name: /doesn’t exist/i })).toBeVisible();
});

for (const path of ['/simulations/investing', '/simulations/investing/SBXT']) {
  test(`axe (WCAG 2.2 A/AA) finds no violations on ${path}, before and after investing`, async ({ page }) => {
    await page.goto(path);
    await settled(page);
    expect(await axe(page)).toEqual([]);
    await openAndFund(page, '1000');
    await page.getByRole('button', { name: 'Trade LRKS' }).click();
    const ticket = page.getByRole('dialog', { name: 'Buy an investment' });
    await ticket.getByLabel('Shares').fill('10');
    await ticket.getByRole('button', { name: 'Review order' }).click();
    await ticket.getByRole('button', { name: 'Confirm order' }).click();
    await expect(page.getByText('Bought 10 LRKS')).toBeVisible();
    await page.goto(path);
    await settled(page);
    expect(await axe(page)).toEqual([]);
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.reload();
    await settled(page);
    const dark = await new AxeBuilder({ page }).withRules(['color-contrast']).analyze();
    expect(dark.violations.map((v) => v.id)).toEqual([]);
  });
}

test('investing: no page scrolls sideways on a phone', async ({ page }) => {
  await openAndFund(page, '1000');
  for (const path of ['/simulations/investing', '/simulations/investing/MDWB']) {
    await page.goto(path);
    await settled(page);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  }
});

test('investing: dividends arrive as the clock moves and the value chart compares them with money added', async ({ page, isMobile }) => {
  await openAndFund(page, '1000');
  await page.getByRole('button', { name: 'Trade SBXM' }).click();
  const ticket = page.getByRole('dialog', { name: 'Buy an investment' });
  await ticket.getByLabel('Shares').fill('500');
  await ticket.getByRole('button', { name: 'Review order' }).click();
  await ticket.getByRole('button', { name: 'Confirm order' }).click();
  await expect(page.getByText('Bought 500 SBXM')).toBeVisible();
  if (isMobile) await page.getByRole('button', { name: 'Open navigation menu' }).click();
  await page.getByRole('button', { name: 'Advance time' }).locator('visible=true').first().click();
  const advance = page.getByRole('dialog', { name: 'Advance the simulation' });
  await advance.getByLabel(/^End of month/).check();
  await advance.getByRole('button', { name: /advance to/i }).click();
  await expect(page.getByText(/\$1\.62 in dividends paid to your brokerage account/)).toBeVisible();
  if (isMobile) await page.getByRole('button', { name: 'Close navigation menu' }).click();
  const metric = page.getByText('Dividends received').locator('..');
  await expect(metric).toContainText('$1.62');
  await expect(page.getByRole('heading', { name: 'Account value over time' })).toBeVisible();
  await page.getByRole('link', { name: 'SBXM' }).first().click();
  await expect(page.getByText(/3\.90% a year, paid monthly/)).toBeVisible();
});

test('investing: contribute to the retirement plan, set a target mix and rebalance to it', async ({ page }) => {
  await page.goto('/simulations/investing');
  await page.getByRole('link', { name: 'Retirement plan' }).click();
  await expect(page.getByRole('heading', { name: 'Your workplace retirement plan' })).toBeVisible();
  // The plan already holds SBXT and SBXB from the profile's prior contributions.
  await expect(page.getByRole('table', { name: /investments you hold/i }).getByRole('rowheader', { name: /SBXB/ })).toBeVisible();
  // Single companies are not offered in the plan.
  await expect(page.getByRole('button', { name: 'Trade LRKS' })).toHaveCount(0);

  await page.getByRole('button', { name: 'Contribute' }).first().click();
  const contribute = page.getByRole('dialog', { name: 'Contribute to your retirement plan' });
  await contribute.getByLabel('Amount').fill('400');
  await contribute.getByRole('button', { name: 'Contribute' }).click();
  await expect(page.getByText('Contribution added to your retirement plan')).toBeVisible();

  await page.getByRole('button', { name: 'Set a target' }).click();
  const target = page.getByRole('dialog', { name: 'Set a target mix' });
  await target.getByLabel(/^SBXT/).fill('50');
  await target.getByLabel(/^SBXI/).fill('20');
  await target.getByLabel(/^SBXB/).fill('20');
  await target.getByRole('button', { name: 'Save target' }).click();
  await expect(target.getByText(/add up to 90%/)).toBeVisible();
  await target.getByLabel(/^SBXB/).fill('30');
  await target.getByRole('button', { name: 'Save target' }).click();
  await expect(page.getByText('Target mix saved')).toBeVisible();
  const mix = page.getByRole('table', { name: /current share of the account against the target/i });
  await expect(mix.getByRole('rowheader', { name: /SBXI/ })).toBeVisible();

  await page.getByRole('button', { name: 'Rebalance', exact: true }).click();
  const review = page.getByRole('dialog', { name: 'Rebalance to your target' });
  await expect(review.getByText(/Buy .* SBXI \(market, retirement plan\)/)).toBeVisible();
  await review.getByRole('button', { name: /Place \d+ orders?/ }).click();
  await expect(page.getByText('Rebalanced to your target')).toBeVisible();
  await expect(page.getByText('On target. Nothing to trade.')).toBeVisible();
  // The brokerage tab is unchanged: still not opened.
  await page.getByRole('link', { name: 'Brokerage account' }).click();
  await expect(page.getByRole('button', { name: 'Open a brokerage account' })).toBeVisible();
  expect(await axe(page)).toEqual([]);
});

test('investing: the value history shows a time-weighted return', async ({ page }) => {
  await page.goto('/simulations/investing?account=retirement');
  await expect(page.getByText(/Time-weighted return since/)).toBeVisible();
  expect(await axe(page)).toEqual([]);
});
