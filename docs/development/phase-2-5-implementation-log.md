# Phase 2.5 implementation log

Branch `claude/project-thread-8ehy4u`, pull request #2 into `main`. Each entry lists what changed, the files, and the checks run. The starting point is recorded in [phase-2-5-baseline.md](phase-2-5-baseline.md).

## 1. Baseline (Workstream A)

Re-ran every check this environment supports on `main` at `e190f16`: typecheck, lint, 323 unit, 48 server, 54 guest browser, 4 account browser, build (161.5 kB gzip up front), 11 Rust shell tests (after installing GTK libraries), 1 installed-app test on Linux. All passed. Verified each finding of the earlier audit. Files: `docs/development/phase-2-5-baseline.md`.

## 2. Production email layer and server readiness (Workstream D)

- `server/src/mail.ts`: `Mailer` now sits on an `EmailTransport` interface. `TransportMailer` builds the sign-in email (text and HTML, with the simulated-money notice), sends with an idempotency key, retries once on a temporary failure (network, 408, 429, 5xx), and logs a `mail.delivery` event with provider, outcome, attempts, duration, provider message id and a 12-character hash of the address; never the code or the address. Adapters for **Resend** and **Postmark** (not switched on; tested only against a stand-in `fetch`). `createMailer` refuses the development mailer in production.
- `server/src/config.ts`: `MAILER` accepts `log`, `resend`, `postmark`; production requires a real mailer, `MAIL_FROM` and the provider key, and `ALLOWED_ORIGINS`; `TRUST_PROXY` must be `true` or `false`.
- `server/src/auth.ts`, `server/src/http.ts`: a failed sign-in email deletes the just-created code and answers `503 EMAIL_UNAVAILABLE` with `Retry-After: 60` (before: a 500, with a valid code left behind and counted against the hourly limit). New `UNAVAILABLE` code for readiness.
- `server/src/app.ts`: readiness `GET /v1/health` answers 503 while stopping or when the database does not answer; new liveness `GET /v1/health/live`; request and error logs are JSON lines with time and level.
- `server/src/main.ts`, new `server/src/log.ts`: start-up checks the database before migrating (reports host only, never the password); structured logs; graceful shutdown closes idle connections, drains, and force-exits after 10 s; unhandled rejections are logged.
- Tests: new `server/test/mail.test.ts` (12), `config.test.ts` (6), `health.test.ts` (2); `auth.test.ts` +1 (email failure). `harness.ts`: the in-memory mailer can simulate failures; `startServer` accepts `isShuttingDown`.
- Checks: `npm run test:server` 69 passed; typecheck and lint pass; built server started with `NODE_ENV=production` refused without a mailer and origins, refused an unreachable database with a clear message, and with a complete configuration served both health checks and exited 0 on SIGTERM.

## 3. Cross-platform file saving (Workstream C)

