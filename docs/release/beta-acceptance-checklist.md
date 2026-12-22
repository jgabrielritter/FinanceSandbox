# Beta acceptance checklist

Last assessed: 2026-12-21, after Phase 3 (PR #6), for the production launch. Earlier assessment: 2026-12-16, end of Phase 2.5 (PR #2). **Passed** means there is automated or recorded evidence, named in the last column. **Blocked** means it waits on a decision, an account, a Mac or a device. **Not Tested** means nothing has checked it yet. Nothing is marked Passed on the strength of code review alone.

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
| iOS/iPadOS build validated | Passed (Simulator build, runs on the product owner's Mac) / **Blocked** (device and TestFlight) | The Xcode project is in `src-tauri/gen/apple` (PR #3); CI builds it for the iOS Simulator (App shell workflow). On 2026-12-21 the product owner confirmed the app builds and runs as expected from Xcode on their Mac. A signed device build and TestFlight need the final identifier and an Apple Developer team. Since 2026-12-22 CI builds it with Xcode 26 (`macos-26`), the SDK App Store Connect requires; device checks are in docs/testing/ios-device-testing-plan.md |

## Security and privacy

| Item | Status | Evidence / what is missing |
|---|---|---|
| Production email delivery | **Blocked** | Code ready, and the deploy Blueprint has the provider settings (`render.yaml`, deploy-render.md). Waiting on the provider and sending domain |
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
| Installation and update instructions prepared | Passed (written) / **Not Tested** (with testers) | tester-install-guide.md covers Mac, Windows, iPhone and iPad, updates, sign-in and removal. Nobody outside the team has followed it yet |
| Beta distribution process documented | Passed (documented, not exercised) | application-identity-and-signing.md, "Build and release process" |
| Server hosting ready to deploy | Passed (locally) / **Blocked** (hosting account) | `render.yaml` defines production and staging (server plus PostgreSQL 16). Its build, migrate and start commands were run with production settings against PostgreSQL 16 on 2026-12-21: migrations applied, `/v1/health` answered, CORS allowed `tauri://localhost`. Steps in deploy-render.md. Waiting on hosting approval |

## Readiness

Updated 2026-12-21. The app is functionally complete through Phase 3 (investing, dividends, lessons and the portfolio challenge), CI passes, and the iPhone and iPad app now builds and runs from Xcode. The server is ready to deploy from `render.yaml`. What stands between this and a beta, all product-owner decisions or accounts:

1. Hosting and email provider approval, and a sending domain (then follow deploy-render.md).
2. The final application identifier.
3. Apple Developer Program enrollment (signed Mac build, TestFlight) and a Windows signing route.
4. The audience and age policy, and the privacy and retention decisions that follow from it.

Still to test once those are in place: the Mac and Windows apps on real machines (including sign-in from `http://tauri.localhost` on Windows), and installing a newer build over an older one.
