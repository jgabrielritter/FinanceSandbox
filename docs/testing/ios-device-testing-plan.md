# iOS device testing plan

> **2026-12-22:** testing for the native Swift app is in [native-apple-testing-plan.md](native-apple-testing-plan.md). This plan covers the React/Tauri app.

Status: 2026-12-22. **No physical iPhone or iPad has been tested yet.** The product owner ran the app in the iOS Simulator from Xcode on 2026-12-21. Nothing in this repository claims device validation until a row below is filled in with a date, device and OS version.

Related: [TESTING-STRATEGY.md](../technical/TESTING-STRATEGY.md) (unit, property, server and browser tests) · [beta acceptance checklist](../release/beta-acceptance-checklist.md) · [platform compatibility matrix](../architecture/platform-compatibility-matrix.md).

## 1. Layers of evidence

| Layer | What it proves | What it cannot prove | How to run |
|---|---|---|---|
| Unit and property tests (Vitest, fast-check) | Ledger, money, credit, budgeting, sync, migrations, learning, and now the platform adapters and the compact shell | Anything about WebKit or iOS | `npm test` |
| Server integration (Postgres) | Auth, sync, idempotency, ownership | Device behaviour | `npm run test:server` |
| Browser tests, Chromium desktop and Pixel 7 | Every flow, axe WCAG 2.2 AA, no horizontal overflow, keyboard use | Safari/WKWebView specifics | `npm run test:e2e` |
| Browser tests, **Playwright WebKit** (Mac, iPhone 15, iPad Pro 11 portrait and landscape) | WebKit rendering and layout at Apple sizes; tab bar vs sidebar switch | WKWebView in an app, safe areas, the keyboard, VoiceOver, Dynamic Type | `npm run test:e2e:webkit` (CI) |
| Installed-app test (Linux, WebKitGTK) | The real shell: files, session, CSP, restart | iOS | `npm run test:e2e:app` |
| **iOS Simulator build** in CI | The Xcode project compiles and links with Xcode 26 | That it launches and works | App shell workflow, `ios-simulator` job |
| **Simulator, by hand** | Launch, layouts at every size, rotation, Dynamic Type, VoiceOver (partly), offline (Network Link Conditioner) | Performance, real keyboard timing, Keychain on hardware, haptics | §3 |
| **Physical devices** | Everything users get | — | §4 to §7 |

## 2. Automated iOS-specific tests (current and planned)

Built in this change: `src/platform/device.test.ts` (iPhone, iPad-as-Mac and desktop detection), `src/platform/lifecycle.test.ts` (foreground, reconnect, back-forward cache), `src/app/mobileShell.test.tsx` (tab bar, top bar, haptic hook, sync on reconnect without duplicates), and a `webkit-ipad-landscape` Playwright project.

Planned (Phase 5):
- **XCUITest smoke test** in the Xcode project, run on a Simulator in CI: launch, wait for "Net worth", tap each tab by its accessibility label, rotate, relaunch. WKWebView content is visible to XCUITest through accessibility, so this checks the real app rather than a browser.
- A Simulator launch check in CI (`xcrun simctl boot`, `install`, `launch`) before the XCUITest exists.
- Snapshot screenshots of the main screens at 6.1", 6.9" and 13" iPad sizes for review (not pixel-diffed).

## 3. Simulator checklist (each release candidate)

Devices: iPhone SE (3rd gen) or the smallest supported screen, iPhone 17 (6.3"), iPhone 17 Pro Max (6.9"), iPad (A16) 11", iPad Pro 13".

- [ ] Cold launch to the dashboard; no white flash longer than the launch screen.
- [ ] Tab bar on iPhone and iPad portrait; sidebar on iPad landscape; Split View at ⅓, ½, ⅔ switches correctly.
- [ ] Safe areas: nothing under the Dynamic Island, the home indicator or (landscape) the sensor housing.
- [ ] Rotation keeps the page and scroll position sensible.
- [ ] Settings → Accessibility → Larger Text at the largest standard and AX sizes: text grows; the tab bar and tables do not clip.
- [ ] Dark mode, Increase Contrast, Reduce Motion (no entrance animations).
- [ ] Export data: share sheet appears; "Save to Files" saves a readable JSON file the learner can find in Files.
- [ ] Network Link Conditioner "100% Loss" (signed-in builds): changes queue; reconnect sends them once.

## 4. Physical-device matrix (to fill in)

| Device | iOS | Date | Tester | Result |
|---|---|---|---|---|
| A small iPhone (SE or mini) | | | | |
| A current iPhone (6.1"–6.3") | | | | |
| A large iPhone (Pro Max / Plus) | | | | |
| iPad 11" (portrait and landscape) | | | | |
| iPad 13" with Magic Keyboard or trackpad | | | | |
| Oldest supported iOS (16.4–17) on any device | | | | |

## 5. Accessibility on device

- **VoiceOver**: every tab announces its name and "selected" state; the top bar date button reads "Simulation date …, Advance time"; dialogs trap focus and return it; charts read their summary; money reads with its sign ("minus $180.82"); refused changes are announced.
- **Dynamic Type** at default, largest standard, and AX3.
- **Voice Control**: "Tap Transfer", "Tap Home" work by visible label.
- **Switch Control**: the transfer flow can be completed.
- **Reduce Motion**, **Reduce Transparency** (the bars stay legible), **Increase Contrast**, **Bold Text**.

## 6. Lifecycle, offline and integrity

- Background the app mid-transfer (after Confirm, before the toast); foreground: exactly one transaction exists.
- Kill the app during a save (Xcode stop) and relaunch: the last confirmed state loads, no corruption notice.
- Low memory: open many apps, return; the web view may reload; the simulation is intact.
- Airplane mode on launch: guest app opens and works fully; signed-in app shows the last saved simulation and "Offline".
- Wi-Fi to cellular handover during sync: no duplicate, no lost change.
- Session expiry while backgrounded: on return, the "Your session ended" notice shows and queued changes are kept.
- Reinstall: first launch after reinstall is signed out (Keychain item cleared by the first-launch check).
- Interrupted onboarding: kill during setup, relaunch, setup resumes.

## 7. Keyboard and input

- Money fields show the decimal keypad; the code field offers the code from Mail/Messages.
- With the keyboard up, the tab bar does not cover the field or ride on the keyboard; after dismissing it, the next tap lands where intended. (Hiding the bar on focus was tried and dropped: it reappeared under the next tap.)
- The focused field is not hidden behind the keyboard, in dialogs too.
- iPad hardware keyboard: Tab moves through controls; Return submits; Escape closes dialogs.

## 8. Performance (record on the oldest test device)

Cold start to interactive dashboard; tab switch; opening a lesson; advancing the clock a month; memory after 10 minutes of use. Targets: cold start under 2 s, interactions under 100 ms to respond.

## 9. Release acceptance criteria (TestFlight external and App Store)

1. `npm run check`, server tests, browser tests (Chromium and WebKit) and the App shell workflow green on the release commit.
2. §3 complete on the Simulator; §4 at least one iPhone and one iPad, with §5 VoiceOver and Dynamic Type, §6 and §7 passed.
3. No open issue that can lose or duplicate a learner's data.
4. Privacy manifest accepted by the upload with no warnings; privacy label matches the build.
5. Product owner sign-off.
