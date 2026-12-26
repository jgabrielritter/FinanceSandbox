#!/usr/bin/env bash
# Signed App Store archive. Run on the owner's Mac, signed in to Xcode with the Apple Developer
# account. Nothing secret is read from or written to the repository.
#
#   FS_DEVELOPMENT_TEAM=ABCDE12345 scripts/apple/archive-release.sh
#
# The team ID can also go in apple/App/Config/Local.xcconfig (ignored by git). The bundle ID comes
# from apple/App/Config/Shared.xcconfig (FS_BUNDLE_ID); it must match the App Store Connect record
# and must not change after the first upload. Output: build/FinanceSandbox.xcarchive
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
"$ROOT/scripts/apple/verify-release.sh"
cd "$ROOT/apple"
team="${FS_DEVELOPMENT_TEAM:-}"
if [ -z "$team" ] && [ -f App/Config/Local.xcconfig ]; then
  team="$(sed -n 's/^FS_DEVELOPMENT_TEAM *= *//p' App/Config/Local.xcconfig | tail -1)"
fi
if [ -z "$team" ]; then
  echo "Set FS_DEVELOPMENT_TEAM (the 10-character Apple Developer team ID) or add it to apple/App/Config/Local.xcconfig." >&2
  exit 1
fi
xcodegen generate
xcodebuild archive -project FinanceSandbox.xcodeproj -scheme FinanceSandbox -configuration Release \
  -destination 'generic/platform=iOS' -archivePath "$ROOT/build/FinanceSandbox.xcarchive" \
  FS_DEVELOPMENT_TEAM="$team" -allowProvisioningUpdates
/usr/libexec/PlistBuddy -c 'Print :ApplicationProperties' "$ROOT/build/FinanceSandbox.xcarchive/Info.plist"
echo "Archived: $ROOT/build/FinanceSandbox.xcarchive"
