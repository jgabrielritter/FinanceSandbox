# Production configuration (API server)

The server reads its settings once from the environment at start-up (`server/src/config.ts`) and refuses to start, listing every problem at once, if anything is missing or invalid. It never prints secret values.

To deploy on Render with these settings filled in, use `render.yaml` and [deploy-render.md](deploy-render.md).

## Environment variables

| Variable | Required | Default | Meaning |
|---|---|---|---|
| `NODE_ENV` | Yes, in production | — | `production` turns on the production checks below. |
| `DATABASE_URL` | Always | — | `postgres://user:password@host:5432/database`. Add `?sslmode=require` unless the database is on a private network. |
| `AUTH_CODE_SECRET` | Always | — | At least 32 characters (`openssl rand -base64 48`). Keys the sign-in code hashes. Rotating it invalidates pending codes only. |
| `ALLOWED_ORIGINS` | Yes, in production | (none) | Comma-separated web-view origins of the installed apps, e.g. `tauri://localhost,http://tauri.localhost`. `*` is refused. |
| `MAILER` | Yes, in production | `log` outside production | `resend` or `postmark`. `log` prints codes and is refused in production. |
| `MAIL_FROM` | With a real mailer | — | Sender on a domain verified with the provider, e.g. `Finance Sandbox <sign-in@example.org>`. |
| `RESEND_API_KEY` | With `MAILER=resend` | — | Sending-only API key. |
| `POSTMARK_SERVER_TOKEN` | With `MAILER=postmark` | — | Server token of the Postmark server. |
| `POSTMARK_MESSAGE_STREAM` | No | `outbound` | Transactional stream id. |
| `PORT` | No | `8787` | Port to listen on (most hosts set it). |
| `HOST` | No | `127.0.0.1` | Set `0.0.0.0` on a host whose proxy connects over the network. |
| `TRUST_PROXY` | No | `false` | `true` only behind a proxy you control that sets `X-Forwarded-For`; used for the per-address rate limits. |
| `SESSION_TTL_DAYS` | No | `90` | Days a session lasts after its last use (1–365). |

The app build reads one variable, `VITE_API_URL` (the server's https address). It is not a secret.

## Start-up checks, in order

1. Configuration (above). Exit 1 with the list of problems.
2. The mailer: the development mailer is refused again in production.
3. The database answers `select 1`. Exit 1 with "Cannot reach the database at host:port/db" (the password is never printed).
4. Migrations are applied under an advisory lock (safe if two instances start together). An edited, already-applied migration stops start-up.
5. The server listens and logs `server.listening`.

## Health endpoints

| Path | Meaning | Use for |
|---|---|---|
| `GET /v1/health/live` | The process answers HTTP. Does not touch the database | Liveness / restart checks |
| `GET /v1/health` | Ready: not shutting down, and the database answers. Otherwise `503 UNAVAILABLE` | Readiness / load-balancer checks |

## Logs

One JSON object per line: `time`, `level`, `event`, and fields. Events include `server.listening`, `migrations.checked`, `request` (method, path, status, ms), `request.failed` (error class, message, stack), `mail.delivery` (provider, outcome, attempts, ms, provider message id, a 12-character hash of the recipient, error text with any code removed), `prune.failed`, `server.stopping`, `server.forced_exit`, `unhandled_rejection`. Request bodies, tokens, sign-in codes and email addresses are never logged.

## Shutdown

On `SIGTERM` or `SIGINT` the server marks itself as stopping (readiness turns 503), stops accepting connections, closes idle keep-alive connections, lets open requests finish, closes the database pool and exits 0. If that takes longer than 10 seconds it exits 1.

## Migrations

- Run `npm run server:build && npm run server:migrate` as a pre-deploy step with the production `DATABASE_URL`, so a failed migration stops the deploy rather than the running server. Start-up applies any that are still pending.
- Migrations are forward-only. Take an on-demand backup before deploying a release that adds one; apply it on staging first.
- CI applies all migrations to a fresh PostgreSQL 16 database with the release build on every pull request.

## Errors the app may see from the server

`EMAIL_UNAVAILABLE` (503, `Retry-After: 60`) when the sign-in email could not be sent; the code is discarded, so the learner simply asks again. `UNAVAILABLE` (503) from the readiness check. The full list is in docs/technical/API-SPECIFICATION.md.

## Example (placeholders only)

```bash
NODE_ENV=production
DATABASE_URL=postgres://financesandbox:REPLACE@db.internal:5432/financesandbox?sslmode=require
AUTH_CODE_SECRET=REPLACE_WITH_openssl_rand_base64_48
ALLOWED_ORIGINS=tauri://localhost,http://tauri.localhost
MAILER=postmark
MAIL_FROM="Finance Sandbox <sign-in@REPLACE.example>"
POSTMARK_SERVER_TOKEN=REPLACE
HOST=0.0.0.0
TRUST_PROXY=true
```
