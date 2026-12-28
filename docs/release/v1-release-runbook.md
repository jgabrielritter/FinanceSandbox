# Finance Sandbox 1.0: release runbook

This is the single procedure for releasing the native iPhone and iPad app, from owner setup through App Store submission. It replaces the release steps in the older plans (`native-apple-app-store-release-plan.md`, `native-apple-release-plan.md`, `app-store-release-plan.md`). Those files are kept for history.

Nothing here needs a secret in the repository. The team ID goes in an environment variable or in `apple/App/Config/Local.xcconfig`, which git ignores. Signing uses the Apple Account signed in to Xcode. CI never signs or uploads.

## 1. Owner decisions and actions (before the first upload)

| # | Decision or action | Recommendation | Status |
|---|---|---|---|
| O-1 | Apple Developer Program membership | Enroll or renew (individual or organization). Organization enrollment shows the company name as the seller. | Owner Action Required |
| O-2 | Team ID | Find it in the developer account under Membership details. Put it in `Local.xcconfig` (`FS_DEVELOPMENT_TEAM = XXXXXXXXXX`) on the Mac that archives. Don't share it in chat or commit it. | Owner Action Required |
| O-3 | Bundle ID | `com.financesandbox.FinanceSandbox` is a placeholder. Use a reverse-domain name you control, such as `com.<your-domain>.financesandbox`. Set `FS_BUNDLE_ID` in `apple/App/Config/Shared.xcconfig` and register it in the developer account. **It can't change after the first upload.** | Owner decision |
| O-4 | App name | "Finance Sandbox". App Store Connect says whether the name is free when you create the record. | Owner decision |
| O-5 | App Store Connect record | My Apps > + > New App: iOS, name, English (U.S.), bundle ID from O-3, SKU `FINSANDBOX-IOS-1`, Full Access | Owner Action Required |
| O-6 | Version and build scheme | 1.0.0, build 1. Each upload increases `CURRENT_PROJECT_VERSION` in `apple/project.yml` by one. | Set in the repository; owner to approve |
| O-7 | Platforms | **iPhone and iPad only for 1.0.** The Mac build compiles, but it hasn't been tested on a Mac, and App Store screenshots and review for the Mac would add work. Decide on the Mac after launch. When creating the record, add only the iOS platform. Under Pricing and Availability, decide whether to allow the iPad app on Apple silicon Macs; recommendation: off until it's tested. | Owner decision |
| O-8 | Age rating | Answers proposed in section 6 | Owner approval |
| O-9 | Export compliance | Analysis in section 7 | Owner confirmation |
| O-10 | Privacy policy and support URLs | Publish `docs/site/` (privacy.html, support.html, index.html), for example with GitHub Pages on this repository or on your own domain. First replace `[CONTACT EMAIL]` and `[DATE OF PUBLICATION]`. | Owner approves hosting |
| O-11 | App Review contact | Name, phone and email, entered only in App Store Connect | Owner Action Required |
| O-12 | Copyright line | "© 2026 [legal name]" | Owner decision |
| O-13 | Submit for review and release | Only with the owner's explicit go-ahead | Owner decision |

## 2. Before every build

```sh
scripts/apple/verify-release.sh
```

On a Mac with Xcode 26 and XcodeGen (`brew install xcodegen`), this runs every check: the repository checks, the Swift package tests, an unsigned Release build, bundle checks and the static analyzer. It exits non-zero if anything fails. CI runs the same checks on every pull request (`ci.yml` › apple-release-checks; `apple-native.yml` › build, release-sdk and ios26-ui), plus the UI tests on iOS 18 (iPhone 16 Plus, a compact iPhone, iPad) and iOS 26 (6.9-inch iPhone, 13-inch iPad).

Release from `main` only after the pull request's checks are green.

## 3. Archive (owner's Mac)

1. Open Xcode once with the Apple Account that's on the team (Xcode › Settings › Accounts).
2. Put the team ID in `apple/App/Config/Local.xcconfig`:
   ```
   FS_DEVELOPMENT_TEAM = XXXXXXXXXX
   ```
3. Raise the build number in `apple/project.yml` (`CURRENT_PROJECT_VERSION`) if a build with this number was already uploaded. Commit that change.
4. Run:
   ```sh
   scripts/apple/archive-release.sh
   ```
   It runs the release checks, generates the project and archives `build/FinanceSandbox.xcarchive` with automatic signing (`-allowProvisioningUpdates` creates the distribution certificate and profile when needed). It prints the archive's bundle ID, version and team. Check that they're right.

   Alternatively, in Xcode: `cd apple && xcodegen generate`, open `FinanceSandbox.xcodeproj`, select *Any iOS Device*, then Product › Archive.

## 4. Export and upload

- **Recommended:** Xcode › Window › Organizer › select the archive › **Validate App**, then **Distribute App** › App Store Connect › Upload.
- From the command line: `scripts/apple/export-ipa.sh` makes `build/export/Finance Sandbox.ipa` without uploading; `scripts/apple/export-ipa.sh --upload` uploads with the signed-in account.

