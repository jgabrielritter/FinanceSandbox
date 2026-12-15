# Backend and accounts: decision record

Status: **Proposed**, 2026-12-15. Waiting on the product owner's choices in §9. Nothing in the app depends on this decision yet; the only code that came with it are two guards that keep the existing logic runnable on a server (§2).

Resolves, once accepted: KNOWN-ISSUES #1 (no accounts or server) and #3 (localStorage quota), and the Phase 1 item "Implement authentication and user profiles" that the MVP deferred (`docs/finance-sandbox/06-Roadmap-and-Open-Decisions.md` §2).

## 1. What the product documents ask for

| Source | Requirement |
|---|---|
| 06 §2, Phase 1 | Authentication and user profiles. |
| 04 §10 | Validate all financial actions server-side; do not trust client-calculated balances. |
| 04 §10 | Protect against duplicate requests and replayed submissions. |
| 04 §10 | Treat balances and progress as user data, with least-privilege access. Learners can reset and delete their accounts, under a retention policy still to be written. |
| 02 §8; 06 §2 (Phases 5–6) | Instructor-ready reporting (Phase 5), then classroom, instructor and organization features (Phase 6); not MVP dependencies. They will need queries across learners, such as attempts and mastery by class. |
| 06 §5 | Open questions: business model, privacy, retention and deletion policy, and how much instructor functionality is wanted. |
| Master prompt, non-negotiables 7 and 14 | Evaluate licensing, cost and necessity before integrating a paid service. No unnecessary dependencies or infrastructure. |

## 2. What the current code gives a backend (measured 2026-12-15)

**Already in place**
- `SimulationApi` is async and returns typed results.
- Financial commands carry idempotency keys, and a retry returns the original transaction (API-SPECIFICATION §1).
- All inputs and outputs are plain JSON.

**Runs on a server unchanged**
- The domain and service layers use no browser APIs.
- Bundled for Node 22, the service layer is 148 kB. A transfer, its duplicate retry, a two-month clock advance and a card exercise submission behaved exactly as in the browser.
- Two guards now keep it that way:
  - `src/services/serverPortability.test.ts` runs a full session in a Node test environment with no `window`, `document` or `localStorage`;
  - an ESLint rule rejects browser globals in `src/domain` and `src/services`.

**Not yet backend-shaped**
- The UI reads one whole-learner document (`AppState`) synchronously through `getState()` and `subscribe()`, and derives what it shows with selectors.
- `now` (when something was recorded) comes from the device clock.

**Size and speed of a learner's data**

| Learner | Saved document | Compressed |
|---|---|---|
| New (seed only) | 27 KiB | 4 KiB |
| After 6 exercise attempts | 140 KiB | 13 KiB |
| 3 attempts per exercise, then 3 simulated years at 10 transfers a month | 490 KiB | 37 KiB |

- A transfer, including saving the whole document, takes a median 0.9 ms (p95 1.4 ms) in Node.
- Verifying the 3-year document on load takes 0.8 ms.
- The heaviest single request, the 92-day maximum clock jump, takes about 16 ms.
- Each exercise attempt adds about 19 KiB, because the attempt keeps its simulated month or statement cycles. Attempts are the fastest-growing part of the document.

## 3. Decision A: where the financial rules run

**Proposed: the server runs the existing domain and service code.**
- The client sends commands (the same methods and arguments as today).
- The server loads the learner's state, applies the command with `SimulationApi`'s logic, saves the result and returns the outcome plus the new state.
- The client keeps the latest state the server sent, and derives what it displays from it, as now.
- The client never uploads state, except once when importing guest data (Decision C).

Rejected alternatives:
- **Re-implementing the ledger rules in SQL or database functions.** This would give two sources of truth for every financial rule. The property tests would cover only one of them.
- **Running the rules in the browser and only storing the result.** This contradicts 04 §10: the server would be trusting client-calculated balances.

Consequences:
- Each action becomes a network round trip. The UI already treats every call as asynchronous and fallible.
- `recordedAt` comes from the server clock.
- The learner-chosen simulation date stays as it is.
- Commands for one learner must run one at a time, as the in-process queue does today. Each learner row gets a version number, and a write checks it.

## 4. Decision B: how a learner's data is stored

| Option | Shape | For | Against |
|---|---|---|---|
| B1 Document per learner | One row per learner holding `AppState` as JSON, with `schemaVersion` and `version` | Reuses the code, the migrations and the integrity checks unchanged. Smallest change. | Cross-learner reporting has to read inside documents. Every write rewrites the whole document (up to about 0.5 MiB after years of use). |
| B2 Fully relational | Tables per entity, following the inventory in 04 §9 | Best for reporting and for very large histories | A rewrite of persistence and every read model, and the riskiest change to ledger integrity. Not justified at current sizes. |
| **B3 Document plus reporting tables** (proposed) | B1, plus append-only rows written in the same database transaction for what other people will query: attempt summaries (score, level, criteria), skill evidence, audit events | Keeps one code path for the rules, and gives classroom reporting plain tables with row-level access rules. Reporting rows can be rebuilt from the documents at any time. | Two shapes to keep in step. A test should rebuild the rows from documents and compare them. |

Follow-up within B3, when document size starts to matter: move each attempt's simulated detail into its own row and keep a summary in the document. Attempts are the largest growth factor measured above.

## 5. Decision C: guest use and existing local data

**Proposed:** keep today's no-account mode (data in this browser only) as "guest". Add "Save to an account", which uploads the local document once.

The server treats that upload like any old save:
- it runs the migrations and the integrity checks;
- it stores the result.

