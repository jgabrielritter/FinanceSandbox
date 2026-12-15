/**
 * How the synced client reaches the server. Every failure is sorted into what
 * the client should do about it, so the outbox logic never inspects HTTP.
 */
import type { StoredBackup } from '@/data/repository';
import type { SyncRequest, SyncResponse } from './contract';

export type TransportResult<T> =
  | { kind: 'ok'; value: T }
  /** No connection, a timeout, a 5xx or a 429: keep the changes and try again later. */
  | { kind: 'retry'; message: string; retryAfterMs?: number }
  /** The session is missing, expired or revoked: keep the changes until the learner signs in again. */
  | { kind: 'unauthorized'; message: string }
  /** The server refused the request itself (a 4xx other than 401 and 429). Retrying the same request will not help. */
  | { kind: 'refused'; status: number; code: string; message: string };

const UNREADABLE = 'The server sent a reply the app could not read.';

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

type Fetch = (input: string, init: { method: string; headers: Record<string, string>; body?: string; signal?: AbortSignal }) => Promise<{
  status: number;
  headers: { get(name: string): string | null };
  text(): Promise<string>;
}>;

export interface HttpTransportOptions {
  /** The API's base address, e.g. https://api.example.org (no trailing slash). */
  baseUrl: string;
  /** The session token from the device keychain; null when signed out. */
  getToken: () => Promise<string | null>;
  /** Defaults to the global fetch. */
  fetch?: Fetch;
  /** Give up on a request after this long and treat it as offline. Default 20 s. */
  timeoutMs?: number;
}

export class HttpTransport implements SyncTransport {
  private readonly options: HttpTransportOptions;
  private readonly fetch: Fetch;

  constructor(options: HttpTransportOptions) {
    this.options = options;
    this.fetch = options.fetch ?? ((input, init) => fetch(input, init));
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
    const headers: Record<string, string> = { authorization: `Bearer ${token}`, accept: 'application/json' };
    if (body !== undefined) headers['content-type'] = 'application/json';

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.options.timeoutMs ?? 20_000);
    let status: number;
    let text: string;
    let retryAfter: string | null;
    try {
      const response = await this.fetch(`${this.options.baseUrl}${path}`, {
        method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: controller.signal,
      });
      status = response.status;
      retryAfter = response.headers.get('retry-after');
      text = await response.text();
    } catch {
      return { kind: 'retry', message: 'The server could not be reached.' };
    } finally {
      clearTimeout(timer);
    }

    let parsed: unknown;
    try {
      parsed = text ? JSON.parse(text) as unknown : null;
    } catch {
      parsed = null;
    }
    if (status >= 200 && status < 300) {
      return parsed === null && text ? { kind: 'retry', message: UNREADABLE } : { kind: 'ok', value: parsed as T };
    }
    const error = typeof parsed === 'object' && parsed !== null && 'error' in parsed
      ? (parsed as { error: { code?: unknown; message?: unknown } }).error
      : {};
    const code = typeof error.code === 'string' ? error.code : `HTTP_${status}`;
    const message = typeof error.message === 'string' ? error.message : `The server answered ${status}.`;
    if (status === 401) return { kind: 'unauthorized', message };
    if (status === 429 || status >= 500) {
      const seconds = Number(retryAfter);
      return Number.isFinite(seconds) && seconds > 0 ? { kind: 'retry', message, retryAfterMs: seconds * 1000 } : { kind: 'retry', message };
    }
    return { kind: 'refused', status, code, message };
  }
}
