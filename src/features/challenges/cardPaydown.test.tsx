import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { computeBalances } from '@/domain/ledger/ledger';
import { CARD_PAYDOWN, emptyCardPaydownSubmission } from '@/domain/learning/exercises/cardPaydown';
import { PROFILE_ACCOUNTS as A } from '@/domain/scenarios/profileSeed';
import { axeViolations, renderApp } from '@/test/renderApp';

describe('Pay Down a Credit Card (UI)', () => {
  it('walks through the plan, previews the first payment and shows evaluated statements', async () => {
    const user = userEvent.setup();
    const { api } = await renderApp('/challenges/card-paydown');
    const profileBefore = computeBalances(api.getState().ledger)[A.card];

    await user.click(await screen.findByRole('button', { name: /continue to read the statement/i }));
    // The opening statement comes from the statement engine.
    expect(screen.getByText('Minimum payment due').nextElementSibling).toHaveTextContent('$35.00');
    expect(screen.getByText('Utilization').nextElementSibling).toHaveTextContent('60%');

    await user.click(screen.getByRole('button', { name: /continue to payment plan/i }));
    await user.click(screen.getByLabelText(/the full statement balance/i));
    await user.click(screen.getByLabelText(/on the due date/i));
    // Feb 25: $2,250 in checking, $500 cushion kept back by default.
    expect(screen.getByText(/^First payment with this plan/)).toHaveTextContent('First payment with this plan: $1,750.00 on Feb 25, 2027, less than the statement balance');

    await user.click(screen.getByRole('button', { name: /continue to spending & cushion/i }));
    await user.click(screen.getByLabelText(/on the credit card/i));
    const cushion = screen.getByLabelText('Cash cushion to keep in checking');
    await user.clear(cushion);
    await user.type(cushion, '0');

    await user.click(screen.getByRole('button', { name: /continue to reasoning/i }));
    await user.click(screen.getByLabelText(/leaving part of the statement unpaid ends the grace period/i));
    await user.click(screen.getByLabelText(/lower balance for more days of the cycle/i));
    await user.click(screen.getByLabelText('60%'));
    await user.type(screen.getByLabelText(/why this plan/i), 'Paying each statement in full by the due date means no interest, and cash stays in checking until then.');
    await user.click(screen.getByRole('button', { name: /continue to review/i }));
    expect(screen.getByText('First payment').nextElementSibling).toHaveTextContent('$1,800.00 on Feb 25');
    await user.click(screen.getByRole('button', { name: /run three statement cycles/i }));

    expect(await screen.findByRole('heading', { name: /how your plan was evaluated/i })).toBeInTheDocument();
    const attempt = api.getState().learning.attempts[0]!;
    expect(attempt).toMatchObject({ exerciseId: CARD_PAYDOWN.id, evaluation: { score: 98, level: 'mastered' } });
    const statements = screen.getByRole('table', { name: 'Statements during the challenge' });
    expect(within(statements).getAllByText('Paid in full')).toHaveLength(3);
    expect(api.getState().learning.drafts?.[CARD_PAYDOWN.id]).toBeUndefined();
    // Isolated challenge accounts: the learner's own card is unchanged.
    expect(computeBalances(api.getState().ledger)[A.card]).toEqual(profileBefore);
    expect(await axeViolations()).toEqual([]);
  }, 20_000);

  it('restores a saved draft on the step the learner left', async () => {
    const user = userEvent.setup();
    const { api } = await renderApp('/challenges');
    await api.saveExerciseDraft(CARD_PAYDOWN.id, { submission: { ...emptyCardPaydownSubmission(), plan: 'fixed', fixedAmount: 450_00 }, step: 2, maxStep: 3, startedAt: '2026-12-14T11:00:00.000Z' });
    await user.click(await screen.findByRole('link', { name: /^Continue your plan: Pay Down a Credit Card/ }));
    expect(await screen.findByText(/you left off at “payment plan”/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/a fixed amount/i)).toBeChecked();
    expect(screen.getByLabelText('Monthly payment')).toHaveValue('450.00');
  });
});

describe('Profile credit card statement (UI)', () => {
  it('shows the latest statement and fills a payment from it', async () => {
    const user = userEvent.setup();
    await renderApp(`/simulations/banking?account=${A.card}`);
    const section = await screen.findByRole('region', { name: 'Statement' });
    expect(within(section).getByRole('heading', { name: 'November 2026 statement' })).toBeInTheDocument();
    expect(within(section).getAllByText(/does not calculate a credit score/i).length).toBeGreaterThan(0);

    await user.click(screen.getByRole('button', { name: 'Pay card' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Minimum due: $35.00' }));
    expect(within(dialog).getByLabelText(/amount/i)).toHaveValue('35.00');
    await user.click(within(dialog).getByRole('button', { name: 'Statement balance: $180.82' }));
    await waitFor(() => expect(within(dialog).getByLabelText(/amount/i)).toHaveValue('180.82'));
  });
});
