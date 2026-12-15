import { HttpTransport } from './transport';

type Reply = { status: number; body?: string; headers?: Record<string, string> };
const SYNC_OK = JSON.stringify({ results: [], version: 3, schemaVersion: 2, status: { kind: 'ready', restored: true, repaired: false }, backup: null });

function transport(reply: Reply | (() => Promise<Reply>), token: string | null = 'token-1', timeoutMs?: number) {
  const calls: { url: string; method: string; headers: Record<string, string>; body?: string }[] = [];
  const http = new HttpTransport({
    baseUrl: 'https://api.test',
    getToken: async () => token,
    timeoutMs,
    fetch: async (url, init) => {
      calls.push({ url, method: init.method, headers: init.headers, body: init.body });
      const r = typeof reply === 'function' ? await new Promise<Reply>((resolve, reject) => {
        init.signal?.addEventListener('abort', () => reject(new Error('aborted')));
        void reply().then(resolve, reject);
      }) : reply;
      const headers = new Map(Object.entries(r.headers ?? {}).map(([k, v]) => [k.toLowerCase(), v]));
      return { status: r.status, headers: { get: (name: string) => headers.get(name.toLowerCase()) ?? null }, text: async () => r.body ?? '' };
    },
  });
  return { http, calls };
}

const error = (code: string, message: string) => JSON.stringify({ error: { code, message } });

describe('HttpTransport', () => {
  it('sends the request with the session token and returns the reply', async () => {
    const { http, calls } = transport({ status: 200, body: SYNC_OK });
    const result = await http.sync({ commands: [], knownVersion: 2 });
    expect(result).toEqual({ kind: 'ok', value: JSON.parse(SYNC_OK) });
    expect(calls).toEqual([{
      url: 'https://api.test/v1/learner/sync', method: 'POST', body: '{"commands":[],"knownVersion":2}',
      headers: { authorization: 'Bearer token-1', accept: 'application/json', 'content-type': 'application/json' },
    }]);
  });

  it('does not call the server without a token', async () => {
    const { http, calls } = transport({ status: 200, body: SYNC_OK }, null);
    expect(await http.sync({ commands: [] })).toMatchObject({ kind: 'unauthorized' });
    expect(calls).toHaveLength(0);
  });

  it.each([
    ['no connection', () => Promise.reject(new TypeError('Failed to fetch'))],
    ['a page that is not JSON (a captive portal)', async () => ({ status: 200, body: '<html>Sign in to the Wi-Fi</html>' })],
    ['JSON that is not a sync reply', async () => ({ status: 200, body: '{"ok":true}' })],
    ['an empty reply', async () => ({ status: 200, body: '' })],
    ['a server error', async () => ({ status: 503, body: error('UNAVAILABLE', 'Down for maintenance') })],
  ])('keeps the changes for later on %s', async (_, reply) => {
    const { http } = transport(reply);
    expect(await http.sync({ commands: [] })).toMatchObject({ kind: 'retry' });
  });

  it('gives up on a request that takes too long', async () => {
    const { http } = transport(() => new Promise(() => undefined), 'token-1', 20);
    expect(await http.sync({ commands: [] })).toEqual({ kind: 'retry', message: 'Finance Sandbox could not be reached. Check your connection and try again.' });
  });

  it('waits as long as the server asks when it is busy', async () => {
    const { http } = transport({ status: 429, body: error('RATE_LIMITED', 'Too many requests'), headers: { 'Retry-After': '30' } });
    expect(await http.sync({ commands: [] })).toEqual({ kind: 'retry', message: 'Too many requests', retryAfterMs: 30_000 });
    const dated = transport({ status: 503, headers: { 'Retry-After': 'Wed, 16 Dec 2026 09:00:00 GMT' } });
    expect(await dated.http.sync({ commands: [] })).toEqual({ kind: 'retry', message: 'The server answered 503.' });
  });

  it('reports an ended session and a refused request with the server\'s reason', async () => {
    expect(await transport({ status: 401, body: error('UNAUTHORIZED', 'Sign in again.') }).http.sync({ commands: [] }))
      .toEqual({ kind: 'unauthorized', message: 'Sign in again.' });
    expect(await transport({ status: 400, body: error('BAD_REQUEST', 'commands[0].id: has an unexpected format') }).http.sync({ commands: [] }))
      .toEqual({ kind: 'refused', status: 400, code: 'BAD_REQUEST', message: 'commands[0].id: has an unexpected format' });
    expect(await transport({ status: 413 }).http.sync({ commands: [] }))
      .toEqual({ kind: 'refused', status: 413, code: 'HTTP_413', message: 'The server answered 413.' });
  });

  it('reads a missing backup as none', async () => {
    const { http, calls } = transport({ status: 404, body: error('NOT_FOUND', 'No backup') });
    expect(await http.getBackup()).toEqual({ kind: 'ok', value: null });
    expect(calls[0]).toMatchObject({ url: 'https://api.test/v1/learner/backup', method: 'GET', body: undefined });
    expect(calls[0]!.headers).not.toHaveProperty('content-type');
  });
});
