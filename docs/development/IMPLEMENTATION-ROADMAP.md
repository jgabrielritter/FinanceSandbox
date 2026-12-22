# Implementation Roadmap

> **2026-12-22: the order of work from here is set by the [Swift migration roadmap](swift-migration-roadmap.md)** (native app for iPhone, iPad and Mac), with the [iOS-first roadmap](../roadmap/ios-first-development-roadmap.md) for the React app in the meantime. iPhone and iPad are now the primary platforms; the trading workstation and later divisions move after the mobile release. This page stays as the record of what each original phase delivered.

Follows the phases in `docs/finance-sandbox/06-Roadmap-and-Open-Decisions.md` §2. Status as of 2026-12-21.

Legend: **Done** = implemented and tested · **Partial** = some items implemented, gaps listed · **Not started**.

## Phase 1 — Product and technical foundation: **Partial**

| Item | Status | Notes |
|---|---|---|
| Positioning, audience, learning outcomes | Done | Recorded in TECHNICAL-ARCHITECTURE §7 and the curriculum. |
| Brand direction, design system, navigation | Done | DESIGN-SYSTEM.md; six-item navigation from doc 02 §3. |
| Authentication and user profiles | Partial | Local profile (name, experience level, focus, learning mode, settings) set in first-run setup at `/welcome`. Accounts are built from the server to the screens: email-code sign-in, guest import, sync with an offline outbox, sign-out and account deletion (BACKEND-DECISION.md). In the installed app (Tauri 2, `src-tauri/`), the session is in the OS keychain and the simulations are in files. Waiting on the iPhone and iPad build, signing, an email provider and hosting before real learners can use them. |
| Virtual financial identity and account model | Done | Profile, challenge and system scopes; net worth and snapshots. |
| Ledger and transaction processor | Done | LEDGER-SPECIFICATION.md. |
| Event history, validation, reset/replay | Partial | Append-only transactions, audit log, reconciliation, reset; property tests check the ledger rules over generated action sequences. Saved data is versioned and upgraded on load, with a backup of the earlier copy (DATA-MODEL §7). Replay from an event log is not implemented (state is persisted as a snapshot; entries rebuild balances). |
| First dashboard and component set | Done | |

## Phase 2 — Personal finance simulator: **Partial (MVP scope done)**

| Item | Status | Notes |
|---|---|---|
| Checking and savings accounts | Done | Plus cash wallet, credit card, student loan, retirement account in the seed. |
| Income and paycheck scenarios | Done | Recurring payroll; take-home calculator; first-paycheck scenario. |
| Deposits, transfers, bill payments | Done | Plus purchases, card and loan payments, scheduled payments, cancellation, reversals. |
| Budget and cash-flow exercises | Done | Budgeting simulator and the first-paycheck exercise. |
| Savings goals and emergency-fund scenarios | Done | Emergency-fund goal; emergency-fund step and surprise expense in the exercise. |
| Credit and debt fundamentals | Done | Card and loan mechanics, interest split, debt prioritisation scoring. "Credit Cards & Utilization" module: statement cycle on the profile card (minimum payment, interest on the average daily balance, grace period, late fee, utilization), three lessons with a payoff projection, and the "Pay Down a Credit Card" exercise. Simplifications: KNOWN-ISSUES #18–#20. |
| Contextual explanations, scoring, remediation | Done | Explain overlays, criterion feedback, hints, retry, attempt comparison. |

## Phase 3 — Investment simulator: **Done (core scope)**

See [INVESTING.md](../technical/INVESTING.md).

| Item | Status | Notes |
|---|---|---|
| Brokerage account and holdings | Done | Opened by the learner, funded by transfer; holdings at the latest close, cost basis, unrealized and realized gains. |
| Stocks and ETFs | Done | Seven fictional instruments: index funds, a bond fund, a money market fund and two single companies. |
| Watchlists and security detail pages | Done | Starred watchlist; a page per instrument with a 1-month to 1-year chart and facts. |
| Simulated market/limit orders | Done | End-of-day fills, weekend queueing, 60-day limit expiry, cash and shares held back for open orders, rejection when they are gone. |
| Portfolio construction and allocation | Done | Allocation by asset class and observations; the "Build a Diversified Portfolio" challenge (allocation to a risk profile, a market drop, rebalancing). A target mix and one-step rebalancing for the brokerage account and the retirement plan (2026-12-22). |
| Historical replay or clearly labeled reference data | Done | Synthetic, labeled data only, generated deterministically; no data licence needed. |
| Performance, fees, and risk explanations | Done | Seven lessons in two modules with knowledge checks; explanations for order types, diversification, expense ratios, gains, dividends and allocation; dividends and money market interest; account value over time against money added, with a time-weighted return (2026-12-22). |

## Phases 4–6: **Not started**

Listed in the Learn, Simulations and Challenges pages as planned with their phase.

## Recommended next tasks (in order)

1. **The shell on Apple devices and Windows**, on a Mac with Xcode: `tauri ios init`, a run on an iPhone and an iPad, a WebKit Playwright project, downloads on each platform, and the bundle identifier and signing decisions (#15, #26, #31–#33; [APP-SHELL.md](../technical/APP-SHELL.md), "Not done yet"). Start by running the **App shell** workflow to try the unsigned Mac and Windows builds.
2. **Before real learners**: decide the audience (13+, under 13 or school-managed), an email provider and hosting after a cost review, and a privacy and retention policy (#22, #23, #30).
3. **Phase 4 (trading workstation)**. The Phase 3 follow-ups (retirement plan trading and contributions, target mix and rebalancing, time-weighted return) were done on 2026-12-22. What remains of Phase 3 is optional: payroll contributions to the plan, dividend reinvestment and ex-dividend markdowns (INVESTING.md §8).

First-run onboarding, persistent exercise drafts, the Credit Cards & Utilization module, schema migrations, property tests and the bundle split were completed on 2026-12-14. The backend decision, the API server, the synced client and the sign-in and account screens followed on 2026-12-15, and the Tauri 2 app shell on 2026-12-16. The Phase 3 investing simulator, its lessons and its challenge followed on 2026-12-21; see DEVELOPMENT-LOG.
