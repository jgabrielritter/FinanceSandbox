# Swift local-first implementation log

Earlier work (engine port, first app shell): [swift-migration-implementation-log.md](swift-migration-implementation-log.md).

## 2026-12-22

### Investing port (before the local-first brief arrived)

* Ported markets (synthetic price generator, mulberry32), orders, fills, settlement, distributions,
  rebalancing, portfolio views and value history. The simulation clock now processes orders and
  distributions, so it no longer refuses profiles that hold investments.
* TS vectors `markets.json`, `investing.json`; Swift suites MarketConformance and InvestingConformance.
* Mutation checks: changing the payout day or a PRNG constant fails the suites.

### Phase 0: inventory

* [../migration/swift-local-first-migration-inventory.md](../migration/swift-local-first-migration-inventory.md):
  features, data model, account and backend dependency maps, risks, order.

### Phases 1–4: local storage, profiles, checkpoints, backups

* New module `FinanceStore` with the system SQLite library (`CSQLite`).
* One database per profile with ledger tables, constraints and triggers; atomic diff saves; save
  summary; integrity and reconciliation on open; recovery copy; checkpoints with the online backup API;
  safe restore with rollback.
* `.fsbackup` files: AES-256-GCM, PBKDF2-HMAC-SHA256 (600,000 iterations), header as authenticated
  data, per-document SHA-256; legacy React export accepted; restore as new or replace.
* Removed `FinanceNetworking` and its tests.

### Phases 5–8 (app part): start screen and save UI

* `AppModel` rewritten on `ProfileLibrary`/`ProfileSession`: New Game, Continue, Load Game, play,
  quit to start, rename, delete, delete all, recovery, checkpoints, backups, save status (Saved only
  after commit).
* SwiftUI: `StartView`, `NewGameView`, `ProfilesView`, `CheckpointsView`, backup export/import sheets,
  new Settings, save indicator and failure banner, blocked-save screen.
* `project.yml`: app depends on `FinanceStore`; network entitlement and `FS_API_BASE_URL` removed;
  `.fsbackup` type declared. Privacy manifest: nothing collected.
* UI tests rewritten to use a scratch library (`--ui-testing-library`).
* Added persistence edge tests: interrupted write, newer database, duplicate import, duplicate command.

### Commands and results

| Command | Result |
|---|---|
| `cd apple && swift test` | 66 tests in 18 suites passed |
| `npx vitest run src/domain/testing/swiftVectors.test.ts` | 10 passed |
| `npm run typecheck` / `npm run lint` | clean |
| `swiftc -typecheck App/Sources/App/AppModel.swift` (against package modules) | no errors |

### Not done / not run

* SwiftUI never compiled; no simulator, Mac or device runs.
* Learning engine and content, exercises, progress, first-run setup, custom budget categories,
  investing UI, theme/motion/text-size UI.
* Owner decisions open: bundle id, team, minimum OS, export compliance, server retirement.
