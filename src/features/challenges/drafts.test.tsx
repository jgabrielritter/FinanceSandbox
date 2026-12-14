import { describe, expect, it } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { dollars } from '@/domain/core/money';
import { FIRST_PAYCHECK, emptySubmission, type FirstPaycheckSubmission } from '@/domain/learning/exercises/firstPaycheck';
import type { ExerciseDraft } from '@/domain/learning/drafts';
import { axeViolations, renderApp } from '@/test/renderApp';

const EX = FIRST_PAYCHECK.id;
const draftOf = (api: Awaited<ReturnType<typeof renderApp>>['api']) => api.getState().learning.drafts?.[EX];
/** The first-paycheck plan inside a draft (drafts hold any exercise's plan). */
const plan = (draft: ExerciseDraft | undefined) => draft?.submission as FirstPaycheckSubmission | undefined;

/** Opens the app on Challenges with a saved draft on the budget step, then opens the exercise. */
async function withSavedDraft(overrides: { basedOnAttempt?: number } = {}) {
  const user = userEvent.setup();
  const app = await renderApp('/challenges');
  const submission = { ...emptySubmission(), allocations: { ...emptySubmission().allocations, groceries: dollars(400), utilities: dollars(180) } };
  const saved = await app.api.saveExerciseDraft(EX, { submission, step: 2, maxStep: 3, startedAt: '2026-12-14T11:00:00.000Z', ...overrides });
  expect(saved.ok).toBe(true);
  await user.click(await screen.findByRole('link', { name: /^Continue your plan/ }));
  await screen.findByRole('heading', { level: 2, name: 'Build the budget' });
  return { ...app, user };
}

describe('First-paycheck drafts', () => {
  it('saves work automatically and restores it after leaving the page', async () => {
    const user = userEvent.setup();
    const { api, router } = await renderApp('/challenges/first-paycheck');
    expect(await screen.findByText(/saved as a draft in this browser/i)).toBeInTheDocument();
    // Moving between steps alone does not create a draft.
    await user.click(screen.getByRole('button', { name: /continue to take-home pay/i }));
    await user.click(screen.getByRole('button', { name: /continue to build the budget/i }));
    expect(draftOf(api)).toBeUndefined();

    await user.type(screen.getByLabelText('Groceries'), '400');
    await waitFor(() => expect(plan(draftOf(api))?.allocations.groceries).toBe(dollars(400)));
    expect(draftOf(api)).toMatchObject({ step: 2, maxStep: 2 });
    expect(await screen.findByText(/draft saved at/i)).toBeInTheDocument();
    // Drafts never touch the ledger or the attempt history.
    expect(api.getState().learning.attempts).toHaveLength(0);

    // Edits made just before leaving are kept, even before the autosave delay passes.
    await user.type(screen.getByLabelText('Utilities & phone'), '180');
    await act(() => router.navigate('/challenges'));
    expect(plan(draftOf(api))?.allocations.utilities).toBe(dollars(180));
    expect(await screen.findByText(/unsubmitted plan saved at/i)).toBeInTheDocument();

    await user.click(screen.getByRole('link', { name: /^Continue your plan/ }));
    expect(await screen.findByText('Your draft is restored')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Build the budget' })).toBeInTheDocument();
    expect(screen.getByLabelText('Groceries')).toHaveValue('400.00');
    expect(screen.getByLabelText('Utilities & phone')).toHaveValue('180.00');
  });

  it('clears the draft when the plan is submitted', async () => {
    const { api, user } = await withSavedDraft();
    await user.click(screen.getByRole('button', { name: /continue to emergency fund/i }));
    await user.click(screen.getByRole('button', { name: /continue to reasoning/i }));
    await user.click(screen.getByRole('button', { name: /continue to review/i }));
    await user.click(screen.getByRole('button', { name: /run the simulated month/i }));
    expect(await screen.findByRole('heading', { name: /how your plan was evaluated/i })).toBeInTheDocument();
    expect(draftOf(api)).toBeUndefined();
    expect(api.getState().learning.attempts).toHaveLength(1);
    expect(api.getState().learning.attempts[0]!.startedAt).toBe('2026-12-14T11:00:00.000Z');
    // Nothing brings the draft back after the submission.
    await new Promise((r) => setTimeout(r, 700));
    expect(draftOf(api)).toBeUndefined();
    expect(screen.queryByRole('button', { name: 'Back to your draft' })).not.toBeInTheDocument();
  });

  it('asks before discarding a draft, and keeps it if the learner changes their mind', async () => {
    const { api, user } = await withSavedDraft();
    await user.click(screen.getByRole('button', { name: 'Discard draft and start over' }));
    const dialog = await screen.findByRole('dialog', { name: /discard your unsubmitted plan/i });
    await user.click(within(dialog).getByRole('button', { name: 'Keep my draft' }));
    expect(draftOf(api)).toBeDefined();
    expect(screen.getByLabelText('Groceries')).toHaveValue('400.00');

    await user.click(screen.getByRole('button', { name: 'Discard draft and start over' }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Discard and start over' }));
    await waitFor(() => expect(draftOf(api)).toBeUndefined());
    expect(screen.getByRole('heading', { level: 2, name: 'Brief' })).toBeInTheDocument();
    expect(api.getState().audit.at(-1)?.type).toBe('exercise.draft-discarded');
  });

  it('protects a draft when the learner views or revises an earlier attempt', async () => {
    const user = userEvent.setup();
    const { api } = await renderApp('/challenges');
    const first = await api.submitFirstPaycheck({ ...emptySubmission(), allocations: { ...emptySubmission().allocations, housing: dollars(1250) } }, '2026-12-14T10:00:00.000Z');
    expect(first.ok).toBe(true);
    await api.saveExerciseDraft(EX, { submission: { ...emptySubmission(), rationale: 'Second try' }, step: 4, maxStep: 4, startedAt: '2026-12-14T11:00:00.000Z' });
    await user.click(await screen.findByRole('link', { name: /^Continue your plan/ }));
    await screen.findByRole('heading', { level: 2, name: 'Reasoning' });

    await user.click(screen.getByRole('button', { name: 'View results of attempt 1' }));
    await user.click(await screen.findByRole('button', { name: 'Back to your draft' }));
    expect(screen.getByLabelText(/what trade-off did you make/i)).toHaveValue('Second try');

    await user.click(screen.getByRole('button', { name: 'Start a new attempt based on attempt 1' }));
    const dialog = await screen.findByRole('dialog', { name: /replace your unsubmitted plan with attempt 1/i });
    await user.click(within(dialog).getByRole('button', { name: 'Revise attempt 1' }));
    await waitFor(() => expect(draftOf(api)).toMatchObject({ basedOnAttempt: 1, step: 2 }));
    expect(plan(draftOf(api))?.allocations.housing).toBe(dollars(1250));
  });

  it('restored drafts and the confirmation dialog have no detectable accessibility violations', async () => {
    const { user } = await withSavedDraft({ basedOnAttempt: 1 });
    expect(screen.getByText(/revising attempt 1/i)).toBeInTheDocument();
    expect(await axeViolations()).toEqual([]);
    await user.click(screen.getByRole('button', { name: 'Discard draft and start over' }));
    await screen.findByRole('dialog');
    expect(await axeViolations()).toEqual([]);
  });
});
