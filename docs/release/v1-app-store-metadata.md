# Finance Sandbox 1.0: App Store listing copy

Status: **draft for the owner's approval.** Character counts were checked against App Store Connect's limits (name 30, subtitle 30, promotional text 170, keywords 100, description 4,000). The copy describes only what version 1.0 does. It names no competitor, bank or broker.

## App information

| Field | Proposed value | Notes |
|---|---|---|
| Name | Finance Sandbox | 15 characters. Availability is checked when the owner creates the App Store Connect record. |
| Subtitle | Learn money by practicing it | 28 characters |
| Version | The enhanced release (planning tools, scenarios, learning paths) ships as 1.0; nothing has been submitted yet | |
| Primary language | English (U.S.) | |
| Primary category | Education | Secondary category: Finance (optional). Education is the honest fit and lowers the chance the app is reviewed as a financial service. |
| Bundle ID | `com.financesandbox.FinanceSandbox` (placeholder) | **Owner decision.** Locked after the first upload. |
| SKU | FINSANDBOX-IOS-1 | **Owner approval** |
| Price | Free | No in-app purchases, no subscriptions |
| Copyright | © 2026 [OWNER LEGAL NAME] | **Owner provides** |
| Support URL | [URL where `docs/site/support.html` is published] | **Owner approves hosting** |
| Privacy Policy URL | [URL where `docs/site/privacy.html` is published] | **Owner approves hosting** |
| Marketing URL | [URL of `docs/site/index.html`] (optional) | |
| Platforms | iPhone and iPad | Mac is a separate post-launch decision (see v1-release-runbook.md) |

## Promotional text (170 of 170)

> Practice budgeting, debt payoff and investing with a fictional paycheck. 14 calculators, 10 life scenarios, real market history, short lessons. No real money, no sign-in.

## Keywords (98 of 100)

```
budget,personal finance,investing,simulator,calculator,retirement,debt,credit,savings,taxes,stocks
```

Apple already indexes the app name and the category, so the keywords leave out "finance", "sandbox" and "education". They contain no brand names.

## Description (about 3,000 of 4,000)

> Finance Sandbox is a safe place to learn how money works by practicing it. Start with a fictional paycheck, a checking and savings account, a credit card, a student loan and a workplace retirement plan, then make real decisions and see what happens.
>
> Everything is simulated. There's no real money, no connection to any bank or brokerage, and no live market data. The investments you trade are fictional, and their prices come from a simulated market built into the app. The Market history calculator uses published historical index data bundled with the app.
>
> LEARN
> • 15 short lessons on take-home pay, budgeting, emergency funds, everyday banking, credit cards and utilization, what you own when you invest, and diversification
> • Five learning paths on taxes, borrowing, growing your money, retirement and buying a home, each linking short lessons to a calculator and a scenario
> • Three scored challenges: manage your first paycheck, pay down a credit card, and build a diversified portfolio
>
> PLAN AND EXPLORE
> • 14 calculators: compound interest, retirement, mortgage, loans, debt payoff (snowball and avalanche), budget, savings goal, investment return, dividends, paycheck and taxes (2025 and 2026 US rules), net worth, inflation, certificates of deposit and market history
> • Market history replays real S&P 500 history since 1872 and shows how every period of the same length has gone, after inflation
> • What-if models: compare plans side by side over decades, and add life events such as a job loss, a raise, a child or an inheritance
> • 10 guided scenarios, from a first job and a first apartment to buying a home, a market downturn and financial independence
> • A financial health score with its rules shown, spending and income by period, achievements and optional levels
>
> PRACTICE
> • Record purchases, deposits, transfers, bills, and card and loan payments
> • Plan a monthly budget and see planned against actual spending
> • Set savings goals that track your real simulated balances
> • Change your fictional job and paycheck
> • Move the simulation calendar forward to get paid, earn interest and receive card statements, including the interest and fees that come with paying late
>
> INVEST, WITHOUT THE RISK
> • Buy and sell fictional funds and companies with market or limit orders, including fractional shares
> • Follow holdings, cost basis, gains and losses, and the account's value over time
> • Every trade shows a review step before you confirm
>
> YOURS, ON YOUR DEVICE
> • No account and no sign-in
> • Works offline
> • Progress saves automatically, with checkpoints you can return to
> • Several profiles, and optional password-protected backup files you control
> • No ads, no analytics, no tracking
>
> DESIGNED FOR EVERYONE
> • Light and dark appearances, seven accent colors, and a Market Adaptive theme
> • VoiceOver, Dynamic Type and Reduce Motion support
> • Built for iPhone and iPad
>
> Finance Sandbox is for education. It doesn't provide financial, investment or tax advice, and it doesn't offer banking, brokerage or money management services.

## Screenshots

Captured by `AppStoreScreenshotTests` on the iOS 26 CI job and exported at full resolution in the `app-store-screenshots` artifact. That job sets the status bar to 9:41 with a full battery and uses `--ui-testing-release-content`, so the screens match what a Release build shows.

| Display | Device in CI | Size | Required |
|---|---|---|---|
| iPhone 6.9-inch | iPhone 17 Pro Max (or the newest Pro Max) on iOS 26 | 1320 × 2868 | Yes. App Store Connect scales it to the smaller iPhone sizes. |
| iPad 13-inch | iPad Pro 13-inch on iOS 26 | 2064 × 2752 | Yes, because the app runs on iPad |

Order on the product page (light first; up to three dark screens as the last screenshots):

1. Home: net worth, accounts, the below-zero explanation (`appstore-light-01-home`)
2. Money: accounts, paycheck, budget, goals (`02-money`)
3. Budget: planned against actual (`03-budget`)
4. Investing: retirement plan holdings and chart (`04-investing`)
5. A fictional asset's page and chart (`05-asset`)
6. Learn: modules and progress (`06-learn`)
7. A lesson (`07-lesson`)
8. A scenario's first decision (`08-scenario`)
9. Market history replay (`09-history`)
10. Dark appearance: Home (`appstore-dark-01-home`)

That is the 10-screenshot limit per device size. The dark set also captures screens 02–07 if the
owner prefers a different mix.

Every screen comes from a working flow in the build. Nothing is composited or mocked. Before uploading, check each image: the "Synthetic market data" and "Simulated money" labels are visible where shown, and no debug-only content appears.

## Accessibility Nutrition Labels (optional, App Store Connect)

Owner to declare only after the device walkthrough in v1-device-test-report.md: VoiceOver, Larger Text, Dark Interface, Differentiate Without Color Alone, Sufficient Contrast and Reduced Motion are supported in code and covered by the automated audit. Don't declare a feature until it has been checked on a device against Apple's evaluation criteria.
