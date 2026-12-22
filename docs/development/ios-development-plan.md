# iOS development plan

> **2026-12-22:** the long-term Apple client is native Swift ([architecture](../migration/swift-migration-architecture.md), [roadmap](swift-migration-roadmap.md)). This plan covers the React/Tauri app, which keeps shipping until the native app reaches parity.

Status: 2026-12-22. The phases are in [the iOS-first roadmap](../roadmap/ios-first-development-roadmap.md); this document is the engineering detail: dependencies, build requirements, testing and the decisions still open.

## 1. Build requirements

| For | Needs |
|---|---|
| Everyday development (all screens, all logic) | Node 22, `npm run dev`, any browser. Use the browser's device mode at 393 × 852 (iPhone) and 834 × 1194 / 1194 × 834 (iPad) to see the compact and regular layouts |
| iOS Simulator | A Mac with **Xcode 26** (required for App Store uploads since 2026-04-28; older Xcode still builds for the Simulator), Rust stable with `aarch64-apple-ios` and `aarch64-apple-ios-sim`, then `npm run ios:dev` ([APP-SHELL.md](../technical/APP-SHELL.md)) |
| A physical iPhone or iPad | The above plus an Apple ID added in Xcode as a development team (free provisioning works for your own devices; a paid membership is needed for TestFlight) |
| CI | The App shell workflow builds the Simulator app on `macos-26` |
| Native plugins (Phase 5) | Rust 1.94 or later (official Tauri plugins' minimum; the shell is on 1.92 today) |

## 2. Implementation sequence

### Done in this change (Phase 1 and the start of Phase 2)

| Change | Files |
|---|---|
| Platform adapter layer | `src/platform/device.ts`, `files.ts` (moved from `features/shared/download.ts`), `lifecycle.ts`, `haptics.ts`, tests |
| Lint boundary: domain and services cannot import platform or UI code | `eslint.config.js` |
| Sync when the app returns to the foreground or the network returns | `src/app/SimulationProvider.tsx` (`ResumeEffect`) |
| Compact navigation: bottom tab bar, top bar with the simulation date and Settings (with a sync-attention dot) | `src/app/AppShell.tsx`, `src/app/ClockControl.tsx` |
| Safe areas, tab-bar clearance, toast offset, scroll padding so elements scrolled into view stay above the tab bar, Dynamic Type, tap highlight | `index.html` (`viewport-fit=cover`), `src/index.css`, `src/ui/Toast.tsx`, `src/main.tsx` (`markPlatform`) |
| Haptic hook after a transaction posts and an order fills | `TransactionFormDialog.tsx`, `OrderTicketDialog.tsx` |
| iOS build on Xcode 26 in CI, with the Xcode and SDK versions printed | `.github/workflows/app-shell.yml` |
| Export compliance key | `src-tauri/gen/apple/finance-sandbox_iOS/Info.plist`, `project.yml` |
| Playwright WebKit iPad landscape project; e2e helpers for the tab bar | `playwright.config.ts`, `e2e/*.spec.ts`, `e2e/account/account.spec.ts` |

Up-front JavaScript went from 167.9 kB to 168.5 kB gzip (budget 170 kB). The next feature that the dashboard loads will need the explanation text moved into a lazy chunk first (KNOWN-ISSUES #35).

### Next (in order)

1. **Device run** (product owner's Mac, iPhone, iPad): `npm run ios:dev`, pick the device, Run. Work through testing plan §3, §6, §7. Record results in the testing plan's matrix.
2. **Privacy manifest**: add `PrivacyInfo.xcprivacy` to `src-tauri/gen/apple/finance-sandbox_iOS/`, list it in `project.yml` so regeneration keeps it, regenerate the project on a Mac.
3. **Fixes from the device run** (expected areas: keyboard and fixed elements in dialogs, share sheet support, status-bar contrast).
4. **Phase 3 screens**, one PR per screen group, each with its unit and e2e tests.
5. **Native modules** (Phase 5), each in its own PR with a device check: haptics (official plugin) → share sheet (only if needed) → biometric lock → local notifications.
6. **XCUITest smoke test** and a Simulator launch step in CI.

## 3. Technical dependencies

| Dependency | Version now | Notes |
|---|---|---|
| Tauri, Tauri CLI | 2.x, CLI 2.13 | iOS project generated with 2.13. Regenerate with the same major version |
| `keyring` crate | 3.x | Keychain on iOS and macOS |
| Xcode | 26 for uploads | CI on `macos-26` |
| iOS deployment target | 16.4 | Tailwind v4 needs Safari 16.4 features |
| Official Tauri plugins (planned) | haptics, biometric, dialog, notification | Each adds a capability and a Swift package |

## 4. Testing requirements per change

- `npm run check` (typecheck, lint, unit tests, build with bundle budget) on every change.
- `npm run test:e2e` for anything visible; CI also runs WebKit (Mac, iPhone, iPad portrait and landscape).
- Changes to `src-tauri/`: `npm run test:app`, and the App shell workflow (run it by hand on the branch).
- Anything touching money, sync or persistence: a unit test for the interrupted or repeated case.
- Anything iOS-specific that a browser cannot show: a line in the testing plan's device checklist, and no "done" until checked on a device.

## 5. Outstanding decisions

See the roadmap's "Open decisions". Engineering cannot finish Phase 2 without the device run, or start Phase 6 without the identifier and the Apple Developer account.
