# Finance Sandbox enhancement audit

Phase 0 audit of the native app on `main` at `d4027d4` (after PR 16), done before the enhancement work.
Everything below was read from the code or run; nothing is taken from older reports alone.

## What exists

| Area | Where | State at audit |
|---|---|---|
| Ledger and transactions | `FinanceDomain/Ledger` | Double-entry ledger in integer cents, command processor, account rules. Conformance vectors against the legacy TypeScript engine. |
| Money types | `FinanceDomain/Core/Money.swift` | `Cents` (Int, JS safe range), `BasisPoints`, `MoneyMath.applyRatio` with half-even rounding through Int128. |
| Lending | `FinanceDomain/Lending/Amortization.swift` | Monthly level payment schedule (Double used once for the payment). |
| Paycheck | `FinanceDomain/Paycheck/TakeHome.swift` | 2025 federal, FICA and flat state estimate. |
| Investing | `FinanceDomain/Markets` | Orders, portfolio, rebalance, distributions, bundled market data. |
| Credit | `FinanceDomain/Credit` | Card statements and cycles. |
| Budget and goals | `FinanceDomain/Budget`, `FinancePersistence/AppDocument+Goals.swift` | Monthly budget and savings goals. |
| Learning | `FinanceDomain/Learning`, `Resources/LearningCatalog.json` | 14 catalog entries, three interactive exercises (first paycheck, card paydown, portfolio challenge), progress and routes. |
| Saves | `FinancePersistence`, `FinanceStore` | `AppDocument` JSON (schema 3) in SQLite per profile, WAL, integrity checks, checkpoints, encrypted backups, profiles. Unknown top-level keys are kept in `raw`. |
| App | `apple/App` (XcodeGen) | Home, Investing, Money, Learn, Profile tabs; Discover; onboarding; settings; saves. Design and motion systems in `docs/design`. |
| Tests | `apple/Tests` | 168 Swift tests passing on Linux; UI tests on iPhone and iPad in macOS CI. |

## Gaps against the enhancement brief

* No shared planning calculators: no compound growth, mortgage, debt payoff, retirement, dividend or inflation tools.
* Taxes only for 2025, without pre-tax deductions, Medicare surtax or capital gains.
* No what-if modeling, no scenarios, no health score, no achievements beyond lesson progress.
* Home layout fixed; no sidebar entries for tools.
* Analytics periods, historical replay, life events, AI assistant, currency settings: absent.

## Risks found

* The engine's rule semantics are pinned by conformance vectors, so new maths must sit beside it, not change it.
* PR 16 was merged while its macOS checks were still queued; the earlier commit's native run failed. The native result for `main` was not yet known at audit time.
* SwiftUI can't be compiled on Linux, so UI code is only checked by the macOS workflow.
