# Financial parity test plan

The TypeScript engine (`src/domain`) is the reference. Swift must produce identical results.

## How it works

1. `src/domain/testing/swiftVectors.test.ts` runs scenarios through the TS engine and writes JSON
   vectors to `apple/Tests/ConformanceTests/Vectors/` (with `WRITE_SWIFT_VECTORS=1`). Without the
   variable it checks that the committed vectors are still what TS produces, so a TS rule change
   fails `npm test` until the vectors are regenerated.
2. `apple/Tests/ConformanceTests` replays the same inputs in Swift and compares every value.

## Coverage today

| Area | Vector file | Swift suite | What is compared |
|---|---|---|---|
| Money parsing, formatting, rounding, interest | `money.json` | MoneyConformance (5) | every case |
| Calendar dates | `dates.json` | DateConformance (2) | every case |
| Ledger fingerprint | `fingerprint.json` | FingerprintConformance | hash of a full ledger |
| Banking, cards, loans, clock (statements, interest, late fees, payroll) | `ledger-scenario.json` | LedgerScenarioConformance (4) | every step's outcome and final state |
| Calculators | `calculators.json` | CalculatorConformance (3) | every case |
| Starting profile | `profile-seed.json`, `InitialState.json` | SeedConformance | full document |
| Document upgrades v1→v3, unknown keys | `documents.json` | DocumentConformance (3) | full documents |
| Market prices (7 instruments, every trading day), quotes, payout calendar | `markets.json` | MarketConformance (3) | every close |
| Investing: orders, fills, settlement, distributions, rebalancing, portfolio, value history | `investing.json` | InvestingConformance (5) | every step, final ledger and investing state |

Mutation checks were run on the investing port (payout day, PRNG constant): both made the suite fail.

## Not yet covered (engine not ported)

Learning progress and recommendations, exercise scoring (First Paycheck, Card Paydown, Portfolio),
first-run setup. Each needs a TS vector scenario before its Swift port is called verified.

## Commands

```sh
npx vitest run src/domain/testing/swiftVectors.test.ts                       # check
WRITE_SWIFT_VECTORS=1 npx vitest run src/domain/testing/swiftVectors.test.ts # regenerate
cd apple && swift test --filter Conformance
```
