# iOS mobile UX specification

Status: 2026-12-22. Sections say what is **built** (in the code now) and what is **to do**, with the roadmap phase. This builds on the brand and tokens in [DESIGN-SYSTEM.md](../technical/DESIGN-SYSTEM.md) and the accessibility rules in [05-UX-UI-and-Accessibility.md](../finance-sandbox/05-UX-UI-and-Accessibility.md); it does not replace them. Architecture: [ios-platform-architecture.md](../architecture/ios-platform-architecture.md).

Principles, in order: mobile usability, accessibility, financial clarity, consistent navigation, performance, platform conventions. Keep the existing "security paper" identity (serif headings, Plex Sans, the Simulated stamp). No decorative motion, no glass effects beyond the bars' existing translucency.

## 1. Size classes

The app follows Apple's compact/regular split with one CSS breakpoint, so a resized iPad window behaves like the matching device.

| Width | Devices | Navigation | Content |
|---|---|---|---|
| under 1024 pt | iPhone (all, both orientations), iPad portrait, iPad Split View and Slide Over, narrow Mac/Windows windows | **Top bar + bottom tab bar** | One column under 768 pt; two to four columns from 768 pt (`md:`) |
| 1024 pt and over | iPad landscape (11" and 13"), iPad full screen in Stage Manager, Mac, Windows | **Sidebar** (16 rem) with the clock and account line | Multi-column dashboard and workspaces |

## 2. Navigation (built)

**Tab bar** (`TabBar` in `src/app/AppShell.tsx`), five destinations, icons with always-visible labels:

| Tab | Route | Why it is primary |
|---|---|---|
| Home | `/` | Net worth, cash, accounts, recent activity, next lesson |
| Learn | `/learn` | Lessons are the product's core loop |
| Simulations | `/simulations` | Banking (the "Accounts" destination), investing, budget |
| Challenges | `/challenges` | Scored exercises |
| Progress | `/progress` | Mastery and history |

The brief suggested "Accounts" as a tab. Accounts are the Banking simulation, one tap from Home's account list and from Simulations. Making Banking a sixth tab would push past five, and renaming Simulations would break the shared vocabulary with Mac and Windows. Revisit after TestFlight feedback.

**Top bar** (compact only): the wordmark; the **simulation date** as a button that opens "Advance the simulation"; **Settings & Account** as a gear. When a signed-in learner's changes need attention (offline with queued changes, refused, session ended) the gear carries a dot and its accessible name says why; Settings → Account has the full state.

**Behaviour**:
- Tabs keep their place in the bar at all times; the current tab is marked with `aria-current="page"` and the primary colour, not colour alone (the icon and label stay; screen readers announce "current page").
- Targets are at least 44 × 44 pt (tabs are 56 pt tall).
- The bar sits above the home indicator (`env(safe-area-inset-bottom)`), and the page reserves space for it so the last row is never covered.
- Anything scrolled into view (a focused field, a validation error) stops above the bar (`scroll-padding-bottom`). The bar stays visible while typing: hiding it on focus made it reappear under the next tap. Check its position with the keyboard up on a device.
- On a route change, focus moves to `<main>` and the page scrolls to the top (existing behaviour).

**To do (Phase 3)**: tapping the current tab scrolls to top, then pops to the section's root (iOS convention); keep each tab's scroll position when switching back.

## 3. Safe areas and system bars (built, verify on device)

- `index.html` sets `viewport-fit=cover`; utilities `safe-top`, `safe-bottom`, `safe-x` add the insets. The app root pads left and right for the sensor housing in landscape.
- Toasts sit above the tab bar (`toast-offset`).
- The status bar text follows the theme through `color-scheme`. Confirm contrast over the translucent top bar on device.

## 4. Screens

Every existing screen keeps its features. The table lists what changes for iPhone.

