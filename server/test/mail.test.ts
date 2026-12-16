import { describe, expect, it } from 'vitest';
import {
  createMailer, LogMailer, MailDeliveryError, PostmarkTransport, recipientTag, ResendTransport, signInCodeEmail, TransportMailer,
  type DeliveryEvent, type EmailTransport, type Fetch,
} from '../src/mail';

interface Call { url: string; init: RequestInit }

function stubFetch(responses: (Response | Error)[]): { fetch: Fetch; calls: Call[] } {
  const calls: Call[] = [];
  const fetch: Fetch = async (url, init) => {
    calls.push({ url, init });
    const next = responses.shift();
    if (!next) throw new Error('no more stub responses');
    if (next instanceof Error) throw next;
    return next;
  };
  return { fetch, calls };
}

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const noSleep = async () => {};

describe('the sign-in email', () => {
  it('carries the code, its lifetime and the simulated-money notice in both parts', () => {
    const email = signInCodeEmail('learner@example.com', '012345', 10);
    for (const part of [email.text, email.html, email.subject]) expect(part).toContain('012345');
    expect(email.text).toContain('10 minutes');
    expect(email.text).toContain('simulated');
    expect(email.html).toContain('lang="en"');
  });
});

describe('TransportMailer', () => {
  function transport(results: ('ok' | DeliveryEvent['failure'] | Error)[]): EmailTransport & { calls: number; keys: string[] } {
    const t = {
      name: 'stub', calls: 0, keys: [] as string[],
      async send(_message: unknown, options: { idempotencyKey: string }) {
        t.calls += 1;
        t.keys.push(options.idempotencyKey);
        const r = results.shift();
        if (r === 'ok') return { providerMessageId: 'msg-1' };
        if (r instanceof Error) throw r;
        throw new MailDeliveryError('provider said no to 123456', r ?? 'permanent');
      },
    };
    return t;
  }

  it('logs a delivery without the code or the address', async () => {
    const events: DeliveryEvent[] = [];
    await new TransportMailer(transport(['ok']), { log: (e) => events.push(e), sleep: noSleep }).sendSignInCode('learner@example.com', '123456', 10);
    expect(events).toEqual([expect.objectContaining({ outcome: 'sent', attempts: 1, provider: 'stub', providerMessageId: 'msg-1', recipient: recipientTag('learner@example.com') })]);
    expect(JSON.stringify(events)).not.toMatch(/123456|learner@example\.com/);
  });

  it('retries a temporary failure once with the same idempotency key', async () => {
    const t = transport(['temporary', 'ok']);
    const events: DeliveryEvent[] = [];
    await new TransportMailer(t, { log: (e) => events.push(e), sleep: noSleep }).sendSignInCode('a@example.com', '123456', 10);
    expect(t.calls).toBe(2);
    expect(t.keys[0]).toBe(t.keys[1]);
    expect(events[0]).toMatchObject({ outcome: 'sent', attempts: 2 });
  });

  it('does not retry a permanent failure, and logs the error with the code removed', async () => {
    const t = transport(['permanent']);
    const events: DeliveryEvent[] = [];
    const mailer = new TransportMailer(t, { log: (e) => events.push(e), sleep: noSleep });
    await expect(mailer.sendSignInCode('a@example.com', '123456', 10)).rejects.toBeInstanceOf(MailDeliveryError);
    expect(t.calls).toBe(1);
    expect(events[0]).toMatchObject({ outcome: 'failed', failure: 'permanent', error: 'provider said no to [code]' });
  });

  it('treats an unexpected error as temporary and gives up after the retry', async () => {
    const t = transport([new Error('socket hang up'), new Error('socket hang up')]);
    const mailer = new TransportMailer(t, { log: () => {}, sleep: noSleep });
    await expect(mailer.sendSignInCode('a@example.com', '123456', 10)).rejects.toMatchObject({ failure: 'temporary' });
    expect(t.calls).toBe(2);
  });
});

describe('provider transports (against a stand-in fetch, not the live services)', () => {
  const message = signInCodeEmail('learner@example.com', '654321', 10);

  it('Resend: posts the message with a bearer key and an idempotency key', async () => {
    const { fetch, calls } = stubFetch([json(200, { id: 'abc' })]);
    const result = await new ResendTransport({ apiKey: 're_test', from: 'Finance Sandbox <sign-in@example.org>', fetch }).send(message, { idempotencyKey: 'k1' });
    expect(result).toEqual({ providerMessageId: 'abc' });
    expect(calls[0]!.url).toBe('https://api.resend.com/emails');
    const headers = calls[0]!.init.headers as Record<string, string>;
    expect(headers.authorization).toBe('Bearer re_test');
    expect(headers['idempotency-key']).toBe('k1');
    expect(JSON.parse(String(calls[0]!.init.body))).toMatchObject({ from: 'Finance Sandbox <sign-in@example.org>', to: ['learner@example.com'], subject: message.subject, text: message.text });
  });

  it('Resend: 429 and 5xx are temporary, 4xx permanent', async () => {
    for (const [status, failure] of [[429, 'temporary'], [503, 'temporary'], [422, 'permanent'], [401, 'permanent']] as const) {
      const { fetch } = stubFetch([json(status, { message: 'nope' })]);
      await expect(new ResendTransport({ apiKey: 'k', from: 'a@example.org', fetch }).send(message, { idempotencyKey: 'k' })).rejects.toMatchObject({ failure });
    }
  });

  it('Postmark: posts on the transactional stream with the server token and no tracking', async () => {
    const { fetch, calls } = stubFetch([json(200, { ErrorCode: 0, Message: 'OK', MessageID: 'pm-1' })]);
    const result = await new PostmarkTransport({ serverToken: 'pm-token', from: 'sign-in@example.org', fetch }).send(message);
    expect(result).toEqual({ providerMessageId: 'pm-1' });
    expect(calls[0]!.url).toBe('https://api.postmarkapp.com/email');
    expect((calls[0]!.init.headers as Record<string, string>)['x-postmark-server-token']).toBe('pm-token');
    expect(JSON.parse(String(calls[0]!.init.body))).toMatchObject({ To: 'learner@example.com', MessageStream: 'outbound', TrackOpens: false, TrackLinks: 'None' });
  });

  it('Postmark: a refusal is permanent and carries the provider error code', async () => {
    const { fetch } = stubFetch([json(422, { ErrorCode: 406, Message: 'Inactive recipient' })]);
    await expect(new PostmarkTransport({ serverToken: 't', from: 'a@example.org', fetch }).send(message)).rejects.toMatchObject({ failure: 'permanent', message: expect.stringContaining('error 406') });
  });

  it('a network failure is temporary', async () => {
    const { fetch } = stubFetch([new TypeError('fetch failed')]);
    await expect(new PostmarkTransport({ serverToken: 't', from: 'a@example.org', fetch }).send(message)).rejects.toMatchObject({ failure: 'temporary' });
  });
});

describe('createMailer', () => {
  it('refuses the development mailer in production', () => {
    expect(() => createMailer({ kind: 'log' }, true)).toThrow(/cannot run in production/);
    expect(createMailer({ kind: 'log' }, false)).toBeInstanceOf(LogMailer);
  });

  it('builds a provider mailer from settings', () => {
    expect(createMailer({ kind: 'resend', from: 'a@example.org', apiKey: 'k' }, true)).toBeInstanceOf(TransportMailer);
    expect(createMailer({ kind: 'postmark', from: 'a@example.org', serverToken: 't', messageStream: 'outbound' }, true)).toBeInstanceOf(TransportMailer);
  });
});
