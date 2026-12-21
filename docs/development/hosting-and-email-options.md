# Hosting and email options for the beta

Status: **options for a decision. Nothing has been bought, created or deployed.** Prices are estimates from public pricing pages and dated third-party summaries (sources at the end), for a small beta. Confirm each price on the provider's own page before committing; they change.

## What the server needs

From `server/` as it is today:

- One Node 22 process (`dist-server/main.js`), no framework, about 100 MB of memory at rest. It listens on `PORT`, behind the host's TLS-terminating proxy.
- PostgreSQL 16 with `gen_random_uuid()` (built in since PostgreSQL 13). Migrations run at start-up under an advisory lock, or separately with `npm run server:migrate`.
- Health checks: `GET /v1/health/live` (process) and `GET /v1/health` (ready: database answers, not shutting down).
- Secrets: `DATABASE_URL`, `AUTH_CODE_SECRET`, and one email provider key. All read from the environment (docs/release/production-configuration.md).
- Outbound HTTPS to the email provider.
- **One process only for now.** The per-network-address sign-in limits are in memory (KNOWN-ISSUES #24). A second process would double them. See docs/development/security-review-phase-2-5.md before scaling out.

Beta-scale assumptions used for the estimates: up to 500 learners, a few thousand sign-in emails a month, a database under 1 GB (each learner's document is up to 4 million characters but typically tens of kilobytes), and traffic that one small instance handles.

## Recommended architecture

```
Installed app (Tauri)  ──HTTPS──▶  Managed app host (1 small instance, TLS, health checks)
                                         │                     │
                                         ▼                     ▼
                              Managed PostgreSQL 16     Email API (sign-in codes)
                              (daily backups + PITR)
```

- One region close to the first learners (the US, if the beta is US-based).
- A **staging** copy (smallest instance and database) for release candidates, with its own secrets and email sandbox or test domain.
- `TRUST_PROXY=true` only when the host's proxy sets `X-Forwarded-For` and nothing else can reach the instance.
- `DATABASE_URL` with `sslmode=require` unless the database is on the host's private network.

## Hosting options

| | A. Render (web service + Render Postgres) | B. Fly.io (Machine + Managed Postgres) | C. DigitalOcean (App Platform + Managed PostgreSQL) |
|---|---|---|---|
| App instance | From about $7/month (512 MB) | From about $2–5/month (shared CPU, 256–512 MB) | From about $5/month |
| PostgreSQL | From about $6/month (256 MB); larger plans for more memory and storage | Managed Postgres from about $38/month plus storage | From about $15/month (the $7 development database is not backed up by default) |
| Estimated monthly total, production | **About $15–30** | **About $45–60** | **About $20–35** |
| Staging copy | About the same again, or less on the smallest plans | About the same again | About the same again |
| Backups and restore | Point-in-time recovery on paid databases (3 days on Hobby, 7 on Pro, per the dated summary) | Automated backups and point-in-time restore | Daily backups, restore to any point in the previous 7 days |
| TLS | Automatic | Automatic | Automatic |
| Environment and secrets | Dashboard and API; secret files | `fly secrets` | Dashboard; encrypted variables |
| Logs and monitoring | Built-in logs and metrics; log streams | Built-in logs and metrics; log shipping | Built-in logs and insights |
| Migrations | Pre-deploy command (`npm run server:migrate`) or at start-up | Release command or at start-up | Pre-deploy job or at start-up |
| Regions | Several US and EU regions | Many regions; the database is in one region | Several US and EU regions |
| Operational simplicity | Highest: Git-based deploys, few moving parts | Medium: more control, more CLI | High |

**Recommendation: A (Render)**, for the lowest operating effort and cost at beta scale, with point-in-time recovery on the paid database plan. C is a close second. B suits a later stage where latency across regions matters. All three can run the server unchanged: it reads the standard `PORT` and `DATABASE_URL`.

Not recommended for this server: serverless function platforms (the server is a long-running process with a connection pool), and databases that scale to zero without care (a cold database delays sign-in).

## Email options

The server now has adapters for Resend and Postmark (`server/src/mail.ts`). Neither is turned on. Choosing one is a configuration change: `MAILER`, `MAIL_FROM` and the provider key. Amazon SES would need a third adapter (it signs requests with AWS Signature V4, which is more code than the other two).

| | Resend | Postmark | Amazon SES |
|---|---|---|---|
| Adapter in the server | Yes (`MAILER=resend`) | Yes (`MAILER=postmark`) | No |
| Free tier | About 3,000 emails/month (100/day) | About 100 emails/month | About 3,000/month for the first 12 months |
| Entry paid tier | About $20/month for 50,000 | About $15/month for 10,000 | About $0.10 per 1,000 |
| Estimated cost at beta scale | **$0** on the free tier; $20 if over 100/day | **$15/month** | **Under $1/month**, plus AWS account set-up |
| Transactional focus and deliverability | Good; newer company | Strong reputation for transactional mail; separates transactional and bulk streams | Good once out of the sandbox; more set-up (sandbox exit request, SPF/DKIM/DMARC) |
| Idempotency | `Idempotency-Key` header (the adapter sends one, so a retry cannot send twice) | No header; a retry after a timeout can send a second email | Not used |
| Effort to go live | Lowest | Low | Medium |

Every option needs a sending domain the product owner controls, with SPF, DKIM and DMARC records. The free Resend tier's 100-per-day cap could block sign-ins on a busy beta day; the server answers `503 EMAIL_UNAVAILABLE` with a retry hint when a provider refuses.

**Recommendation: Postmark** for the beta, for its transactional-only reputation, at about $15/month. Resend is the cheaper choice if the beta stays under 100 sign-ins a day.

## Security considerations

- Keep every secret in the host's secret store; never in the repository or in the app build. `VITE_API_URL` is not a secret.
- Give the database role only what the server needs (it owns its tables; no superuser).
- Restrict the database to the app host (private network or IP allow-list).
- Rotate `AUTH_CODE_SECRET` by deploying a new value: pending sign-in codes become invalid (they last 10 minutes), sessions are unaffected.
- The email provider key can only send mail; scope it to sending where the provider allows.
- Turn on the provider's suppression handling (bounces, complaints).

## Migration and backup considerations

- Migrations are forward-only and checksummed; an edited applied migration stops start-up. Run `npm run server:migrate` as a pre-deploy step so a failed migration stops the deploy, not the running server.
- Before each release that adds a migration: take an on-demand backup, apply on staging first.
- Test a restore once before the beta opens (restore to a new database, point staging at it, sign in).
- The `commands` table grows with every synced command; a retention rule is a privacy decision (docs/development/security-review-phase-2-5.md).

## Decisions requiring approval

1. **Hosting provider and plan** (recommended: Render, paid Postgres plan with point-in-time recovery), and whether to run a staging copy (recommended: yes).
2. **Email provider** (recommended: Postmark) and the **sending domain** (for example a subdomain of a domain the product owner controls).
3. **Region** (recommended: one region near the first learners).
4. The monthly budget: roughly **$35–60/month** for production plus staging on the recommended choices.

## Sources

- [App hosting platforms with managed Postgres compared (2026), Prisma](https://www.prisma.io/blog/app-hosting-platforms-with-managed-postgres-2026) (published 2026-09-30, updated 2026-12-16; written by a vendor of one compared product)
- [Email API cost comparison, apicostcalc.com](https://apicostcalc.com/blog/email-api-cost-sendgrid-mailgun-resend-postmark-ses.html) (2026-08-14)
- [Resend: Send Email API](https://resend.com/docs/api-reference/emails/send-email)
- [Postmark: Email API](https://postmarkapp.com/developer/api/email-api)