- `src/features/shared/download.ts`: `downloadText` replaced by `saveTextFile`, returning `downloaded`, `shared` or `cancelled`. Desktop and browsers download as before, now attaching the link to the document and revoking the object URL after 30 s (WebKit can cancel a download whose URL is revoked at once). On iPhone and iPad (including iPadOS's desktop user agent) the share sheet opens when the web view can share files; otherwise the download runs as before. Closing the sheet is not an error.
- Callers: `SettingsPage.tsx`, `AccountSection.tsx`, `useBackupDownload.ts` (now resolves the outcome or `null`), `BackupRow.tsx`, `SavedDataNotices.tsx`; success toasts say "ready" after a share and nothing after a cancel.
- Tests: new `download.test.ts` (4). Checks: `npm test` 327 passed; `npm run test:e2e` 54 passed (including the backup download); `npm run test:e2e:account` 4 passed.
- Limitation: unverified on iPhone and iPad (no device build exists).

## 4. CI and platform workflows (Workstreams B and C)

- New `.github/workflows/ci.yml`: on pull requests into `main`, pushes to `main` and by hand. Jobs: checks (typecheck, lint, unit, build with bundle budget, server build); server tests against a PostgreSQL 16 service container and migrations applied twice to a fresh database with the release build; browser tests in Chromium and WebKit; account browser tests; app shell on Linux (Rust tests, installed-app test). Actions pinned to commit SHAs; no secrets; artifacts on failure; superseded PR runs cancelled.
- `playwright.config.ts`: WebKit projects (`webkit-mac` 1440×900, `webkit-ipad` iPad Pro 11, `webkit-iphone` iPhone 15) behind `E2E_WEBKIT=1`; `package.json`: `npm run test:e2e:webkit`.
- **Defect fixed**: the guest Playwright config also loaded `e2e/app/app.test.mjs` (a `node --test` file matching Playwright's default pattern). With `TEST_DATABASE_URL` set it started building the Tauri app inside each browser run (seen in CI, where it failed on missing GTK libraries and was ignored). `testIgnore` now excludes `app/**`.
- `e2e/app.spec.ts`: the horizontal-overflow test now names the elements that stick out when it fails. The assertion is unchanged.
- `.github/workflows/app-shell.yml`: pinned actions, Rust cache, named runner images, runs also on pushes to `main` that change the shell, and a new `ios-compile` job (Rust library for `aarch64-apple-ios` and `aarch64-apple-ios-sim`; not an app build).
- New `.github/workflows/release-desktop.yml`: signed and notarized macOS build with placeholder secrets; stops with a clear message until secrets and a final identifier exist; Windows is a placeholder pending a signing route. Never publishes.
- CI on PR #2 (first run, commit `cad96a2`): all six jobs passed. Checks 1 m 48 s; server 40 s; Chromium 2 m 57 s; WebKit 6 m 7 s (77 passed, 3 skipped by design (Chromium-only keyboard test), 1 flaky: `webkit-iphone` overflow on `/simulations/banking` by 204 px, passed on retry; not reproducible in Chromium at the same viewport); account browser 1 m 37 s; app shell on Linux 6 m 41 s.
- **Defect fixed (found by the new WebKit job)**: on the second CI run the `webkit-iphone` overflow test failed twice. The improved message named the cause: the banking page's balance chart (`svg.block.touch-none`, right edge 597 px on a 393 px screen). Charts drew at a 560 px fallback width until the first ResizeObserver report, which WebKit can deliver after the page is shown, and the wide SVG could also inflate the container it is measured from. `useMeasuredWidth` now reads the container width before the first paint, and chart containers use `contain: inline-size`. New `useMeasuredWidth.test.tsx` (2) fails on the old hook (draws at 560) and passes on the new one. Files: `src/ui/charts/useMeasuredWidth.ts`, `LineChart.tsx`, `BarChart.tsx`.
- First App shell run, 2026-12-16, after the owner made the repository public ([run 49879145551](https://github.com/jgabrielritter/FinanceSandbox/actions/runs/49879145551), on this branch, all jobs passed): macOS 15 — 11 shell tests, unsigned `Finance Sandbox_0.1.0_aarch64.dmg` (2.2 MB) in 6 m 28 s; Windows Server 2025 — 11 shell tests, unsigned `Finance Sandbox_0.1.0_x64-setup.exe` (1.9 MB) in 7 m 42 s; iOS — shell library compiled for `aarch64-apple-ios` and `aarch64-apple-ios-sim` in 5 m 26 s. Installers kept 7 days as workflow artifacts. Not yet opened and tested on a Mac or PC.

## 5. Documentation (Workstreams D–H)

New: `docs/development/hosting-and-email-options.md`, `docs/development/security-review-phase-2-5.md`, `docs/development/ci.md`, `docs/product/audience-and-age-policy-decision.md`, `docs/release/application-identity-and-signing.md`, `docs/release/production-configuration.md`, `docs/release/beta-acceptance-checklist.md`, this log.

Corrected: `MVP-ACCEPTANCE-CRITERIA.md` ("No network calls in the app" was no longer true with accounts); `06-Roadmap-and-Open-Decisions.md` (records that the platform decision was made: installed apps; the original recommendation is kept); `KNOWN-ISSUES.md` #15, #22, #23, #24, #32; `API-SPECIFICATION.md` (new error codes and health checks); `APP-SHELL.md` (workflows); `README.md` (WebKit tests, CI, mailer variables, new documents). The product vision documents were not rewritten.

## Remaining limitations

- macOS and Windows builds succeed but are untested in use, and the macOS build is Apple Silicon only; iOS has no Xcode project or app build.
- Email adapters are untested against the live providers.
- The share-sheet path is untested on devices.
- Decisions pending: default branch, hosting, email provider and domain, bundle identifier, signing, audience and age, retention.
