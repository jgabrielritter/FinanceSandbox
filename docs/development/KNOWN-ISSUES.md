# Known Issues and Limitations

Last updated: 2026-12-14. Items are limitations of the current MVP, not regressions. Each has a suggested resolution.

## Data and accounts

| # | Issue | Impact | Suggested resolution |
|---|---|---|---|
| 1 | No authentication or server. Profile, ledger and progress live in one browser's localStorage. | Clearing site data deletes everything; no cross-device use; no classroom features. | Add a backend behind the existing `SimulationApi` contract (see API-SPECIFICATION §8). |
| 2 | No schema migrations. Stored data with a different `schemaVersion` (or unreadable data) is replaced by a fresh seed; the learner sees a notice and an audit event is recorded, but the old data is not kept for export. | A future schema change would reset learners. | Add versioned migrations before changing `AppState`. |
| 3 | localStorage quota (~5 MB). The full state is rewritten on each change. | Very long use could hit the quota; the write error is surfaced, the in-memory state keeps working. | Server persistence, or IndexedDB with incremental writes. |
| 4 | ~~No first-run onboarding.~~ **Resolved 2026-12-14**: `/welcome` runs once (name, experience, focus, emergency-fund target, learning mode) and can be re-run from Settings. Browsers that already hold saved data from before this change have no setup record, so those learners see setup once; their ledger and progress are untouched. | — | — |

## Financial simulation

| # | Issue | Impact | Suggested resolution |
|---|---|---|---|
| 5 | The profile credit card has no statement cycle: no automatic interest, minimum payment or late fee. | Card behaviour is simplified outside the challenge. | Build with the planned "Credit Cards & Utilization" module. |
| 6 | Savings interest posts monthly as simple interest on the month-end posted balance, not daily-balance compounding. | Small differences from real APY accrual; labelled "simplified" in the transaction description. | Accrue daily, post monthly. |
| 7 | Loan payments and securities trades cannot be reversed (by design; see LEDGER-SPECIFICATION §5). | Learners must post a correcting transaction instead. | Acceptable; revisit if a "correction" flow is needed. |
| 8 | Retirement fund prices are a fixed synthetic observation (Nov 30, 2026) and do not move with the clock. | Investment value is static. | Phase 3 scenario/price engine. |
| 9 | The take-home pay estimate is simplified (single filer, standard deduction, hypothetical 4% state tax, no benefits). | Stated in the UI; not tax advice. | Add filing status, pre-tax deductions and state presets if the curriculum needs them. |
| 10 | The simulation clock only moves forward; the only way back is a reset. | Intended (history is append-only). | — |
| 11 | The dashboard cash-flow chart shows October 2026 with no activity because the seed starts in November. | Cosmetic. | Start the history at the first month with activity. |

## Learning experience

| # | Issue | Impact | Suggested resolution |
|---|---|---|---|
| 12 | ~~An in-progress challenge plan is kept only in page memory.~~ **Resolved 2026-12-14**: plans save automatically as a draft (with the step reached) and are restored on return. Limits: one draft per exercise; drafts live in this browser like all other data (#1); if two tabs edit the same exercise, the last save wins. | — | Revisit with the backend (#1) if cross-device drafts are needed. |
| 13 | The challenge month is fixed (January 2027) and independent of the profile clock. | Intended for comparable attempts; may confuse if not read. | Already labelled; consider stating it on the brief more prominently. |
| 14 | Only one exercise and five lessons exist. Credit, taxes and all non-personal-finance divisions are listed as planned. | Scope of Phase 2 as delivered. | See IMPLEMENTATION-ROADMAP. |
| 17 | Two setup focuses have no lesson of their own yet: "Pay down debt" starts with the trade-offs lesson, and "Start investing" starts with gross vs. net pay (the setup screen says investing arrives in a later phase). | The first recommendation is a reasonable stand-in, not a dedicated path. | Point them at the credit module and the Phase 3 investing path when those exist. |

## Quality and tooling

| # | Issue | Impact | Suggested resolution |
|---|---|---|---|
| 15 | Automated tests run in Chromium only; no testing with real screen readers. | Firefox/Safari and assistive-technology issues could be missed. | Add Firefox/WebKit Playwright projects (needs browser install) and a manual NVDA/VoiceOver pass. |
| 16 | Main JS bundle is about 475 kB (150 kB gzip) because the domain layer ships with the dashboard. | Acceptable on broadband; slower on poor mobile networks. | Split curriculum content and exercise code further. |
