# Application identity and signing

Status: **identifier and signing need product-owner decisions; nothing has been registered, bought or generated.** The signed-release workflow exists with placeholders (`.github/workflows/release-desktop.yml`) and refuses to run until they are filled in.

## Current identity (from `src-tauri/tauri.conf.json` and `Cargo.toml`)

| Item | Value | Notes |
|---|---|---|
| Bundle identifier | `com.financesandbox.FinanceSandbox` | **Placeholder** (KNOWN-ISSUES #31). Nobody has confirmed control of `financesandbox.com`. |
| Product name | Finance Sandbox | |
| Version | 0.1.0 (`tauri.conf.json`, `Cargo.toml`, `package.json`) | Keep the three in step. |
| Icons | `src-tauri/icons/` (desktop sizes, `.icns`, `.ico`, and an `ios/` set) from `source.svg` | Present. |
| Window | One window, 1280×860, minimum 360×560 | |
| Deep links | None registered (no custom URL scheme). In-app routes load inside the web view | Email sign-in uses a typed code, so no link handling is needed. |
| Permissions | The window may call only the shell's store, session and platform commands (`capabilities/default.json`). No file-system, shell, HTTP or updater plugin | |
| Entitlements | None configured | macOS: the default hardened runtime is enough (outbound network for the API). iOS: Keychain access uses the app's default group. |
| Minimum OS | macOS 13.3, iOS 16.4 | |
| Windows web view | WebView2, downloaded by the installer if missing | |
| Signing | None | Unsigned macOS apps are blocked until allowed in System Settings; Windows SmartScreen warns. |

## Why the identifier must be final before any beta build goes out

The identifier is not just a label:

- It names the app's **data folder**, where guest simulations are saved (`store.rs`).
- It names the **Keychain / Credential Manager item** holding the session (`session.rs`).
- Apple ties the **App ID, provisioning profiles, push and Keychain groups, and the App Store record** to it. It cannot be changed for a published app.
- macOS and Windows treat a different identifier as a different app: no update path.

Changing it after testers install a build strands their saved simulations and sign-ins (they would start over or need a migration step that copies the old folder).

## Recommended format

Reverse-DNS under a domain the product owner controls and expects to keep, for example `org.example.financesandbox` or `com.example.FinanceSandbox` (letters, digits, hyphens and dots; no underscores for Apple). Avoid personal names and project codenames. Use the same identifier on every platform.

**Decision required:** the domain, and the exact identifier.

## Apple platforms (macOS, iPhone, iPad)

Requirements:

- **Apple Developer Program** membership (individual or organization; organization needs a D-U-N-S number). Annual fee, paid by the product owner.
- macOS outside the App Store: a **Developer ID Application** certificate, hardened runtime, and **notarization**. The release workflow uses Tauri's variables: `APPLE_CERTIFICATE` (base64 `.p12`), `APPLE_CERTIFICATE_PASSWORD`, `APPLE_SIGNING_IDENTITY`, and `APPLE_ID` + `APPLE_PASSWORD` (app-specific password) + `APPLE_TEAM_ID` for notarization. An App Store Connect API key (`APPLE_API_ISSUER`, `APPLE_API_KEY`, `APPLE_API_KEY_PATH`) is the alternative.
- iPhone and iPad: an **Apple Development** certificate and provisioning profile for device testing, then **Apple Distribution** for TestFlight and the App Store. Beta distribution through **TestFlight** (internal testers without review; external testers after a beta review).

iOS and iPadOS status, exactly:

| Step | Status |
|---|---|
| Rust shell compiles for iOS (device and simulator) | **Passed** 2026-12-16 ([run 49879145551](https://github.com/jgabrielritter/FinanceSandbox/actions/runs/49879145551), `ios-compile` job: `aarch64-apple-ios` and `aarch64-apple-ios-sim`). This is the library only, not an app |
| Xcode project (`tauri ios init`, creates `src-tauri/gen/apple`) | **Done** 2026-12-19, generated on a macOS runner with the current identifier `com.financesandbox.FinanceSandbox` and no team. Regenerate (`npm run tauri -- ios init`) if the identifier changes; the team can be picked in Xcode or set in `tauri.conf.json`. |
| Simulator build | **Passed** 2026-12-19 (unsigned `Finance Sandbox.app` for `aarch64-sim`, Xcode 16.4, iOS 18.5 SDK; App shell workflow `ios-simulator` job). Launching it in a simulator and using it is not yet confirmed |
| Device run | Not done |
| File export on device | Code ready (share sheet when the web view can share files, download otherwise); **unverified**. If WKWebView does not offer file sharing, add a small native share command to the shell (Swift, `UIActivityViewController`) |
| Signing, TestFlight | Not done |

**iOS and iPadOS are not supported until a build has run on a device.** Steps on a Mac (see the app shell doc for details):

```bash
rustup target add aarch64-apple-ios aarch64-apple-ios-sim
npm ci
npm run ios:dev                  # opens Xcode; pick a simulator or device and press Run
npm run ios:build                # with VITE_API_URL set for accounts
```

Then check on an iPhone and an iPad: guest use, sign-in, sync, sign-out, export (share sheet), backup download, VoiceOver, Dynamic Type, rotation, and keyboard on iPad.

## Windows

Options to remove SmartScreen warnings:

| Option | Notes |
|---|---|
| Azure Trusted Signing (Microsoft-managed certificates) | Monthly subscription; identity validation required; signs from CI with a service principal. Tauri supports a custom `signCommand`. |
| OV or EV code-signing certificate from a certificate authority | Annual cost; since 2023 private keys must live in hardware (a token or a cloud HSM), which complicates CI. |
| Microsoft Store (MSIX) | The Store signs the package; separate packaging and listing work. |
| Unsigned (beta testers only) | Free; testers click through SmartScreen. Acceptable only for a small, known tester group. |

**Recommendation:** Azure Trusted Signing for the beta if testers are outside the team; unsigned is acceptable for a closed group of known testers. **Decision required.**

## Certificates and secrets

- Never commit certificates, keys, `.p12` files or passwords. `.gitignore` covers `.env`; keep signing files out of the repository entirely.
- Store them as GitHub Actions secrets, ideally in a protected **environment** (for example `release`) with required reviewers, so only approved runs can sign. (The workflow does not reference an environment yet, so that it does not create one by accident; add it when the environment exists.)
- Prefer API keys and app-specific passwords to account passwords. Record who holds each credential and when it expires (Apple certificates last up to 5 years; Developer ID certificates are limited per account).

## Build and release process (proposed)

1. Bump the version in `package.json`, `src-tauri/tauri.conf.json` and `src-tauri/Cargo.toml`; merge to `main` with CI green.
2. Run **App shell** (unsigned) and test the builds.
3. Run **Release desktop** with `confirm: build signed`. Download the signed DMG and installer from the run.
4. iPhone and iPad: archive in Xcode (or `tauri ios build`) and upload to TestFlight.
5. Record the release in the implementation log, with the commit and checks.

## Upgrade and compatibility

- The app upgrades saved data forward on load and keeps a backup of the earlier copy (DATA-MODEL §7). A newer saved document is never opened by an older app.
- Desktop updates are manual for now (no updater plugin). An auto-updater needs its own signing key and a hosting location: a later decision.
- The server API is versioned (`/v1`); a breaking change needs `/v2` while older app versions are in testers' hands.

## Decisions required

1. The final bundle identifier and its domain.
2. Apple Developer Program enrollment (individual or organization).
3. The Windows signing route.
4. Who holds the signing credentials.
