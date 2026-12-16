import { describe, expect, it } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { InMemoryRepository } from '@/data/repository';
import { SCHEMA_VERSION } from '@/services/appState';
import v1Fixture from '@/services/migrations/fixtures/v1-before-card-statements.json';
import { axeViolations, renderApp } from '@/test/renderApp';

describe('Saved data from other versions (UI)', () => {
  it('says when saved data was upgraded and lists what was added', async () => {
    await renderApp('/', { repository: new InMemoryRepository(v1Fixture) });
    const notice = (await screen.findByText('Saved data upgraded')).parentElement!;
    expect(within(notice).getByText('Late fee of $30.00 posted to Sandbox Rewards Card, dated Dec 26, 2026')).toBeInTheDocument();
    expect(within(notice).getByText('Interest of $3.64 posted to Sandbox Rewards Card, dated Dec 31, 2026')).toBeInTheDocument();
    // The learner's own data is what loads: no setup redirect, their name is shown.
    expect(await screen.findByRole('heading', { level: 1 })).toBeInTheDocument();
    expect(screen.getAllByText('Sam').length).toBeGreaterThan(0);
    expect(await axeViolations()).toEqual([]);
  });

  it('offers the kept copy in Settings and deletes it on request', async () => {
    const user = userEvent.setup();
    const { api } = await renderApp('/settings', { repository: new InMemoryRepository(v1Fixture) });
    const row = (await screen.findByRole('heading', { name: 'Backup of earlier data' })).parentElement!;
    expect(within(row).getByText(/earlier saved simulation \(data version 1\), kept (at|on) .+ when it was upgraded to this version/)).toBeInTheDocument();
    expect(within(row).getByRole('button', { name: 'Download backup' })).toBeInTheDocument();
    await user.click(within(row).getByRole('button', { name: 'Delete backup' }));
    const dialog = await screen.findByRole('dialog', { name: 'Delete the backup?' });
    await user.click(within(dialog).getByRole('button', { name: 'Delete backup' }));
    expect(await screen.findByText('Backup deleted')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Backup of earlier data' })).not.toBeInTheDocument();
    expect(api.getBackupInfo()).toBeNull();
  });

  it('shows only a choice, and no pages, when saved data is from a newer version', async () => {
    const user = userEvent.setup();
    const newer = JSON.stringify({ schemaVersion: SCHEMA_VERSION + 1 });
    const repository = new InMemoryRepository(newer);
    const { api } = await renderApp('/banking', { repository });
    expect(await screen.findByRole('heading', { level: 1, name: 'This saved simulation is from a newer version' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /banking/i })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Download saved data' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reload the page' })).toBeInTheDocument();
    expect(await axeViolations()).toEqual([]);
    expect(await repository.load()).toBe(newer);

    await user.click(screen.getByRole('button', { name: 'Start a fresh simulation' }));
    const dialog = await screen.findByRole('dialog', { name: 'Start a fresh simulation?' });
    expect(dialog).toHaveTextContent('A copy of the saved simulation stays under Settings → Your data');
    await user.click(within(dialog).getByRole('button', { name: 'Start a fresh simulation' }));
    expect(api.getStatus()).toMatchObject({ kind: 'ready' });
    expect(repository.peek()).toMatchObject({ schemaVersion: SCHEMA_VERSION });
    expect(api.getBackupInfo()).toMatchObject({ reason: 'newer-version' });
  });

  it('keeps unreadable data and says where to find it', async () => {
    await renderApp('/', { repository: new InMemoryRepository('not json at all') });
    const notice = (await screen.findByText('Started a fresh simulation')).parentElement!;
    expect(notice).toHaveTextContent('kept under Settings → Your data');
  });
});
