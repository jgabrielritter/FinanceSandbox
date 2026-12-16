import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { call, startServer, type TestServer } from './harness';

describe('health checks', () => {
  let t: TestServer;
  let stopping = false;

  beforeAll(async () => { t = await startServer({ isShuttingDown: () => stopping }); });
  afterAll(async () => { await t.close(); });

  it('answers liveness without the database and readiness with it', async () => {
    expect((await call(t, 'GET', '/v1/health/live')).body).toEqual({ ok: true });
    expect((await call(t, 'GET', '/v1/health')).body).toEqual({ ok: true });
  });

  it('turns readiness to 503 while stopping, so traffic drains, but stays live', async () => {
    stopping = true;
    try {
      const ready = await call(t, 'GET', '/v1/health');
      expect(ready.status).toBe(503);
      expect(ready.body.error.code).toBe('UNAVAILABLE');
      expect((await call(t, 'GET', '/v1/health/live')).status).toBe(200);
    } finally {
      stopping = false;
    }
  });
});
