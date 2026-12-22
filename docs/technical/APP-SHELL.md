# The app shell

Finance Sandbox ships as installed apps for iPhone and iPad, Mac and Windows (BACKEND-DECISION.md §8). The shell is Tauri 2, in `src-tauri/`. The whole app is still the Vite build in `dist/`; the shell runs it in the system's web view and adds only what a web view cannot do safely on its own.

| The shell adds | Why | Where |
|---|---|---|
| A file store for the simulations | A web view's storage is not meant to be the only copy of someone's work | `src-tauri/src/store.rs`, used by `src/data/shellStores.ts` |
| The session in the OS credential store | A sign-in token should not sit in web storage | `src-tauri/src/session.rs`, `KeychainSessionStore` |
| The device's platform | The server's device list says "iPhone" or "Windows" rather than "web-dev" | `device_platform` in `src-tauri/src/lib.rs`, `devicePlatform` |

Nothing else. There is no file-system, shell, HTTP, dialog or updater plugin, and the window's capability (`src-tauri/capabilities/default.json`) grants only these seven commands: `store_read`, `store_write`, `store_remove`, `session_read`, `session_write`, `session_clear` and `device_platform`. The app reaches the server with the web view's own `fetch`, as in a browser.

## How the app finds the shell

`src/main.tsx` calls `deviceStores()` (`src/app/createAccount.ts`) before the first render:
- In the shell, Tauri sets `isTauri` on the window. The app loads `src/data/tauriBridge.ts` (on demand, so a browser never downloads it), asks the shell for its platform, and uses the shell's stores.
- In a browser (development and the Playwright tests), it uses localStorage and reports `web-dev`, as before.

The account code, the simulation engine and the screens do not know which they got: both sets implement the same `StateRepository`, `SyncStore` and `SessionStore` interfaces.

## Storage

**Files.** One JSON file per document, in a `store` folder in the app's data folder:

| File | What | Browser equivalent |
|---|---|---|
| `state.json` | The guest simulation | `finance-sandbox:state:v1` |
| `state-backup.json` | The backup kept when saved data is upgraded or unreadable | `finance-sandbox:state:backup` |
| `sync-<user id>.json` | A signed-in account's confirmed copy and outbox | `finance-sandbox:sync:v1:<user id>` |

The data folder is the platform's application-support folder for the app's identifier: `~/Library/Application Support/com.financesandbox.FinanceSandbox` on a Mac, `%APPDATA%\com.financesandbox.FinanceSandbox` on Windows, and inside the app's container on iPhone and iPad.

- **A save is all or nothing.** The text is written to `<name>.json.tmp`, flushed to disk, then renamed over the old file, and the folder is flushed (Apple platforms and Linux). A crash or power cut leaves the old document or the new one, never half of each. A leftover `.tmp` file is ignored and replaced by the next save.
- **Names are checked by the shell.** Only lower-case letters, digits and hyphens, at most 100 characters, so a name can never point outside the folder. Documents over 16 MB are refused.
- **Order.** Calls to the shell can finish out of order. `ShellFiles` queues each file's reads and writes, so an older save never lands after a newer one, and a read waits for the writes before it.
- **Bytes that are not UTF-8** are handed back with replacement characters rather than lost, so the app's unreadable-data backup still has something to keep.

**The session** (`{format: 1, token, userId, email}`, about 200 bytes) is one item named `session`, for the service `com.financesandbox.FinanceSandbox`:
- Keychain on macOS, iPhone and iPad; Credential Manager on Windows, through the `keyring` crate (MIT or Apache-2.0).
- **First launch of an install.** Keychain items outlive an app on iPhone and iPad, so a reinstalled app would open signed in with none of its data. The first session call of an install finds no `.installed` marker in the data folder (iOS deletes the folder with the app), removes any session left from before, and writes the marker. On a desktop the data folder usually survives an uninstall, so the session does too, as with most desktop apps.
- **When the keychain refuses** (for example, someone denies the macOS keychain prompt), signing in stops with "This device would not keep you signed in". Nothing is uploaded, the new session is ended on the server, and the learner stays a guest with their simulation. A sign-out always completes on the device, even if a store refuses; the server still ends the session, and the next sign-in starts from what the server holds.
- **Linux** is for development and the end-to-end test only. There the session is a file only its owner can read (`development-session.json` in the data folder). The Linux kernel keyring was tried first: its per-thread and persistent keyrings made a removed session come back in a later launch.

