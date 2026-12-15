import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { PROFILE_ACCOUNTS as A } from '@/domain/scenarios/profileSeed';
import v1Fixture from '@/services/migrations/fixtures/v1-before-card-statements.json';
import type { AppState } from '@/services/appState';
import { InMemorySyncStore, SyncedSimulation } from '@/services/sync/syncedSimulation';
import { FakeSyncServer } from '@/test/fakeSyncServer';
import { axeViolations, renderApp } from '@/test/renderApp';

const USER = '3d1a5c55-2f0e-4c7a-8d38-5b0a5c9e7f21';
const posted = (state: AppState, id: string) => state.ledger.projection.postedNet[id] ?? 0;

describe('the app with a signed-in, synced simulation', () => {
  const clients: SyncedSimulation[] = [];
  afterEach(() => { for (const c of clients.splice(0)) c.dispose(); });

  function synced(server: FakeSyncServer) {
    const client = new SyncedSimulation({ userId: USER, transport: server, store: new InMemorySyncStore(), autoSync: false });
    clients.push(client);
    return client;
  }

  it('posts through the banking form on the synced client and sends it to the server', async () => {
    const user = userEvent.setup();
    const server = new FakeSyncServer();
    const api = synced(server);
    await renderApp('/simulations/banking', { api });
    const savingsBefore = posted(api.getState(), A.savings);
    await user.click((await screen.findAllByRole('button', { name: 'Transfer' }))[0]!);
    const dialog = await screen.findByRole('dialog', { name: 'Transfer money' });
    await user.type(within(dialog).getByLabelText('Amount'), '125.50');
    await user.click(within(dialog).getByRole('button', { name: 'Review' }));
    await user.click(await within(dialog).findByRole('button', { name: 'Confirm and post' }));
    expect(await screen.findByText('Transfer posted')).toBeInTheDocument();
    // Shown at once from the device's preview, before the server has it.
    expect(posted(api.getState(), A.savings)).toBe(savingsBefore + 12_550);
    expect(api.getSyncState().queued).toBe(2); // skipping first-run setup, then the transfer

    await api.syncNow();
    expect(api.getSyncState()).toMatchObject({ connection: 'synced', queued: 0 });
    expect(posted(server.engine.getState(), A.savings)).toBe(savingsBefore + 12_550);
    expect(api.getState().ledger).toEqual(server.engine.getState().ledger);
  });

  it('asks for a connection on a new device instead of offering to start over', async () => {
    const server = new FakeSyncServer();
    server.mode = 'offline';
    const api = synced(server);
    await renderApp('/', { api });
    expect(await screen.findByRole('heading', { level: 1, name: 'Connect to load your simulation' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /start a fresh simulation/i })).not.toBeInTheDocument();
    expect(await axeViolations()).toEqual([]);

    server.mode = 'online';
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(screen.queryByRole('heading', { level: 1, name: 'Connect to load your simulation' })).not.toBeInTheDocument());
    expect(api.getStatus().kind).toBe('ready');
  });

  it('downloads the server-kept backup, and says so when the server cannot be reached', async () => {
    const user = userEvent.setup();
    const server = new FakeSyncServer({ saved: v1Fixture }); // upgraded on the server, which keeps the original
    const api = synced(server);
    await renderApp('/settings', { api });
    const row = (await screen.findByRole('heading', { name: 'Backup of earlier data' })).parentElement!;
    expect(await api.exportBackup()).toMatchObject({ fromVersion: 1 });

    server.mode = 'offline';
    await user.click(within(row).getByRole('button', { name: 'Download backup' }));
    expect(await screen.findByText('Could not download the backup')).toBeInTheDocument();
    expect(screen.getByText('Check your connection and try again.')).toBeInTheDocument();
  });
});
