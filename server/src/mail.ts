/**
 * Sending sign-in codes.
 *
 * The rest of the server sees only `Mailer`. Behind it:
 *
 * - `LogMailer` prints the code to the server log. Development only: config.ts
 *   refuses it when NODE_ENV=production, and `createMailer` refuses it again.
 * - `TransportMailer` builds the email, sends it through an `EmailTransport`
 *   (one per provider), retries once on a temporary failure, and logs a
 *   delivery event that never holds the code or the address.
 * - Tests use their own in-memory mailer (server/test/harness.ts).
 *
 * Two provider transports are written (Resend and Postmark, both plain HTTPS
 * JSON APIs) so that choosing one is a configuration change. Neither is
 * switched on: choosing a provider is a cost and licensing decision for the
 * product owner (docs/development/hosting-and-email-options.md). Both are
 * tested against a stand-in `fetch`, not against the live services.
 */
import { createHash } from 'node:crypto';

export interface Mailer {
  /** Resolves once the provider accepted the email. Throws `MailDeliveryError` when it could not be sent. */
  sendSignInCode(to: string, code: string, expiresInMinutes: number): Promise<void>;
}

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
  /** Short label the provider can group by, e.g. "sign-in-code". */
  tag: string;
}

/** Why a send failed. `temporary` failures are worth one more try; `permanent` ones are not. */
export type DeliveryFailure = 'temporary' | 'permanent';

export class MailDeliveryError extends Error {
  readonly failure: DeliveryFailure;
  constructor(message: string, failure: DeliveryFailure) {
    super(message);
    this.failure = failure;
  }
}

export interface EmailTransport {
  /** Provider name for logs, e.g. "resend". */
  readonly name: string;
  /** Sends one email. Returns the provider's message id when it gives one. Throws `MailDeliveryError`. */
  send(message: EmailMessage, options: { idempotencyKey: string }): Promise<{ providerMessageId?: string }>;
}

export type Fetch = (input: string, init: RequestInit) => Promise<Response>;

export interface DeliveryEvent {
  event: 'mail.delivery';
  provider: string;
  tag: string;
  outcome: 'sent' | 'failed';
  attempts: number;
  ms: number;
  providerMessageId?: string;
  failure?: DeliveryFailure;
  /** Provider's error text, cut short. Never contains the code: the code is only in the message body we send. */
  error?: string;
  /** A short one-way hash of the address, so repeated failures for one recipient can be spotted without logging it. */
  recipient: string;
}

// ----- The sign-in email -------------------------------------------------------

export function signInCodeEmail(to: string, code: string, expiresInMinutes: number): EmailMessage {
  const subject = `${code} is your Finance Sandbox sign-in code`;
  const text = [
    `Your Finance Sandbox sign-in code is ${code}.`,
    '',
    `It expires in ${expiresInMinutes} minutes and works once.`,
    '',
    'If you did not ask for this code, you can ignore this email. Nobody can sign in without it.',
    '',
    'Finance Sandbox is a learning app. All money, accounts and transactions in it are simulated. It never asks for real bank details or passwords.',
  ].join('\n');
  const html = [
    '<!doctype html><html lang="en"><body style="font-family:system-ui,sans-serif;color:#1a1a1a;line-height:1.5">',
    '<p>Your Finance Sandbox sign-in code is:</p>',
    `<p style="font-size:28px;font-weight:600;letter-spacing:4px;margin:16px 0">${code}</p>`,
    `<p>It expires in ${expiresInMinutes} minutes and works once.</p>`,
    '<p>If you did not ask for this code, you can ignore this email. Nobody can sign in without it.</p>',
    '<p style="color:#555;font-size:14px">Finance Sandbox is a learning app. All money, accounts and transactions in it are simulated. It never asks for real bank details or passwords.</p>',
    '</body></html>',
  ].join('');
  return { to, subject, text, html, tag: 'sign-in-code' };
}

// ----- Development -------------------------------------------------------------