Record each upload in v1-qa-report.md: build number, commit, date, and who uploaded it.

## 5. TestFlight

1. App Store Connect › TestFlight: wait for the build to finish processing (usually 10 to 30 minutes).
2. Export compliance: if `ITSAppUsesNonExemptEncryption` is accepted, no question appears (section 7).
3. Create an internal group and add testers (they need App Store Connect roles). Install with the TestFlight app.
4. Run the device test plan in v1-device-test-report.md on at least two devices (one iPhone, one iPad), including Airplane Mode, restart and upgrade tests. Record the results there.
5. Fix every P0 or P1 defect, raise the build number, and repeat.

## 6. Age rating: proposed answers

Apple's questionnaire (updated in 2025 with 13+, 16+ and 18+ ratings and questions about in-app controls and capabilities) should be answered from the app as it is:

| Question area | Proposed answer | Why |
|---|---|---|
| Violence, sexual content or nudity, profanity, horror, alcohol/tobacco/drugs, mature themes | None | The app has none |
| Medical or wellness topics | None | |
| Simulated gambling | **None** | Investing is a fictional market with no wagers, stakes, prizes or chance-based rewards. Apple's simulated gambling item covers casino-style games. |
| Contests | None | Challenges are scored practice with no prizes |
| Unrestricted web access | No | No web views or browser |
| User-generated content, messaging, chat | No | Profile names stay on the device |
| Advertising | No | |
| Parental controls or age assurance | Not applicable | |
| Made for Kids | No | Suitable for everyone, but not designed for the Kids category. The Kids category adds its own requirements. |

Expected result: **4+**. App Store Connect computes the rating from these answers, and the owner submits them.

## 7. Export compliance analysis

What the app does with encryption:

| Use | Where | Provided by |
|---|---|---|
| Optional password-protected backup files (AES-256-GCM, key from PBKDF2-HMAC-SHA256, 600,000 iterations) | `apple/Sources/FinanceStore/Backup.swift` | Apple's CryptoKit and CommonCrypto (built into iOS). On Linux test builds only, `swift-crypto`, which isn't in the iOS app. |
| iOS Data Protection on the save files | `FileProtectionType.completeUntilFirstUserAuthentication` | The operating system |
| Network encryption (HTTPS/TLS) | None: the app makes no network connections | |

The app doesn't implement its own algorithms. It calls the operating system's encryption to protect the user's own files on their device. Apple's guidance says encryption built into the operating system is typically exempt from the documentation upload. The project declares `ITSAppUsesNonExemptEncryption = false` in `Info.plist`, so App Store Connect doesn't ask on each upload.

Owner to confirm, ideally with whoever handles export questions for the business:

1. Does the app use encryption? Yes, for optional local backups, through Apple's frameworks only.
2. Is it exempt? The case for "exempt": it only protects the user's own data at rest, using OS-provided cryptography, and the app has no communication function.
3. Does a U.S. annual self-classification report apply? Apple notes that apps using exempt encryption may still need one. This depends on how the exemption is claimed. It's a legal question for the owner and isn't settled here.

If the owner concludes otherwise, set `ITSAppUsesNonExemptEncryption` to `true` in `apple/project.yml` and answer App Store Connect's questions on upload.

Apple's references: [Complying with Encryption Export Regulations](https://developer.apple.com/documentation/security/complying-with-encryption-export-regulations), [Overview of export compliance](https://developer.apple.com/help/app-store-connect/manage-app-information/overview-of-export-compliance).

## 8. App Privacy (App Store Connect › App Privacy)

Recommended answer: **"Data Not Collected"**, because:

- The release binary links no third-party code (`Package.resolved` has only swift-crypto and swift-asn1, used by Linux builds; the iOS target uses CryptoKit).
- No networking APIs appear in the app (checked on every pull request).
- `PrivacyInfo.xcprivacy`: no tracking, no tracking domains, no collected data types. The only required-reason API is UserDefaults (CA92.1) for appearance preferences.
- Backups are written only where the user chooses.

Recheck before each submission. Any new SDK, network call or crash reporter changes this answer.

## 9. Product page and submission

1. Upload screenshots from the latest `app-store-screenshots` CI artifact: 6.9-inch iPhone (1320 × 2868) and 13-inch iPad (2064 × 2752).
2. Enter the copy from v1-app-store-metadata.md, the review notes from v1-app-review-notes.md, the URLs from O-10 and the contact from O-11.
3. Select the TestFlight-tested build, then complete the age rating, App Privacy, export compliance and content rights answers (the app uses no third-party content).
4. Release option: **Manually release this version** (recommended for 1.0).
5. **Submit for Review only after the owner explicitly approves.** If App Review raises 3.2.1(viii), use the reply in v1-app-review-notes.md.

## 10. After approval

Release manually. Tag the release commit `v1.0.0`. Record the build number and date in v1-qa-report.md. Every later upload raises the build number, and new features raise the version (1.0.1, 1.1.0).
