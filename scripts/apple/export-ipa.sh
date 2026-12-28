#!/usr/bin/env bash
# Exports the archive from archive-release.sh as an App Store Connect .ipa (build/export/).
# It does not upload. To upload, open the archive in Xcode's Organizer and choose Distribute App,
# or pass --upload to let xcodebuild upload with the account signed in to Xcode. Uploading sends
# the build to Apple; only the account owner should decide to do it.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
ARCHIVE="$ROOT/build/FinanceSandbox.xcarchive"
[ -d "$ARCHIVE" ] || { echo "No archive at $ARCHIVE. Run scripts/apple/archive-release.sh first." >&2; exit 1; }
destination=export
[ "${1:-}" = "--upload" ] && destination=upload
options="$ROOT/build/ExportOptions.plist"
cat > "$options" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>method</key><string>app-store-connect</string>
  <key>destination</key><string>$destination</string>
  <key>signingStyle</key><string>automatic</string>
  <key>uploadSymbols</key><true/>
  <key>manageAppVersionAndBuildNumber</key><false/>
</dict>
</plist>
PLIST
xcodebuild -exportArchive -archivePath "$ARCHIVE" -exportPath "$ROOT/build/export" \
  -exportOptionsPlist "$options" -allowProvisioningUpdates
ls -la "$ROOT/build/export"