/**
 * Prints the code to the server log. Development and the account browser tests
 * only (e2e/account/startStack.mjs reads the line, so keep its wording).
 */
export class LogMailer implements Mailer {
  async sendSignInCode(to: string, code: string, expiresInMinutes: number): Promise<void> {
    console.info(`[dev mail] Finance Sandbox sign-in code for ${to}: ${code} (expires in ${expiresInMinutes} minutes)`);
  }
}

// ----- Production --------------------------------------------------------------

export interface TransportMailerOptions {
  log?: (event: DeliveryEvent) => void;
  /** Waits between the first try and the retry. Injectable for tests. */
  sleep?: (ms: number) => Promise<void>;
  retryDelayMs?: number;
  clock?: () => number;
}

export class TransportMailer implements Mailer {
  private readonly transport: EmailTransport;
  private readonly log: (event: DeliveryEvent) => void;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly retryDelayMs: number;
  private readonly clock: () => number;

  constructor(transport: EmailTransport, options: TransportMailerOptions = {}) {
    this.transport = transport;
    this.log = options.log ?? ((event) => console.info(JSON.stringify(event)));
    this.sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.retryDelayMs = options.retryDelayMs ?? 500;
    this.clock = options.clock ?? Date.now;
  }

  async sendSignInCode(to: string, code: string, expiresInMinutes: number): Promise<void> {
    const message = signInCodeEmail(to, code, expiresInMinutes);
    // The same key on the retry lets providers that support it drop a duplicate.
    const idempotencyKey = createHash('sha256').update(`${to}\n${code}\n${this.clock()}`).digest('hex').slice(0, 48);
    const started = this.clock();
    const base = { event: 'mail.delivery' as const, provider: this.transport.name, tag: message.tag, recipient: recipientTag(to) };

    let attempts = 0;
    for (;;) {
      attempts += 1;
      try {
        const { providerMessageId } = await this.transport.send(message, { idempotencyKey });
        this.log({ ...base, outcome: 'sent', attempts, ms: this.clock() - started, ...(providerMessageId ? { providerMessageId } : {}) });
        return;
      } catch (error) {
        const failure: DeliveryFailure = error instanceof MailDeliveryError ? error.failure : 'temporary';
        if (failure === 'temporary' && attempts < 2) {
          await this.sleep(this.retryDelayMs);
          continue;
        }
        const text = error instanceof Error ? error.message : String(error);
        this.log({ ...base, outcome: 'failed', attempts, ms: this.clock() - started, failure, error: scrub(text, code).slice(0, 200) });
        throw error instanceof MailDeliveryError ? error : new MailDeliveryError(text, failure);
      }
    }
  }
}

/** First 12 hex characters of SHA-256 of the address: enough to correlate, not to read. */
export function recipientTag(address: string): string {
  return createHash('sha256').update(address.trim().toLowerCase()).digest('hex').slice(0, 12);
}

function scrub(text: string, code: string): string {
  return text.split(code).join('[code]');
}

const PROVIDER_TIMEOUT_MS = 10_000;

/** Maps an HTTP status from a provider to whether trying again could help. */
export function failureForStatus(status: number): DeliveryFailure {
  return status === 408 || status === 429 || status >= 500 ? 'temporary' : 'permanent';
}

async function postJson(
  fetchImpl: Fetch,
  url: string,
  headers: Record<string, string>,
  body: unknown,
  provider: string,
): Promise<{ status: number; json: unknown }> {
  let response: Response;
  try {
    response = await fetchImpl(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json', ...headers },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
    });
  } catch (error) {
    throw new MailDeliveryError(`${provider} could not be reached: ${error instanceof Error ? error.name : 'network error'}`, 'temporary');
  }
  const text = await response.text().catch(() => '');
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) as unknown : null;
  } catch {
    json = null;
  }
  return { status: response.status, json };
}

function field(json: unknown, key: string): unknown {
  return typeof json === 'object' && json !== null ? (json as Record<string, unknown>)[key] : undefined;
}

