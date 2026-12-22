import { useApi } from '@/app/SimulationProvider';
import { saveTextFile, type SaveOutcome } from '@/platform/files';

/** Saves the kept copy of earlier saved data exactly as it was stored. Resolves null if there is none, or it could not be fetched. */
export function useBackupDownload(): () => Promise<SaveOutcome | null> {
  const api = useApi();
  return async () => {
    let backup;
    try {
      backup = await api.exportBackup();
    } catch {
      return null; // a signed-in learner's backup is on the server, which may be unreachable
    }
    if (!backup) return null;
    const isJson = (() => {
      try {
        JSON.parse(backup.content);
        return true;
      } catch {
        return false;
      }
    })();
    const version = backup.fromVersion === null ? '' : `-v${backup.fromVersion}`;
    return saveTextFile(backup.content, `finance-sandbox-backup${version}-${backup.savedAt.slice(0, 10)}.${isJson ? 'json' : 'txt'}`, isJson ? 'application/json' : 'text/plain');
  };
}
