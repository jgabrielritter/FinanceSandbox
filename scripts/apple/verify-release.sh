#!/usr/bin/env bash
# Release gate for the native app in apple/. Exits non-zero if any check fails.
#
#   scripts/apple/verify-release.sh            # every check this machine can run
#   scripts/apple/verify-release.sh --quick    # skip the package tests and Xcode builds
#
# On Linux (or a Mac without Xcode) it runs the repository checks and the Swift package tests.
# On a Mac with Xcode 26 and XcodeGen it also builds the Release configuration for iOS devices
# (unsigned), checks the bundle, and runs the static analyzer. It never signs, uploads or needs
# credentials. CI runs the same Xcode steps in .github/workflows/apple-native.yml.
set -uo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
APPLE="$ROOT/apple"
QUICK=0
[ "${1:-}" = "--quick" ] && QUICK=1
failures=0
passed=0
skipped=0

pass() { printf '  \033[32mPASS\033[0m %s\n' "$1"; passed=$((passed + 1)); }
fail() { printf '  \033[31mFAIL\033[0m %s\n' "$1"; failures=$((failures + 1)); }
skip() { printf '  \033[33mSKIP\033[0m %s\n' "$1"; skipped=$((skipped + 1)); }
check() { local name="$1"; shift; if "$@" >/tmp/verify-release.$$ 2>&1; then pass "$name"; else fail "$name"; sed 's/^/       /' /tmp/verify-release.$$ | tail -20; fi; }

echo "Repository checks"

check "Marketing version is x.y.z and the build number is a whole number" bash -c "
  grep -Eq '^    MARKETING_VERSION: \"[0-9]+\.[0-9]+\.[0-9]+\"' '$APPLE/project.yml' &&
  grep -Eq '^    CURRENT_PROJECT_VERSION: \"[0-9]+\"' '$APPLE/project.yml'"

check "No signing material, keys or provisioning profiles are committed" bash -c "
  cd '$ROOT' && ! git ls-files | grep -Ei '\.(p12|p8|pem|key|cer|certSigningRequest|mobileprovision|provisionprofile)$|AuthKey_|Local\.xcconfig$'"

check "No team ID or App Store Connect key is hard-coded in the project" bash -c "
  ! grep -Eq '^FS_DEVELOPMENT_TEAM *= *[A-Z0-9]{10}' '$APPLE/App/Config/Shared.xcconfig' &&
  ! grep -rEq 'ASC_KEY|APP_STORE_CONNECT_API_KEY|-----BEGIN' '$APPLE/project.yml' '$APPLE/App/Config'"

check "Privacy manifest is a valid property list with no tracking" python3 -c "
import plistlib, sys
p = plistlib.load(open('$APPLE/App/Resources/PrivacyInfo.xcprivacy', 'rb'))
assert p['NSPrivacyTracking'] is False and p['NSPrivacyTrackingDomains'] == [] and p['NSPrivacyCollectedDataTypes'] == [], p
reasons = {e['NSPrivacyAccessedAPIType']: e['NSPrivacyAccessedAPITypeReasons'] for e in p['NSPrivacyAccessedAPITypes']}
assert reasons.get('NSPrivacyAccessedAPICategoryUserDefaults') == ['CA92.1'], reasons
"

check "Export compliance key is declared (ITSAppUsesNonExemptEncryption: false)" \
  grep -q 'ITSAppUsesNonExemptEncryption: false' "$APPLE/project.yml"

check "iPhone is portrait only; iPad keeps every orientation" python3 -c "
import re
s = open('$APPLE/project.yml').read()
phone = re.search(r'UISupportedInterfaceOrientations:\n((?:\s+- .*\n)+)', s).group(1).split()
pad = re.search(r'UISupportedInterfaceOrientations~ipad:\n((?:\s+- .*\n)+)', s).group(1).split()
assert [x for x in phone if x != '-'] == ['UIInterfaceOrientationPortrait'], phone
assert len([x for x in pad if x != '-']) == 4, pad
"

check "The app makes no network connections (no URLSession, sockets or web views)" bash -c "
  ! grep -rEn 'URLSession|NWConnection|import Network|WKWebView|CFSocket|URLRequest\(' '$APPLE/App/Sources' '$APPLE/Sources' --include=*.swift"

check "No analytics, advertising or tracking packages" bash -c "
  ! grep -rEiq 'firebase|analytics|amplitude|mixpanel|segment|adjust|appsflyer|branch|admob|facebook|sentry|crashlytics' '$APPLE/Package.swift' '$APPLE/Package.resolved' '$APPLE/project.yml' 2>/dev/null"

