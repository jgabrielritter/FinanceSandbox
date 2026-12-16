# Audience and age policy: decision needed

Status: **open, for the product owner.** Nothing in the app changes until a choice is made. This document describes options and their consequences; it is not legal advice, and choosing an option does not by itself make the app compliant with any law. Have a qualified adviser review the final choice and the privacy policy.

## Where things stand

- Guests use the app without an account. Nothing about a guest leaves the device.
- Accounts collect an **email address** and the learner's **simulated** progress and finances, plus device names. No birth date, no real name beyond an optional display name, no real financial data, no analytics, no advertising.
- The sign-in page says "Accounts are for people aged 13 and over" (`src/features/account/SignInPage.tsx`). This is a working assumption from BACKEND-DECISION.md §9, **not an approved policy**, and nothing checks it.
- The product vision (`docs/finance-sandbox/01-Product-Vision.md` §3) prioritizes beginners and intermediate learners, and names students "alongside classroom instruction" among the audiences.

## Options

| | A. Adults only (18+) | B. General audience, 13 and over (current text) | C. Include under-13s with a parent | D. School-managed accounts (later) |
|---|---|---|---|---|
| Who can create an account | 18 and over | 13 and over | Anyone; under-13 accounts created or approved by a parent | Teachers or schools create learner accounts |
| Guests | Anyone | Anyone | Anyone | Anyone |
| Age check | A statement, optionally a "confirm you are 18" step | A statement, optionally an age gate (birth year, not stored) | A neutral age gate, then a parent flow for under-13s | None for learners; the school is responsible |
| US law that becomes central (examples) | — | COPPA does not apply to users known to be 13+, but some state laws add duties for teen users | COPPA: verifiable parental consent before collecting an under-13's email | FERPA (student records), state student-privacy laws; school contracts |
| Other regions (examples) | — | GDPR: under 16 (13–16 by country) needs parental consent for some processing | As left, stricter | As left |
| App Store | General listing; age rating from content | General listing | "Kids" category rules apply if listed there; parental gate needed | Often distributed through Apple School Manager |
| Engineering work | Change one line; optional confirm step | None (as built), or add an age gate | Parent accounts, consent records, consent emails, a way to review and delete a child's data | Organizations, roles, rostering, teacher views (Phase 6) |
| Fit with the mission | Narrower | Broad; covers high-school learners | Broadest; most cost and risk | Strong channel; later phase |

## Under-18 participation

Options B, C and D let minors hold accounts. That raises expectations beyond the law: no marketing email, no social features, conservative retention, and plain-language privacy information written for teenagers. The app already avoids analytics, ads and real financial data, which helps.

## Privacy and data retention

Whatever the audience, the privacy policy must state what is collected (email, simulated progress, device names), why, for how long (see the retention proposal in docs/development/security-review-phase-2-5.md), who processes it (the host and email provider), and how to delete it (Settings → Account → Delete account, which removes everything server-side at once). Minors' data argues for the shorter retention periods.

## Changes needed in onboarding and sign-in, per option

- **A**: change the sign-in line to 18 and over; optionally add a confirmation checkbox before the code is sent.
- **B**: keep the line, or add a birth-year age gate on the sign-in page (do not store the year; store only "passed").
- **C**: neutral age gate; under 13 routes to "ask a parent", which collects a parent's email and sends a consent request; the learner account stays inactive until consent; parent can review and delete.
- **D**: no self sign-up for school learners; sign-in through the school's accounts; a separate data agreement.

## Recommendation

**B for the beta (13 and over, general audience), with a neutral birth-year age gate on the sign-in page**, and D as a later phase. It matches the current build and the curriculum (a first paycheck, credit cards), avoids parental-consent machinery, and keeps guests open to everyone. If the beta is invite-only for adults, A is simpler still.

## Decision required

1. Audience for accounts: A, B, C or D.
2. Whether to add an age gate, and its form.
3. Retention periods, for the privacy policy.

## Must be resolved before a public beta

- The audience decision, reflected in the sign-in page and the store listing.
- A privacy policy, reviewed by a qualified adviser.
- App Store privacy labels: email address (account), user content (progress), not used for tracking.
