# Security and privacy review (Phase 2.5)

Date: 2026-12-16. Scope: `server/src`, the account client (`src/services/account`, `src/services/sync`), the app shell's permissions (`src-tauri`), and dependencies. This is a code review with tests, not a penetration test, and **not a statement of regulatory compliance**.

## Summary

No blocking vulnerability was found in the code. The server is small, uses parameterized SQL throughout, validates every body against a schema, stores only hashes of codes and tokens, and logs no bodies, tokens or addresses. Three things must be settled before a **public** beta: a real email provider (now a configuration change), shared rate limiting if more than one server process runs, and the retention and privacy decisions below. Phase 2.5 fixed two smaller issues (a failed email left a usable code behind and surfaced as a 500; production could start with no allowed app origins).

## Findings

| Area | What the code does | Assessment |
|---|---|---|
| Sign-in code generation | `crypto.randomInt(0, 1_000_000)`, six digits, stored as HMAC-SHA256 keyed by `AUTH_CODE_SECRET` and bound to the address (`auth.ts`) | Sound. Uniform, cryptographic randomness; the database alone cannot reveal or verify codes. |
| Code expiry and guessing | 10-minute expiry, single use, 5 guesses per code, 5 codes per address per hour, 15 wrong guesses per address per day; constant-time compare | Sound. The odds of guessing within the limits are about 15 in a million per address per day. Side effect: someone who knows an address can lock its owner out for a day (KNOWN-ISSUES #25, accepted). |
| Email failure | **Fixed in 2.5.** Before: the code row was written, then a mailer error became a 500 with the code still valid and counted against the hourly limit. Now: the row is deleted and the server answers `503 EMAIL_UNAVAILABLE` with `Retry-After: 60` | Tested in `server/test/auth.test.ts`. |
| Codes in logs | The development mailer prints codes; `config.ts` refuses it in production and `createMailer` refuses it again. The provider mailers log a delivery event with a 12-character hash of the address and no code; provider error text has the code removed | Tested in `server/test/mail.test.ts`, `config.test.ts`. |
| Network-address rate limits | In memory per process: 20 sign-in starts and 30 verifies per 10 minutes per address (`http.ts`) | Fine for one process. See "Shared rate limiting" below. |
| Sessions | 32 random bytes, only SHA-256 stored, sliding expiry (`SESSION_TTL_DAYS`, default 90), revocable per device, pruned hourly. Kept in the OS keychain in the installed app | Sound. |
| Cookies and CSRF | No cookies: the app sends `Authorization: Bearer`. CORS allows only listed origins (never `*`), and requests from any other origin are refused with 403 | CSRF does not apply to bearer-token APIs. Production now requires `ALLOWED_ORIGINS`. |
| Input validation | Fixed route table; JSON only; size limits per route (16 KiB, 2 MiB sync, 8 MiB import); schema checks (`validate.ts`); NUL and deep-nesting refused; imported documents are re-validated by the domain layer | Sound. |
| SQL safety | All queries are postgres.js tagged templates (parameterized). The only `unsafe()` call runs the bundled migration files | Sound. |
| Data ownership | Every learner query is keyed by the `userId` from the authenticated session; no route takes a user id from the request | Sound. Tested by the existing cross-account tests. |
| Account deletion | One transaction deletes the user (cascading to identities, sessions, document, backup, commands) and pending codes for the address; requires a typed confirmation | Sound. Provider-side email logs are outside this database (see retention). |
| Data export | `GET /v1/learner/export` returns the learner's own simulated data, labelled as simulated | Sound. |
| Guest-to-account import | Allowed only onto an untouched account or as a deliberate replacement of a known version; the document is validated before it is stored | Sound. |
| Sync | Commands are idempotent by id; a reused id with different arguments is refused; money commands also use the id as the ledger's idempotency key | Sound. |
| Error logging | Request log: method, path, status, duration. Errors: class, message and stack, no request data | Sound. |
| Secrets | Read from the environment only; none in the repository (`git grep` for keys found none); `.env` is ignored | Sound. |
| App shell | The window may call only the shell's own store, session and platform commands; no file-system, shell or network plugins; strict CSP; prototype frozen | Sound. |
| Dependencies | `npm audit`: 0 vulnerabilities (production and development), 2026-12-16. Rust: `cargo audit` not installed here; CI does not run it yet | Add `cargo audit` (or `cargo deny`) to CI when convenient. |

## Shared rate limiting (before running more than one process)

The per-address limits that matter most (codes per hour, wrong guesses per day) are already in Postgres and hold across processes. Only the per-network-address counters are in memory. When a second server process is planned, move them to Postgres rather than adding a new service:

```sql
create table rate_limits (
  key          text not null,          -- e.g. 'start:203.0.113.7'
  window_start timestamptz not null,
  count        integer not null,
  primary key (key, window_start)
);
-- one statement per request:
insert into rate_limits (key, window_start, count) values ($1, date_bin('10 minutes', now(), timestamptz 'epoch'), 1)
on conflict (key, window_start) do update set count = rate_limits.count + 1
returning count;
```

Prune old windows in the existing hourly job. At beta traffic this costs one small write per sign-in request. Alternatively, use the host's proxy-level rate limiting if the chosen host offers it.

## Data growth and retention (recommendation, needs approval)

| Data | Growth | Recommended rule |
|---|---|---|
| `commands` (synced command log) | A few hundred bytes per command, forever | Keep 90 days, then delete. Safe for money commands (the ledger keeps their ids, so a replay is still refused). A non-money command replayed after 90 days would run again; devices send their outbox within days, so this is acceptable. |
| `learner_documents` | One per learner, capped at 4 million characters | Keep while the account exists. |
| `document_backups` | One per learner | Keep while the account exists (the learner can delete it). |
| `sessions` | One per device sign-in | Already pruned after expiry (default 90 days idle). |
| `sign_in_codes` | One per request | Already pruned a day after expiry. |
| Inactive accounts | — | Decide: for example, email a warning after 18 months idle and delete at 24 months. Needs a privacy-policy commitment. |
| Email provider logs | Held by the provider | Set the provider's retention to its minimum, and list the provider as a processor in the privacy policy. |
| Server logs | Held by the host | No personal data by design; keep 30 days. |

Nothing has been deleted or changed. Implementing the 90-day `commands` rule is a one-line addition to `pruneExpired` once approved.

## Must be addressed before a public beta

1. A real email provider configured (code is ready; decision and account pending).
2. A privacy policy and data-retention commitments (above), and the App Store privacy labels.
3. The audience and age decision (docs/product/audience-and-age-policy-decision.md).
4. One server process, or shared rate limiting first.
5. Backups with a tested restore.
