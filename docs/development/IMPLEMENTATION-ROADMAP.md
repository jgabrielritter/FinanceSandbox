# Implementation Roadmap

Follows the phases in `docs/finance-sandbox/06-Roadmap-and-Open-Decisions.md` §2. Status as of 2026-12-14.

Legend: **Done** = implemented and tested · **Partial** = some items implemented, gaps listed · **Not started**.

## Phase 1 — Product and technical foundation: **Partial**

| Item | Status | Notes |
|---|---|---|
| Positioning, audience, learning outcomes | Done | Recorded in TECHNICAL-ARCHITECTURE §7 and the curriculum. |
| Brand direction, design system, navigation | Done | DESIGN-SYSTEM.md; six-item navigation from doc 02 §3. |
| Authentication and user profiles | Partial | Local profile (name, experience level, focus, learning mode, settings) set in first-run setup at `/welcome`. No authentication or server. |
| Virtual financial identity and account model | Done | Profile, challenge and system scopes; net worth and snapshots. |
| Ledger and transaction processor | Done | LEDGER-SPECIFICATION.md. |
| Event history, validation, reset/replay | Partial | Append-only transactions, audit log, reconciliation, reset. Replay from an event log is not implemented (state is persisted as a snapshot; entries rebuild balances). |
| First dashboard and component set | Done | |

## Phase 2 — Personal finance simulator: **Partial (MVP scope done)**

| Item | Status | Notes |
|---|---|---|
| Checking and savings accounts | Done | Plus cash wallet, credit card, student loan, retirement account in the seed. |
| Income and paycheck scenarios | Done | Recurring payroll; take-home calculator; first-paycheck scenario. |
| Deposits, transfers, bill payments | Done | Plus purchases, card and loan payments, scheduled payments, cancellation, reversals. |
| Budget and cash-flow exercises | Done | Budgeting simulator and the first-paycheck exercise. |
| Savings goals and emergency-fund scenarios | Done | Emergency-fund goal; emergency-fund step and surprise expense in the exercise. |
| Credit and debt fundamentals | Partial | Card and loan mechanics, interest split, debt prioritisation scoring. No dedicated credit lesson module or card statement cycle (KNOWN-ISSUES #5). |
| Contextual explanations, scoring, remediation | Done | Explain overlays, criterion feedback, hints, retry, attempt comparison. |

## Phases 3–6: **Not started**

Listed in the Learn, Simulations and Challenges pages as planned with their phase. The ledger already supports securities trades, dividends, cost basis and realized gains, and the scenario layer has a place for price data, so Phase 3 starts from the shared engine rather than a new app.

## Recommended next tasks (in order)

1. **Persist exercise drafts** (#12).
2. **Credit Cards & Utilization module**: statement cycle, minimum payment, interest charge and utilisation, with a lesson and a short exercise (#5). This also gives the "Pay down debt" setup focus a dedicated lesson instead of the trade-offs lesson.
3. **Schema migrations** and **randomised property tests** for the ledger before any data-shape change (#2).
4. **Backend decision**: authentication, server-side ledger behind the `SimulationApi` contract; prerequisite for classroom features and cross-device use (#1).
5. **Phase 3 preparation**: licensing review for historical market data; design the order/instrument model on top of the existing securities postings.
6. Add Firefox/WebKit to Playwright and run a manual screen-reader pass (#15).

First-run onboarding (formerly item 1) was completed on 2026-12-14; see DEVELOPMENT-LOG.