History created in the browser cannot be trusted, so attempts imported this way are marked as imported. Future instructor reports can show or exclude them. A learner who never signs in loses nothing that works today.

## 6. Decision D: platform

Prices and limits come from each provider's official documentation, retrieved through search on 2026-12-15. Check them again before signing up: they change often.

| | Supabase (Postgres, Auth, Edge Functions) | Cloudflare Workers + Durable Objects | Firebase (Auth, Firestore, Cloud Functions) | Own Node service + managed Postgres |
|---|---|---|---|---|
| Fit with Decisions A and B3 | Good. One Postgres transaction per command: lock the learner row, apply, write the document and reporting rows. | Very good for single-writer learners (one object per learner, requests handled one at a time, SQLite storage). Reporting needs a second database fed by the objects. | Poor. Firestore documents are capped at 1 MiB. At about 19 KiB per attempt, an active learner reaches the cap after roughly 50 attempts. B3 would need splitting from day one. | Good. Same design as Supabase. |
| Accounts and sign-in | Included: email magic link, Google and other OAuth. Row-level security for reads. | Not included. Needs an auth library or a separate provider. | Included | Needs an auth library or a separate provider |
| Running our TypeScript | Edge Functions run Deno. The bundle is plain ES modules with no Node APIs, but **running it under Deno is not yet verified**. | Workers runtime. Not yet verified. | Cloud Functions on Node. The Node bundle is verified. | Node. Verified. |
| Licence and exit | Open source (Postgres, and Supabase is self-hostable). Data leaves as plain Postgres. | Proprietary programming model. Leaving means rewriting the storage layer. | Proprietary. Leaving means a data export and a rewrite. | Open. Most portable. |
| Free tier | 50,000 monthly active users, 500 MB database, 5 GB egress, 2 active projects. **Pauses after a week without activity.** | 100,000 requests/day, 5 million rows read and 100,000 rows written per day, 5 GB stored, 1 GB per object | 1 GiB stored, 50,000 reads and 20,000 writes per day. Server code needs a billing-enabled project (not re-verified here). | Depends on the host |
| First paid step | Pro at $25/month: 100,000 MAU (then $0.00325 per MAU), 8 GB disk, daily backups | Workers Paid; base price not verified here | Pay as you go | Host plus database, typically a small monthly fee |
| Operations work | Low: managed backups, auth and dashboards | Low to medium | Low | Highest: deploys, patching, backups, secrets and monitoring are ours |

**Proposed: Supabase.**
- Postgres suits B3 and the classroom reporting that follows.
- Accounts and row-level security are built in, so we write no password handling.
- It is open source with a self-hosting exit.
- The free tier is enough to build and pilot.

Runner-up: Cloudflare Durable Objects. Their one-writer-per-learner model matches Decision A best, but they need separate auth and a second store for reporting.

Firebase is not recommended, because of the 1 MiB document limit. An own Node service is the best fallback if a managed platform is ruled out.

Conditions on the proposal:
1. **Deno spike first** (§8, step 1). If the bundle cannot run in an Edge Function with acceptable latency, use Supabase for Postgres and Auth only, and run the service code in a small Node service.
2. **Pro plan ($25/month) before real learners use it.** A free project pauses after a week without activity, which a course with gaps between sessions would hit.
3. **Bundle budget.** The browser needs an auth client. It must fit the 170 kB gzip budget (155 kB is used today) or load only when someone signs in.

## 7. Risks

| Risk | Mitigation |
|---|---|
| Learners include children (under 13 in the US) or school accounts, bringing COPPA, FERPA or GDPR duties | Decide the audience before collecting accounts (§9). Collect the minimum: display name and sign-in identity. No real financial data is ever collected (non-negotiables 5 and 6). |
| Two devices change the same learner at once | Per-learner version check. The losing write is refused, and the client reloads and retries with the same idempotency key, so nothing is applied twice. |
| Reporting rows drift from the documents | Rebuild-and-compare test. The rows are derived, never edited directly. |
| Vendor or price changes | B3 keeps the data as plain Postgres. The service code is platform-neutral and guarded by the portability test. |
| Latency on every action | Commands take about 1 ms of compute, so a round trip is mostly network. Measure it in the spike. |

## 8. Plan once accepted (each step shippable and reversible)

1. **Spike, about 2 days.**
   - Run the bundled service layer in a Supabase Edge Function.
   - Store one learner document with a version check, and complete one transfer round trip from the app behind a development flag.
   - Measure round-trip time.
   - Exit criteria: the existing domain tests' scenarios pass on the server path, and the median round trip is under 300 ms from the same region.
2. **Client seam.**
   - Extract a `SimulationClient` interface from `SimulationApi`.
   - Keep the in-process implementation for guest mode and tests.
   - Add a remote implementation that sends commands and keeps the returned state.
3. **Accounts.** Sign in, sign out, "Save to an account" import, delete account (also deletes the server data), and data export from the server.
4. **Reporting tables and access rules.** Attempts, skill evidence and audit rows, with row-level security, plus the rebuild-and-compare test.
5. **Documents.** API-SPECIFICATION §8 becomes the real HTTP contract; DATA-MODEL gets a server section; add a privacy and retention page.

## 9. Decisions needed from the product owner

1. **Platform**: Supabase (proposed), Cloudflare, or an own Node service.
2. **Guest mode**: keep the no-account mode alongside accounts (proposed), or require an account.
3. **Audience**: will children under 13, or school-managed accounts, use the first release with accounts? This decides the sign-in options and the consent and data duties.
4. **Budget**: is about $25/month acceptable once real learners use it?
5. **Retention**: how long an inactive account is kept before deletion. The product docs leave this open.
