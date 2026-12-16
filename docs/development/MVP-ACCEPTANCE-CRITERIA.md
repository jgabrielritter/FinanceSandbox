# MVP Acceptance Criteria

Each criterion comes from the supplied documents (doc 06 §3 MVP and §7 "successful first release") or the build brief. "Evidence" names the test or page that demonstrates it. Status as of 2026-12-14.

## Successful first release (doc 06 §7)

| A learner can… | Status | Evidence |
|---|---|---|
| Understand what Finance Sandbox is and that all funds are simulated | Met | Simulation notice on every page; specimen stamp on net worth; "Simulated" tags; challenge accounts labelled isolated. `app.test.tsx` checks the notice. |
| Start a guided learning path without prior knowledge | Met | First-run setup ends on a recommended first lesson for the chosen focus; Learn → Managing Your First Paycheck; guided mode default for new learners; dashboard "Current learning path". |
| Use a realistic personal-finance interface | Met | Banking simulator (`/simulations/banking`) with accounts, posted/available/pending balances, activity, transfers, bills. |
| Complete a budget and cash-flow exercise | Met | `/challenges/first-paycheck`; e2e "the first-paycheck challenge runs…" on desktop and mobile. `/challenges/card-paydown` adds a three-statement debt exercise (e2e "the card paydown challenge runs…"). |
| See account balances and transactions reconcile | Met | Settings → "Ledger verified"; ledger entries dialog shows balanced debits/credits; e2e transfer test checks reconciliation after reload. |
| Understand why choices produced an outcome | Met | Criterion feedback, month timeline with explanations, consequences. |
| Review mistakes and successfully retry | Met | Attempt history, "Revise this plan", side-by-side comparison. Unsubmitted plans are saved as drafts and restored on return (`drafts.test.tsx`, e2e draft reload test). |
| See progress based on demonstrated learning | Met | My Progress: skills from evidence, achievements earned by actions. |

## MVP scope (doc 06 §3)

| Item | Status | Notes |
|---|---|---|
| 1. User onboarding and a basic financial profile | Met | First-run setup at `/welcome` (name, experience, focus, emergency-fund target, guided/independent mode) shows the fictional starting accounts; the chosen focus becomes the first dashboard recommendation. `onboarding.test.tsx`, `simulationApi.test.ts`, e2e "onboarding: …" on desktop and mobile. |
| 2. A virtual cash ledger | Met | |
| 3. Checking and savings accounts | Met | |
| 4. Income, expenses, transfers, bill payments | Met | |
| 5. A guided budgeting learning path | Met | Five lessons, each with a knowledge check; four link to practice in a simulator. A second module, Credit Cards & Utilization, adds three lessons. |
| 6. A small set of realistic exercises | Met | Two full exercises (Managing Your First Paycheck; Pay Down a Credit Card), both with drafts, scoring, retry and comparison. The banking and budgeting simulators act as open practice, and the profile card now has real statements. |
| 7. Clear explanations and review history | Met | Explain overlays, transaction detail, attempt history, audit log in export. |
| 8. Dashboard with simulated balances and learning progress | Met | |

## Build brief requirements

| Requirement | Status | Evidence |
|---|---|---|
| Integer-cent money, balanced double-entry, atomic posting | Met | `ledger.test.ts`, `processor.test.ts` |
| Idempotency, reconciliation, pending vs. posted, principal/interest split, compensating reversals | Met | Same |
| UI never calculates authoritative balances | Met | ESLint `no-restricted-imports` on UI folders; all values come from selectors |
| Persistent profile vs. isolated challenge accounts | Met | Ledger scope rules; `simulationApi.test.ts` isolation test; UI test confirms profile balance unchanged after a challenge |
| Saved data survives app updates | Met | Versioned upgrades on load with a backup of the earlier copy; newer-version data is never overwritten (`migrations.test.ts` against real data from an earlier release, `simulationApi.test.ts`, `savedData.test.tsx`, e2e) |
| No real money, no real bank or brokerage connections, no paid APIs | Met | No external data dependencies. A guest-only build makes no network requests. A build with accounts (`VITE_API_URL`) talks only to Finance Sandbox's own server, and its Content Security Policy blocks every other host (APP-SHELL.md). The server's only outside call is the sign-in email provider (not yet chosen). Updated 2026-12-16 (Phase 2.5) |
| Dashboard: balances, net worth, monthly income/expenses, available cash, savings progress, recent activity | Met | |
| Budgeting: income, allocations, custom categories, savings targets, utilization, cash flow, planned vs. actual | Met | Savings targets are budget savings lines plus the emergency-fund goal |
| First-paycheck module ($65,000; gross vs. net; allocations; consequences; no universal lifestyle) | Met | |
| Evaluation: completeness, surplus/deficit, savings, prioritization, trade-off explanation; feedback, retry, compare | Met | `firstPaycheck.test.ts` |
| WCAG 2.2 AA, keyboard, reduced motion | Met for automated checks | axe on all routes (jsdom + real browser, light and dark); keyboard e2e; reduced-motion setting. Manual screen-reader testing not done (KNOWN-ISSUES #15). |
| Responsive desktop and mobile | Met | Playwright desktop 1440×900 and Pixel 7, including overflow check |
| Unit, integration, UI, a11y, typecheck, lint, build | Met | See DEVELOPMENT-LOG |
