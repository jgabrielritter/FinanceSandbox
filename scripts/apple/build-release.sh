#!/usr/bin/env bash
# Unsigned Release build for iOS devices, the way an archive compiles it. Needs macOS with Xcode 26
# and XcodeGen. Output: build/release/Build/Products/Release-iphoneos/Finance Sandbox.app
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT/apple"
xcodegen generate
xcodebuild build -project FinanceSandbox.xcodeproj -scheme FinanceSandbox -configuration Release \
  -destination 'generic/platform=iOS' -derivedDataPath "$ROOT/build/release" CODE_SIGNING_ALLOWED=NO -quiet
echo "Built: $ROOT/build/release/Build/Products/Release-iphoneos/Finance Sandbox.app"
