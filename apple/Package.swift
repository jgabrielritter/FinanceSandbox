// swift-tools-version: 6.0
//
// Shared Swift code for the native Finance Sandbox app on iPhone, iPad and Mac.
// Everything here builds and tests on Linux too (no SwiftUI, no UIKit), so the
// financial engine can be checked in CI without a Mac. The SwiftUI app target
// lives in ../apple/App and is generated into an Xcode project by XcodeGen
// (see apple/README.md).
import PackageDescription

let package = Package(
    name: "FinanceSandboxKit",
    platforms: [
        // Int128 (used for exact intermediate products in interest maths) needs these releases.
        .iOS(.v18),
        .macOS(.v15),
    ],
    products: [
        .library(name: "FinanceDomain", targets: ["FinanceDomain"]),
        .library(name: "FinancePersistence", targets: ["FinancePersistence"]),
        .library(name: "FinanceNetworking", targets: ["FinanceNetworking"]),
    ],
    targets: [
        // Pure financial rules. Foundation only; no UI, storage or networking.
        .target(name: "FinanceDomain"),
        // Saved documents, schema versions, upgrades, backups and the on-device store.
        .target(name: "FinancePersistence", dependencies: ["FinanceDomain"]),
        // The existing Node.js API: typed requests, sessions, the sync outbox.
        .target(name: "FinanceNetworking", dependencies: ["FinanceDomain", "FinancePersistence"]),

        .testTarget(name: "FinanceDomainTests", dependencies: ["FinanceDomain"]),
        // Golden vectors produced by the TypeScript engine (tooling/swift-vectors).
        .testTarget(
            name: "ConformanceTests",
            dependencies: ["FinanceDomain", "FinancePersistence"],
            resources: [.copy("Vectors")]
        ),
        .testTarget(
            name: "FinancePersistenceTests",
            dependencies: ["FinancePersistence", "FinanceDomain"],
            resources: [.copy("Fixtures")]
        ),
        .testTarget(name: "FinanceNetworkingTests", dependencies: ["FinanceNetworking"]),
    ],
    swiftLanguageModes: [.v6]
)
