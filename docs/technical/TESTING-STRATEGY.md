# Testing Strategy

Status: implemented. All suites below pass on the committed code (see `docs/development/DEVELOPMENT-LOG.md` for the latest recorded run).

## 1. Commands

```bash
npm run typecheck     # tsc -b --noEmit (app, tests, e2e, config)
npm run lint          # ESLint incl. jsx-a11y and project rules
npm test              # Vitest: unit + integration + UI + axe (jsdom)
npm run test:e2e      # Playwright: builds, serves, runs desktop + mobile
npm run build         # production build
npm run check         # typecheck + lint + test + build
```

Playwright uses the preinstalled Chromium; `@playwright/test` is pinned to 1.63.0 and an npm override pins `playwright-core` to the same version for `@axe-core/playwright`.

## 2. Layers

| Layer | Where | What it proves |
|---|---|---|
| Money & dates | `src/domain/core/*.test.ts` | Integer-cent parsing/formatting, round-half-even, interest, allocation sums, calendar arithmetic |
| Ledger | `src/domain/ledger/ledger.test.ts` | Balanced-entry enforcement, atomic failure, natural-sign balances, pending/available, voided pending items, idempotency (duplicate vs. conflict), scope isolation, reconciliation detecting tampered projections and tampered entries, projection rebuild, running balances |
| Processor | `src/domain/ledger/processor.test.ts` | Every command's entries and rules: overdraft, credit limit, overpayment, loan interest accrual and principal split, scheduled payments (pending, available-balance impact, settle, cancel), reversals that would overdraw, securities buy/sell with cost basis and realized gain, and a long deterministic command sequence that keeps the trial balance at zero |
| Finance calculations | `paycheck/takeHome.test.ts`, `lending/amortization.test.ts` | Take-home pay for $65,000 against hand-checked figures; level payment and schedule totals |
| Seed | `scenarios/profileSeed.test.ts` | The fictional seed posts through the processor, reconciles, and produces the documented balances |
| Drafts & plan validation | `learning/drafts.test.ts` | Plan validation accepts complete and empty plans and returns a clean copy; rejects fractional, negative or oversized amounts, missing or unknown categories, too many or duplicate custom lines, bad groups, out-of-range targets, unknown questions or options, overlong rationale and excess hints; draft building, content comparison and load-time sanitising (outdated version, damaged plan, retired exercise) |
| Exercise | `learning/exercises/firstPaycheck.test.ts` | Month simulation outcomes for balanced, no-buffer and deficit plans; challenge isolation; evaluation scores, level caps and feedback |
| Service | `src/services/simulationApi.test.ts` | API commands, validation without state change, persistence and restore, idempotent retries, projection repair and refusal of tampered history, clock advance (payroll, settlement, interest), ledger-derived budget actuals, challenge isolation, lesson progress and recommendations, reversal, reset, export, onboarding (choices applied, focus-first recommendations, invalid input leaves state unchanged, blank name, idempotent skip, what reset keeps), drafts (save and restore after reload, no write for unchanged content, invalid drafts and plans rejected without state change, submission clears the draft atomically, discard, outdated drafts dropped on load, data from before drafts loads, reset clears drafts) |
| UI integration | `src/app/app.test.tsx` | Full app with real routes and API: dashboard, navigation, transfer with review step, overdraft error, ledger entries dialog, budget edit and copy, lesson check/completion, full challenge run, settings → document attributes |
| Draft UI | `src/features/challenges/drafts.test.tsx` | Autosave only after a plan change, flush on leaving the page, restore with step and values, Challenges "Continue your plan", submission clears the draft and nothing recreates it, confirm before discarding or replacing a draft, viewing an older attempt and returning to the draft, axe on the restored notice and the dialog |
| Onboarding UI | `src/features/onboarding/onboarding.test.tsx` | First-run redirect keeps the requested page; full setup applies every choice and opens the focus lesson; skip continues to the requested page; re-running from Settings can be cancelled without changes; axe on every setup step |
| Accessibility (jsdom) | `src/app/app.test.tsx` | axe-core on 11 routes (colour contrast excluded: needs layout) |
| End-to-end | `e2e/app.spec.ts` (desktop 1440×900, Pixel 7) | axe WCAG 2.0/2.1/2.2 A+AA on 11 routes including colour contrast and on every first-run setup step; first-run redirect, setup persisted across reload, deep link kept when setup is skipped; an unsubmitted challenge plan survives an immediate reload and is offered on Challenges and the dashboard; dark-theme contrast; navigation incl. mobile drawer; transfer persists across reload and reconciles; challenge flow; skip link and keyboard dialog; no horizontal overflow on any page |

## 3. Principles

- Financial expectations are hand-computed in the test, not derived from the code under test.
- Tests use an injected clock and the in-memory repository; nothing depends on the real date.
- UI tests drive the interface the way a learner would (labels and roles), then assert on ledger state through the API.
- E2E accessibility scans wait for entrance animations to finish so contrast is measured on the final rendering.

## 4. Not covered yet

- Visual regression snapshots (screenshots are reviewed manually during development).
- Screen-reader testing with real assistive technology (NVDA, VoiceOver). axe and semantic checks are not a substitute.
- Browsers other than Chromium.
- Randomised property tests with shrinking (the current long-sequence test is fixed and deterministic). Recommended next.
