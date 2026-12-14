# 05 — UX, UI & Accessibility Direction

## 1. Design ambition

Finance Sandbox should feel like a polished suite of modern financial products connected by a coherent learning experience. The academy provides structure; the simulators provide realism.

Avoid making every screen look like a generic course dashboard. Each financial environment should have its own visual and interaction conventions while sharing typography, spacing, navigation patterns, accessibility behavior, and account identity.

## 2. Experience architecture

### Academy experience

- Clear learning paths and module prerequisites.
- Concise lessons with definitions and worked examples.
- Progress indicators and estimated effort where reliable.
- Guided demonstrations before complex exercises.
- Review and remediation after an attempt.

### Simulation experience

- Persistent account summary and clear simulated-data labels.
- Familiar layouts and workflows for the relevant financial domain.
- Realistic tables, charts, forms, order tickets, and transaction histories.
- Contextual help that does not block the workflow.
- Confirmation and review for consequential actions.
- Ability to undo/reset where the exercise allows it, with transparent rules.

## 3. Example simulated environments

### Brokerage simulator

Portfolio overview, cash and buying power, positions, watchlists, security research, charts, order entry, transaction history, and allocation analytics.

### Banking simulator

Checking and savings accounts, account activity, transfers, deposits, bill payments, recurring payments, credit cards, and savings goals.

### Trading workstation

Market overview, quote panels, candlestick charts, order book concepts, order ticket, open positions, risk measures, and trade history.

### Real-estate workspace

Property comparison, financing assumptions, mortgage calculator, operating expenses, rental income, cash-flow projections, and sensitivity analysis.

### Financial modeling workstation

Financial statements, spreadsheet-like inputs, formulas, model outputs, valuation assumptions, and presentation-ready summaries.

These are original simulated interfaces inspired by common industry patterns, not replicas using third-party trademarks or proprietary assets.

## 4. Interaction and animation principles

Use motion to clarify state and provide feedback, not as decoration that competes with financial information.

Good uses:
- Hover and focus states that clarify interactive controls.
- Click feedback and confirmation transitions.
- Loading and data-refresh indicators.
- Enter/exit transitions between simulation panels.
- Smooth but restrained chart transitions when values change.
- Guided highlights that direct attention to a control.
- Progress and achievement feedback that respects user preferences.

Avoid:
- Animations that obscure values or delay critical tasks.
- Motion that triggers unexpectedly while scrolling.
- Excessive number-counting effects that make balances hard to read.
- Flashing, parallax, or rapidly moving content without a clear purpose.

Provide reduced-motion support and ensure all essential information remains available without animation.

## 5. Accessibility baseline

Target WCAG 2.2 AA as a product design and testing goal.

- Full keyboard navigation and visible focus indicators.
- Semantic headings, landmarks, labels, and form instructions.
- Screen-reader-friendly tables, forms, dialogs, and status announcements.
- Sufficient text and non-text contrast.
- Do not use color alone to communicate profit/loss, risk, status, or errors.
- Provide text equivalents and summaries for charts.
- Make chart data available in accessible tables or downloadable structured formats where appropriate.
- Support zoom and responsive reflow.
- Provide clear validation errors and recovery guidance.
- Respect reduced-motion preferences.
- Avoid time limits unless essential; provide extensions or alternatives.
- Ensure drag-and-drop tasks have keyboard and single-pointer alternatives.

## 6. Explanations and guided mode

Every complex concept should have a contextual explanation that can be opened without losing the user's place.

Suggested explanation pattern:
1. **What is this?** A plain-language definition.
2. **Why does it matter?** The real-world significance.
3. **How does it work?** A worked example or formula.
4. **What can go wrong?** Risks, limitations, and common mistakes.
5. **Try it.** A small interactive example.

Guided mode can highlight controls and suggest next steps. Independent mode removes most prompts. Review mode exposes decisions, calculations, and alternative outcomes.

## 7. Data visualization standards

- Label axes, units, time ranges, and data timestamps.
- Distinguish actual historical observations from synthetic scenario data.
- Explain benchmark and comparison choices.
- Use consistent financial number formatting and currency labels.
- Make tables available for detailed values.
- Avoid false precision in forecasts and projections.
- Explain that projections depend on assumptions and are not guarantees.

## 8. Responsive design

A desktop-first approach is appropriate for complex trading and financial modeling workstations, but the platform should remain responsive from the beginning.

- Desktop: multi-panel workspaces, dense tables, chart-plus-detail layouts.
- Tablet: simplified panels, collapsible sidebars, adaptive tables.
- Mobile: lesson consumption, progress, account summaries, simplified exercises, and essential simulation actions.

Do not simply shrink a dense desktop trading terminal onto a phone. Create a mobile-appropriate task flow.

## 9. UX quality measures

- Time to understand the first task.
- Exercise completion and abandonment rates.
- Hint usage and remediation success.
- Error recovery rate.
- Keyboard and screen-reader task completion.
- Learner confidence before and after exercises.
- Mastery retention over time.
- User ability to explain why a financial outcome occurred.
