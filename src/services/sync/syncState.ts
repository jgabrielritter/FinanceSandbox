/** How the learner's changes stand against the server. Shown by the app; never part of the simulation. */

export type SyncConnection =
  /** No account: everything is saved on this device only. */
  | 'local'
  /** Every change has reached the server. */
  | 'synced'
  /** Sending changes now. */
  | 'syncing'
  /** The server could not be reached; changes wait on the device and are retried. */
  | 'offline'
  /** The session ended; changes wait until the learner signs in again. */
  | 'signed-out'
  /** The server refused the request as a whole; changes wait, and retrying will not help until the app or server is updated. */
  | 'error';

/** A change the server refused after the device had shown it. The device's copy was corrected. */
export interface RejectedChange {
  id: string;
  name: string;
  code: string;
  message: string;
  at: string;
}

export interface SyncState {
  connection: SyncConnection;
  /** Changes made on this device that the server has not confirmed yet. */
  queued: number;
  lastSyncedAt: string | null;
  /** When the next automatic retry happens (offline only). */
  retryAt?: string;
  /** Why syncing stopped (error, signed-out). */
  message?: string;
  rejected: readonly RejectedChange[];
}

export const LOCAL_SYNC_STATE: SyncState = Object.freeze({ connection: 'local', queued: 0, lastSyncedAt: null, rejected: Object.freeze([]) });