check "The app's only package dependency is swift-crypto (Linux builds only)" python3 -c "
import json
pins = json.load(open('$APPLE/Package.resolved'))['pins']
names = sorted(p['identity'] for p in pins)
assert set(names) <= {'swift-crypto', 'swift-asn1'}, names
"

check "App icon images are present" bash -c "
  test -f '$APPLE/App/Resources/Assets.xcassets/AppIcon.appiconset/Contents.json' &&
  ls '$APPLE/App/Resources/Assets.xcassets/AppIcon.appiconset/'*.png >/dev/null"

check "Release builds hide planned learning content" grep -q 'let showsPlannedContent = false' "$APPLE/App/Sources/Features/Learn/LearnView.swift"

check "UI-test hooks are compiled into Debug builds only" python3 -c "
import re, pathlib
for path in pathlib.Path('$APPLE/App/Sources').rglob('*.swift'):
    text = path.read_text()
    for m in re.finditer(r'\"--ui-testing-[a-z-]+\"', text):
        before = text[:m.start()]
        assert before.count('#if DEBUG') > before.count('#endif') or 'showsPlannedContent' in text[max(0, m.start()-200):m.start()], f'{path}: {m.group()} outside #if DEBUG'
"

echo
echo "Swift package tests"
if [ "$QUICK" = 1 ]; then
  skip "swift test (--quick)"
elif command -v swift >/dev/null; then
  if (cd "$APPLE" && swift test 2>&1 | tee /tmp/verify-swift-test.$$ | tail -3); then
    if grep -q "warning:" /tmp/verify-swift-test.$$; then fail "swift test passed with compiler warnings"; grep "warning:" /tmp/verify-swift-test.$$ | sort -u | head; else pass "swift test"; fi
  else
    fail "swift test"
  fi
else
  skip "swift test (Swift is not installed)"
fi

echo
echo "Xcode Release build, bundle and analyzer"
if [ "$QUICK" = 1 ]; then
  skip "Xcode steps (--quick)"
elif ! command -v xcodebuild >/dev/null || ! command -v xcodegen >/dev/null; then
  skip "Xcode steps (needs macOS with Xcode 26 and XcodeGen; CI runs them in apple-native.yml)"
else
  BUILD="$ROOT/build/verify-release"
  check "Xcode is version 26 or later (App Store Connect requirement)" bash -c "xcodebuild -version | head -1 | grep -Eq 'Xcode (2[6-9]|[3-9][0-9])'"
  check "Generate the Xcode project" bash -c "cd '$APPLE' && xcodegen generate"
  check "Release build for iOS devices (unsigned)" bash -c "cd '$APPLE' && xcodebuild build -project FinanceSandbox.xcodeproj -scheme FinanceSandbox -configuration Release -destination 'generic/platform=iOS' -derivedDataPath '$BUILD' CODE_SIGNING_ALLOWED=NO -quiet"
  APP="$BUILD/Build/Products/Release-iphoneos/Finance Sandbox.app"
  check "Bundle has the privacy manifest, icon, version 1.0.0 style keys and iOS 18 minimum" bash -c "
    test -f '$APP/PrivacyInfo.xcprivacy' &&
    /usr/libexec/PlistBuddy -c 'Print :CFBundleIcons:CFBundlePrimaryIcon:CFBundleIconName' '$APP/Info.plist' &&
    /usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' '$APP/Info.plist' | grep -Eq '^[0-9]+\.[0-9]+\.[0-9]+$' &&
    /usr/libexec/PlistBuddy -c 'Print :MinimumOSVersion' '$APP/Info.plist' | grep -q '^18' &&
    test \"\$(/usr/libexec/PlistBuddy -c 'Print :ITSAppUsesNonExemptEncryption' '$APP/Info.plist')\" = false"
  check "Static analyzer reports nothing" bash -c "
    cd '$APPLE' && xcodebuild analyze -project FinanceSandbox.xcodeproj -scheme FinanceSandbox -configuration Release -destination 'generic/platform=iOS' -derivedDataPath '$BUILD-analyze' CODE_SIGNING_ALLOWED=NO > '$ROOT/build/analyze.log' 2>&1 &&
    ! grep -Eq '^/.*(warning|error):' '$ROOT/build/analyze.log'"
fi

rm -f /tmp/verify-release.$$ /tmp/verify-swift-test.$$
echo
echo "Passed: $passed  Failed: $failures  Skipped: $skipped"
[ "$failures" = 0 ]
