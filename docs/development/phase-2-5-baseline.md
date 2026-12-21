# Phase 2.5 baseline

Measured 2026-12-16, before any Phase 2.5 change, on `main` at `e190f16` (the merge of PR #1). Every number below was produced by the command next to it on that day. Nothing is carried over from the earlier audit.

## Repository state

| Item | Finding |
|---|---|
| Integration branch | `main` (`e190f16`). PR #1 merged into it. |
| GitHub default branch | `claude/bold-wright-3amvmh`, **not** `main`. Its tree is identical to `main` (`git diff` is empty). Changing it is a repository setting for the owner: Settings → General → Default branch, or `gh api -X PATCH repos/jgabrielritter/FinanceSandbox -f default_branch=main`. |
| Working tree | Clean. No uncommitted or unrelated work. |
| Branches on GitHub | `main`, `claude/bold-wright-3amvmh`. |
| Workflows | One: `.github/workflows/app-shell.yml`, run by hand only. **No workflow had ever run** (`actions/runs` total 0). No CI on pushes or pull requests. |
| Visibility | Private repository (GitHub Actions minutes are metered; macOS minutes cost more). |

## Environment

Linux x86_64 container. Node 22.23.5 (`.nvmrc` says 22), npm 10.9.9, Rust/cargo 1.97.0, PostgreSQL 16.15 (local cluster), Playwright 1.63.0 with Chromium. WebKit for Playwright could not be downloaded (the network blocks Playwright's download hosts), so WebKit browser tests were not run here; they run in CI.

## Results

| # | Check | Command | Result | Time |
|---|---|---|---|---|
| 1 | Dependencies | `npm ci` | Installed from the lockfile, exit 0 | |
| 2 | Typecheck | `npm run typecheck` | Pass | |
| 3 | Lint | `npm run lint` | Pass, zero warnings | 7.5 s |
| 4 | Unit, integration, UI tests | `npm test` | **323 passed** in 32 files | 21 s |
| 5 | Server tests against PostgreSQL 16 | `TEST_DATABASE_URL=postgres://… npm run test:server` | **48 passed** in 6 files | |
| 6 | Guest browser tests (Chromium desktop 1440×900 and Pixel 7, with axe scans) | `npm run test:e2e` | **54 passed** | 1.2 min |
| 7 | Account browser tests (built app + API + Postgres) | `npm run test:e2e:account` | **4 passed** | 20 s |
| 8 | Accessibility | Part of 4 (axe on every route in jsdom, light and dark) and 6 (axe in a real browser) | Pass | |
| 9 | Production build and bundle budget | `npm run build` | Pass. Up-front JavaScript: `index` 63.2 kB + `react` 98.3 kB gzip = **161.5 kB** (budget 170 kB) | 7 s |
| 10 | Rust shell tests | `npm run test:app` | First run **failed to compile: `gdk-3.0` not found** (environment: GTK development libraries missing). After `apt-get install libwebkit2gtk-4.1-dev libgtk-3-dev libayatana-appindicator3-dev librsvg2-dev libxdo-dev libssl-dev`: **11 passed** | 63 s |
| 11 | Installed app on Linux (Tauri shell in WebKitGTK, driven by tauri-driver, against the API and Postgres) | `npm run test:e2e:app` (after installing `webkit2gtk-driver`, `xvfb` and `cargo install tauri-driver`) | **1 passed** (one end-to-end test covering CSP, CORS, file store, session survival, deep links) | 37 s |
| 12 | macOS and Windows builds | `app-shell.yml` (manual) | **Not run**: the workflow had never been started | |
| 13 | iPhone and iPad | — | **Not implemented**: no Xcode project (`src-tauri/gen/apple` does not exist); no build has ever succeeded | |
| 14 | WebKit browser tests | — | **Not available**: no WebKit Playwright project existed | |

## Environmental limitations versus defects

- The Rust failure was environmental (missing system libraries), not a code defect: the same tests pass once the libraries are installed.
- WebKit (Playwright) cannot be downloaded in this environment. This is a network restriction; CI installs it.
- Nothing here can build for macOS, Windows, iOS or iPadOS. Those need the GitHub-hosted runners (macOS, Windows) or a Mac with Xcode (iOS, iPadOS).

## Verification of the earlier audit's findings

| # | Finding | Verified? | Evidence |
|---|---|---|---|
| 1 | No CI on pushes or PRs | Yes | Only `app-shell.yml` (manual); zero workflow runs |
| 2 | No production email provider | Yes | `server/src/mail.ts` had only `LogMailer`; `config.ts` refused `NODE_ENV=production` |
| 3 | No hosting or staging | Yes | No deployment config in the repository |
| 4 | Placeholder bundle identifier | Yes | `com.financesandbox.FinanceSandbox` (KNOWN-ISSUES #31) |
| 5 | No signing configuration | Yes | No certificates, entitlements or signing settings in `tauri.conf.json` |
| 6 | No verified iPhone, iPad or Mac release | Yes | See rows 12 and 13 |
| 7 | No WebKit browser testing | Yes, for Playwright. The installed-app test does run in WebKitGTK on Linux | `playwright.config.ts` had Chromium projects only |
| 8 | Mobile download and file-access problems | Plausible, unverified on device. The code used a web-view download everywhere and revoked the object URL immediately after `click()`, which WebKit can cancel | `src/features/shared/download.ts`; KNOWN-ISSUES #32 |
| 9 | Unresolved minimum-age decision | Yes | Sign-in page states 13+; BACKEND-DECISION §9 lists it as open; KNOWN-ISSUES #30 |
| 10 | Outdated documentation | Partly. README and TECHNICAL-ARCHITECTURE were already current. Outdated: MVP-ACCEPTANCE-CRITERIA ("No network calls in the app") and the product decision table in 06-Roadmap ("Initial platform: Responsive web application") | `grep` of `docs/` |
| 11 | Default branch differs from `main` | Yes | See above |

## Outstanding at baseline

All automated checks that this environment can run passed. What could not be checked: macOS and Windows builds, any Apple mobile build, WebKit browser tests, and anything needing an email provider, hosting, signing certificates or real devices.
