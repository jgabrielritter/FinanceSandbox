/**
 * How the synced client reaches the server. Every failure is sorted into what
 * the client should do about it, so the outbox logic never inspects HTTP.
 */
import type { StoredBackup } from '@/data/repository';
import { requestJson, UNREADABLE, type HttpOptions, type TransportResult } from '../http';
import type { SyncRequest, SyncResponse } from './contract';

export type { Fetch, TransportResult } from '../http';

/** Enough of a sync reply to act on. Anything else (a captive portal's page, a proxy's answer) is treated as no connection. */
function isSyncResponse(value: unknown): value is SyncResponse {
  return typeof value === 'object' && value !== null
    && Array.isArray((value as { results?: unknown }).results)
    && typeof (value as { version?: unknown }).version === 'number'
    && typeof (value as { status?: unknown }).status === 'object' && (value as { status?: unknown }).status !== null;
}

export interface SyncTransport {
  sync(request: SyncRequest): Promise<TransportResult<SyncResponse>>;
  /** The kept copy of earlier data on the server, or null if there is none. */
  getBackup(): Promise<TransportResult<StoredBackup | null>>;
}

export interface HttpTransportOptions extends HttpOptions {
  /** The session token from the device keychain; null when signed out. */
  getToken: () => Promise<string | null>;
}

export class HttpTransport implements SyncTransport {
  private readonly options: HttpTransportOptions;

  constructor(options: HttpTransportOptions) {
    this.options = options;
  }

  async sync(request: SyncRequest): Promise<TransportResult<SyncResponse>> {
    const result = await this.call<SyncResponse>('POST', '/v1/learner/sync', request);
    if (result.kind === 'ok' && !isSyncResponse(result.value)) return { kind: 'retry', message: UNREADABLE };
    return result;
  }

  async getBackup(): Promise<TransportResult<StoredBackup | null>> {
    const result = await this.call<StoredBackup>('GET', '/v1/learner/backup');
    if (result.kind === 'refused' && result.status === 404) return { kind: 'ok', value: null };
    return result;
  }

  private async call<T>(method: string, path: string, body?: unknown): Promise<TransportResult<T>> {
    const token = await this.options.getToken();
    if (!token) return { kind: 'unauthorized', message: 'Sign in to save your changes to your account.' };
    return requestJson<T>(this.options, { method, path, token, body });
  }
}
