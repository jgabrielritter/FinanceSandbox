> **Superseded (2026-12-26).** The release procedure for v1 is [v1-release-runbook.md](v1-release-runbook.md), and status is tracked in [v1-release-tracker.md](v1-release-tracker.md). This document is kept as a historical record.

# App Store release plan (iPhone and iPad)

> **2026-12-22:** the App Store submission is planned for the native Swift app; see [native-apple-app-store-release-plan.md](native-apple-app-store-release-plan.md). The Apple requirements researched below (Xcode 26 SDK, privacy manifest, age rating, account deletion, review access) apply to it as well. A Tauri build would only be submitted if the product owner decides to release before the native app reaches parity.

Status: 2026-12-22. **Nothing has been registered, purchased, signed or uploaded.** Every step that costs money, creates an Apple record or distributes a build waits for the product owner. Requirements were checked against Apple's pages on 2026-12-22 (sources at the end); re-check them before each step, because Apple changes them every year.

Related: [application identity and signing](application-identity-and-signing.md) (current identity, desktop signing, secrets handling) · [beta acceptance checklist](beta-acceptance-checklist.md) · [tester install guide](tester-install-guide.md) · [iOS device testing plan](../testing/ios-device-testing-plan.md).

## 1. Apple requirements that apply now

| Requirement | Since | What it means here | Status |
|---|---|---|---|
| Build with **Xcode 26 and the iOS 26 SDK** to upload | 2026-04-28 | Archive on a Mac with Xcode 26. The app can still run on iOS 16.4 and later | CI's iOS job moved to the `macos-26` image in this change; the product owner's Mac needs Xcode 26 to archive |
| Minimum deployment target **iOS 13** or later | 2026-09-09 | Ours is 16.4 | Met |
| **Privacy manifest** (`PrivacyInfo.xcprivacy`) with reasons for "required reason" APIs, including in third-party code | 2024-05-01 | Tauri, wry and our Rust code read file metadata and may use other listed APIs. App Store Connect reports missing reasons on upload (ITMS-91053) | **To do** before the first upload: add the manifest to the Xcode project, list what the first upload reports, and keep it in `project.yml` so `tauri ios init` does not drop it |
| **Age rating** questionnaire (updated system) | 2026-01-31 | Answer the new questions in App Information. Simulated finance, no gambling, no user-generated content, no ads | To do; depends on the audience decision (audience-and-age-policy-decision.md) |
| **Account deletion in the app** (guideline 5.1.1(v)) | 2022 | Required if the app lets people create accounts | Built: Settings → Account → Delete account removes the account and its data on the server |
| **Sign-in for review** (guideline 2.1) | — | Reviewers need working access to every feature | Guest mode needs no sign-in. If accounts are on, provide a demo account in App Review Information (the email-code flow needs a mailbox the reviewer can read, or a review-only code; a product-owner decision) |
| **Minimum functionality** (guideline 4.2) | — | Apps that are mostly a repackaged website are rejected | The app has no website, works offline, keeps data on the device, and uses native navigation patterns, the share sheet and (planned) haptics. Main residual risk of the chosen architecture (architecture doc §3) |
| **Export compliance** | — | HTTPS and the Keychain only: exempt | `ITSAppUsesNonExemptEncryption = NO` added to Info.plist. Confirm the answer in App Store Connect |
| **Financial apps** (guideline 3.1, 5.1.1) | — | No real money, no real accounts, no trading. Say so in the description and screenshots; keep the "Simulated" labelling visible in screenshots | Built in the app |

## 2. App identity

Current values (inspected 2026-12-22):

| Item | Value | Notes |
|---|---|---|
| Bundle identifier | `com.financesandbox.FinanceSandbox` | **Placeholder.** In `tauri.conf.json`, `gen/apple/project.yml` and the generated Xcode project |
| Display name | Finance Sandbox | Check availability of the name in App Store Connect before committing marketing material |
| Version / build | `0.1.0` / `0.1.0` | `CFBundleVersion` must **increase with every upload**. Use `0.1.0` with builds `1`, `2`, `3`… (Tauri: `bundle.iOS.bundleVersion`, or set it in CI) |
| Category | Education | `tauri.conf.json` |
| Devices | iPhone and iPad (universal) | `TARGETED_DEVICE_FAMILY` from `tauri ios init` |
| Orientations | iPhone: portrait and landscape; iPad: all four (required for multitasking) | Info.plist |

**Recommended identifier format**: reverse-DNS under a domain the product owner controls and expects to keep, all lower case for simplicity: `com.<domain>.financesandbox` (for example `com.example.financesandbox`). It must be final **before the first TestFlight build**, because it names the App ID, the Keychain item, the app's data folder and the App Store record, and cannot be changed for a published app. After choosing it:

1. Change `identifier` in `src-tauri/tauri.conf.json`.
2. Regenerate the Xcode project: `npm run tauri -- ios init`, then re-apply the committed customisations (the `Externals` exclusion and `ITSAppUsesNonExemptEncryption` in `project.yml`; check the diff).
3. Update the keyring service name references in docs (the code reads the identifier from config).

