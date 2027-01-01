# Finance Sandbox 1.0: App Review notes and guideline 3.2.1(viii)

Status: **draft for the owner's approval.** Paste the "Notes" section into App Store Connect > App Review Information > Notes. Contact details for App Review (name, phone, email) come from the owner and are entered only in App Store Connect, never in this repository.

Sign-in required: **No** (leave the demo account fields empty).

## Notes (for App Store Connect)

> Finance Sandbox is an educational financial simulation. All accounts, financial instruments, transactions and prices are fictional and generated on the device. The app does not buy or sell real securities, connect to banks or brokerages, handle real funds, or provide money management services. No account or sign-in is required, and the app makes no network connections, so everything works offline.
>
> To test the app:
> 1. Tap New Game, enter any name and tap Start. Complete the short setup or tap Skip setup.
> 2. Home shows the fictional starting position. Net worth starts below zero because the scenario includes a student loan. A note on the screen explains this.
> 3. Open Investing and choose Retirement plan. Tap a holding, such as SBXT (Sandbox Total Market Index Fund, fictional), then tap Trade.
> 4. Choose Buy, enter 0.01 shares and tap Continue to review the simulated order.
> 5. Confirm by swiping up, or tap the confirmation button below the swipe area (the accessible alternative). The result screen shows the simulated fill.
> 6. Open Learn, open "Gross pay vs. take-home pay" and tap Mark lesson complete.
> 7. Open Money and tap the calendar button (Move the clock) to move the simulated calendar forward 14 days. Payroll, savings interest and scheduled payments post on their simulated dates.
> 8. Optional: on Money, edit a savings goal or the paycheck, or record a card payment with Record.
> 9. On Home, open Plan and practice > Scenarios, choose First Job and tap Start scenario. Each decision shows its effect on a fictional budget. Scenarios never change the main simulation.
> 10. On Home, open Financial tools. The calculators (loans, taxes, retirement and others) work on numbers you enter. Market history replays published historical S&P 500 index data that is bundled in the app; nothing is downloaded.
>
> The app is designed as a classroom-style financial simulation. It does not provide real-world trading, investing, brokerage, banking or money management services, and nothing in it is investment advice.

## Why the app is an educational simulation, not a financial service (guideline 3.2.1(viii))

Guideline 3.2.1(viii) covers apps that facilitate trading in financial instruments or that provide financial services, and it requires those apps to come from licensed institutions. Finance Sandbox does neither. The evidence from the shipping code:

| Claim | Evidence in the build |
|---|---|
| Instruments are fictional | The 7 instruments (SBXT, SBXB, SBXL, SBXI, SBXM, LRKS, MDWB) are defined in `apple/Sources/FinanceDomain/Markets/MarketData.swift` with invented names such as "Sandbox Total Market Index Fund" and "Larkspur Robotics". Investing screens are labelled "Synthetic market data". |
| Prices are generated, not fetched | Prices come from a deterministic generator in the same file, seeded per instrument. The same date always gives the same price. No price feed exists. |
| No real transactions | Orders post to the app's own double-entry ledger in integer cents (`FinanceDomain/Ledger`). There is no payment, brokerage, banking or card API. Money values are labelled "Simulated money". |
| No real accounts | Starting accounts come from a bundled fictional scenario. The app has no field for a real account or card number, and no sign-in. |
| No external services | The app contains no networking code (`URLSession`, sockets and web views are absent; `scripts/apple/verify-release.sh` checks this on every pull request) and no third-party SDKs. The privacy manifest declares no tracking and no data collection. |
| Historical data is bundled, not live | The Market history calculator reads a CSV of monthly index levels, dividends and consumer prices up to September 2026, shipped inside the app (`FinanceDomain/Resources/SP500Shiller.csv`, from Robert Shiller's public data). It can't be traded and isn't updated. Results are labelled historical and "past returns don't predict future ones". |
| Planning tools are calculators | Tax, loan and retirement figures come from stated formulas and the IRS's published 2025 and 2026 figures, with the assumptions shown on screen. Nothing is a personal recommendation. |
| Educational purpose | 15 lessons, 5 learning paths with 10 more, 10 guided scenarios and 3 scored challenges (first paycheck, credit card paydown, diversified portfolio). The app's About screen carries an educational disclaimer. Primary category: Education. |

Acceptance isn't guaranteed. If App Review asks for clarification, reply with the table above, offer a short screen recording of the steps, and point out that nothing can be deposited, withdrawn or sent outside the app.

## Draft reply to a 3.2.1(viii) question

> Thank you for reviewing Finance Sandbox. Finance Sandbox is an educational simulation, and it doesn't facilitate trading in any real financial instrument. All seven instruments in the app are fictional (for example, "Sandbox Total Market Index Fund"), and their prices are generated on the device by a deterministic simulation. They are not connected to any market. The app has no network access and no connection to any bank, brokerage or payment service, and it holds no real money. A learner's "trades" are entries in the app's own simulated ledger, which exists only on their device. Every investing screen is labelled as synthetic data, and the app is listed in Education with a disclaimer that it provides no financial services or advice. We're happy to provide a screen recording or answer any other questions.

## Other review risks checked

| Area | Finding |
|---|---|
| 2.3 Accurate metadata | The listing (v1-app-store-metadata.md) describes only working features. The screenshots come from the real build. |
| 5.1 Privacy | No data is collected. The App Privacy answer is "Data Not Collected" (see v1-release-runbook.md, App Privacy). A privacy policy URL is required even so; the source is `docs/site/privacy.html`. |
| 4.2 Minimum functionality | A native app with substantial offline functionality: ledger, budgeting, investing, lessons and challenges. |
| Age rating | Proposed answers are in v1-release-runbook.md. Simulated investing isn't gambling: there are no wagers, no prizes and no chance-based payouts. |
| Export compliance | Uses only Apple's CryptoKit and CommonCrypto for optional local backups (see v1-release-runbook.md). |
