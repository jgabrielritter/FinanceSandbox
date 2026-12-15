/**
 * The sync API's request and reply shapes, shared by the app's client and the
 * server so the two cannot disagree. See docs/technical/API-SPECIFICATION.md §8.
 */
import type { AppState } from '../appState';
import type { BackupInfo, LoadStatus } from '../simulationApi';
import type { CommandName } from './commands';

/** Most commands one sync request may carry. */
export const MAX_COMMANDS_PER_SYNC = 100;

/** A change recorded on the device, waiting to be sent (or being sent) to the server. */
export interface OutboxCommand {
  /** A UUID made once on the device and reused on every retry. */
  id: string;
  name: CommandName;
  args: unknown;
  /** When the learner made the change (possibly offline). */
  clientRecordedAt?: string;
}

export interface SyncRequest {
  commands: OutboxCommand[];
  /** The document version the device holds; the reply leaves the document out when it is unchanged. */
  knownVersion?: number;
}

export interface CommandError {
  code: string;
  message: string;
  field?: string;
}

export type CommandOutcome =
  | { id: string; ok: true; value: unknown; replayed: boolean; version: number }
  | { id: string; ok: false; error: CommandError; replayed: boolean; version: number };

export interface SyncResponse {
  results: CommandOutcome[];
  version: number;
  schemaVersion: number;
  status: LoadStatus;
  backup: BackupInfo | null;
  /** Left out when the device already has this version, or the document could not be loaded. */
  state?: AppState;
}
