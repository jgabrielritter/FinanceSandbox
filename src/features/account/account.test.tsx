import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { InMemoryRepository } from '@/data/repository';
import { PROFILE_ACCOUNTS as A } from '@/domain/scenarios/profileSeed';
import { Account } from '@/services/account/account';
import { InMemorySessionStore } from '@/services/account/sessionStore';
import type { AppState } from '@/services/appState';
import { SimulationApi } from '@/services/simulationApi';
import type { TransactionResult } from '@/services/simulationApi';
import { InMemorySyncStore, SyncedSimulation } from '@/services/sync/syncedSimulation';
import { FakeAccountServer } from '@/test/fakeAccountServer';
import { axeViolations, guestAccount, renderApp } from '@/test/renderApp';

const EMAIL = 'sam@example.org';
const now = () => '2026-12-15T09:00:00.000Z';
const posted = (state: AppState, id: string) => state.ledger.projection.postedNet[id] ?? 0;

function deviceAccount(server: FakeAccountServer) {
  const stores = new Map<string, InMemorySyncStore>();
  const account = new Account({
    api: server,
    sessions: new InMemorySessionStore(),
    guest: () => new SimulationApi({ repository: new InMemoryRepository(), now }),
    syncStore: (userId) => {
      if (!stores.has(userId)) stores.set(userId, new InMemorySyncStore());
      return stores.get(userId)!;
    },
    createSynced: async (options) => new SyncedSimulation({ ...options, autoSync: false, now }),
    platform: 'web-dev',
  });
  return { account, stores };
}

async function enterEmailAndCode(server: FakeAccountServer, email = EMAIL) {
  const user = userEvent.setup();
  const field = await screen.findByLabelText('Email address');
  await user.clear(field);
  await user.type(field, email);
  await user.click(screen.getByRole('button', { name: 'Email me a code' }));
  expect(await screen.findByRole('heading', { level: 1, name: 'Check your email' })).toBeInTheDocument();
  expect(screen.getByLabelText('6-digit code')).toHaveFocus();
  await user.type(screen.getByLabelText('6-digit code'), server.lastCode(email));
  await user.click(screen.getByRole('button', { name: 'Sign in' }));
}

async function signedInVia(account: Account, server: FakeAccountServer, email = EMAIL) {
  await account.ready;
  await account.getSnapshot().client.skipOnboarding(); // the guest simulation this device returns to
  await account.startSignIn(email);
  await account.verifySignIn(email, server.lastCode(email));
  const client = account.getSnapshot().client;
  if (!client.getState().profile.onboarding) await client.skipOnboarding();
  await client.syncNow();
  return client;
}