| Screen | iPhone today | To do | Phase |
|---|---|---|---|
| Dashboard | Single column; net worth card first, then metrics, accounts, charts, activity | Progressive disclosure: collapse "Cash flow", "Skills" and "Recommendations" into expandable sections under the fold; keep net worth, available cash, accounts, recent activity and the next lesson open | 3 |
| Banking | Account list, actions, transaction list; transaction form in a centred dialog | Account detail as a pushed page instead of a filter; amount entry with a large numeric display; swipe-free (buttons only) for reversals | 3 |
| Transaction form | Centred modal dialog with a Review step and a confirm step; idempotency key per submission | Keep the two-step confirm. Present as a full-height sheet on iPhone **only after** testing how WKWebView positions fixed elements with the keyboard up | 3 |
| Transaction history | Grouped list in a scroll region | Sticky date headers; "Load more" past 50 rows | 3 |
| Budget | Table of categories in a horizontal scroll region | Card per category with planned, actual and a meter (text plus bar, never colour alone); table stays for ≥ 768 pt | 3 |
| Investing | Holdings and market tables in scroll regions; order ticket dialog | Card rows for holdings under 768 pt; ticket keeps the review step | 3 |
| Charts | SVG sized to the container from the first paint; every chart has a caption, a screen-reader summary and a "Show as table" toggle (`ChartFrame`) | Check axis labels at 320 pt and at large text sizes; thin the x-axis ticks on narrow screens | 3 |
| Lessons | Reading column, interactive demos, knowledge checks | Reading width capped at about 70 characters; demos stack vertically; keep "Explain" overlays as dialogs | 3 |
| Challenges | Multi-step forms with drafts saved automatically | Steps as separate screens on iPhone with a step indicator ("Step 2 of 4"); sticky Continue button above the tab bar | 3 |
| Progress | Lists and meters | No structural change | — |
| Settings | Sections with account, preferences, export, reset | Group into iOS-style inset lists; "Delete account" stays at the bottom in its own group | 3 |
| Onboarding | Full-screen steps outside the shell | Respect safe areas (it has no tab bar); keep "Skip setup" visible | 2 |
| Sign-in | Email, then a 6-digit code with `autocomplete="one-time-code"` (iOS offers the code from Mail and Messages) | None | — |

## 5. iPad (to do, Phase 4)

- **Portrait and Split View**: the iPhone structure with wider content (two-column dashboard and banking from 768 pt). Built.
- **Landscape**: sidebar plus content. Built. To do: a **split view** in Banking and Investing (list on the left, detail on the right) instead of navigating away; the lesson text beside its interactive demo or exercise.
- **Keyboard and trackpad**: all controls are reachable by Tab (tested in Chromium). To do: shortcuts for the common actions (⌘N new transaction, ⌘→ advance time), shown in a discoverability list; pointer hover states already exist.
- **Charts**: larger charts with a side-by-side comparison (attempt vs attempt, planned vs actual).

## 6. Forms and financial input

Built:
- Money fields use `inputmode="decimal"` (numeric keyboard with a decimal point), a visible "$" prefix, and parse to integer cents in the domain; they never use `type="number"` (which loses formatting and rounds).
- The sign-in code uses `inputmode="numeric"` and `autocomplete="one-time-code"`.
- Every field has a visible label; hints and errors are tied with `aria-describedby`; errors are text with an icon.
- **Duplicate transactions** cannot happen from a double tap, a retry, or the app being backgrounded mid-submit: each form holds one idempotency key until a confirmed success, and the ledger and the server both reject a second use of it.
- Text is at least 16 px in fields, so iOS does not zoom into a focused field.

To do (Phase 3): `enterkeyhint="next"`/`"done"` on multi-field forms; a "Done" affordance to dismiss the keyboard on long forms; announce a posted transaction with the toast's polite live region (exists) and move focus back to the triggering button (exists in `Dialog`).

## 7. Accessibility (WCAG 2.2 AA plus Apple expectations)

Built: axe WCAG 2.2 A/AA on every page in Chromium and WebKit, light and dark; skip link; focus returns after dialogs; reduced motion (system setting and an in-app override); dark mode; **Dynamic Type** (on iPhone and iPad the base font follows the system text size, and every size is in rem); financial direction shown with text and sign (−$180.82, "owed"), never colour alone.

To do: a VoiceOver pass on device (testing plan §5) covering the tab bar, dialogs, charts and the order ticket; check the largest accessibility text sizes (AX1 to AX5) for clipping in the tab bar and tables.

## 8. Haptics and notifications

**Haptics** (hook built, native implementation to do): a success tap when a transaction posts or an order fills. Not on navigation, not on every button. Respect the system's haptics setting (the native API does).

**Notifications** (to do, Phase 5): local learning reminders only. Ask for permission **in context**, never during onboarding: after a learner finishes their first lesson, offer "Remind me to continue" with a preview of what the reminder looks like; only a tap on that asks iOS for permission. Wording never implies real money ("Your simulated paycheck arrives Friday", never "Payment received").

## 9. Lifecycle

Built: when the app returns to the foreground or the network returns, queued changes are sent and the latest document is fetched; a resend never posts twice. Saved data is written atomically, so a kill during a save loses nothing already saved. Interrupted onboarding resumes at setup on the next launch; interrupted challenge plans are saved as drafts.

To do: confirm on device that an in-flight sync interrupted by suspension recovers on resume (testing plan §6).
