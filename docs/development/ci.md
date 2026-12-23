# Continuous integration

Three workflows live in `.github/workflows/`.

| Workflow | Runs on | What it does |
|---|---|---|
| `ci.yml` (CI) | Pull requests into `main`, pushes to `main`, by hand | Typecheck, lint, unit tests, production build with the bundle budget, server build; server tests against a PostgreSQL 16 service container, plus applying all migrations to a fresh database with the release build; guest browser tests in Chromium and in WebKit (Mac, iPad and iPhone viewports); account browser tests (built app, API, Postgres); the Rust shell tests and the installed app on Linux (WebKitGTK, tauri-driver); the native Swift package tests (`apple/`, engine conformance, SQLite saves, backups) in the official Swift container |
| `app-shell.yml` (App shell) | By hand; pushes to `main` that change `src-tauri/`, `tooling/tauri.mjs` or the workflow | Shell tests and unsigned installers on macOS (`.dmg`) and Windows (NSIS `.exe`), uploaded for 7 days; compiles the shell's Rust library for iOS device and simulator (not an app build) |
| `release-desktop.yml` (Release desktop, inactive) | By hand, with a typed confirmation | Signed and notarized macOS build once the secrets exist; stops with a clear message until then. Windows is a placeholder until a signing route is chosen |

Rules the workflows follow:

- **No secrets in CI.** The database password in `ci.yml` is a throwaway value for the service container. Sign-in emails go to the development mailer.
- **Actions are pinned** to full commit SHAs, with the tag in a comment. Update them deliberately, all at once (Dependabot can do this if enabled).
- **Nothing is skipped to make a run pass.** One retry is allowed for browser tests on CI (`playwright.config.ts`), as before.
- **Failures leave evidence**: Playwright's `test-results/` (screenshots, traces of retried tests) is uploaded when a browser job fails.
- A new pull request run cancels the previous run of the same pull request.

## Running the same checks locally

```bash
npm ci
npm run typecheck && npm run lint && npm test && npm run build
TEST_DATABASE_URL=postgres://user:pw@localhost:5432/db npm run test:server
npm run test:e2e                 # Chromium
npx playwright install --with-deps webkit && npm run test:e2e:webkit   # WebKit (macOS or Linux shell)
TEST_DATABASE_URL=... npm run test:e2e:account
npm run test:app                 # Rust shell; Linux needs the GTK/WebKitGTK development packages
TEST_DATABASE_URL=... npm run test:e2e:app   # Linux: also webkit2gtk-driver, xvfb, cargo install tauri-driver
```

`test:e2e:webkit` sets `E2E_WEBKIT=1` with POSIX shell syntax; on Windows use Git Bash or WSL.

## Branch protection (needs the repository owner)

After the default branch is `main`, require these checks before merging into `main` (Settings → Branches → Add rule for `main` → Require status checks): "Typecheck, lint, unit tests, build", "Server tests (PostgreSQL 16)", "Browser tests (chromium)", "Browser tests (webkit)", "Account browser tests (app + API + PostgreSQL)", "App shell (Rust tests + installed app on Linux)".