## The server address and the security policy

The web view may load and connect only to itself and the shell. The Content Security Policy is in `tauri.conf.json`, with Tauri adding hashes for its own scripts: no inline scripts or styles, no other hosts, no frames, no forms. `freezePrototype` freezes `Object.prototype` before the app runs, against prototype pollution.

The one server the app may also reach is the build's `VITE_API_URL`. Build through `tooling/tauri.mjs` (the `app:*` scripts): it reads `VITE_API_URL` the way Vite does (environment, then `.env` files), adds its origin to `connect-src`, and refuses an `http://` address other than this computer. Without `VITE_API_URL` the app is guest-only and connects nowhere.

The server must list the shell's origin in `ALLOWED_ORIGINS`:
- `tauri://localhost` on macOS, iPhone and iPad (and Linux, where the end-to-end test confirms it);
- `http://tauri.localhost` on Windows (Tauri 2's default; not yet confirmed on a Windows machine).

## Minimum system versions

| Platform | Minimum | Why |
|---|---|---|
| iPhone, iPad | iOS and iPadOS 16.4 | The web view is the system's WebKit. Tailwind CSS v4, which styles the app, needs Safari 16.4 features (cascade layers, `@property`, `color-mix()`). |
| Mac | macOS 13.3 | The first macOS release that includes WebKit 16.4. Older releases get it only if Safari was updated, which the app cannot count on. |
| Windows | Windows 10 or later | WebView2 (Chromium) updates itself. The installer downloads it if missing (`downloadBootstrapper`). |

## Running and building

Prerequisites: Node.js 22, Rust (stable, 1.92 or later) and each platform's tools.
- **Mac:** Xcode Command Line Tools; full Xcode for iPhone and iPad.
- **Windows:** Microsoft C++ Build Tools and WebView2.
- **Linux (development only):** `libwebkit2gtk-4.1-dev`, `librsvg2-dev` and `libayatana-appindicator3-dev`.

```bash
npm run app:dev
```

This opens the app window on the Vite dev server, with hot reload. Add `VITE_API_URL=…` to use a server; the server needs `ALLOWED_ORIGINS=http://localhost:5173` for development.

```bash
npm run app:build
```

This builds the app and its installer for the computer it runs on (a `.app` and `.dmg` on a Mac, an NSIS `.exe` on Windows), in `src-tauri/target/release/bundle/`. Builds for release need signing (below).

**iPhone and iPad in Xcode.** The Xcode project is committed in `src-tauri/gen/apple` (generated by `tauri ios init` with Tauri CLI 2.13; the scheme is `finance-sandbox_iOS`). One-time setup on the Mac: Xcode with an iOS Simulator runtime, then

```bash
rustup target add aarch64-apple-ios aarch64-apple-ios-sim
```

```bash
npm install
```

Then open it:

```bash
npm run ios:dev
```

This starts the Vite dev server, opens the project in Xcode, and keeps running. Pick an iPhone or iPad simulator in Xcode's toolbar and press Run. Leave the terminal open: Xcode's "Build Rust Code" step asks this command how to build, so pressing Run in an Xcode opened any other way fails with "the `tauri ios dev` or `tauri ios build` command must be running". To try the production build in Xcode instead of the dev server, use `npm run ios:build -- --open`.

- **A real iPhone or iPad** needs a signing team: choose it under the target's Signing & Capabilities in Xcode, or set `bundle.iOS.developmentTeam` in `tauri.conf.json` (or `APPLE_DEVELOPMENT_TEAM`) and commit it. On a device the app loads the dev server over the network; `vite.config.ts` listens on the address the Tauri CLI passes in `TAURI_DEV_HOST`.
- **"npm: command not found" in Xcode's build log** means Xcode cannot see Node (common with nvm). Quit Xcode, then start it from the terminal with `npm run ios:dev` so it inherits the terminal's `PATH`.
- **After changing `tauri.conf.json`'s identifier, version, icons or iOS minimum**, regenerate the project with `npm run tauri -- ios init` and commit the changes.
- **Simulator build without Xcode's window** (what CI runs): `npm run ios:build -- --target aarch64-sim --debug`, which writes `src-tauri/gen/apple/build/arm64-sim/Finance Sandbox.app`.

**Icons** come from `src-tauri/icons/source.svg`, the app's mark on the macOS icon grid. Regenerate them after changing it:

```bash
npx tauri icon src-tauri/icons/source.svg --ios-color '#1b4f72'
```

Then delete the `android` folder and the `Square*Logo.png` and `StoreLogo.png` files, which this app does not use.

## Tests

| Command | What it checks | Needs |
|---|---|---|
| `npm run test:app` | Rust unit tests: the file store (atomic writes, refused names, size limit, leftover temporary files, non-UTF-8 bytes) and the session (first-install check, size limit, the Linux file) | Rust |
| `npm test` | `src/data/shellStores.test.ts`: the app's shell stores over an in-memory shell that can answer out of order, the IPC command names and arguments, and an account signing in, restarting and signing out with every byte in the shell's stores and none in localStorage | Node |
| `npm run test:e2e:app` | The built app in its real window on Linux (`e2e/app/app.test.mjs`), driven through tauri-driver, against the real server and a throwaway database | Linux with Xvfb, `tauri-driver` (`cargo install tauri-driver`), WebKitWebDriver (`webkit2gtk-driver`), Postgres and `TEST_DATABASE_URL` |
| The **App shell** workflow | Builds and runs `test:app` on macOS and Windows, uploads unsigned, guest-only installers to try for 7 days, compiles the shell's Rust library for iPhone and iPad, and builds the iOS app for the Simulator from the Xcode project (unsigned) | Started by hand in GitHub Actions, or by a push to `main` that changes the shell |
| The **CI** workflow's app shell job | `test:app` and `test:e2e:app` on Linux | Every pull request into `main` and push to `main` ([CI](../development/ci.md)) |

The end-to-end test covers:
1. A guest skips setup; their simulation is in `state.json` and localStorage is empty.
2. The build's server answers; a server not in the policy is blocked.
3. A transfer, then sign-in with an emailed code; the guest's progress moves to the new account, and its copy appears as `sync-<id>.json`.
4. The app is closed and opened again: still signed in. The banking page, loaded from a deep link and then reloaded, still shows the account's balance.
5. Sign-out removes the account's copy. On the next launch the learner is a guest again.

The Rust code is also type-checked for Windows and macOS from Linux (`cargo check --target x86_64-pc-windows-msvc` and `--target aarch64-apple-darwin`, with `CC_aarch64_apple_darwin=clang`), so the keychain code compiles for both. iOS is checked by the App shell workflow on macOS.

## Found while building the shell

- **Buttons could lose clicks in WebKit.** Buttons shrank slightly while pressed. In WebKit, a pressed effect that puts the button on its own compositing layer (shrinking it, or a filter) made the release land on the page behind it, so nothing happened. The end-to-end test found it on the guest-progress choice; Chromium never showed it. Pressed buttons now change colour only (`src/ui/Button.tsx`). Confirm on Safari and an iPhone.
- **The startup hook saw a different Linux keyring** from the commands, so the first-install check moved into the session commands. It also runs there on every platform, which is simpler.

## Not done yet

The iOS plan, its architecture decision and the App Store path are in [ios-platform-architecture.md](../architecture/ios-platform-architecture.md) and [app-store-release-plan.md](../release/app-store-release-plan.md). Since 2026-04-28 App Store Connect accepts only builds made with Xcode 26; the CI iOS job runs on `macos-26` for that reason.


- **iPhone and iPad:** a run on a device, and the App Store build (the Xcode project exists and builds for the Simulator). Check the first-install check, the safe areas and the on-screen keyboard there.
- **Signing.** macOS needs a Developer ID certificate and notarization for direct downloads, or Mac App Store signing. Windows needs a code-signing certificate, or installers show a SmartScreen warning. Both are product-owner decisions with costs (non-negotiable 7).
- **The bundle identifier** `com.financesandbox.FinanceSandbox` names the data folder and the keychain item. Changing it after a release would strand learners' data and sessions, so confirm it, under a domain the product owner controls, before the first release.
- **Downloads** (the saved-data backup and the account export) use the web view's download. On Linux the file is saved without a prompt. On iPhone and iPad it would land inside the app's container; a share sheet is probably needed there. Check on each platform.
- **WebKit in Playwright.** The Playwright suites still run Chromium only (KNOWN-ISSUES #15). The shell test runs WebKitGTK, which is close to, but not the same as, Safari.
- **Updates.** No auto-updater: the App Store updates the iOS app, and a desktop updater is a later decision (it needs signing keys and a place to host updates).
