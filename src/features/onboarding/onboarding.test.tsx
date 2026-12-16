import { describe, expect, it } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { axeViolations, renderApp } from '@/test/renderApp';

describe('Onboarding (UI integration)', () => {
  it('redirects a first-time learner to setup and remembers where they were going', async () => {
    const { router } = await renderApp('/simulations/budget', { firstRun: true });
    expect(await screen.findByRole('heading', { level: 1, name: /practise real money decisions/i })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/welcome');
    expect(router.state.location.state).toEqual({ from: '/simulations/budget' });
  });

  it('completes setup and applies every choice', async () => {
    const user = userEvent.setup();
    const { api, router } = await renderApp('/', { firstRun: true });
    await user.click(await screen.findByRole('button', { name: 'Get started' }));

    expect(await screen.findByRole('heading', { level: 1, name: 'About you' })).toHaveFocus();
    await user.type(screen.getByLabelText(/what should we call you/i), 'Sam');
    await user.click(screen.getByLabelText(/confident/i));
    await user.click(screen.getByRole('button', { name: 'Continue' }));

    // Focus is required.
    await user.click(await screen.findByRole('button', { name: 'Continue' }));
    expect(await screen.findByText(/choose one to continue/i)).toBeInTheDocument();
    await user.click(screen.getByLabelText(/start an emergency fund/i));
    await user.click(screen.getByRole('button', { name: 'Continue' }));

    // The profile step shows the fictional identity and suggests targets from the plan's essentials.
    expect(await screen.findByRole('heading', { level: 1, name: /your starting point/i })).toBeInTheDocument();
    expect(screen.getByRole('table', { name: /simulated starting accounts/i })).toHaveTextContent('Everyday Checking');
    const target = screen.getByLabelText(/emergency-fund savings goal/i);
    await user.clear(target);
    await user.type(target, '200');
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    expect(await screen.findByText(/between \$500 and \$100,000/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /use 3 months/i }));
    const threeMonths = Number((target as HTMLInputElement).value) * 100;
    expect(threeMonths).toBeGreaterThan(0);
    await user.click(screen.getByRole('button', { name: 'Continue' }));

    // Confident learners default to independent mode.
    expect(await screen.findByLabelText(/independent/i)).toBeChecked();
    await user.click(screen.getByRole('button', { name: 'Finish setup' }));

    expect(await screen.findByRole('heading', { level: 1, name: 'You’re set up, Sam' })).toBeInTheDocument();
    const state = api.getState();
    expect(state.profile).toMatchObject({ displayName: 'Sam', experienceLevel: 'advanced', focus: 'emergency-fund', onboarding: { status: 'completed' } });
    expect(state.settings.mode).toBe('independent');
    expect(state.goals[0]!.target).toBe(threeMonths);

    await user.click(screen.getByRole('link', { name: 'Start this lesson' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/learn/lesson/pf-emergency-fund'));
  });

  it('lets a learner skip setup and continue to the page they asked for', async () => {
    const user = userEvent.setup();
    const { api, router } = await renderApp('/progress', { firstRun: true });
    await user.click(await screen.findByRole('button', { name: 'Skip setup' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'My progress' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/progress');
    expect(api.getState().profile.onboarding?.status).toBe('skipped');
  });

  it('can be re-run from Settings with current values and cancelled without changes', async () => {
    const user = userEvent.setup();
    const { api } = await renderApp('/settings');
    await user.click(await screen.findByRole('link', { name: 'Run setup again' }));
    await user.click(await screen.findByRole('button', { name: 'Get started' }));
    await screen.findByRole('heading', { level: 1, name: 'About you' });
    const before = api.getState();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Settings & account' })).toBeInTheDocument();
    expect(api.getState()).toBe(before);
  });

  it.each([0, 1, 2, 3, 4])('has no detectable accessibility violations on step %i', async (target) => {
    const user = userEvent.setup();
    await renderApp('/welcome', { firstRun: true });
    await user.click(await screen.findByRole('button', { name: 'Get started' }));
    if (target >= 2) {
      await user.click(screen.getByRole('button', { name: 'Continue' }));
      await user.click(await screen.findByLabelText(/build a budget/i));
    }
    for (let i = 2; i < target; i += 1) await user.click(screen.getByRole("button", { name: "Continue" }));
    if (target === 0) await user.click(screen.getByRole('button', { name: 'Back' }));
    await screen.findByRole('heading', { level: 1 });
    expect(await axeViolations()).toEqual([]);
  }, 15_000);
});
