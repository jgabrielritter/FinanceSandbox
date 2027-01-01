# Finance Sandbox product specification

Finance Sandbox is a local-only finance education and simulation app. It teaches by letting people
try money decisions in a sandbox that behaves like real finances, with no accounts, servers or
subscriptions. This spec covers the enhanced product; the final report says which parts ship now.

## Principles

* Local and offline. Every feature works without a network. No sign-up, no cloud storage.
* One engine. Every figure comes from shared calculators in `FinanceDomain`; screens never do maths.
* Honest numbers. Money is integer cents or `Decimal`. Every result says whether it is deterministic,
  a projection, historical or simulated, and shows its assumptions. No invented data.
* Sandbox isolation. Tools, what-if models and scenarios never touch the learner's ledger.
* Accessible by default: Dynamic Type, VoiceOver summaries for charts, reduced motion respected.

## Navigation

iPhone keeps five tabs (Home, Investing, Money, Learn, Profile). Financial Tools, Scenarios and
Progress open from Home cards. iPad and Mac add them to the sidebar.

## Home

Configurable cards: overview (always shown), investments chart, quick actions, highlights, money,
learning, health score, plan (tools, what-if, scenarios), progress and discovery. People can hide
and reorder cards in Customize Home; new cards appear for existing users automatically.

## Financial tools (14)

Compound interest, retirement, mortgage, loan, debt payoff, budget (50/30/20), savings goal,
investment return, dividend with DRIP, paycheck (2025 and 2026 rules), net worth, inflation,
certificate of deposit (APY, savings comparison, early-withdrawal penalty) and market history
(replays of real S&P 500 history since 1872, plus every holding period of the same length since 1926).
Each validates input, shows assumptions, a summary, a year table or chart where useful, and an
explainer. Using a tool for the first time is recorded for progress.

## What-if models

Long-range projections built from income, spending, debts, savings, investing, retirement and market
assumptions. Start from the sandbox's real figures or from defaults. Save up to 20, rename,
duplicate, delete and compare side by side, with pessimistic, baseline and optimistic cases.

Life events can be placed on a model's timeline: job loss, pay change, a recurring cost (a child,
a move), a one-time expense or a windfall. The model shows what they change against the same plan
without them.

## Scenarios (10)

First job, first apartment, buying a car, market downturn, unexpected expense, paying off debt,
buying a home, retirement planning, starting a business, financial independence. Each is a series
of decisions with explained consequences, measured objectives and a result. Runs are saved,
deterministic and replayable; restarting keeps finished runs.

## Learning paths

Five paths (taxes, borrowing, growing money, retirement, home buying) of short lessons with one
knowledge check each, linked to the calculators and scenarios that practise them. A lesson counts
once its check is answered correctly; progress is derived from the records.

## Spending and income analysis

Totals, savings rate and categories for this month, 3, 6 or 12 months, or year to date, each
compared with the period just before.

## Health score

Six factors with published rules and weights: emergency fund (25), savings rate (20), debt
payments (20), cash-flow stability (15), diversification (10), goal progress (10). Factors without
data are left out rather than guessed. Bands: Strong, Steady, Building, Needs attention. Always shown
with a disclaimer that it is an educational measure, not a credit score.

## Progress and gamification

Points from lessons, exercises, scenarios, tools and achievements; levels every 200 points; seven
planning achievements verified by replaying saved runs. Levels and points can be turned off.

## Later phases (specified, not in this release)

CD and recurring-transfer accounts inside the ledger (they need matching changes in the shared
ledger format), rental property, currency and locale settings, and an optional AI assistant. The
assistant would need network access, which the app guarantees it never uses, so Gabriel decided to
leave it out of this release. If built, it runs only with the learner's own key kept in the Keychain,
sends only the figures on screen, and never stores the key or requests in logs or records.