## 3. What the product owner must supply

| Item | Why | Cost / effort |
|---|---|---|
| A domain (for the identifier, privacy policy and support URL) | Identity; Apple requires a privacy policy URL and a support URL | Domain registration |
| **Apple Developer Program** membership, individual or organization | Signing, TestFlight, App Store. Organization needs a D-U-N-S number and shows the company as the seller | Annual fee (check Apple's current price) |
| Decision: who is the seller (individual or organization) | Shown on the App Store; hard to change later | — |
| **Privacy policy** (URL) | Required for every app | Write with an adviser; audience decision first |
| **Support URL** and contact email | Required | — |
| App Store text: name, subtitle, description, keywords, promotional text | Listing | — |
| Screenshots: 6.9" iPhone and 13" iPad sets at minimum | Listing; Apple scales them for smaller devices | Can be made from the Simulator |
| App icon 1024 × 1024 | From `src-tauri/icons/source.svg`; already generated | Done |
| Age rating answers | Listing | — |
| Demo account (only if accounts are on) | Review | — |

## 4. Signing (nothing generated or committed)

- **Development**: in Xcode, Signing & Capabilities → Team → "Automatically manage signing". Or set `bundle.iOS.developmentTeam` in `tauri.conf.json` (the team ID is not secret). This is enough to run on your own iPhone and iPad.
- **Distribution**: an Apple Distribution certificate and an App Store provisioning profile. Xcode creates them when you archive with automatic signing.
- **CI (later)**: an App Store Connect API key as GitHub Actions secrets (`APP_STORE_CONNECT_API_KEY_ID`, `APP_STORE_CONNECT_ISSUER_ID`, `APP_STORE_CONNECT_API_KEY_P8`) in a protected `release` environment with required reviewers. Never commit `.p8`, `.p12`, profiles or passwords. No such workflow exists yet, by design.

## 5. TestFlight

1. **Internal testing** (up to 100 members of the App Store Connect team; no review): archive in Xcode (Product → Archive, scheme `finance-sandbox_iOS`, "Any iOS Device") or `npm run ios:build` with signing, then Distribute → App Store Connect → Upload. Fix whatever the upload reports (privacy manifest reasons, icons, version).
2. Install through the TestFlight app; run the device testing plan (§4 to §7) on at least one iPhone and one iPad.
3. **External testing** (up to 10,000 testers by email or public link): needs Beta App Review for the first build of each version, "What to Test" notes, and a feedback email.
4. **Version tracking**: one version (`0.1.0`) with increasing build numbers; record each upload (build number, commit, CI run) in the implementation log.
5. **Crash and feedback monitoring**: TestFlight screenshots-with-feedback and Xcode Organizer crash reports. No third-party crash SDK is planned (it would add a privacy disclosure).
6. **Beta acceptance**: the iOS rows of the [beta acceptance checklist](beta-acceptance-checklist.md) and the release criteria in the testing plan §9.

**Recommended first build: guest-only.** Hosting is on hold, so build without `VITE_API_URL`. The app then collects no data at all, the privacy label is "Data Not Collected", and review needs no demo account. Accounts come in a later build when the server exists, with an updated privacy label.

## 6. App privacy (nutrition label)

| Build | Data collected | Label |
|---|---|---|
| Guest-only (recommended first) | None; everything stays on the device | Data Not Collected |
| With accounts | Email address (account, linked to the user); "other user content" (simulated finances and progress, linked); device names (product interaction, linked). No tracking, no ads, no analytics | To be confirmed with the privacy policy |

## 7. Submission

Before submitting for App Store review: the release criteria in the testing plan §9 met; privacy policy and support URLs live; age rating done; screenshots show "Simulated" labelling; review notes explain that all money is simulated and how to use guest mode (and the demo account, if accounts are on). **Do not upload or submit without the product owner's explicit go-ahead.**

## 8. After release

- Updates: bump the version for user-visible releases; the App Store updates the app (no in-app updater on iOS).
- Monitor Xcode Organizer crashes and TestFlight feedback weekly during the first month.
- Keep the server's `/v1` API compatible while older app versions are installed (application-identity-and-signing.md, "Upgrade and compatibility").
- Each June, check Apple's upcoming requirements (a new SDK minimum usually follows each April).

## Sources

- [Apple: Upcoming requirements](https://developer.apple.com/support/upcoming-requirements) (Xcode 26 / iOS 26 SDK from 2026-04-28; iOS 13 minimum from 2026-09-09; privacy manifest reasons; age ratings)
- [Apple: App Review Guidelines](https://developer.apple.com/app-store/review/guidelines/)
- [Apple: Offering account deletion in your app](https://developer.apple.com/support/offering-account-deletion-in-your-app)
- [GitHub: macOS 26 runners generally available](https://github.blog/changelog/2026-02-26-macos-26-is-now-generally-available-for-github-hosted-runners/)
