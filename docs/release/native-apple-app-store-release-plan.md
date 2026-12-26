> **Superseded (2026-12-26).** The release procedure for v1 is [v1-release-runbook.md](v1-release-runbook.md), and status is tracked in [v1-release-tracker.md](v1-release-tracker.md). This document is kept as a historical record.

# Native Apple app: App Store release plan

> **Superseded in part (2026-12-22):** the native Apple app is now local-only (no accounts, server or sync). See [native-apple-release-plan.md](native-apple-release-plan.md). The engine-port details below still apply.

Nothing here has been submitted, signed or published. Every credential below is a placeholder.

## Identity (placeholders)

| Item | Value now | Owner decision |
|---|---|---|
| Bundle identifier | `com.financesandbox.FinanceSandbox` (`FS_BUNDLE_ID`, `apple/App/Config/Shared.xcconfig`) | Keep the Tauri identifier (recommended, preserves iOS data and Keychain item) or choose a permanent one |
| Team ID | empty (`FS_DEVELOPMENT_TEAM`, set locally in `Local.xcconfig`) | Apple Developer account owner |
| App name | Finance Sandbox | confirm availability in App Store Connect |
| Version | 0.1.0 (1) | |
| API base URL | empty = guest only (`FS_API_BASE_URL`) | after hosting is chosen |

No certificates, profiles or keys are in the repository; `Local.xcconfig` is git-ignored.

## Distribution

- One app record with iOS, iPadOS and macOS platforms (universal purchase), from the single
  multiplatform target.
- Category: Education. Age rating questionnaire answered for "no real money, no gambling, no
  user-generated content shared with others"; align with `docs/product/audience-and-age-policy-decision.md`.
- Export compliance: `ITSAppUsesNonExemptEncryption = NO` (HTTPS only).

## Privacy

- `PrivacyInfo.xcprivacy`: no tracking; email address and user content collected only for
  signed-in accounts, linked, app functionality only. Revisit if analytics or crash reporting is
  added.
- App Privacy labels in App Store Connect must match the manifest.
- Account deletion in the app is required for apps with sign-up: the API has
  `DELETE /v1/account`; the native UI for it is on the roadmap and must ship before sign-in does.
- Privacy policy URL needed (depends on the domain decision).

## Review risks

- "Simulated" money must be unmistakable: every balance carries the mark; store text must say no
  real accounts are connected.
- Mac sandbox: user-selected file read/write and outgoing network only.
- Guideline 4.2 (minimum functionality) is not a concern at parity; do not submit before parity.

## Steps to the first TestFlight build

1. Owner: Apple Developer account, team ID, decide bundle identifier.
2. Create the app record (iOS + macOS) in App Store Connect.
3. Set the team in `Local.xcconfig`, archive in Xcode 26 (required for uploads since 2026-04-28) for iOS and macOS.
4. Upload, internal TestFlight testers, run `native-apple-testing-plan.md` on real devices.
5. External TestFlight with review notes.
6. App Store submission only with the owner's explicit approval.
