import { useState } from 'react';
import { useApi, useBackupInfo } from '@/app/SimulationProvider';
import type { BackupReason } from '@/data/repository';
import { formatSavedAt } from '@/features/shared/formatSavedAt';
import { useBackupDownload } from '@/features/shared/useBackupDownload';
import { Button } from '@/ui/Button';
import { Dialog } from '@/ui/Dialog';
import { useToast } from '@/ui/Toast';

const REASONS: Record<BackupReason, string> = {
  upgraded: 'when it was upgraded to this version',
  unreadable: 'when it could not be read and a fresh simulation started',
  'newer-version': 'because it was saved by a newer version of Finance Sandbox',
  'upgrade-failed': 'when an upgrade of it failed',
};

const sizeFormat = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });

/** "at 3:04 PM" today, otherwise "on Dec 12, 3:04 PM". */
function keptAt(iso: string): string {
  const when = formatSavedAt(iso);
  return when.includes(',') ? `on ${when}` : `at ${when}`;
}

/** The backup slot in Settings → Your data: what it holds, with download and delete. Renders nothing when empty. */
export function BackupRow() {
  const api = useApi();
  const toast = useToast();
  const backup = useBackupInfo();
  const downloadBackup = useBackupDownload();
  const [confirming, setConfirming] = useState(false);
  if (!backup) return null;

  const remove = async () => {
    const result = await api.deleteBackup();
    setConfirming(false);
    toast(result.ok ? { tone: 'success', title: 'Backup deleted' } : { tone: 'error', title: 'Could not delete the backup', body: result.error.message });
  };

  const download = async () => {
    if ((await downloadBackup()) === null) toast({ tone: 'error', title: 'Could not download the backup', body: 'Check your connection and try again.' });
  };

  return (
    <div className="border-t border-rule pt-5">
      <h3 className="font-semibold text-ink">Backup of earlier data</h3>
      <p className="mt-1 max-w-2xl text-sm text-muted">
        A copy of this browser’s earlier saved simulation{backup.fromVersion !== null ? ` (data version ${backup.fromVersion})` : ''}, kept {keptAt(backup.savedAt)} {REASONS[backup.reason]}. About {sizeFormat.format(Math.max(1, backup.size / 1024))} KB. The app does not use it; it stays in this browser until you delete it.
      </p>
      <div className="mt-3 flex flex-wrap gap-3">
        <Button variant="secondary" icon="receipt" onClick={() => void download()}>Download backup</Button>
        <Button variant="secondary" icon="close" onClick={() => setConfirming(true)}>Delete backup</Button>
      </div>
      <Dialog
        open={confirming}
        onClose={() => setConfirming(false)}
        title="Delete the backup?"
        description="The copy of earlier saved data is removed from this browser. Your current simulation is not affected."
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirming(false)}>Cancel</Button>
            <Button variant="danger" onClick={() => void remove()}>Delete backup</Button>
          </>
        }
      >
        <p className="text-sm text-muted">Download it first if you might want it later.</p>
      </Dialog>
    </div>
  );
}
