# Offline operation architecture

The native app is offline by construction:

* No network entitlement (`com.apple.security.network.client` removed); on macOS the sandbox blocks
  outbound connections.
* No networking code: `FinanceNetworking` was removed; no `URLSession` use in the package or app
  (check: `grep -rn URLSession apple/` returns nothing).
* Market prices are generated on the device by the ported deterministic generator (`MarketData`),
  identical to the TS output. There is no live price feed.
* Lesson content and the starting profile are bundled resources.
* No analytics, crash reporting or tracking SDKs; no third-party runtime dependencies other than
  swift-crypto on Linux test builds.

Every feature therefore works in airplane mode. To verify on hardware: turn on airplane mode, launch,
start a new game, post transactions, advance the clock, create and restore a checkpoint, export and
restore a backup. This has **not** been run on a device yet; see
[../testing/native-apple-testing-plan.md](../testing/native-apple-testing-plan.md).
