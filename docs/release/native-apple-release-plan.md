> **Superseded (2026-12-26).** The release procedure for v1 is [v1-release-runbook.md](v1-release-runbook.md), and status is tracked in [v1-release-tracker.md](v1-release-tracker.md). This document is kept as a historical record.

# Native Apple release plan (local-only)

Replaces [native-apple-app-store-release-plan.md](native-apple-app-store-release-plan.md), which
assumed accounts and a server. **Nothing has been signed, uploaded, submitted or published, and no
Apple Developer account was created.** All identity values are placeholders.

## Identity (placeholders, owner decisions)

| Item | Now | Decision needed |
|---|---|---|
| Bundle identifier | `com.financesandbox.FinanceSandbox` (`FS_BUNDLE_ID`) | Keep the Tauri id (lets the native app read the Tauri guest save on the same iPhone/iPad) or choose a permanent one |
| Team ID | empty (`FS_DEVELOPMENT_TEAM`, set in git-ignored `Local.xcconfig`) | Apple Developer account owner |
| Minimum OS | iOS/iPadOS 18, macOS 15 | Confirm; the money code uses `Int128`, which needs these |
| Version | 0.1.0 (1) | |

No certificates, provisioning profiles or keys are in the repository.

## Before the first TestFlight build

1. Functional parity: learning, exercises, progress, first-run setup and the investing UI are not
   native yet ([../testing/migration-validation-report.md](../testing/migration-validation-report.md)).
2. First Mac build: `cd apple && xcodegen && open FinanceSandbox.xcodeproj`; fix whatever the SwiftUI
   compiler reports (the views have never been compiled).
3. Simulator runs of the UI tests on iPhone, iPad and Mac.
4. Physical iPhone and iPad runs of the manual checks, including airplane mode and the Tauri-to-native
   upgrade.
5. Export compliance (recommendation, owner to confirm): keep `ITSAppUsesNonExemptEncryption = NO`.
   Apple's table ([Export compliance documentation for encryption](https://developer.apple.com/help/app-store-connect/reference/export-compliance-documentation-for-encryption))
   says an app whose "encryption [is] limited to that within the Apple operating system" needs no
   documentation, while an industry-standard algorithm *not provided within the OS* needs a French
   declaration for distribution in France. All of the app's cryptography is OS-provided: AES-GCM,
   HMAC and SHA-256 from CryptoKit, PBKDF2 from CommonCrypto (`CCKeyDerivationPBKDF`); swift-crypto is
   linked only into Linux test builds. Apple also notes that apps using exempt encryption may need a
   year-end self-classification report to the U.S. Bureau of Industry and Security
   ([Complying with Encryption Export Regulations](https://developer.apple.com/documentation/security/complying-with-encryption-export-regulations)).
   Apple evaluates each case individually; this is not legal advice.
6. Privacy label "Data Not Collected" and privacy policy URL.

## Distribution

One multiplatform target (iPhone, iPad, Mac), universal purchase, category Education. Windows stays on
the React/Tauri app. Submission only with the owner's explicit approval.

## Retiring the old Apple build

The Tauri iOS/macOS build stays until the native app reaches parity and the owner approves. The server
stays until the owner approves its retirement
([../migration/legacy-account-architecture-retirement.md](../migration/legacy-account-architecture-retirement.md)).
