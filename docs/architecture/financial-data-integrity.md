# Financial data integrity

How the app keeps figures correct and saves trustworthy.

## Calculation integrity

* Integer cents and basis points everywhere; `Decimal` for compounding; one rounding step to cents.
* Overflow is impossible by construction: inputs are range checked and results above the safe limit
  are refused with a clear message. Dividends also guard share arithmetic with Int128.
* Existing engine semantics are pinned by conformance vectors from the TS engine; new code sits beside
  it. `Payroll` is tested equal to the legacy `TakeHome` for 2025.
* Hand-checked tests cover each calculator, including the 2026 brackets, PMI cut-off, debt strategies
  and goal rounding.
* Every planning result carries a `FigureKind` and its assumptions are shown on screen.

## Sandbox isolation

Tools, what-if models and scenario runs never post to the ledger. A test confirms the ledger, goals and
simulated date stay identical after every planning mutation.

## Save integrity

* The `planning` key is versioned (`PlanningState.version = 1`) and decoded tolerantly: unknown
  fields and unknown Home cards are skipped, missing ones get defaults, and unknown keys are kept on
  write. No document schema bump was needed (still 3).
* Limits: 20 what-if models, 50 scenario runs.
* Scenario runs store choices, not results. Achievements are only awarded if replaying the choices
  reproduces the claim, so an edited save can't forge one (tested).
* All planning mutations go through the audited `AppDocument` mutators and the same SQLite write path
  as the rest of the save (`BEGIN IMMEDIATE`, WAL, `synchronous = FULL`).
* Backups and restores round-trip the planning state (tested).

## Privacy

No accounts, no network calls for any planning feature, nothing logged with amounts or keys. A future
AI assistant must keep its key in the Keychain, send only the figures on the current screen, and never
persist the key or the request in financial records.
