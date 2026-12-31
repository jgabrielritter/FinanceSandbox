// swift-tools-version: 6.0
//
// Shared Swift code for the native Finance Sandbox app on iPhone, iPad and Mac.
// Everything here builds and tests on Linux too (no SwiftUI, no UIKit), so the
// financial engine and the save system can be checked without a Mac. The SwiftUI
// app target lives in apple/App and is generated into an Xcode project by XcodeGen
// (see apple/README.md).
//
// The app is local-only: there is no networking module. Saves stay on the device.
import PackageDescription

let package = Package(
    name: "FinanceSandboxKit",
    platforms: [
        // Int128 (exact intermediate products in interest maths) and Synchronization need these releases.
        .iOS(.v18),
        .macOS(.v15),
    ],
    products: [
        .library(name: "FinanceDomain", targets: ["FinanceDomain"]),
        .library(name: "FinancePersistence", targets: ["FinancePersistence"]),
        .library(name: "FinanceStore", targets: ["FinanceStore"]),
        .library(name: "FinancePresentation", targets: ["FinancePresentation"]),
    ],
    dependencies: [
        // Apple's CryptoKit API for Linux, used only where CryptoKit itself is missing.
        .package(url: "https://github.com/apple/swift-crypto.git", "3.0.0"..<"5.0.0"),
    ],
    targets: [
        // Pure financial rules. Foundation only; no UI, storage or networking.
        .target(name: "FinanceDomain", resources: [.copy("Resources/LearningCatalog.json"), .copy("Resources/SP500Shiller.csv")]),
        // The saved document format, schema versions and upgrades, export files.
        .target(name: "FinancePersistence", dependencies: ["FinanceDomain"]),
        // The system SQLite library (part of the iOS and macOS SDKs; libsqlite3 on Linux).
        .systemLibrary(name: "CSQLite", providers: [.apt(["libsqlite3-dev"])]),
        // Player profiles, the per-profile SQLite database, checkpoints and encrypted backups.
        .target(
            name: "FinanceStore",
            dependencies: [
                "FinanceDomain", "FinancePersistence", "CSQLite",
                .product(name: "Crypto", package: "swift-crypto", condition: .when(platforms: [.linux])),
            ]
        ),

        // Presentation logic for the app's design system: theme tokens, accent colours, the U.S. exchange
        // calendar for the Market Adaptive appearance, chart ranges, portfolio totals, search, trade
        // amounts and the swipe confirmation. No SwiftUI, so it is tested on Linux with the engine.
        .target(name: "FinancePresentation", dependencies: ["FinanceDomain"]),

        .testTarget(name: "FinanceDomainTests", dependencies: ["FinanceDomain"]),
        .testTarget(name: "FinancePresentationTests", dependencies: ["FinancePresentation", "FinanceDomain", "FinancePersistence"]),
        // Golden vectors produced by the TypeScript engine (src/domain/testing/swiftVectors.test.ts).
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
        .testTarget(
            name: "FinanceStoreTests",
            dependencies: ["FinanceStore", "FinancePersistence", "FinanceDomain"],
            resources: [.copy("Fixtures")]
        ),
    ],
    swiftLanguageModes: [.v6]
)