/** Resend: POST https://api.resend.com/emails with a bearer API key. */
export class ResendTransport implements EmailTransport {
  readonly name = 'resend';
  private readonly apiKey: string;
  private readonly from: string;
  private readonly fetchImpl: Fetch;

  constructor(options: { apiKey: string; from: string; fetch?: Fetch }) {
    this.apiKey = options.apiKey;
    this.from = options.from;
    this.fetchImpl = options.fetch ?? ((input, init) => fetch(input, init));
  }

  async send(message: EmailMessage, options: { idempotencyKey: string }): Promise<{ providerMessageId?: string }> {
    const { status, json } = await postJson(
      this.fetchImpl,
      'https://api.resend.com/emails',
      { authorization: `Bearer ${this.apiKey}`, 'idempotency-key': options.idempotencyKey },
      { from: this.from, to: [message.to], subject: message.subject, text: message.text, html: message.html, tags: [{ name: 'category', value: message.tag.replaceAll('-', '_') }] },
      this.name,
    );
    if (status >= 200 && status < 300) {
      const id = field(json, 'id');
      return typeof id === 'string' ? { providerMessageId: id } : {};
    }
    const detail = field(json, 'message');
    throw new MailDeliveryError(`resend answered ${status}${typeof detail === 'string' ? `: ${detail}` : ''}`, failureForStatus(status));
  }
}

/** Postmark: POST https://api.postmarkapp.com/email with a server token, on the transactional stream. */
export class PostmarkTransport implements EmailTransport {
  readonly name = 'postmark';
  private readonly serverToken: string;
  private readonly from: string;
  private readonly messageStream: string;
  private readonly fetchImpl: Fetch;

  constructor(options: { serverToken: string; from: string; messageStream?: string; fetch?: Fetch }) {
    this.serverToken = options.serverToken;
    this.from = options.from;
    this.messageStream = options.messageStream ?? 'outbound';
    this.fetchImpl = options.fetch ?? ((input, init) => fetch(input, init));
  }

  async send(message: EmailMessage): Promise<{ providerMessageId?: string }> {
    const { status, json } = await postJson(
      this.fetchImpl,
      'https://api.postmarkapp.com/email',
      { 'x-postmark-server-token': this.serverToken },
      { From: this.from, To: message.to, Subject: message.subject, TextBody: message.text, HtmlBody: message.html, Tag: message.tag, MessageStream: this.messageStream, TrackOpens: false, TrackLinks: 'None' },
      this.name,
    );
    const errorCode = field(json, 'ErrorCode');
    if (status >= 200 && status < 300 && (errorCode === 0 || errorCode === undefined)) {
      const id = field(json, 'MessageID');
      return typeof id === 'string' ? { providerMessageId: id } : {};
    }
    const detail = field(json, 'Message');
    throw new MailDeliveryError(
      `postmark answered ${status}${typeof errorCode === 'number' ? ` (error ${errorCode})` : ''}${typeof detail === 'string' ? `: ${detail}` : ''}`,
      failureForStatus(status),
    );
  }
}

// ----- Choosing one ------------------------------------------------------------

export type MailSettings =
  | { kind: 'log' }
  | { kind: 'resend'; from: string; apiKey: string }
  | { kind: 'postmark'; from: string; serverToken: string; messageStream: string };

export function createMailer(settings: MailSettings, production: boolean, options: TransportMailerOptions & { fetch?: Fetch } = {}): Mailer {
  switch (settings.kind) {
    case 'log':
      // config.ts already refuses this; a second check costs nothing.
      if (production) throw new Error('The development mailer prints sign-in codes and cannot run in production.');
      return new LogMailer();
    case 'resend':
      return new TransportMailer(new ResendTransport({ apiKey: settings.apiKey, from: settings.from, ...(options.fetch ? { fetch: options.fetch } : {}) }), options);
    case 'postmark':
      return new TransportMailer(new PostmarkTransport({ serverToken: settings.serverToken, from: settings.from, messageStream: settings.messageStream, ...(options.fetch ? { fetch: options.fetch } : {}) }), options);
  }
}
