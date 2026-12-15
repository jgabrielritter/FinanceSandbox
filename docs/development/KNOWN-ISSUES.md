# Known Issues and Limitations

Last updated: 2026-12-15. Items are limitations of the current MVP, not regressions. Each has a suggested resolution.

## Data and accounts

| # | Issue | Impact | Suggested resolution |
|---|---|---|---|
| 1 | The app has no accounts yet. Profile, ledger and progress live in one device's localStorage. **Partly resolved 2026-12-15**: the server side exists: email-code sign-in, sessions, the server running the same engine, offline-safe command sync, import of device progress, and account deletion (`server/`, BACKEND-DECISION.md). The app's synced client with its offline outbox is also built (`src/services/sync/`), but nothing starts it yet. | Until sign-in screens exist, the app runs as a guest: clearing site data deletes everything, and there is no cross-device use or classroom feature. | Sign-in and account screens (BACKEND-DECISION.md §11). |
| 2 | ~~No schema migrations.~~ **Resolved 2026-12-14**: saved data is upgraded step by step on load (`services/migrations`, now version 2), the earlier copy is kept in a backup slot that Settings can download or delete, and data from a newer release or a failed upgrade is never opened or overwritten (DATA-MODEL §7). Limits: one backup slot (a newer backup replaces an older one); the backup counts against the same storage quota (#3); there are no downgrades, so opening data in an older release after it was upgraded shows the newer-version screen. | — | — |
| 3 | localStorage quota (~5 MB). The full state is rewritten on each change. | Very long use could hit the quota; the write error is surfaced, the in-memory state keeps working. | Signed-in learners: server storage (up to 4 million characters per document). Guests: a file-backed `StateRepository` in the app shell (BACKEND-DECISION.md §8). |
| 22 | The server has no email provider. Only the development mailer exists, and it prints sign-in codes to the log. | The server cannot run in production: it refuses to start with `NODE_ENV=production`. | Choose a provider after a cost and licensing review, then add a `Mailer` implementation (`server/src/mail.ts`). |
| 23 | The server's `commands` log has no retention rule. | It grows with every synced command (a few hundred bytes each). | Decide retention alongside the privacy policy (for example 90 days). Pruning is safe for money commands, because the ledger keeps their ids. A pruned non-money command would run again if a device replayed it that late. |
| 24 | Sign-in rate limits by network address are kept in memory. | Running several server processes multiplies the limit. The per-address limits (codes per hour, wrong guesses per day) are in Postgres and unaffected. | Move the per-network-address counters to Postgres, or to the host's proxy, before running more than one process. |
| 25 | Fifteen wrong codes in a day lock an address, even for its owner. | Someone who knows a learner's address can lock them out of signing in for up to a day. They cannot sign in as them. | Accept for now. If abuse appears, lock only the code-guessing path, and offer a link-based fallback. |
| 27 | No screen shows sync state yet. The synced client reports whether it is offline or signed out, how many changes are waiting, and which changes the server refused (`useSyncState()`). | Once signed-in use starts, a learner whose change was refused would see it disappear without a reason. | Build this with the sign-in screens: a status line, and a list of refused changes that can be dismissed. |
| 28 | A signed-in learner's device copy is kept in localStorage (`LocalStorageSyncStore`). | The same quota as #3. If a save fails, the change still reaches the server when online, but an unsent change could be lost if the app closes. | The shell's file store (BACKEND-DECISION.md §8). |
| 4 | ~~No first-run onboarding.~~ **Resolved 2026-12-14**: `/welcome` runs once (name, experience, focus, emergency-fund target, learning mode) and can be re-run from Settings. Browsers that already hold saved data from before this change have no setup record, so those learners see setup once; their ledger and progress are untouched. | — | — |

## Financial simulation

| # | Issue | Impact | Suggested resolution |
|---|---|---|---|
| 5 | ~~The profile credit card has no statement cycle.~~ **Resolved 2026-12-14**: statements, minimum payments, interest on the average daily balance and late fees are derived from the ledger (see SIMULATION-ENGINE §6). Limits are listed in #18–#20. | — | — |
| 6 | Savings interest posts monthly as simple interest on the month-end posted balance, not daily-balance compounding. | Small differences from real APY accrual; labelled "simplified" in the transaction description. | Accrue daily, post monthly. |
| 7 | Loan payments and securities trades cannot be reversed (by design; see LEDGER-SPECIFICATION §5). | Learners must post a correcting transaction instead. | Acceptable; revisit if a "correction" flow is needed. |
| 8 | Retirement fund prices are a fixed synthetic observation (Nov 30, 2026) and do not move with the clock. | Investment value is static. | Phase 3 scenario/price engine. |
| 9 | The take-home pay estimate is simplified (single filer, standard deduction, hypothetical 4% state tax, no benefits). | Stated in the UI; not tax advice. | Add filing status, pre-tax deductions and state presets if the curriculum needs them. |
| 10 | The simulation clock only moves forward; the only way back is a reset. | Intended (history is append-only). | — |
| 18 | Card statements are simplified: every cycle is a calendar month with a fixed 25-day due date (a card opened partway through a month has a short first cycle, and its first interest decision waits for the opening statement's due date); one full payment restores the grace period (many issuers need two); there is no penalty APR, no cash-advance or balance-transfer rate, and no credit score. | Stated in the lessons, the Explain panels and the statement panel. | Add issuer presets if a later module needs them. |
| 19 | ~~Card charges were not backfilled for data saved before the credit module.~~ **Resolved 2026-12-14**: the version 2 upgrade replays the days on which interest or a late fee was due and posts them through the clock's own helper; each one is listed in the upgrade notice and audit log. Charges are dated when they were due but recorded at upgrade time. | — | — |
| 20 | Issuer interest and fees cannot be reversed by the learner (they are part of the statement record). | Matches real cards; a wrong fee cannot be disputed in the sandbox. | Add a "dispute" flow only if a lesson needs it. |
| 21 | Interest and late fees can take a card past its limit (as with real issuers). While they do, undoing a card payment is refused with `CREDIT_LIMIT_EXCEEDED`, because putting the debt back would exceed the limit; exempting such reversals would let a learner pay, spend up to the limit again and then reverse the payment. Found by the ledger property tests. | Rare: a learner who reverses a payment on a maxed-out card sees the refusal and can make a new payment instead. | Allow a payment reversal up to the balance the card had just before that payment, if a lesson needs it. |
| 11 | The dashboard cash-flow chart shows October 2026 with no activity because the seed starts in November. | Cosmetic. | Start the history at the first month with activity. |

## Learning experience

| # | Issue | Impact | Suggested resolution |
|---|---|---|---|
| 12 | ~~An in-progress challenge plan is kept only in page memory.~~ **Resolved 2026-12-14**: plans save automatically as a draft (with the step reached) and are restored on return. Limits: one draft per exercise; drafts live in this browser like all other data (#1); if two tabs edit the same exercise, the last save wins. | — | Revisit with the backend (#1) if cross-device drafts are needed. |
| 13 | Challenge dates are fixed (January 2027 for the first paycheck, February to April 2027 for the card paydown) and independent of the profile clock. | Intended for comparable attempts; may confuse if not read. | Already labelled; consider stating it on the brief more prominently. |
| 14 | Two exercises and eight lessons exist (first paycheck; credit cards and utilization). Taxes and all non-personal-finance divisions are listed as planned. | Scope of Phase 2 as delivered. | See IMPLEMENTATION-ROADMAP. |
| 17 | "Start investing" has no lesson of its own yet and starts with gross vs. net pay (the setup screen says investing arrives in a later phase). "Pay down debt" now starts with the credit-card interest lesson. | The first recommendation is a stand-in for investing. | Point it at the Phase 3 investing path when it exists. |

## Quality and tooling

| # | Issue | Impact | Suggested resolution |
|---|---|---|---|
| 15 | Automated tests run in Chromium only; no testing with real screen readers. | iPhone, iPad and Mac render with WebKit, so WebKit-only and assistive-technology issues could be missed. | Add a WebKit Playwright project (most important now that the app ships on Apple platforms), and a manual VoiceOver (iOS, macOS) and Narrator or NVDA (Windows) pass. |
| 26 | The native app shell is not set up. | There is nothing to install yet; the app runs in a browser for development. | Set up Tauri 2 on a Mac with Xcode, with signing for Apple platforms and Windows (BACKEND-DECISION.md §8). |
| 16 | ~~Main JS bundle about 522 kB (Vite warned above 500 kB).~~ **Resolved 2026-12-14**: the first page now loads 494 kB in three files (156 kB gzip, down from 165 kB): React and the router in their own chunk, which stays cached across app releases (311 kB), and the app (182 kB). Lesson text loads per module when a lesson opens, and both exercises' simulation and scoring load on first submission. A build check fails `npm run build` if any chunk passes 500 kB, the up-front JavaScript passes 170 kB gzip, or on-demand code is pulled in up front (TECHNICAL-ARCHITECTURE §6). Limit: a learner who goes offline before opening a module sees "This page couldn’t load" for its lessons until the connection returns. | — | — |
