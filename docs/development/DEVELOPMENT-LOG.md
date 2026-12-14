# Development Log

## 2026-12-14 — Persistent exercise drafts

### Scope

Resolves KNOWN-ISSUES #12: leaving the "Managing Your First Paycheck" exercise no longer loses an unsubmitted plan.

### Work completed

1. **Domain**: `validateFirstPaycheckSubmission` checks the shape and bounds of a plan and returns a clean copy (plans were not validated before; the API now rejects malformed submissions). `ExerciseDraft`, `buildDraft`, `sameDraftContent` and `sanitizeDrafts` in `learning/drafts.ts`. An unsubmitted draft becomes the first dashboard recommendation.
2. **Service**: `saveExerciseDraft` and `discardExerciseDraft`; submission deletes the draft in the same state change; saving unchanged content writes nothing; drafts that no longer match the exercise are dropped on load with an audit event. `LearningState.drafts` is optional, so existing saved data loads without a schema change.
3. **UI**: the exercise page saves 0.6 s after the last change and immediately when the learner leaves the page or closes the tab, shows "Draft saved at …", restores the plan and step on return with a notice, and asks before discarding or replacing a draft ("Start over", "Revise this plan"). Viewing an older attempt keeps the draft, with "Back to your draft". Challenges shows "Continue your plan". Amount fields now stop at $1,000,000 and custom lines at 12, matching the validator.
4. **Tests**: 25 domain tests, 7 service tests, 5 UI tests (including axe on the notice and dialog) and 1 e2e test on desktop and mobile that reloads immediately after typing.

### Decisions

- Drafts live in `AppState` behind `SimulationApi`, not in a separate storage key, so they move to a backend with everything else and are covered by export and reset.
- Changing steps alone does not create a draft; the first change to the plan does. This avoids "Finish your plan" prompts for learners who only read the brief.
- Draft saves are not audited (the audit log is for consequential actions); discards and load-time drops are.

### Problems found and fixed during verification

- The page moved focus to the step heading on first load, which scrolled the restored-draft notice out of view on mobile. Focus now moves only when the step changes (found in the screenshot review).
- A pending autosave could land after a submission and recreate the draft; saves are now blocked from the moment a submission starts (covered by a UI test that waits past the autosave delay).

### Verification results

| Check | Result |
|---|---|
| `npm run check` (typecheck, lint, Vitest, build) | Pass; 13 files, 148 tests passed |
| `npm run test:e2e` (desktop + Pixel 7) | 40 tests passed |

The restored notice, the confirmation dialog and the Challenges card were reviewed in screenshots at 1440×900 and 390×844.

## 2026-12-14 — First-run onboarding

### Scope

Closes doc 06 §3 MVP item 1 and KNOWN-ISSUES #4. A learner with no setup record is routed to `/welcome` before any app page; the page they asked for is kept and offered afterwards.

### Work completed

1. **Domain**: `FocusArea` and focus options (`src/domain/learning/focus.ts`), each naming a first lesson. `computeRecommendations` puts the focus lesson first until it is completed and no longer repeats a lesson in the list.
2. **Service**: `completeOnboarding` and `skipOnboarding` on `SimulationApi`, backed by pure operations with validation, one atomic state change and audit events. A plain reset keeps the learner's choices and goal target; "delete everything" clears them. `selectPlannedEssentials` supplies the 3- and 6-month emergency-fund suggestions from the profile's own budget.
3. **UI**: a five-step setup page outside the app shell (welcome, about you, focus, starting point, learning mode) plus a summary screen with the recommended first lesson. It reuses the existing form, steps, statement and stamp components; focus moves to each step's heading; errors from the API return the learner to the step that caused them. Settings shows the focus and a "Run setup again" link.
4. **Tests**: 4 service tests, 9 UI tests (4 flows plus axe on each of the 5 steps), 2 e2e tests on desktop and mobile (plus `/welcome` in the axe and overflow sweeps); existing tests skip setup through the API or the "Skip setup" button.

### Problems found and fixed during verification

- The summary heading switched to the re-run wording as soon as setup finished, because "is this a re-run" was read live from the profile. It is now captured once when the page opens (caught by the UI test).
- Suggested emergency-fund targets showed cents; they are now rounded to whole dollars.
- The "Your simulated profile" step label was truncated at desktop width; the step is now "Starting point".

