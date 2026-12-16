/**
 * The server's account routes: sign-in, sign-out, the learner document,
 * import, export and account deletion (docs/technical/API-SPECIFICATION.md §8).
 * Sync itself goes through a SyncTransport; `transport()` makes one for a session.
 */
import type { AppState } from '../appState';
import { requestJson, UNREADABLE, type HttpOptions, type TransportResult } from '../http';
import type { LoadStatus } from '../simulationApi';
import { HttpTransport, type SyncTransport } from '../sync/transport';

/** Platforms the server accepts for a session. `web-dev` until the app shell reports its own. */
export type DevicePlatform = 'ios' | 'ipados' | 'macos' | 'windows' | 'web-dev';

export interface SignInSession {
  token: string;
  userId: string;
  newAccount: boolean;
  expiresAt: string;
}

/** The account's simulation as the server holds it. */
export interface LearnerSummary {
  version: number;
  status: LoadStatus;
  state: AppState | null;
}

export interface AccountApi {
  /** Emails a sign-in code. The answer is the same whether or not an account exists. */
  startSignIn(email: string): Promise<TransportResult<{ expiresInMinutes: number }>>;
  /** Exchanges the emailed code for a session; the first sign-in creates the account. A wrong code is `unauthorized`. */
  verifySignIn(email: string, code: string, device: { platform: DevicePlatform; name?: string }): Promise<TransportResult<SignInSession>>;
  signOut(token: string): Promise<TransportResult<null>>;
  getLearner(token: string): Promise<TransportResult<LearnerSummary>>;
  /** Uploads a simulation: onto an untouched account, or replacing a known version. */
  importSimulation(token: string, state: AppState, replace?: { expectedVersion: number }): Promise<TransportResult<{ version: number }>>;
  /** The export file for the account's simulation, as JSON text. */
  exportData(token: string): Promise<TransportResult<string>>;
  deleteAccount(token: string): Promise<TransportResult<null>>;
  /** The sync connection for whoever holds the token `getToken` returns. */
  transport(getToken: () => Promise<string | null>): SyncTransport;
}

/** Exactly what the server requires in the deletion request. */
export const DELETE_ACCOUNT_CONFIRMATION = 'delete my account';

export class HttpAccountApi implements AccountApi {
  private readonly options: HttpOptions;

  constructor(options: HttpOptions) {
    this.options = options;
  }

  async startSignIn(email: string) {
    const result = await requestJson<{ expiresInMinutes?: unknown }>(this.options, { method: 'POST', path: '/v1/auth/email/start', body: { email } });
    if (result.kind !== 'ok') return result;
    return { kind: 'ok' as const, value: { expiresInMinutes: typeof result.value?.expiresInMinutes === 'number' ? result.value.expiresInMinutes : 10 } };
  }

  async verifySignIn(email: string, code: string, device: { platform: DevicePlatform; name?: string }) {
    const result = await requestJson<SignInSession>(this.options, { method: 'POST', path: '/v1/auth/email/verify', body: { email, code, device } });
    if (result.kind === 'ok' && (typeof result.value?.token !== 'string' || typeof result.value.userId !== 'string')) return { kind: 'retry' as const, message: UNREADABLE };
    return result;
  }

  signOut(token: string) {
    return requestJson<null>(this.options, { method: 'POST', path: '/v1/auth/sign-out', token });
  }

  async getLearner(token: string) {
    const result = await requestJson<LearnerSummary>(this.options, { method: 'GET', path: '/v1/learner', token });
    if (result.kind === 'ok' && typeof result.value?.version !== 'number') return { kind: 'retry' as const, message: UNREADABLE };
    return result;
  }

  async importSimulation(token: string, state: AppState, replace?: { expectedVersion: number }) {
    const body = replace ? { document: state, replace: true, expectedVersion: replace.expectedVersion } : { document: state };
    const result = await requestJson<{ version: number }>(this.options, { method: 'PUT', path: '/v1/learner/import', token, body });
    return result.kind === 'ok' ? { kind: 'ok' as const, value: { version: result.value.version } } : result;
  }

  async exportData(token: string) {
    const result = await requestJson<unknown>(this.options, { method: 'GET', path: '/v1/learner/export', token });
    return result.kind === 'ok' ? { kind: 'ok' as const, value: JSON.stringify(result.value, null, 2) } : result;
  }

  deleteAccount(token: string) {
    return requestJson<null>(this.options, { method: 'DELETE', path: '/v1/account', token, body: { confirm: DELETE_ACCOUNT_CONFIRMATION } });
  }

  transport(getToken: () => Promise<string | null>): SyncTransport {
    return new HttpTransport({ ...this.options, getToken });
  }
}
