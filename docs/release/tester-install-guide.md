# Installing the Finance Sandbox beta

This is the guide to send to beta testers. Until signing is set up (application-identity-and-signing.md), the builds are **unsigned**, so macOS and Windows show a warning the first time. The steps below cover that. Once signed builds exist, delete the "unsigned" steps.

Finance Sandbox is a practice app: all money in it is pretend. You can use it as a guest with nothing to sign up for. Signing in with an email address keeps your progress on more than one device.

## Mac (Apple Silicon: M1 or newer, macOS 13.3 or later)

1. Download `Finance Sandbox_<version>_aarch64.dmg` from the link you were sent.
2. Open the file and drag **Finance Sandbox** into **Applications**.
3. Open it from Applications. *Unsigned builds:* macOS says it cannot check the app. Click **Done**, open **System Settings → Privacy & Security**, scroll down to the message about Finance Sandbox, click **Open Anyway**, and confirm. You only do this once.

Intel Macs are not supported yet.

## Windows (Windows 10 or 11, 64-bit)

1. Download `Finance Sandbox_<version>_x64-setup.exe`.
2. Run it. *Unsigned builds:* Windows SmartScreen says it protected your PC. Click **More info**, then **Run anyway**.
3. Follow the installer. If your PC is missing Microsoft Edge WebView2, the installer downloads it (needs internet).
4. Start Finance Sandbox from the Start menu.

## iPhone and iPad (iOS / iPadOS 16.4 or later)

Through TestFlight, once the app is set up in App Store Connect:

1. Install **TestFlight** from the App Store.
2. Open the invitation email or public link on the device and tap **Accept** or **Install**.
3. Open Finance Sandbox from the Home Screen. TestFlight builds expire after 90 days; TestFlight tells you when a new one is ready.

## Updating

Install the new version over the old one, the same way. Your guest simulation and sign-in are kept, because the app upgrades saved data and keeps a backup of the earlier copy. Desktop apps do not update themselves yet.

Before updating, you can save a copy of your simulation from **Settings → Download backup**.

## Signing in

Enter your email address, then the 6-digit code that arrives by email. If it does not arrive within a couple of minutes, check spam, then ask for a new code. Codes expire after 10 minutes.

## Removing the app and your data

- **Delete your account** (this removes it from the server): Settings → Delete account.
- **Mac:** drag the app from Applications to the Bin. Guest data is in `~/Library/Application Support/<app identifier>`.
- **Windows:** Settings → Apps → Finance Sandbox → Uninstall. Guest data is in `%APPDATA%\<app identifier>`.
- **iPhone and iPad:** press and hold the icon, then Remove App. This removes its data too.

## Reporting a problem

Tell us what you did, what you expected and what happened, plus your device and system version. A screenshot helps. Never send a sign-in code to anyone, including us.
