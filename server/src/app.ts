/**
 * The HTTP API (version 1). Routes are a fixed table: every path is literal,
 * so there is no pattern matching to get wrong. See docs/technical/API-SPECIFICATION.md §8.
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { Db } from './db';
import type { ServerConfig } from './config';
import type { Mailer } from './mail';
import { authenticate, normalizeEmail, signOut, startEmailSignIn, verifyEmailSignIn, CODE_TTL_MINUTES, type AuthDeps, type Principal } from './auth';
import { corsHeaders, HttpError, RateLimiter, readJson, sendEmpty, sendError, sendJson } from './http';
import { checkUpload, discardChanges, MAX_DOCUMENT_CHARS, view, withLearner } from './learner';
import { sync, SYNC_REQUEST } from './sync';
import { describeError, logLine } from './log';
import { boolean, integer, InvalidInput, object, oneOf, text, anything, type Check } from './validate';

export interface AppDeps {
  sql: Db;
  mailer: Mailer;
  config: Pick<ServerConfig, 'authCodeSecret' | 'allowedOrigins' | 'trustProxy' | 'sessionTtlDays'>;
  /** Injectable for tests. */
  clock?: () => Date;
  log?: (line: Record<string, unknown>) => void;
  /** True once the server is stopping: readiness then answers 503 so a load balancer stops sending traffic. */
  isShuttingDown?: () => boolean;
}

const KIB = 1024;
const SMALL_BODY = 16 * KIB;
const SYNC_BODY = 2 * KIB * KIB;
const IMPORT_BODY = 8 * KIB * KIB;

interface Context {
  req: IncomingMessage;
  res: ServerResponse;
  ip: string;
  cors: Record<string, string>;
  /** Resolves the bearer token; throws 401 without a valid one. */
  principal(): Promise<Principal>;
  body<T>(check: Check<T>, limitBytes?: number): Promise<T>;
  json(status: number, body: unknown, headers?: Record<string, string>): void;
  empty(status: number): void;
}

type Handler = (ctx: Context) => Promise<void>;

const VERIFY_REQUEST = object(
  { email: text({ max: 254 }), code: text({ pattern: /^\d{6}$/ }) },
  { device: object({}, { name: text({ max: 100 }), platform: oneOf(['ios', 'ipados', 'macos', 'windows', 'web-dev'] as const) }) },
);
const IMPORT_REQUEST = object({ document: anything }, { replace: boolean, expectedVersion: integer({ min: 1 }) });
const DELETE_CONFIRMATION = 'delete my account';

