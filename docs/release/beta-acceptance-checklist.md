# Beta acceptance checklist

Last assessed: 2026-12-16, at the end of Phase 2.5 (PR #2). **Passed** means there is automated or recorded evidence, named in the last column. **Blocked** means it waits on a decision, an account, a Mac or a device. **Not Tested** means nothing has checked it yet. Nothing is marked Passed on the strength of code review alone.

Evidence keys: *unit* = `npm test`; *server* = `npm run test:server` (PostgreSQL 16); *e2e* = `npm run test:e2e` (Chromium desktop and Pixel 7); *webkit* = `npm run test:e2e:webkit`; *account* = `npm run test:e2e:account`; *app* = `npm run test:e2e:app` (installed app on Linux, WebKitGTK); *CI* = the CI workflow on PR #2.

## Functional

| Item | Status | Evidence / what is missing |
|---|---|---|
| Guest onboarding | Passed | unit (`onboarding.test.tsx`), e2e; in Chromium and the Linux app |
| Account registration | Passed | server (`auth.test.ts`), account, app |
| Email-code authentication | Passed (development mailer) / **Blocked** (real email) | server, account, app. Real delivery needs a provider and domain (hosting-and-email-options.md). Provider adapters tested only against a stand-in |
| Guest-to-account migration | Passed | server (`account.test.ts`), account, app |
| Banking transactions | Passed | unit (ledger, processor, banking UI), e2e |
| Transfers | Passed | unit, e2e (keyboard transfer dialog in Chromium) |
| Budgeting | Passed | unit, e2e |
| Financial dashboard | Passed | unit, e2e |
| Lessons | Passed | unit, e2e (including a failed lesson download) |
| Exercises | Passed | unit (`firstPaycheck`, card paydown), e2e |
| Progress tracking | Passed | unit, e2e |
| Data export and restore | Passed on desktop browsers / **Blocked** on iPhone and iPad | e2e (backup download). Restore = upgrade backups and guest import (unit, server). iPhone/iPad share sheet unverified (no device build) |
| Account deletion | Passed | server, account |
| Offline behavior and synchronization | Passed | unit (`syncedSimulation.test.ts`, `transport.test.ts`), server (`sync.test.ts`), account (second device) |

## Financial integrity

| Item | Status | Evidence |
|---|---|---|
| Double-entry balancing | Passed | unit: `ledger.test.ts`, `ledger.property.test.ts` |
| Integer currency handling | Passed | unit: `money.test.ts`, `money.property.test.ts` |
| Atomic postings | Passed | unit: `ledger.test.ts`, `processor.test.ts` |
| Duplicate transaction protection | Passed | unit (idempotency keys); server (command ids) |
| Reversals | Passed | unit |
| Reconciliation | Passed | unit |
| Interest calculations | Passed | unit (savings, card statements, property tests) |
| Simulation clock | Passed | unit, e2e |
| Persistence and migration integrity | Passed | unit (`migrations.test.ts` against real earlier data), e2e (upgrade on load), server (`migrate.test.ts`, migrations in CI) |

## Technical

| Item | Status | Evidence / what is missing |
|---|---|---|
| CI passing | Passed | All six CI jobs passed on PR #2 (implementation log §4) |
| Production build passing | Passed | `npm run build`, CI; 161.5 kB gzip up front (budget 170 kB) |
| Server tests passing | Passed | 69 server tests, CI |
| Browser tests passing | Passed | 54 e2e + 4 account, CI |
| WebKit tests passing where supported | Passed | CI `webkit` job (Mac, iPad, iPhone viewports). It found a chart overflow on iPhone, fixed in this phase (implementation log §4). 3 tests skipped by design (Chromium-only keyboard test). Playwright WebKit is not Safari or WKWebView |
| PostgreSQL migrations validated | Passed | server (`migrate.test.ts`); CI applies them twice to a fresh database with the release build |
| macOS build validated | Passed (build) / **Not Tested** (use) | App shell [run 49879145551](https://github.com/jgabrielritter/FinanceSandbox/actions/runs/49879145551), 2026-12-16, macOS 15 runner: 11 shell tests passed; unsigned `Finance Sandbox_0.1.0_aarch64.dmg` (2.2 MB) built. Apple Silicon only (no universal build yet). Nobody has opened it on a Mac and tested it |
| Windows build validated | Passed (build) / **Not Tested** (use) | Same run, Windows Server 2025 runner: 11 shell tests passed; unsigned `Finance Sandbox_0.1.0_x64-setup.exe` (1.9 MB) built. Not yet installed and tested on a Windows PC; the `http://tauri.localhost` origin for sign-in is unconfirmed |
| iOS/iPadOS build validated | **Blocked** | The shell's Rust library compiles for iOS device and simulator (same run). No Xcode project or app build yet; needs a Mac, the final identifier and an Apple team. Not supported until a device build runs |

## Security and privacy

| Item | Status | Evidence / what is missing |
|---|---|---|
| Production email delivery | **Blocked** | Code ready; provider, account and domain not chosen |
| Authentication rate limiting | Passed (one process) | server (`auth.test.ts`). Multi-process needs shared limits (security review) |
| Secure session handling | Passed | server (hashed tokens, expiry, revocation); app (Keychain-equivalent on Linux; OS keychain on Apple/Windows unverified) |
| No secrets in logs | Passed | server (`mail.test.ts`, `config.test.ts`); code review of all log calls |
| Account deletion verified | Passed | server, account |
| Privacy and retention decisions approved | **Blocked** | Proposal in security-review-phase-2-5.md; audience decision pending |

## Distribution

| Item | Status | Evidence / what is missing |
|---|---|---|
| Application identifier approved | **Blocked** | Placeholder `com.financesandbox.FinanceSandbox` |
| Signing configured | **Blocked** | Workflow with placeholders; needs Apple Developer Program and a Windows route |
| Versioning and upgrade behavior tested | Passed for saved data / **Not Tested** for app upgrades | Data upgrades: unit, e2e. Installing a newer app over an older one: not done |
| Installation and update instructions prepared | **Not Tested** | Draft steps in application-identity-and-signing.md; no tester-facing guide yet |
| Beta distribution process documented | Passed (documented, not exercised) | application-identity-and-signing.md, "Build and release process" |

## Readiness

The Personal Finance MVP is functionally complete and well tested in Chromium and on Linux, and now runs its checks automatically. It is **not yet ready for a beta on the intended platforms**: unsigned macOS and Windows builds now succeed, but nobody has tested them on a Mac or PC, there is no iPhone or iPad build, there is no email provider or hosting, the identifier and signing are open, and the audience and privacy decisions are pending.
