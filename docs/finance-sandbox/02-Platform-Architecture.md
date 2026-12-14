# 02 — Platform Architecture

## 1. Product structure

Finance Sandbox has three major layers:

1. **Experience layer:** The academy, dashboard, and specialized financial interfaces.
2. **Shared simulation layer:** The user identity, ledger, accounts, transactions, assets, market/scenario mechanics, and validation rules.
3. **Learning layer:** Lessons, exercises, assessment, feedback, mastery, and progression.

The shared simulation layer is the foundation. The six financial divisions should not each invent their own balance or transaction logic.

## 2. High-level system diagram

```mermaid
flowchart TB
  subgraph EXPERIENCE[Experience Layer]
    A[Dashboard & Financial Profile]
    B[Personal Finance UI]
    C[Brokerage UI]
    D[Trading Terminal]
    E[Real Estate Workspace]
    F[Corporate Finance Workstation]
    G[Banking & Retirement UI]
    H[Learning Academy]
  end

  subgraph SIM[Shared Simulation Services]
    I[User Financial Identity]
    J[Virtual Ledger]
    K[Account Service]
    L[Transaction Processor]
    M[Asset & Holdings Service]
    N[Market & Scenario Engine]
    O[Rules & Validation]
  end

  subgraph LEARN[Learning Services]
    P[Curriculum & Lessons]
    Q[Exercise Builder]
    R[Evaluation & Feedback]
    S[Mastery & Progression]
  end

  subgraph DATA[Data & Operations]
    T[Market / Reference Data]
    U[Scenario Library]
    V[User Progress Store]
    W[Audit & Event History]
  end

  EXPERIENCE <--> SIM
  SIM <--> LEARN
  SIM <--> DATA
  LEARN <--> DATA
```

## 3. Main application navigation

Recommended primary destinations:

- **Dashboard:** Virtual financial overview, current learning paths, recent activity, and recommended exercises.
- **Learn:** Curriculum, lessons, definitions, demonstrations, and guided learning paths.
- **Simulations:** Entry points into the banking, brokerage, trading, real estate, and corporate finance environments.
- **Challenges:** Standalone assignments, scenario-based tasks, and assessments.
- **My Progress:** Skill levels, mastery, achievements, performance history, and completed work.
- **Settings & Account:** Profile, accessibility preferences, simulation preferences, privacy, and account controls.

## 4. Dashboard information architecture

The dashboard should surface:

- Total simulated net worth and a clear simulated-data label.
- Cash and account balances.
- Investments, liabilities, and asset allocation where applicable.
- Current learning paths and next recommended lessons.
- Recent transactions and simulation activity.
- Skill development and completed exercises.
- Suggested challenges based on demonstrated knowledge.

The dashboard should not overwhelm a beginner with every metric at once. Use progressive disclosure and let users customize what they see.

## 5. Core user journey

```mermaid
flowchart TD
  A[Create Account] --> B[Choose Experience Level / Diagnostic]
  B --> C[Select Learning Path]
  C --> D[Complete Lesson]
  D --> E[View Interactive Demonstration]
  E --> F[Enter Simulation]
  F --> G[Receive Virtual Funds or Scenario Accounts]
  G --> H[Complete Exercise]
  H --> I[Review Outcome and Explanation]
  I --> J{Concept Demonstrated?}
  J -->|Not yet| K[Hint, Remediation, or More Practice]
  K --> H
  J -->|Yes| L[Update Mastery]
  L --> M[Unlock Next Exercise or Cross-Domain Challenge]
```

## 6. Cross-domain continuity

The long-term product advantage is interconnected financial consequences. Examples:

- A salary deposit increases cash and monthly income in the personal-finance workspace.
- A brokerage purchase reduces available cash and increases investment holdings.
- A dividend creates a cash or reinvestment event according to the account settings.
- A property purchase changes cash, debt, assets, recurring costs, and net worth.
- A loan payment reduces cash and liability, with principal and interest treated separately.
- Retirement contributions affect take-home pay, retirement assets, and long-term projections.

Some exercises should be isolated to prevent a beginner's mistakes from affecting their entire profile. The product should clearly distinguish **persistent profile accounts** from **challenge-specific accounts**.

## 7. User modes

- **Guided mode:** Step-by-step instructions, tooltips, definitions, hints, and suggested next actions.
- **Independent mode:** Minimal prompts; the user applies knowledge without constant assistance.
- **Review mode:** Replay completed work, inspect decisions, compare alternatives, and read explanations.

Users should be able to switch modes without losing progress.

## 8. Roles to consider later

- Individual learner.
- Instructor or classroom facilitator.
- Organization or program administrator.
- Content author / curriculum editor.
- Platform administrator.

Instructor, classroom, and organization features are later-stage opportunities, not MVP dependencies.
