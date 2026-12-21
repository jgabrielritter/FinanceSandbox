/** Settings → Account: sign in, or (signed in) where changes stand, download, sign out and delete the account. */
import { useState } from 'react';
import { useAccount, useAccountActions } from '@/app/AccountProvider';
import { useApi, useSyncState } from '@/app/SimulationProvider';
import { changes, syncSummary } from '@/app/SyncStatus';
import { formatSavedAt } from '@/features/shared/formatSavedAt';
import { saveTextFile } from '@/features/shared/download';
import { Button, ButtonLink } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { TextField } from '@/ui/Field';
import { Icon } from '@/ui/Icon';
import { Section } from '@/ui/Layout';
import { useToast } from '@/ui/Toast';
import { cn } from '@/ui/cn';

const TONES = { muted: 'text-ink', warning: 'text-warning', negative: 'text-negative' };

export function AccountSection() {
  const { available, state } = useAccount();
  if (state.kind !== 'signed-in') {
    return (
      <Section id="account" title="Account">
        <p className="flex max-w-2xl items-start gap-2 text-sm text-ink">
          <Icon name="lock" size={18} className="mt-0.5 shrink-0 text-muted" />
          {available
            ? 'You’re using Finance Sandbox without an account. Your simulation is saved on this device only.'
            : 'Accounts are not available in this version of the app. Your simulation is saved on this device only.'}
        </p>
        {available ? <ButtonLink to="/sign-in" className="mt-4">Sign in or create an account</ButtonLink> : null}
      </Section>
    );
  }
  return <SignedIn email={state.email} />;
}

function SignedIn({ email }: { email: string }) {
  const account = useAccountActions();
  const api = useApi();
  const toast = useToast();
  const sync = useSyncState();
  const summary = syncSummary(sync);
  const [dialog, setDialog] = useState<'sign-out' | 'delete' | null>(null);
  const [confirmText, setConfirmText] = useState('');
  const [busy, setBusy] = useState<'sync' | 'download' | 'delete' | null>(null);
  const close = () => { setDialog(null); setConfirmText(''); };

  const syncNow = async () => {
    setBusy('sync');
    await api.syncNow();
    setBusy(null);
  };
  const download = async () => {
    setBusy('download');
    const result = await account.exportAccountData();
    setBusy(null);
    if (!result.ok) return toast({ tone: 'error', title: 'Could not download your account data', body: result.message });
    const outcome = await saveTextFile(result.value, 'finance-sandbox-account-export.json');
    if (outcome === 'cancelled') return;
    toast({ tone: 'success', title: outcome === 'shared' ? 'Account data ready' : 'Account data downloaded', body: 'The file contains only simulated data, as your account holds it.' });
  };
  const signOut = async () => {
    close();
    await account.signOut();
    toast({ tone: 'success', title: 'Signed out', body: 'This device is back to the simulation it keeps without an account.' });
  };
  const deleteAccount = async () => {
    setBusy('delete');
    const result = await account.deleteAccount();
    setBusy(null);
    if (!result.ok) return toast({ tone: 'error', title: 'Your account was not deleted', body: result.message });
    close();
    toast({ tone: 'success', title: 'Account deleted', body: 'Your account and its simulation were removed from the server.' });
  };

  return (
    <Section id="account" title="Account">
      <dl className="grid max-w-2xl gap-3 text-sm sm:grid-cols-[10rem_1fr]">
        <dt className="text-muted">Signed in as</dt>
        <dd className="font-medium break-all text-ink">{email}</dd>
        <dt className="text-muted">Saving</dt>
        <dd className={cn('flex items-start gap-1.5', TONES[summary.tone])}>
          <Icon name={summary.icon} size={16} className="mt-0.5 shrink-0" />
          <span>
            {summary.text}
            {sync.message && sync.connection !== 'synced' ? <span className="block text-muted">{sync.message}</span> : null}
            {sync.lastSyncedAt ? <span className="block text-muted">Last saved {formatSavedAt(sync.lastSyncedAt)}</span> : null}
          </span>
        </dd>
      </dl>
      <div className="mt-5 flex flex-wrap gap-3">
        {sync.connection === 'signed-out'
          ? <ButtonLink to="/sign-in">Sign in again</ButtonLink>
          : <Button variant="secondary" icon="undo" loading={busy === 'sync'} onClick={() => void syncNow()}>Sync now</Button>}
        <Button variant="secondary" icon="receipt" loading={busy === 'download'} onClick={() => void download()}>Download account data</Button>
        <Button variant="secondary" onClick={() => setDialog('sign-out')}>Sign out</Button>
        <Button variant="danger" icon="close" onClick={() => setDialog('delete')}>Delete account</Button>
      </div>

      <Dialog
        open={dialog === 'sign-out'}
        onClose={close}
        title={sync.queued ? `Sign out and lose ${changes(sync.queued)}?` : 'Sign out?'}
        description={sync.queued
          ? `${changes(sync.queued)} made on this device ${sync.queued === 1 ? 'hasn’t' : 'haven’t'} reached your account yet. Signing out removes ${sync.queued === 1 ? 'it' : 'them'}. To keep ${sync.queued === 1 ? 'it' : 'them'}, connect to the internet and sync first.`
          : 'Your simulation stays in your account. This device goes back to the simulation it keeps without an account.'}
        footer={
          <>
            <Button variant="secondary" onClick={close}>Stay signed in</Button>
            <Button variant={sync.queued ? 'danger' : 'primary'} onClick={() => void signOut()}>{sync.queued ? `Sign out and lose ${changes(sync.queued)}` : 'Sign out'}</Button>
          </>
        }
      >
        <p className="text-sm text-muted">Signing out also removes your account’s copy from this device.</p>
      </Dialog>

      <Dialog
        open={dialog === 'delete'}
        onClose={close}
        title="Delete your account?"
        description="This permanently deletes your account, your simulation and its history from the server, for every device. It can’t be undone. You need an internet connection."
        footer={
          <>
            <Button variant="secondary" onClick={close}>Keep my account</Button>
            <Button variant="danger" loading={busy === 'delete'} disabled={confirmText.trim().toUpperCase() !== 'DELETE'} onClick={() => void deleteAccount()}>Delete account</Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <p className="text-sm text-muted">To keep a copy, download your account data first. Afterwards this device goes back to the simulation it keeps without an account.</p>
          <TextField label="Type DELETE to confirm" value={confirmText} onChange={(e) => setConfirmText(e.target.value)} autoComplete="off" />
        </div>
      </Dialog>
    </Section>
  );
}