### Verification results

| Check | Result |
|---|---|
| `npm run check` (typecheck, lint, Vitest, build) | Pass; 11 files, 111 tests passed |
| `npm run test:e2e` (desktop + Pixel 7) | 38 tests passed |

Every setup step and the summary were reviewed in screenshots at 1440×900 and 390×844.

## 2026-12-14 — Phase 1 foundation and Personal Finance MVP

### Scope

Built from an empty repository using the seven supplied product documents (copied unchanged into `docs/finance-sandbox/`). Delivered Phase 1 (foundation) and the MVP portion of Phase 2 (Personal Finance). Phases 3+ were intentionally not started; they appear in the app as planned with their phase.

### Work completed

1. **Domain layer** (`src/domain`): integer-cent money and basis-point rates with round-half-even; simulation dates; double-entry ledger with validation, atomic immutable posting, idempotency with request fingerprints, pending/posted/voided lifecycle, compensating reversals, balance projection and reconciliation; transaction processor for 15 command types plus reversal; share positions with average cost; financial snapshot, net worth, cash flow and goals; budgets with ledger-derived actuals; take-home pay and amortization; curriculum (6 divisions, 5 authored lessons, 8 explanations); first-paycheck exercise definition, month simulation and evaluation; progress, achievements and recommendations; fictional seed profile built entirely through the processor.
2. **Service layer**: `SimulationApi` as the backend boundary (async `ApiResult`), pure state operations (clock advance, budgets, categories), storage repositories with load-time verification and repair, memoised selectors.
3. **Design system and shell**: "security paper" visual concept with light and dark themes, self-hosted fonts, tokens, 20+ components, three SVG chart types with table views, responsive shell with desktop rail and mobile drawer, simulation notice, skip link, focus management.
4. **Pages**: Dashboard, Learn (division, lesson), Simulations hub, Banking, Budget, Challenges, First Paycheck exercise (6 steps + results + attempt comparison), My Progress, Settings & account, Not found. Feature pages are lazy-loaded.
5. **Tests**: unit, integration, UI integration with axe (jsdom), Playwright end-to-end on desktop and mobile with axe WCAG 2.2 AA scans in light and dark themes.
6. **Documentation**: seven technical documents, four development documents, README.

### Decisions

- In-browser `SimulationApi` + localStorage instead of a backend for the MVP; the API contract is HTTP-ready. Authentication deferred (recorded in KNOWN-ISSUES #1 and the roadmap).
- No chart, state or UI libraries; charts are small accessible SVG components.
- Balances are always derived from entries; nothing stores a balance on an account.
- Loan payments and trades are not reversible by mirror posting (they change side state).
- The `useAppState` hook subscribes to the whole immutable state and derives during render, so selectors may return fresh arrays without render loops.

### Problems found and fixed during verification

- Render loop (React error #185) when a selector returned a new array from `useSyncExternalStore`'s snapshot — fixed by snapshotting the state object and deriving in render (found by the first screenshot pass).
- Charts scaled text with a fixed `viewBox`, producing oversized labels on wide single-category charts — charts now draw at measured container width.
- Simulation notice strip sat outside any landmark (axe `region`) — now a labelled region.
- Exercise step labels overlapped on mobile — collapsed to "Step n of 6" with 24px targets.
- Some domain messages printed bare numbers (e.g. "102.77") — now formatted as currency.
- Saved data from an unsupported version was silently replaced — the learner now sees a notice (with a test).
- `@axe-core/playwright` pulled a newer `playwright-core` than the pinned test runner, breaking types — pinned via npm `overrides`.
- Seed checking balance originally overdrew during November activity — opening balance raised to $2,640.

### Verification results (this commit)

| Check | Result |
|---|---|
| `npm run typecheck` | Pass, 0 errors |
| `npm run lint` | Pass, 0 errors, 0 warnings |
| `npm test` (Vitest) | 10 files, 98 tests passed |
| `npm run build` | Pass; main chunk ≈ 475 kB (150 kB gzip), feature pages split |
| `npm run test:e2e` (Playwright, desktop + Pixel 7) | 32 tests passed |

Screenshots of every page at 1440×900 and 390×844 were reviewed manually during development.

### Next

See IMPLEMENTATION-ROADMAP "Recommended next tasks".
