# Platform compatibility matrix

> **2026-12-22:** this matrix covers the React/Tauri app. Native Swift app status per platform is in the [Swift migration inventory](../migration/swift-codebase-migration-inventory.md) and [testing plan](../testing/native-apple-testing-plan.md); nothing there has run on a simulator or device yet.

Last updated: 2026-12-22. Platform priority: **1. iPhone, 2. iPad, 3. macOS, 4. Windows.**

Status words mean exactly this:

- **Verified**: an automated test or a recorded manual check on that platform (named in the evidence column).
- **Built**: the code exists and passes tests in a browser or emulator, but nobody has confirmed it on that platform.
- **Partial**: some of it is built or verified; the gap is stated.
- **Planned**: not built.
- **n/a**: does not apply.

"Playwright WebKit" is close to Safari but is not WKWebView on a device. It does not count as verification on iPhone or iPad.

## App and build

| Capability | iPhone | iPad | macOS | Windows | Evidence |
|---|---|---|---|---|---|
| App project | Verified (Simulator) | Verified (Simulator) | Verified (build) | Verified (build) | App shell workflow; product owner ran the iOS app from Xcode on 2026-12-21 |
| Runs on a physical device | Not yet | Not yet | Not yet tested by a person | Not yet tested by a person | Needs a signing team (release plan) |
| Built with an SDK App Store Connect accepts | Partial | Partial | n/a (not in the Mac App Store) | n/a | CI iOS job moved to `macos-26` (Xcode 26) in this change; confirm on the first run |
| Signed distribution | Planned (TestFlight) | Planned (TestFlight) | Planned (Developer ID) | Planned (decision open) | application-identity-and-signing.md |
| Minimum OS | iOS 16.4 | iPadOS 16.4 | macOS 13.3 | Windows 10 | APP-SHELL.md |

## Personal Finance and investing features

All features run the same TypeScript engine on every platform, so the financial results are identical. The rows below are about whether the **experience** has been checked there.

| Feature | iPhone | iPad | macOS | Windows | Evidence |
|---|---|---|---|---|---|
| Dashboard, banking, budget, credit card, investing, lessons, challenges, progress | Built (Playwright WebKit iPhone 15 viewport, Chromium Pixel 7) | Built (Playwright WebKit iPad Pro 11, portrait and landscape) | Built (Playwright WebKit desktop) | Built (Chromium desktop) | `npm run test:e2e`, `npm run test:e2e:webkit` in CI |
| Guest mode, offline | Built | Built | Built | Built | Unit tests; Linux installed-app test |
| Accounts and sync | Built (no server deployed) | Built | Built | Built | Server and account e2e tests; hosting on hold |
| Account deletion in the app | Built | Built | Built | Built | `account.spec.ts` |

## Navigation and layout

| Capability | iPhone | iPad | macOS | Windows | Evidence |
|---|---|---|---|---|---|
| Bottom tab bar (5 destinations) | Built | Built (portrait, Split View) | n/a | n/a (narrow windows get it) | `mobileShell.test.tsx`, e2e mobile project |
| Sidebar | n/a | Built (landscape, width ≥ 1024 pt) | Built | Built | e2e desktop project; `webkit-ipad-landscape` project added |
| Safe areas (notch, Dynamic Island, home indicator) | Built, unverified | Built, unverified | n/a | n/a | `viewport-fit=cover` + `env(safe-area-inset-*)` |
| Focused fields stay above the tab bar | Built, unverified with the keyboard | Built, unverified with the keyboard | n/a | n/a | `scroll-padding-bottom`; WebKit iPhone e2e; check on device |
| Rotation | Built (portrait and landscape allowed) | Built (all four) | n/a | n/a | Info.plist |
| iPad multitasking (Split View, Slide Over, Stage Manager) | n/a | Built (adaptive at every width), unverified | n/a | n/a | All four orientations declared, so multitasking is allowed |
| Hardware keyboard and trackpad | n/a | Partial: every control is keyboard-operable (e2e), no iPad-specific shortcuts | Verified (Chromium keyboard test) | Verified (Chromium keyboard test) | `keyboard users can skip to content…` |

## Platform services

| Capability | iPhone | iPad | macOS | Windows | Evidence |
|---|---|---|---|---|---|
| Durable file storage (atomic) | Built (compiles for iOS in CI) | Built | Built (shell tests on macOS) | Built (shell tests on Windows) | `store.rs` tests on macOS and Windows runners |
| Session in the OS credential store | Built (compiles), unverified | Built, unverified | Built, unverified on a person's Mac | Built, unverified | `session.rs`; Linux test uses a private file |
| Export through the share sheet | Built, unverified | Built, unverified | n/a (download) | n/a (download) | `files.test.ts` |
| Import / restore from a file | Planned | Planned | Planned | Planned | — |
| Sync on foreground and reconnect | Built | Built | Built | Built | `lifecycle.test.ts`, `mobileShell.test.tsx` |
| Haptics | Planned (hook in place, no-op) | n/a (no Taptic Engine on most iPads) | n/a | n/a | `haptics.ts` |
| Face ID / Touch ID unlock | Planned | Planned | Planned | n/a | — |
| Local notifications | Planned | Planned | Planned | Planned | — |
| Dynamic Type | Built, unverified | Built, unverified | n/a (in-app text size) | n/a (in-app text size) | `index.css` |
| Reduce Motion | Built | Built | Built | Built | `index.css`; Settings → Motion |
| Dark mode | Built | Built | Built | Built | e2e dark theme contrast test |
| VoiceOver / Narrator | Not tested | Not tested | Not tested | Not tested | axe in jsdom and Playwright is automated only |
