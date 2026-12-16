import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { computeBalances } from '@/domain/ledger/ledger';
import { PROFILE_ACCOUNTS as A } from '@/domain/scenarios/profileSeed';
import { axeViolations, renderApp } from '@/test/renderApp';

const posted = (api: Awaited<ReturnType<typeof renderApp>>['api'], id: string) => computeBalances(api.getState().ledger)[id]!.posted;

describe('App (UI integration)', () => {
  it('renders the dashboard from ledger data with simulated labelling', async () => {
    await renderApp('/');
    expect(await screen.findByRole('heading', { level: 1, name: /net worth/i })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: /simulation notice/i })).toHaveTextContent(/simulated with fictional data/i);
    // Checking posted balance from the seed ledger.
    expect(screen.getAllByText('$2,079.79').length).toBeGreaterThan(0);
    expect(screen.getByRole('navigation', { name: 'Primary' })).toBeInTheDocument();
  });

  it('navigates between primary sections', async () => {
    const user = userEvent.setup();
    await renderApp('/');
    const nav = await screen.findByRole('navigation', { name: 'Primary' });
    await user.click(within(nav).getByRole('link', { name: /simulations/i }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Simulations' })).toBeInTheDocument();
    await user.click(within(nav).getByRole('link', { name: /my progress/i }));
    expect(await screen.findByRole('heading', { level: 1, name: 'My progress' })).toBeInTheDocument();
  });

  it('posts a transfer through the review step and updates balances', async () => {
    const user = userEvent.setup();
    const { api } = await renderApp('/simulations/banking');
    const checkingBefore = posted(api, A.checking);
    const savingsBefore = posted(api, A.savings);
    await user.click((await screen.findAllByRole('button', { name: 'Transfer' }))[0]!);
    const dialog = await screen.findByRole('dialog', { name: 'Transfer money' });
    await user.type(within(dialog).getByLabelText('Amount'), '125.50');
    await user.click(within(dialog).getByRole('button', { name: 'Review' }));
    await user.click(await within(dialog).findByRole('button', { name: 'Confirm and post' }));
    await waitFor(() => expect(posted(api, A.checking)).toBe(checkingBefore - 12_550));
    expect(posted(api, A.savings)).toBe(savingsBefore + 12_550);
    expect(await screen.findByText('Transfer posted')).toBeInTheDocument();
    expect(api.reconcile().ok).toBe(true);
  });

  it('rejects an overdraft with a field error and posts nothing', async () => {
    const user = userEvent.setup();
    const { api } = await renderApp('/simulations/banking');
    const count = api.getState().ledger.transactions.length;
    await user.click((await screen.findAllByRole('button', { name: 'Transfer' }))[0]!);
    const dialog = await screen.findByRole('dialog', { name: 'Transfer money' });
    await user.type(within(dialog).getByLabelText('Amount'), '999999');
    await user.click(within(dialog).getByRole('button', { name: 'Review' }));
    const confirm = within(dialog).queryByRole('button', { name: 'Confirm and post' });
    if (confirm) await user.click(confirm);
    expect(await within(dialog).findByText(/insufficient|exceeds|available/i)).toBeInTheDocument();
    expect(api.getState().ledger.transactions.length).toBe(count);
  });

  it('opens the ledger entries behind a transaction', async () => {
    const user = userEvent.setup();
    await renderApp('/simulations/banking');
    await user.click(await screen.findByRole('button', { name: /monthly savings transfer/i }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getAllByText(/debit/i).length).toBeGreaterThan(0);
    expect(within(dialog).getAllByText(/credit/i).length).toBeGreaterThan(0);
    expect(within(dialog).getAllByText('$300.00').length).toBeGreaterThanOrEqual(2);
  });

  it('saves a planned budget amount', async () => {
    const user = userEvent.setup();
    const { api } = await renderApp('/simulations/budget');
    const input = await screen.findByLabelText('Planned amount for Groceries');
    await user.clear(input);
    await user.type(input, '420{Enter}');
    await waitFor(() => {
      const plan = api.getState().budget.plans['2026-12'];
      expect(plan?.lines.find((l) => l.categoryId.includes('groceries'))?.planned).toBe(42_000);
    });
  });

  it('copies the previous month plan into an empty month', async () => {
    const user = userEvent.setup();
    const { api } = await renderApp('/simulations/budget');
    await user.click(await screen.findByRole('button', { name: /copy my last plan/i }));
    await waitFor(() => expect(api.getState().budget.plans['2026-12']?.lines.length).toBeGreaterThan(0));
    expect(api.getState().budget.plans['2026-12']!.plannedIncome).toBe(api.getState().budget.plans['2026-11']!.plannedIncome);
  });

  it('records a lesson knowledge check and completion', async () => {
    const user = userEvent.setup();
    const { api } = await renderApp('/learn/lesson/pf-gross-vs-net');
    expect(await screen.findByRole('heading', { level: 1, name: /gross pay vs\. take-home pay/i })).toBeInTheDocument();
    await user.click(screen.getByLabelText(/about \$4,359/i));
    await user.click(screen.getByRole('button', { name: 'Check answer' }));
    expect(await screen.findByText('Correct')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Mark lesson complete' }));
    await waitFor(() => expect(api.getState().learning.lessons['pf-gross-vs-net']?.status).toBe('completed'));
    expect(api.getState().learning.lessons['pf-gross-vs-net']?.checkCorrect).toBe(true);
  });

  it('starts the next lesson’s knowledge check fresh', async () => {
    const user = userEvent.setup();
    await renderApp('/learn/lesson/pf-gross-vs-net');
    await user.click(await screen.findByLabelText(/about \$4,359/i));
    await user.click(screen.getByRole('button', { name: 'Check answer' }));
    expect(await screen.findByText('Correct')).toBeInTheDocument();
    await user.click(screen.getByRole('link', { name: /next lesson: building a monthly budget/i }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Building a monthly budget' })).toBeInTheDocument();
    expect(screen.queryByText('Correct')).not.toBeInTheDocument();
    expect(screen.getAllByRole('radio').filter((r) => (r as HTMLInputElement).checked)).toEqual([]);
  });

  it('runs the first-paycheck challenge end to end and shows evaluated results', async () => {
    const user = userEvent.setup();
    const { api } = await renderApp('/challenges/first-paycheck');
    const profileBefore = computeBalances(api.getState().ledger)[A.checking];
    await user.click(await screen.findByRole('button', { name: /continue to take-home pay/i }));
    await user.click(screen.getByRole('button', { name: /continue to build the budget/i }));
    await user.click(screen.getByLabelText(/studio apartment/i));
    await user.type(screen.getByLabelText('Utilities & phone'), '180');
    await user.type(screen.getByLabelText('Groceries'), '400');
    await user.click(screen.getByLabelText(/transit pass/i));
    await user.type(screen.getByLabelText('Emergency savings'), '700');
    await user.type(screen.getByLabelText('Discretionary spending'), '600');
    expect(within(screen.getByRole('complementary', { name: 'Plan totals' })).getByRole('status')).toHaveTextContent(/left to assign|every dollar/i);
    await user.click(screen.getByRole('button', { name: /continue to emergency fund/i }));
    await user.click(screen.getByRole('button', { name: /continue to reasoning/i }));
    await user.click(screen.getByLabelText(/extra \$300 a month/i));
    await user.click(screen.getByLabelText(/goes on the credit card/i));
    await user.click(screen.getByLabelText(/taxes and payroll deductions are withheld/i));
    await user.type(screen.getByLabelText(/what trade-off did you make/i), 'I chose the studio over the one-bedroom so I can save $700 a month and keep the loan payment on track.');
    await user.click(screen.getByRole('button', { name: /continue to review/i }));
    await user.click(screen.getByRole('button', { name: /run the simulated month/i }));
    expect(await screen.findByRole('heading', { name: /how your plan was evaluated/i })).toBeInTheDocument();
    const attempt = api.getState().learning.attempts[0]!;
    expect(attempt.evaluation.score).toBeGreaterThanOrEqual(80);
    expect(screen.getByText(/what happened during the month/i)).toBeInTheDocument();
    // The challenge used isolated accounts: the persistent profile is unchanged.
    expect(computeBalances(api.getState().ledger)[A.checking]).toEqual(profileBefore);
    expect(api.reconcile().ok).toBe(true);
  });

  it('applies display settings to the document', async () => {
    const user = userEvent.setup();
    await renderApp('/settings');
    await user.click(await screen.findByLabelText('Dark'));
    await waitFor(() => expect(document.documentElement.dataset.theme).toBe('dark'));
    await user.click(screen.getByLabelText('Reduce motion'));
    await waitFor(() => expect(document.documentElement.dataset.motion).toBe('reduce'));
  });

  it.each(['/', '/learn', '/learn/lesson/pf-monthly-budget', '/simulations', '/simulations/banking', '/simulations/budget', '/challenges', '/challenges/first-paycheck', '/challenges/card-paydown', '/learn/lesson/pf-card-interest', '/progress', '/settings', '/nowhere'])(
    'has no detectable accessibility violations at %s',
    async (path) => {
      await renderApp(path);
      await screen.findByRole('heading', { level: 1 });
      expect(await axeViolations()).toEqual([]);
    },
    15_000,
  );
});