export function createApp(deps: AppDeps): Server {
  const clock = deps.clock ?? (() => new Date());
  const now = () => clock().toISOString();
  const auth: AuthDeps = { sql: deps.sql, mailer: deps.mailer, secret: deps.config.authCodeSecret, sessionTtlDays: deps.config.sessionTtlDays, clock };
  const log = deps.log ?? ((line) => logLine('info', 'request', line));
  const startLimiter = new RateLimiter(20, 10 * 60_000);
  const verifyLimiter = new RateLimiter(30, 10 * 60_000);

  function limit(limiter: RateLimiter, ip: string): void {
    const wait = limiter.hit(ip, clock().getTime());
    if (wait !== null) throw new HttpError('RATE_LIMITED', 'Too many requests from this network. Wait a few minutes and try again.', { retryAfterSeconds: wait });
  }

  const routes: Record<string, Handler> = {
    // Readiness: the process is up, not stopping, and the database answers.
    'GET /v1/health': async (ctx) => {
      if (deps.isShuttingDown?.()) throw new HttpError('UNAVAILABLE', 'The server is stopping.');
      try {
        await deps.sql`select 1`;
      } catch {
        throw new HttpError('UNAVAILABLE', 'The database is not answering.');
      }
      ctx.json(200, { ok: true });
    },
    // Liveness: the process answers HTTP. Does not touch the database, so a database outage does not restart the server.
    'GET /v1/health/live': async (ctx) => {
      ctx.json(200, { ok: true });
    },

    // ----- Sign-in -----------------------------------------------------------
    'POST /v1/auth/email/start': async (ctx) => {
      limit(startLimiter, ctx.ip);
      const body = await ctx.body(object({ email: text({ max: 254 }) }));
      const email = normalizeEmail(body.email);
      if (!email) throw new HttpError('BAD_REQUEST', 'Enter an email address like name@example.com.', { details: { field: 'email' } });
      await startEmailSignIn(auth, email);
      // Same answer whether or not an account exists for the address.
      ctx.json(202, { sent: true, expiresInMinutes: CODE_TTL_MINUTES });
    },
    'POST /v1/auth/email/verify': async (ctx) => {
      limit(verifyLimiter, ctx.ip);
      const body = await ctx.body(VERIFY_REQUEST);
      const email = normalizeEmail(body.email);
      if (!email) throw new HttpError('BAD_REQUEST', 'Enter an email address like name@example.com.', { details: { field: 'email' } });
      ctx.json(200, await verifyEmailSignIn(auth, email, body.code, body.device ?? {}));
    },
    'POST /v1/auth/sign-out': async (ctx) => {
      await signOut(auth, await ctx.principal());
      ctx.empty(204);
    },

    // ----- Account -------------------------------------------------------------
    'GET /v1/me': async (ctx) => {
      const { userId } = await ctx.principal();
      const [user] = await deps.sql<{ created_at: Date; email: string | null }[]>`
        select u.created_at, i.subject as email from users u
        left join identities i on i.user_id = u.id and i.provider = 'email'
        where u.id = ${userId}`;
      if (!user) throw new HttpError('UNAUTHORIZED', 'Sign in to continue.');
      ctx.json(200, { userId, email: user.email, createdAt: user.created_at.toISOString() });
    },
    // In-app account deletion (App Store Review Guideline 5.1.1(v)): removes the account and everything tied to it.
    'DELETE /v1/account': async (ctx) => {
      const { userId } = await ctx.principal();
      const body = await ctx.body(object({ confirm: text({ max: 40 }) }));
      if (body.confirm !== DELETE_CONFIRMATION) {
        throw new HttpError('BAD_REQUEST', `Send {"confirm": "${DELETE_CONFIRMATION}"} to delete the account.`, { details: { field: 'confirm' } });
      }
      await deps.sql.begin(async (tx) => {
        // Pending sign-in codes are keyed by address, not user, so remove them explicitly.
        await tx`delete from sign_in_codes where email in (select subject from identities where user_id = ${userId} and provider = 'email')`;
        await tx`delete from users where id = ${userId}`;
      });
      ctx.empty(204);
    },

    // ----- Simulation ------------------------------------------------------------
    'GET /v1/learner': async (ctx) => {
      const { userId } = await ctx.principal();
      ctx.json(200, await withLearner(deps.sql, userId, now, async (engine) => view(engine)));
    },
    'POST /v1/learner/sync': async (ctx) => {
      const principal = await ctx.principal();
      const body = await ctx.body(SYNC_REQUEST, SYNC_BODY);
      ctx.json(200, await sync(deps.sql, principal, body, now));
    },
    'GET /v1/learner/export': async (ctx) => {
      const { userId } = await ctx.principal();
      const exported = await withLearner(deps.sql, userId, now, async (engine) => engine.api.getStatus().kind === 'ready'
        ? JSON.parse(engine.api.exportData()) as unknown
        : {
            notice: 'Finance Sandbox export. All balances, accounts and transactions are simulated and fictional.',
            exportedAt: now(),
            status: engine.api.getStatus(),
            storedDocument: engine.session.currentText(),
          });
      ctx.json(200, exported, { 'content-disposition': 'attachment; filename="finance-sandbox-export.json"' });
    },
    'GET /v1/learner/backup': async (ctx) => {
      const { userId } = await ctx.principal();
      const [backup] = await deps.sql<{ reason: string; from_version: number | null; content: string; saved_at: Date }[]>`
        select reason, from_version, content, saved_at from document_backups where user_id = ${userId}`;
      if (!backup) throw new HttpError('NOT_FOUND', 'There is no kept copy of earlier data.');
      ctx.json(200, { savedAt: backup.saved_at.toISOString(), reason: backup.reason, fromVersion: backup.from_version, content: backup.content });
    },
    // Uploads progress made on the device before signing in. Allowed onto an untouched account,
    // or as a deliberate replacement of a known version.
    'PUT /v1/learner/import': async (ctx) => {
      const { userId } = await ctx.principal();
      const body = await ctx.body(IMPORT_REQUEST, IMPORT_BODY);
      const state = await checkUpload(body.document, now);
      const result = await withLearner(deps.sql, userId, now, async (engine, tx) => {
        const untouched = engine.loadedVersion === 1 && engine.version === 1;
        const replacing = body.replace === true && body.expectedVersion === engine.version;
        if (!untouched && !replacing) {
          throw new HttpError('CONFLICT', 'This account already has progress. Download it first, then send replace: true with expectedVersion to overwrite it.', {
            details: { version: engine.version },
          });
        }
        const text = JSON.stringify(state);
        if (text.length > MAX_DOCUMENT_CHARS) throw new HttpError('PAYLOAD_TOO_LARGE', 'This simulation is larger than the server stores.');
        const version = engine.version + 1;
        const attemptIds = state.learning.attempts.map((a) => a.id);
        await tx`
          update learner_documents
          set state = ${text}::text::jsonb, version = ${version}, origin = 'imported', imported_at = ${now()},
              imported_attempt_ids = ${attemptIds}, updated_at = now()
          where user_id = ${userId}`;
        // The engine's own copy is now stale; keep it from writing over the import.
        discardChanges(engine);
        return { version };
      });
      ctx.json(200, { version: result.version, state });
    },
  };

  const methodsByPath = new Map<string, string[]>();
  for (const key of Object.keys(routes)) {
    const [method, path] = key.split(' ') as [string, string];
    methodsByPath.set(path, [...(methodsByPath.get(path) ?? []), method]);
  }

  return createServer((req, res) => {
    const started = clock().getTime();
    const path = (req.url ?? '/').split('?')[0] ?? '/';
    const origin = typeof req.headers.origin === 'string' ? req.headers.origin : undefined;
    const cors = corsHeaders(origin, deps.config.allowedOrigins);
    const forwarded = deps.config.trustProxy ? String(req.headers['x-forwarded-for'] ?? '').split(',')[0]?.trim() : '';
    const ip = forwarded || req.socket.remoteAddress || 'unknown';

    let principal: Promise<Principal> | null = null;
    const ctx: Context = {
      req, res, ip, cors,
      principal: () => (principal ??= authenticate(auth, req.headers.authorization)),
      async body<T>(check: Check<T>, limitBytes = SMALL_BODY) {
        const value = await readJson(req, limitBytes);
        try {
          return check(value, 'body');
        } catch (error) {
          if (error instanceof InvalidInput) throw new HttpError('BAD_REQUEST', error.message, { details: { field: error.path } });
          throw error;
        }
      },
      json: (status, body, headers = {}) => sendJson(req, res, status, body, { ...cors, ...headers }),
      empty: (status) => sendEmpty(res, status, cors),
    };

    const handle = async (): Promise<void> => {
      if (origin && !cors['access-control-allow-origin']) {
        throw new HttpError('FORBIDDEN_ORIGIN', 'Requests from this origin are not accepted.');
      }
      if (req.method === 'OPTIONS') {
        sendEmpty(res, 204, cors);
        return;
      }
      const handler = routes[`${req.method} ${path}`];
      if (handler) return handler(ctx);
      const methods = methodsByPath.get(path);
      if (methods) throw new HttpError('METHOD_NOT_ALLOWED', `Use ${methods.join(' or ')} for ${path}.`);
      throw new HttpError('NOT_FOUND', 'There is nothing at this address.');
    };

    handle()
      .catch((error: unknown) => {
        if (res.headersSent) {
          res.destroy();
          return;
        }
        if (error instanceof HttpError) {
          sendError(req, res, error, cors);
          return;
        }
        logLine('error', 'request.failed', { method: req.method, path, ...describeError(error) });
        sendError(req, res, new HttpError('INTERNAL', 'Something went wrong on the server. Try again.'), cors);
      })
      .finally(() => {
        // No bodies, tokens or addresses in the log.
        log({ method: req.method, path, status: res.statusCode, ms: clock().getTime() - started });
      });
  });
}
