# iOS-first development roadmap

> **Superseded (2026-12-22) for Apple platforms by the [Swift migration roadmap](../development/swift-migration-roadmap.md).** The platform priority (iPhone, iPad, Mac, Windows) and the move of the trading workstation to after the mobile release still stand. The phases below that improve the React app still apply to the shipping app until the native app reaches parity.

Adopted 2026-12-22. This roadmap **supersedes the phase order** in [IMPLEMENTATION-ROADMAP.md](../development/IMPLEMENTATION-ROADMAP.md) and [06-Roadmap-and-Open-Decisions.md](../finance-sandbox/06-Roadmap-and-Open-Decisions.md) §2 for what comes next; those documents remain the record of what was built and why.

Platform priority: **1. iPhone, 2. iPad, 3. macOS, 4. Windows.** Desktop work continues where it costs little (the same code builds for all four), but no desktop-only task may delay an iOS architecture decision.

## What changed from the previous roadmap

| Before | Now |
|---|---|
| Next after Phase 3 was Phase 4, the trading workstation | The trading workstation, real estate and corporate finance move to **Phase 8**, after the mobile Personal Finance and investing experience is stable on iPhone and iPad and released |
| "The shell on Apple devices and Windows" was one task among several | iOS becomes a sequence of phases (2 to 7) with exit criteria |
| Investing simulator (old Phase 3) | **Already built** (PRs #4, #6, #7). It is not deferred: it ships in the first iOS release and gets the same mobile work as Personal Finance in Phase 3 below |
| Hosting and email were near-term | On hold (2026-12-22). The first TestFlight build is guest-only; accounts return in Phase 5 when a server is deployed |

## Phase 1 — Architecture alignment: **Done (2026-12-22), pending confirmation**

- [x] iOS feasibility verified: the Xcode project builds for the Simulator in CI and runs from Xcode; requirements checked against Apple's current rules.
- [x] Architecture selected and documented: Tauri 2 + React, native modules at the edges ([ios-platform-architecture.md](../architecture/ios-platform-architecture.md)). **Product owner to confirm.**
- [x] Shared domain boundaries enforced by lint, including the new rule that domain and services cannot import platform or UI code.
- [x] Platform adapter layer `src/platform/` (device, files/share, lifecycle, haptics).
- [x] Persistence and sync reviewed; sync now resumes on foreground and reconnect.
- [x] Mobile UI architecture defined ([ios-mobile-ux-specification.md](../product/ios-mobile-ux-specification.md)).

## Phase 2 — iPhone foundation: **In progress**

Done in this change: bottom tab bar and compact top bar; safe areas; Dynamic Type; focused and scrolled-to elements stay above the tab bar; export through the share sheet (unverified); CI iOS build on Xcode 26; export-compliance key.

Remaining:
- [ ] **Device build** on the product owner's iPhone and iPad with a development team (needs Apple ID; free provisioning is enough for this).
- [ ] Confirm safe areas, keyboard behaviour, share sheet, Keychain session and first-launch check on device; fix what fails.
- [ ] Privacy manifest (`PrivacyInfo.xcprivacy`) in the Xcode project.
- [ ] Onboarding respects safe areas.
- [ ] Decide the bundle identifier (blocks TestFlight).

Exit: the app installs on a real iPhone and iPad and passes testing plan §3 and §6.

## Phase 3 — Personal Finance and investing mobile experience

Per screen, as listed in the UX specification §4: dashboard progressive disclosure; banking account detail and amount entry; transaction history with sticky dates; budget and investing card layouts under 768 pt; challenge steps as screens with a sticky Continue; settings as inset groups; tab re-tap behaviour. All existing MVP and investing features are preserved; every change keeps the browser and axe tests green.

Also: the restore-from-file flow (document picker), and keyboard affordances (`enterkeyhint`, Done).

Exit: every screen usable one-handed on the smallest supported iPhone at default and AX3 text sizes, with no horizontal scrolling outside data tables.

## Phase 4 — iPad experience

Split views for Banking and Investing; lesson beside its exercise; larger comparison charts; keyboard shortcuts with a discoverability list; verify Split View, Slide Over and Stage Manager at every width; landscape optimisation.

Exit: testing plan §4 iPad rows and §7 pass with a hardware keyboard.

## Phase 5 — Mobile reliability and security

- Native modules, one at a time with a device test each: haptics, share sheet (if the web view cannot share files), Face ID / Touch ID app lock (optional, never replacing the server session).
- XCUITest smoke test and a Simulator launch check in CI.
- Keychain accessibility class review; secure-storage review.
- Offline and sync: device tests from testing plan §6; conflict notices reviewed with testers.
- Accounts return when hosting is approved: server deployed, email provider, sign-in tested on device.
- Contextual local notifications for learning reminders (permission asked in context).
- VoiceOver and Dynamic Type passes on device.

## Phase 6 — Apple beta preparation

Bundle identifier final; Apple Developer Program enrolment; signing; App Store Connect record; privacy policy and support URL; age rating; screenshots and listing text; internal TestFlight; then external TestFlight with Beta App Review. See [app-store-release-plan.md](../release/app-store-release-plan.md).

## Phase 7 — App Store release

Final QA on the device matrix; accessibility review; privacy review; TestFlight feedback resolved; submission (only with the product owner's go-ahead); monitoring (Organizer crashes, feedback) and support.

## Phase 8 — Product expansion

Only after the mobile release is stable: the trading workstation (old Phase 4), real estate, corporate finance, credit and retirement depth, and the advanced curriculum. Each new module is designed for iPhone first using the UX specification's patterns, then expanded for iPad and desktop.

## Desktop track (parallel, low cost)

macOS and Windows builds stay green in the App shell workflow. Desktop signing (Developer ID, Windows signing) waits for the product owner's decisions in application-identity-and-signing.md and must not block Phases 2 to 7.

## Open decisions

1. Confirm the architecture (Tauri 2 + native modules).
2. Domain and bundle identifier.
3. Apple Developer Program enrolment, individual or organization.
4. Audience and age policy (affects the age rating and privacy policy).
5. First TestFlight build guest-only (recommended while hosting is on hold).
