# 06 — Roadmap & Open Decisions

## 1. Recommended delivery strategy

Do not attempt to launch all six financial divisions at once. Establish the shared financial simulation foundation, prove that it can maintain accurate account state, and deliver a focused first learning experience. Expand by reusing the foundation.

## 2. Phased roadmap

### Phase 1 — Product and technical foundation

- Confirm product positioning, audience, and initial learning outcomes.
- Establish brand direction, design system, and application navigation.
- Implement authentication and user profiles.
- Define the virtual financial identity and account model.
- Build the virtual ledger and transaction processor.
- Establish event history, validation, and reset/replay behavior.
- Create the first dashboard and a small design-system component set.

**Exit criteria:** A user can create a simulated account, receive virtual funds, make supported transactions, inspect history, and see reconciled balances.

### Phase 2 — Personal finance simulator

- Checking and savings accounts.
- Income and paycheck scenarios.
- Deposits, transfers, and bill payments.
- Budget and cash-flow exercises.
- Savings goals and emergency-fund scenarios.
- Credit and debt fundamentals.
- Contextual explanations, scoring, and remediation.

**Exit criteria:** A learner can complete a realistic monthly budget and money-management scenario with understandable feedback.

### Phase 3 — Investment simulator

- Brokerage account and holdings.
- Stocks and ETFs.
- Watchlists and security detail pages.
- Simulated market/limit orders.
- Portfolio construction and allocation.
- Historical replay or clearly labeled reference data.
- Performance, fees, and risk explanations.

**Exit criteria:** A learner can build, transact in, and review a diversified virtual portfolio with accurate cash and holdings accounting.

### Phase 4 — Advanced financial environments

- Trading terminal and advanced order mechanics.
- Options and futures education in controlled simulations.
- Real-estate property and mortgage analysis.
- Corporate finance and accounting workstation.
- Retirement and lending experiences.
- Cross-domain account and net-worth effects.

**Exit criteria:** New environments reuse the same identity, account, ledger, and learning services without creating conflicting financial state.

### Phase 5 — Full learning ecosystem

- Complete curriculum across all divisions.
- Reusable exercise authoring and scenario tooling.
- Skill mastery and progression.
- Achievements and completion certificates.
- Cross-discipline capstones.
- Advanced assessment and instructor-ready reporting foundations.

### Phase 6 — Expansion

- Mobile applications or richer mobile experiences.
- Classroom and instructor features.
- Organization and cohort management.
- Multiplayer or competitive challenges with responsible scoring.
- More advanced simulations and content partnerships.

## 3. MVP recommendation

The first public-facing MVP should focus on:

1. User onboarding and a basic financial profile.
2. A virtual cash ledger.
3. Checking and savings accounts.
4. Income, expenses, transfers, and bill payments.
5. A guided budgeting learning path.
6. A small set of realistic exercises.
7. Clear explanations and review history.
8. A dashboard with simulated balances and learning progress.

This proves the core learning loop and the integrity of the shared financial foundation before adding market-data complexity.

## 4. Product decisions still to make

| Decision | Current recommendation | Why it matters |
|---|---|---|
| Positioning | Hybrid academy + realistic simulators | Combines structure with hands-on practice |
| Initial audience | Beginners and intermediate learners; expandable to professionals | Keeps MVP approachable |
| Simulation style | Realistic interfaces with optional learning overlays | Balances authenticity and usability |
| Initial platform | Responsive web application. **Decided 2026-12-15: installed apps for iPhone, iPad, Mac and Windows from one web front end in a native shell, with accounts on our own server** (docs/technical/BACKEND-DECISION.md §0) | Fastest way to validate the experience across devices |
| Virtual money | Persistent profile plus isolated challenge accounts | Supports continuity without making every exercise risky |
| Market data | Historical data plus controlled hypothetical scenarios | Supports both real-world context and repeatable assessment |
| Real-money activity | Out of scope initially | Keeps the product focused on education and simulation |
| Progression | Mastery and process-based scoring | Avoids rewarding reckless risk-taking |

## 5. Additional questions for product discovery

- Should the platform be free, subscription-based, institution-funded, or use a tiered model?
- Should learners choose their own path or follow a recommended curriculum?
- How much of the virtual financial profile should persist between courses?
- Which market-data providers and licensing terms are appropriate?
- Should scenarios be authored manually, generated from templates, or both?
- What level of instructor, classroom, or employer functionality is desirable?
- Which credentials or certificates, if any, would have meaningful external recognition?
- What privacy, retention, and account-deletion policies should apply?

## 6. Risks and mitigations

| Risk | Mitigation |
|---|---|
| Scope becomes too broad | Deliver one domain at a time; reuse core services |
| Inconsistent simulated balances | Central ledger, atomic postings, reconciliation, idempotency |
| Confusing simulated and real data | Persistent labels, timestamps, provenance, explicit scenario modes |
| Market-data licensing issues | Review rights and permitted use before integrating or redistributing data |
| Overly complex interfaces | Guided mode, progressive disclosure, beginner-friendly defaults |
| Gamification encourages risky behavior | Score reasoning, risk controls, and knowledge—not only returns |
| Accessibility gaps | Include accessibility acceptance criteria and testing in every phase |
| Projections imply certainty | Show assumptions, ranges, limitations, and uncertainty |

## 7. Definition of a successful first release

A first release is successful when a new learner can:

- Understand what Finance Sandbox is and that all funds are simulated.
- Start a guided learning path without prior financial knowledge.
- Use a realistic personal-finance interface.
- Complete a budget and cash-flow exercise.
- See account balances and transactions reconcile.
- Understand why their choices produced a particular outcome.
- Review mistakes and successfully retry.
- See progress based on demonstrated learning.

## 8. Immediate next steps

1. Confirm the product decisions in the table above.
2. Define the MVP user stories and acceptance criteria.
3. Create the first information architecture and wireframes.
4. Define the financial ledger and account data model.
5. Prototype the personal-finance simulator before implementing the full platform.
