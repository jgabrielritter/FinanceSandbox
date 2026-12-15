/**
 * One JSON request to the API server, with every failure sorted into what the
 * caller should do about it. Used by the sync transport and the account API,
 * so neither inspects HTTP itself.
 */

export type TransportResult<T> =
  | { kind: 'ok'; value: T }
  /** No connection, a timeout, a 5xx or a 429: nothing was decided; try again later. */
  | { kind: 'retry'; message: string; retryAfterMs?: number }
  /** The session is missing, expired or revoked (or, when signing in, the code is wrong). */
  | { kind: 'unauthorized'; message: string }
  /** The server refused the request itself (a 4xx other than 401 and 429). Retrying the same request will not help. */
  | { kind: 'refused'; status: number; code: string; message: string; field?: string };

export type Fetch = (input: string, init: { method: string; headers: Record<string, string>; body?: string; signal?: AbortSignal }) => Promise<{
  status: number;
  headers: { get(name: string): string | null };
  text(): Promise<string>;
}>;

export interface HttpOptions {
  /** The API's base address, e.g. https://api.example.org (no trailing slash). */
  baseUrl: string;
  /** Defaults to the global fetch. */
  fetch?: Fetch;
  /** Give up on a request after this long and treat it as offline. Default 20 s. */
  timeoutMs?: number;
}

export const UNREACHABLE = 'Finance Sandbox could not be reached. Check your connection and try again.';
export const UNREADABLE = 'The server sent a reply the app could not read.';

export async function requestJson<T>(
  options: HttpOptions,
  request: { method: string; path: string; token?: string; body?: unknown },
): Promise<TransportResult<T>> {
  const headers: Record<string, string> = { accept: 'application/json' };
  if (request.token) headers.authorization = `Bearer ${request.token}`;
  if (request.body !== undefined) headers['content-type'] = 'application/json';
  const doFetch: Fetch = options.fetch ?? ((input, init) => fetch(input, init));

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 20_000);
  let status: number;
  let text: string;
  let retryAfter: string | null;
  try {
    const response = await doFetch(`${options.baseUrl}${request.path}`, {
      method: request.method, headers, body: request.body === undefined ? undefined : JSON.stringify(request.body), signal: controller.signal,
    });
    status = response.status;
    retryAfter = response.headers.get('retry-after');
    text = await response.text();
  } catch {
    return { kind: 'retry', message: UNREACHABLE };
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
    ? (parsed as { error: { code?: unknown; message?: unknown; details?: { field?: unknown } } }).error
    : {};
  const code = typeof error.code === 'string' ? error.code : `HTTP_${status}`;
  const message = typeof error.message === 'string' ? error.message : `The server answered ${status}.`;
  if (status === 401) return { kind: 'unauthorized', message };
  if (status === 429 || status >= 500) {
    const seconds = Number(retryAfter);
    return Number.isFinite(seconds) && seconds > 0 ? { kind: 'retry', message, retryAfterMs: seconds * 1000 } : { kind: 'retry', message };
  }
  const field = typeof error.details?.field === 'string' ? error.details.field : undefined;
  return field === undefined ? { kind: 'refused', status, code, message } : { kind: 'refused', status, code, message, field };
}
