import { useApi } from '@/app/SimulationProvider';
import { downloadText } from './download';

/** Downloads the kept copy of earlier saved data exactly as it was stored. Resolves false if there is none. */
export function useBackupDownload(): () => Promise<boolean> {
  const api = useApi();
  return async () => {
    const backup = await api.exportBackup();
    if (!backup) return false;
    const isJson = (() => {
      try {
        JSON.parse(backup.content);
        return true;
      } catch {
        return false;
      }
    })();
    const version = backup.fromVersion === null ? '' : `-v${backup.fromVersion}`;
    downloadText(backup.content, `finance-sandbox-backup${version}-${backup.savedAt.slice(0, 10)}.${isJson ? 'json' : 'txt'}`, isJson ? 'application/json' : 'text/plain');
    return true;
  };
}