describe('sign-in and account screens', () => {
  it('signs a guest in with an emailed code, and a new account starts with setup', async () => {
    const user = userEvent.setup();
    const server = new FakeAccountServer();
    const { account } = deviceAccount(server);
    await renderApp('/settings', { account });
    const section = (await screen.findByRole('heading', { name: 'Account' })).closest('section')!;
    expect(within(section).getByText(/without an account/)).toBeInTheDocument();
    await user.click(within(section).getByRole('link', { name: 'Sign in or create an account' }));

    expect(await screen.findByRole('heading', { level: 1, name: 'Sign in' })).toBeInTheDocument();
    expect(await axeViolations()).toEqual([]);
    await user.click(screen.getByRole('button', { name: 'Email me a code' }));
    expect(screen.getByLabelText('Email address')).toHaveAccessibleDescription(/Enter an email address like name@example\.com\./);

    await user.type(screen.getByLabelText('Email address'), EMAIL);
    await user.click(screen.getByRole('button', { name: 'Email me a code' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Check your email' })).toBeInTheDocument();
    await user.type(screen.getByLabelText('6-digit code'), '000000');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText(/That code is wrong or has expired/)).toBeInTheDocument();
    expect(screen.getByLabelText('6-digit code')).toHaveAttribute('aria-invalid', 'true');
    expect(await axeViolations()).toEqual([]);

    await user.click(screen.getByRole('button', { name: 'Send a new code' }));
    expect(await screen.findByText('New code sent')).toBeInTheDocument();
    await user.clear(screen.getByLabelText('6-digit code'));
    await user.type(screen.getByLabelText('6-digit code'), server.lastCode(EMAIL));
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    // The new account's simulation has not been set up yet.
    expect(await screen.findByRole('heading', { level: 1, name: /practise real money decisions/i })).toBeInTheDocument();
    expect(screen.getByText(`Your simulation now saves to ${EMAIL}.`)).toBeInTheDocument();
    expect(account.getSnapshot().state).toMatchObject({ kind: 'signed-in', email: EMAIL });
    expect(screen.queryByRole('link', { name: 'Sign in' })).not.toBeInTheDocument(); // no "already have an account" link once signed in
  });

  it('shows connection problems as a problem with the attempt, not with what was typed', async () => {
    const user = userEvent.setup();
    const server = new FakeAccountServer();
    server.online = false;
    await renderApp('/sign-in', { account: deviceAccount(server).account });
    await user.type(await screen.findByLabelText('Email address'), EMAIL);
    await user.click(screen.getByRole('button', { name: 'Email me a code' }));
    expect(await screen.findByText('That didn’t go through')).toBeInTheDocument();
    expect(screen.getByText(/could not be reached/)).toBeInTheDocument();
    expect(screen.getByLabelText('Email address')).not.toHaveAttribute('aria-invalid');
  });

  it('offers to bring guest progress to a new account, and does', async () => {
    const user = userEvent.setup();
    const server = new FakeAccountServer();
    const { account } = deviceAccount(server);
    const { api } = await renderApp('/sign-in', { account });
    const savings = posted(api.getState(), A.savings);
    await api.transfer({ fromAccountId: A.checking, toAccountId: A.savings, amount: 25_00 }, crypto.randomUUID());

    await enterEmailAndCode(server);
    expect(await screen.findByRole('heading', { level: 1, name: 'Bring your simulation to your account?' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /Save it to my account/ })).toBeChecked();
    expect(await axeViolations()).toEqual([]);
    await user.click(screen.getByRole('button', { name: 'Continue' }));

    expect(await screen.findByRole('heading', { level: 1, name: /net worth/i })).toBeInTheDocument();
    expect(posted(server.serverFor(EMAIL).engine.getState(), A.savings)).toBe(savings + 25_00);
    expect(posted(account.getSnapshot().client.getState(), A.savings)).toBe(savings + 25_00);
  });

  it('replaces an account\'s simulation only after a named confirmation', async () => {
    const user = userEvent.setup();
    const server = new FakeAccountServer();
    await server.createAccount(EMAIL).otherDevice('completeLesson', { lessonId: 'pf-gross-vs-net' });
    const { account } = deviceAccount(server);
    const { api } = await renderApp('/sign-in', { account });
    await api.startLesson('pf-monthly-budget');

    await enterEmailAndCode(server);
    expect(await screen.findByRole('heading', { level: 1, name: 'Your account already has a simulation' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /Open my account’s simulation/ })).toBeChecked();
    await user.click(screen.getByRole('radio', { name: /Replace it with this device’s simulation/ }));
    await user.click(screen.getByRole('button', { name: 'Replace my account’s simulation' }));
    const dialog = await screen.findByRole('dialog', { name: 'Replace your account’s simulation?' });
    expect(await axeViolations()).toEqual([]);
    await user.click(within(dialog).getByRole('button', { name: 'Keep my account’s simulation' }));
    expect(server.serverFor(EMAIL).engine.getState().learning.lessons['pf-gross-vs-net']).toBeDefined();

    await user.click(screen.getByRole('button', { name: 'Replace my account’s simulation' }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Replace it' }));
    await waitFor(() => expect(account.getSnapshot().state.kind).toBe('signed-in'));
    const lessons = server.serverFor(EMAIL).engine.getState().learning.lessons;
    expect(lessons['pf-gross-vs-net']).toBeUndefined();
    expect(lessons['pf-monthly-budget']).toBeDefined();
  });

  it('shows where changes stand, and warns before signing out loses unsent ones', async () => {
    const user = userEvent.setup();
    const server = new FakeAccountServer();
    const { account, stores } = deviceAccount(server);
    const client = await signedInVia(account, server);
    await renderApp('/settings', { account });
    const section = (await screen.findByRole('heading', { name: 'Account' })).closest('section')!;
    expect(within(section).getByText(EMAIL)).toBeInTheDocument();
    expect(within(section).getByText('Saved to your account')).toBeInTheDocument();
    expect(screen.getAllByText(EMAIL, { exact: false }).length).toBeGreaterThan(1); // also in the navigation

    server.online = false;
    await client.transfer({ fromAccountId: A.checking, toAccountId: A.savings, amount: 5_00 }, crypto.randomUUID());
    await user.click(within(section).getByRole('button', { name: 'Sync now' }));
    expect(await within(section).findByText('Offline: 1 change will save when you reconnect')).toBeInTheDocument();

    await user.click(within(section).getByRole('button', { name: 'Sign out' }));
    const dialog = await screen.findByRole('dialog', { name: 'Sign out and lose 1 change?' });
    expect(await axeViolations()).toEqual([]);
    await user.click(within(dialog).getByRole('button', { name: 'Sign out and lose 1 change' }));
    expect(await screen.findByText('Signed out')).toBeInTheDocument();
    expect(account.getSnapshot().state.kind).toBe('guest');
    expect([...stores.values()].every((s) => s.text === null)).toBe(true);
    expect(await screen.findByRole('link', { name: 'Sign in or create an account' })).toBeInTheDocument();
  });

  it('deletes the account after typing DELETE, and says so when the server cannot be reached', async () => {
    const user = userEvent.setup();
    const server = new FakeAccountServer();
    const { account } = deviceAccount(server);
    await signedInVia(account, server);
    await renderApp('/settings', { account });
    await user.click(await screen.findByRole('button', { name: 'Delete account' }));
    const dialog = await screen.findByRole('dialog', { name: 'Delete your account?' });
    const confirm = within(dialog).getByRole('button', { name: 'Delete account' });
    expect(confirm).toBeDisabled();
    await user.type(within(dialog).getByLabelText('Type DELETE to confirm'), 'delete');

    server.online = false;
    await user.click(confirm);
    expect(await screen.findByText('Your account was not deleted')).toBeInTheDocument();
    expect(server.accounts.size).toBe(1);

    server.online = true;
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete account' }));
    expect(await screen.findByText('Account deleted')).toBeInTheDocument();
    expect(server.accounts.size).toBe(0);
    expect(account.getSnapshot().state.kind).toBe('guest');
  });

  it('asks to sign in again when the session ends, then sends what waited', async () => {
    const user = userEvent.setup();
    const server = new FakeAccountServer();
    const { account } = deviceAccount(server);
    const client = await signedInVia(account, server);
    server.endSessions(EMAIL);
    await client.transfer({ fromAccountId: A.checking, toAccountId: A.savings, amount: 3_00 }, crypto.randomUUID());
    await client.syncNow();
    await renderApp('/', { account });

    const notice = await screen.findByText('Your session ended');
    expect(await axeViolations()).toEqual([]);
    await user.click(within(notice.parentElement!).getByRole('link', { name: 'Sign in again' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Sign in again' })).toBeInTheDocument();
    expect(screen.getByLabelText('Email address')).toHaveValue(EMAIL);
    expect(screen.getByText(/to save the 1 change waiting on this device/)).toBeInTheDocument();

    await enterEmailAndCode(server);
    expect(await screen.findByText(`Your simulation now saves to ${EMAIL}.`)).toBeInTheDocument();
    await client.syncNow();
    expect(client.getSyncState()).toMatchObject({ connection: 'synced', queued: 0 });
    await waitFor(() => expect(screen.queryByText('Your session ended')).not.toBeInTheDocument());
  });

  it('lists a change the account refused, and lets the learner dismiss it', async () => {
    const user = userEvent.setup();
    const server = new FakeAccountServer();
    const { account } = deviceAccount(server);
    const client = await signedInVia(account, server);
    const made = await client.transfer({ fromAccountId: A.checking, toAccountId: A.savings, amount: 9_00 }, crypto.randomUUID());
    await client.syncNow();
    const transactionId = (made as { ok: true; value: TransactionResult }).value.transaction.id;
    await server.serverFor(EMAIL).otherDevice('reverseTransaction', { transactionId, reason: 'On my phone' });
    await client.reverseTransaction({ transactionId, reason: 'On my laptop' }, crypto.randomUUID());
    await client.syncNow();
    await renderApp('/', { account });

    expect(await screen.findByText('A change could not be saved')).toBeInTheDocument();
    expect(screen.getByText('A reversal:')).toBeInTheDocument();
    expect(await axeViolations()).toEqual([]);
    await user.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByText('A change could not be saved')).not.toBeInTheDocument();
  });

  it('opens the sign-in page from first-run setup, and explains when accounts are unavailable', async () => {
    const user = userEvent.setup();
    const server = new FakeAccountServer();
    const first = await renderApp('/', { account: deviceAccount(server).account, firstRun: true });
    await user.click(await screen.findByRole('link', { name: 'Sign in' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Sign in' })).toBeInTheDocument();
    first.unmount();

    await renderApp('/sign-in', { account: guestAccount(new SimulationApi({ repository: new InMemoryRepository(), now })) });
    expect(await screen.findByText('Accounts are not available in this version')).toBeInTheDocument();
  });
});
