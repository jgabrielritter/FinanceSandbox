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

### Phase 5: learning, exercises, progress and the dashboard learning path

* `LearningCatalog.json` generated from the TS curriculum and content: one source for lessons, checks,
  explanations, skills and exercise definitions.
* Swift ports of First Paycheck, Card Paydown and the portfolio challenge (validation, summaries,
  outcomes, scoring, comparison, previews), learning state, progress, achievements, recommendations
  and drafts. Each is checked against golden vectors written by `learningVectors.test.ts`.
* Learning operations on the save document (start and complete lessons, answer checks, submit
  attempts, save and discard drafts, milestones), tested through `FinanceStore`.
* `LearningRoute` maps every catalogue and recommendation link to a native screen; tested on all links.
* SwiftUI: Learn, lesson (blocks, knowledge check, take-home and payoff calculators, explanations),
  the three exercise screens with autosaved drafts, attempt history and comparison, My progress, and
  the dashboard's learning path, recommendations and skills. Not compiled.

### Phase 6: investing screens, first-run setup, categories and settings

* Save operations in `FinancePersistence`: settings, profile, first-run setup (complete and skip),
  custom budget categories, and the investing actions (open brokerage, place and cancel orders,
  targets, rebalance, watchlist) with the web app's audit lines and first-order milestone.
  13 new tests, including saving through the profile database and mutation checks.
* SwiftUI: investing (account switch, summary, value over time, holdings, allocation, observations,
  target mix and rebalancing, orders, markets with watchlist, security detail, order ticket with
  review step, transfers and plan contributions), first-run setup and "Run setup again", Settings
  (profile, learning mode, transaction review, theme, motion, text size, applied app-wide), custom
  categories on the Budget screen, and guided explanations on accounts, cards and the budget.
* UI tests updated for the setup sheet and the More list; a setup test added. Not run.

### Commands and results

| Command | Result |
|---|---|
| `cd apple && swift test` | 102 tests in 29 suites passed (after Phase 6) |
| `npx vitest run src/domain/testing/swiftVectors.test.ts` | 10 passed |
| `npm run typecheck` / `npm run lint` | clean |
| `swiftc -typecheck App/Sources/App/AppModel.swift` (against package modules) | no errors |

### Not done / not run

* SwiftUI never compiled; no simulator, Mac or device runs.
* Every app screen is written but uncompiled; no simulator, Mac or device run.
* Owner decisions open: bundle id, team, minimum OS, export compliance, server retirement.
