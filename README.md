# Finance Sandbox

Finance Sandbox is a personal finance and investing simulator for iPhone and iPad. Learners take short lessons, then practice with a fictional financial life: a paycheck, checking and savings accounts, a budget, savings goals, a credit card, a student loan and a workplace retirement plan with simulated investments. Everything sits on one double-entry ledger.

**Everything is simulated.** There's no real money, no connection to any bank or brokerage, and no live market data. The investments are fictional, and their prices come from a deterministic simulation built into the app. Nothing in the app is financial advice.

## The app

- **Native Swift 6 and SwiftUI**, iOS and iPadOS 18 or later. The code is in [`apple/`](apple/README.md).
- **Local-only.** No account, no sign-in, no server, no analytics, no advertising, no network access. It works completely offline.
- **Saves.** Each profile is its own SQLite database in the app's private storage, saved after every change, with iOS Data Protection. The app also keeps named checkpoints and a recovery copy of each profile. The files are part of the user's own device backups (iCloud or a computer), which iOS manages. The app doesn't sync.
- **Backup files.** Optional `.fsbackup` exports go wherever the user puts them, encrypted with AES-256-GCM when protected with a password.
- **What's in 1.0:** banking (purchases, deposits, transfers, bills, card and loan payments, scheduled payments, reversals), a credit card with statements, interest, minimums and late fees, payroll and an editable job, budgeting, savings goals, savings interest, a simulation calendar, investing (seven fictional instruments, market and limit orders, fractional shares, cost basis and gains, dividends), 15 lessons, 3 scored challenges, light, dark and Market Adaptive appearances with seven accents, VoiceOver, Dynamic Type and Reduce Motion support.
- **Limitations in 1.0:** taxes are simplified (paychecks are take-home pay; gains aren't taxed); the iPhone is portrait only; there's no sync between devices; the Trading, Real Estate, Corporate Finance, and Credit & Retirement learning areas aren't built; English only.

## Repository layout

| Path | What it is |
|---|---|
| `apple/` | **The shipping app.** Swift package (`FinanceDomain`, `FinancePersistence`, `FinanceStore`, `FinancePresentation`), the SwiftUI app (`App/`), UI tests (`UITests/`), and the XcodeGen project (`project.yml`) |
| `scripts/apple/` | Release scripts: `verify-release.sh` (release gate), `build-release.sh`, `archive-release.sh`, `export-ipa.sh` |
| `docs/release/` | Release records. Start with [v1-release-tracker.md](docs/release/v1-release-tracker.md) and [v1-release-runbook.md](docs/release/v1-release-runbook.md) |
| `docs/site/` | Public privacy policy and support pages (static HTML) |
| `docs/finance-sandbox/`, `docs/product/` | Product documents and curriculum |
| `src/`, `src-tauri/`, `server/`, `render.yaml`, `e2e/` | **Legacy:** the earlier React web app, its Tauri desktop shell and its Node/Postgres server. They're kept because the TypeScript engine generates the conformance vectors the Swift engine is tested against. They aren't part of the iOS app. See [docs/legacy/](docs/legacy/README-web-tauri-server.md). |

## Develop

Requirements: macOS with **Xcode 26** (App Store builds need the iOS 26 SDK) and [XcodeGen](https://github.com/yonaskolb/XcodeGen) (`brew install xcodegen`). You only need Swift 6.2 for the package tests, which also run on Linux (install `libsqlite3-dev` there).

```sh
cd apple
xcodegen generate              # creates FinanceSandbox.xcodeproj (not committed)
open FinanceSandbox.xcodeproj  # run the FinanceSandbox scheme on a simulator or device
```

To run on your own device, put your team ID in `apple/App/Config/Local.xcconfig` (`FS_DEVELOPMENT_TEAM = XXXXXXXXXX`). Git ignores that file.

## Test

```sh
cd apple && swift test                     # engine, saves, backups, conformance: Linux or Mac
scripts/apple/verify-release.sh            # every release check this machine can run
```

UI tests (`apple/UITests`) run from Xcode or with `xcodebuild test -scheme FinanceSandbox -destination 'platform=iOS Simulator,name=iPhone 16'`. CI runs them on every pull request that touches `apple/`: iOS 18 on an iPhone 16 Plus, a compact iPhone and an iPad, and iOS 26 on a 6.9-inch iPhone and a 13-inch iPad. CI also runs an accessibility audit, a Release build with the App Store SDK and the static analyzer, and it takes the App Store screenshots.

Financial rules change only with tests. After changing a rule in the TypeScript engine, regenerate the vectors (see `apple/README.md`).

## Release

Follow [docs/release/v1-release-runbook.md](docs/release/v1-release-runbook.md): owner setup, archive, TestFlight, App Store submission. CI never signs or uploads. Signing happens on the owner's Mac with the account signed in to Xcode. Never commit certificates, keys, provisioning profiles or team-specific configuration.

## Contributing

Work on a branch and open a pull request. CI must be green. Keep the app local-only: no accounts, servers, analytics or network dependencies. Money is always integer cents, and every financial change needs regression tests. Follow `apple/CLAUDE.md` for motion and haptics.

## Disclaimer

Finance Sandbox is for education. It doesn't provide financial, investment or tax advice, and it doesn't offer banking, brokerage or money management services.
