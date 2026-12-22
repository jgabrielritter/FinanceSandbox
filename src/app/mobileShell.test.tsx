import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { PROFILE_ACCOUNTS as A } from '@/domain/scenarios/profileSeed';
import { setHaptics } from '@/platform/haptics';
import { InMemorySyncStore, SyncedSimulation } from '@/services/sync/syncedSimulation';
import { FakeSyncServer } from '@/test/fakeSyncServer';
import { axeViolations, renderApp } from '@/test/renderApp';

const USER = '3d1a5c55-2f0e-4c7a-8d38-5b0a5c9e7f21';

describe('the compact (iPhone and iPad portrait) shell', () => {
  it('has a bottom tab bar with five labelled destinations and Settings in the top bar', async () => {
    const user = userEvent.setup();
    await renderApp('/');
    const tabs = await screen.findByRole('navigation', { name: 'Primary tabs' });
    expect(within(tabs).getAllByRole('link').map((l) => l.textContent)).toEqual(['Home', 'Learn', 'Simulations', 'Challenges', 'Progress']);
    expect(within(tabs).getByRole('link', { name: 'Home' })).toHaveAttribute('aria-current', 'page');

    await user.click(within(tabs).getByRole('link', { name: 'Progress' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'My progress' })).toBeInTheDocument();
    expect(within(tabs).getByRole('link', { name: 'Progress' })).toHaveAttribute('aria-current', 'page');

    await user.click(within(screen.getAllByRole('banner')[0]!).getByRole('link', { name: 'Settings & Account' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Settings & account' })).toBeInTheDocument();
    expect(await axeViolations()).toEqual([]);
  });

  it('opens the advance-time dialog from the date in the top bar', async () => {
    const user = userEvent.setup();
    await renderApp('/');
    await user.click(within((await screen.findAllByRole('banner'))[0]!).getByRole('button', { name: /^Simulation date .*Advance time$/ }));
    expect(await screen.findByRole('dialog', { name: 'Advance the simulation' })).toBeInTheDocument();
  });

  it('gives a haptic tap when a transaction posts', async () => {
    const success = vi.fn();
    setHaptics({ success, warning: vi.fn() });
    try {
      const user = userEvent.setup();
      await renderApp('/simulations/banking');
      await user.click((await screen.findAllByRole('button', { name: 'Transfer' }))[0]!);
      const dialog = await screen.findByRole('dialog', { name: 'Transfer money' });
      await user.type(within(dialog).getByLabelText('Amount'), '10');
      await user.click(within(dialog).getByRole('button', { name: 'Review' }));
      await user.click(await within(dialog).findByRole('button', { name: 'Confirm and post' }));
      expect(await screen.findByText('Transfer posted')).toBeInTheDocument();
      expect(success).toHaveBeenCalledTimes(1);
    } finally {
      setHaptics();
    }
  });
});

describe('coming back to the app', () => {
  it('sends changes queued while offline as soon as the connection returns, once each', async () => {
    const server = new FakeSyncServer();
    const api = new SyncedSimulation({ userId: USER, transport: server, store: new InMemorySyncStore(), autoSync: false });
    try {
      await renderApp('/', { api });
      server.mode = 'offline';
      const key = crypto.randomUUID();
      expect((await api.transfer({ fromAccountId: A.checking, toAccountId: A.savings, amount: 1_000 }, key)).ok).toBe(true);
      await api.syncNow();
      expect(api.getSyncState()).toMatchObject({ connection: 'offline' });

      server.mode = 'online';
      window.dispatchEvent(new Event('online'));
      await waitFor(() => expect(api.getSyncState()).toMatchObject({ connection: 'synced', queued: 0 }));
      // A second resume (the app foregrounded again) sends nothing twice.
      window.dispatchEvent(new Event('pageshow'));
      await waitFor(() => expect(api.getSyncState().connection).toBe('synced'));
      expect(server.engine.getState().ledger.transactions.filter((t) => t.idempotencyKey === key)).toHaveLength(1);
    } finally {
      api.dispose();
    }
  });
});
