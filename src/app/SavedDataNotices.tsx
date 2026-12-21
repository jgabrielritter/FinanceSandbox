/**
 * What the learner sees about saved data when the app loads: upgrades,
 * repairs, unreadable data, and data the app must not open (from a newer
 * release, or an upgrade that failed). The rules live in SimulationApi.load;
 * these components only report its status.
 */
import { useState } from 'react';
import type { LoadStatus } from '@/services/simulationApi';
import { Button, ButtonLink } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { Callout, PageHeader } from '@/ui/Layout';
import { useToast } from '@/ui/Toast';
import { usePageTitle } from '@/features/shared/usePageTitle';
import { useBackupDownload } from '@/features/shared/useBackupDownload';
import { useAccount, useAccountActions } from './AccountProvider';
import { useApi, useBackupInfo, useSyncState } from './SimulationProvider';

type BlockingStatus = Extract<LoadStatus, { kind: 'error' }>;

/** Shown instead of every page when saved data was left untouched and the learner must choose what to do. */
export function SavedDataBlocked({ status }: { status: BlockingStatus }) {
  if (status.reason === 'offline') return <WaitingForAccount status={status} />;
  return <SavedDataChoice status={status} />;
}

/** Signed in on a device with no copy yet, and the server is out of reach. Nothing local to reset or download. */
function WaitingForAccount({ status }: { status: BlockingStatus }) {
  const api = useApi();
  const sync = useSyncState();
  const [trying, setTrying] = useState(false);
  usePageTitle('Connect to load your simulation');
  const retry = async () => {
    setTrying(true);
    await api.syncNow();
    setTrying(false);
  };
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Connect to load your simulation" description="Your progress is safe in your account." />
      <Callout tone="info" title="Waiting for a connection">
        <p>{status.message}</p>
        <div className="mt-3 flex flex-wrap gap-3">
          {sync.connection === 'signed-out'
            ? <ButtonLink to="/sign-in">Sign in again</ButtonLink>
            : <Button variant="secondary" icon="undo" loading={trying} onClick={() => void retry()}>Try again</Button>}
          <SignOutButton />
        </div>
      </Callout>
    </div>
  );
}

/** Lets a signed-in learner leave an account whose simulation cannot be shown, back to this device's guest simulation. */
function SignOutButton() {
  const { state } = useAccount();
  const account = useAccountActions();
  if (state.kind !== 'signed-in') return null;
  return <Button variant="ghost" icon="out" onClick={() => void account.signOut()}>Sign out</Button>;
}

function SavedDataChoice({ status }: { status: BlockingStatus }) {
  const api = useApi();
  const toast = useToast();
  const backup = useBackupInfo();
  const downloadBackup = useBackupDownload();
  const [confirming, setConfirming] = useState(false);
  // Signed in, the document is the account's: starting over is not this device's to decide.
  const signedIn = useAccount().state.kind === 'signed-in';
  const newer = status.reason === 'newer-version';
  const title = newer ? 'This saved simulation is from a newer version' : 'Your saved simulation could not be upgraded';
  usePageTitle(title);

  const download = async () => {
    const outcome = await downloadBackup();
    if (outcome === 'cancelled') return;
    if (outcome) toast({ tone: 'success', title: outcome === 'shared' ? 'Saved data ready' : 'Saved data downloaded', body: 'The file is exactly what this browser had stored.' });
    else toast({ tone: 'error', title: 'Could not download the saved data', body: 'Check your connection and try again.' });
  };
  const startFresh = async () => {
    await api.resetSimulation();
    setConfirming(false);
    toast({ tone: 'success', title: 'Fresh simulation started', body: backup ? 'Your earlier data is still available under Settings → Your data.' : undefined });
  };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={title} description="Nothing in it has been changed or deleted." />
      <Callout tone="danger" title="Choose what to do">
        <p>{status.message}</p>
        <div className="mt-3 flex flex-wrap gap-3">
          {backup ? <Button variant="secondary" icon="receipt" onClick={() => void download()}>Download saved data</Button> : null}
          {newer ? <Button variant="secondary" icon="undo" onClick={() => window.location.reload()}>Reload the page</Button> : null}
          {signedIn ? <SignOutButton /> : <Button variant="danger" onClick={() => setConfirming(true)}>Start a fresh simulation</Button>}
        </div>
      </Callout>
      <Dialog
        open={confirming}
        onClose={() => setConfirming(false)}
        title="Start a fresh simulation?"
        description={backup
          ? 'This browser will use new fictional seed data from now on. A copy of the saved simulation stays under Settings → Your data until you delete it.'
          : 'This browser will use new fictional seed data from now on. The saved simulation could not be copied, so download it first if you want to keep it.'}
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirming(false)}>Cancel</Button>
            <Button variant="danger" onClick={() => void startFresh()}>Start a fresh simulation</Button>
          </>
        }
      >
        <p className="text-sm text-muted">Your previous accounts, transactions and progress will not be shown in the app.</p>
      </Dialog>
    </div>
  );
}

/** Notices above the page after a load that changed or replaced saved data. */
export function SavedDataNotices({ status }: { status: LoadStatus }) {
  const api = useApi();
  if (status.kind === 'error') {
    return (
      <div className="mb-6">
        <Callout tone="danger" title="Saved data needs attention">
          <p>{status.message}</p>
          <Button className="mt-3" variant="danger" onClick={() => void api.resetSimulation()}>Reset the simulation</Button>
        </Callout>
      </div>
    );
  }
  if (status.kind !== 'ready') return null;
  return (
    <>
      {status.upgraded ? (
        <div className="mb-6">
          <Callout tone="info" title="Saved data upgraded">
            <p>Your simulation was saved by an earlier version of Finance Sandbox and has been updated for this one. A copy of the earlier data is kept under Settings → Your data.</p>
            {status.upgraded.notes.length ? (
              <ul className="mt-2 list-disc pl-5">
                {status.upgraded.notes.map((note) => <li key={note}>{note}</li>)}
              </ul>
            ) : null}
          </Callout>
        </div>
      ) : null}
      {status.repaired ? (
        <div className="mb-6"><Callout tone="caution" title="Balances were recalculated">Your saved balance summary did not match the ledger, so it was rebuilt from the transaction history. No transactions were changed.</Callout></div>
      ) : null}
      {status.discardedUnreadable ? (
        <div className="mb-6"><Callout tone="caution" title="Started a fresh simulation">Saved data in this browser could not be read, so a new simulation with fictional data was started. The unreadable data is kept under Settings → Your data, where you can download or delete it.</Callout></div>
      ) : null}
    </>
  );
}
