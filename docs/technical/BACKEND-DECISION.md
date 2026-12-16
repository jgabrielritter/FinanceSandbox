# Backend, accounts and app release: decision record

Status: **Accepted**, 2026-12-15. This replaces the Proposed version of the same day, which recommended Supabase for a website.

Resolves:
- KNOWN-ISSUES #1 (no accounts or server), on the server side;
- the Phase 1 item "Implement authentication and user profiles" (`docs/finance-sandbox/06-Roadmap-and-Open-Decisions.md` §2), on the server side.

The app uses the server when it is built with a server address (`VITE_API_URL`): learners can sign in from Settings or first-run setup. Without the address the build is guest-only (§11).

## 0. What the product owner decided

| Question | Decision |
|---|---|
| How it ships | **Installed apps only, no website.** iPhone and iPad, Mac, Windows. No Android for now. |
| App technology | **Wrap the existing React UI** in a native shell. No rewrite in Swift or React Native. |
| Backend | **Our own small Node server and Postgres.** No Supabase, Firebase or Cloudflare. |
| Audience | **Not decided.** Design for self sign-up at 13 and over; keep the under-13 and school-managed paths open (§9). |

## 1. What the product documents ask for

| Source | Requirement | Where it is met |
|---|---|---|
| 06 §2, Phase 1 | Authentication and user profiles | §7; `server/src/auth.ts` |
| 04 §10 | Validate all financial actions server-side; do not trust client-calculated balances | §3; `server/src/commands.ts` |
| 04 §10 | Protect against duplicate requests and replayed submissions | §5; `commands` table plus ledger idempotency keys |
| 04 §10 | Balances and progress are user data, with least-privilege access. Learners can reset and delete their accounts. | §8; `DELETE /v1/account`; every query is scoped to the signed-in user |
| 02 §8; 06 §2 (Phases 5–6) | Instructor reporting later, not an MVP dependency | §4 (deferred, with the data it will need already kept) |
| Master prompt, non-negotiables 7 and 14 | Evaluate cost and licensing before paid services. No unnecessary dependencies or infrastructure. | One new runtime dependency (`postgres`, Unlicense, no dependencies of its own). No web framework. The email provider is still to choose (§7). |

## 2. Evidence (measured 2026-12-15)

**The domain and service code run on a server unchanged.**
- `src/services/serverPortability.test.ts` runs a full session with no browser globals.
- An ESLint rule keeps browser globals out of `src/domain`, `src/services` and `src/data/repository.ts`.
- The built server is 186 kB (`npm run server:build`). The exercise simulations stay in separate chunks, loaded on first use.

**Size and speed of one learner's document**

| Learner | Saved document | Compressed |
|---|---|---|
| New (seed only) | 27 KiB | 4 KiB |
| After 6 exercise attempts | 140 KiB | 13 KiB |
| 3 attempts per exercise, then 3 simulated years at 10 transfers a month | 490 KiB | 37 KiB |

- A transfer, including serializing the whole document, takes a median 0.9 ms in Node.
- Verifying the 3-year document on load takes 0.8 ms.
- The heaviest single command, the 92-day maximum clock jump, takes about 16 ms.
- Each exercise attempt adds about 19 KiB. Attempts are the fastest-growing part of the document.

## 3. Decision A: the server runs the app's own rules

The server runs `SimulationApi` itself (`server/src/learner.ts`). The client sends commands, not state.

Each request:
1. opens a transaction;
2. reads the learner's row with `SELECT … FOR UPDATE`, so one learner's commands run one at a time;
3. loads it through the engine's normal load path: migrations, integrity check, projection rebuild;
4. runs the commands;
5. writes the document once, then commits.

**How saving works.** The engine saves into a `DocumentSession`, a `StateRepository` that only remembers what was saved. The server then writes to Postgres itself, so a database error fails the request. On a device, a failed save is only reported, never thrown.

**The command list** (`server/src/commands.ts`):
- It maps each command name to one `SimulationApi` method, with a strict check of argument shapes that refuses unknown fields.
- Meaning (does the account exist, is there enough money) is checked by the domain code, exactly as on the device. No financial rule is written twice.

Rejected alternatives:
- **Rules in SQL.** Two sources of truth, and only one would be covered by the property tests.
- **Rules only on the device, with the server storing the result.** This trusts client-calculated balances, against 04 §10.

## 4. Decision B: storage is one document per learner, plus a command log

Schema: `server/migrations/0001_initial.sql`. Details are in DATA-MODEL §8.

- `learner_documents`: one row per learner. It holds `AppState` as `jsonb`, plus `schema_version` and `version`. `version` goes up by one for each command that changes the document.
- `commands`: every command a device sent, and the result it got (§5).
- `users`, `identities`, `sessions`, `sign_in_codes`: accounts and sign-in (§7).
- `document_backups`: the server's copy of the app's one-slot backup (the earlier data, kept when an upgrade or a failed read replaces it).

**Reporting tables are deferred.** The Proposed version suggested them (attempt summaries, skill evidence) from the start. Nothing reads them until instructor features (Phases 5–6), and keeping two shapes in step before then is cost without use. The data they will need is kept:
- the documents hold every attempt;
- `origin` and `imported_attempt_ids` record which attempts the server did not witness (§6).

When reporting arrives, the tables are built from the documents and kept in the same transaction as each command.

**Size cap.** The server refuses to store a document over 4 million characters. That is about eight times the three-year example above. When documents grow toward it, move each attempt's simulated detail into its own row (KNOWN-ISSUES).

## 5. Decision C: offline-first sync through a command outbox

Installed apps are opened on planes and in classrooms with poor Wi-Fi, so actions cannot depend on the network being there.

**Device**
- Each action is recorded as a command with a random UUID, its name and arguments, and the time it was made.
- Commands go into an outbox in order.
- The device applies each command to its local copy straight away, using the same engine. That copy is a preview, not the record.
- Built as `SyncedSimulation` (`src/services/sync/syncedSimulation.ts`). It offers the same methods as `SimulationApi` (the `SimulationClient` type), so the screens do not change. API-SPECIFICATION.md §8 describes how it behaves.

**Server** (`POST /v1/learner/sync`)
- Takes up to 100 commands and runs them in order, under the learner's lock.
- Records each result in `commands`, keyed by `(user_id, command_id)`.
- Answers with every result and the document as it now stands. The device replaces its preview with that document and drops the commands it got answers for.

Guarantees, each covered by `server/test/sync.test.ts`:

| Situation | What happens |
|---|---|
| The reply was lost and the device retries | The stored result comes back with `replayed: true`. Nothing runs twice. |
| The same id is sent with different arguments | Refused with `IDEMPOTENCY_CONFLICT`. Key order in the arguments does not matter. |
| The log entry is gone (future retention) and a money command is replayed | Still posted once. The command id is also the ledger idempotency key, so the ledger returns `duplicate: true`. |
| Two devices sync at the same time | The row lock puts them in order. Versions go up without gaps, and nothing is lost. |
| An outbox command fails (for example, not enough money once earlier commands ran) | Its failure is recorded and returned. Later commands still run. The device shows the failure. |
| The command name is unknown (newer app, older server) | Reported as `UNKNOWN_COMMAND` and **not** recorded, so the device can retry after a server upgrade. |
| The device sends `knownVersion` and nothing changed | The document is left out of the reply. |

**Why not upload the whole document and merge?** The server would have to trust balances the device computed (04 §10). Two devices would also need field-by-field merge rules for a double-entry ledger, which has no safe automatic merge. Replaying commands through the engine needs neither.

Time: `recordedAt` comes from the server clock. The device's time is kept in `commands.client_recorded_at` for information only. The learner-chosen simulation date is unchanged.

## 6. Decision D: guest use and importing it

- The app keeps working without an account ("guest"), saving on the device as it does today.
- **Saving to an account** uploads the local document once: `PUT /v1/learner/import`.
- The server loads the upload through the engine's own load path. It upgrades older data and refuses newer, unreadable or unbalanced data (422, with the reason).
- An import is allowed only onto an untouched account (version 1), or as a deliberate replacement of a known version (`replace: true` with `expectedVersion`).
- Imported documents are marked `origin = 'imported'`, with the attempt ids they brought. Future instructor views can show or leave out work the server did not witness.

**In the app** (`src/services/account/account.ts`). After the code is checked, the app looks at the guest simulation. If it has progress, the learner chooses before anything switches:

| The account | Offered first | Other choice |
|---|---|---|
| Has no progress yet | **Save it to my account** (an import) | Start fresh in the account. The guest simulation stays on the device. |
| Already has progress | **Open my account's simulation**. The guest simulation stays on the device. | Replace the account's simulation, after a named confirmation. This sends `replace: true` with the version the learner was shown. If another device changed the account meanwhile, the server refuses with `CONFLICT` and the app asks again. |

After an upload, the guest simulation on the device starts over, keeping the learner's name, setup and display settings. This means the same progress is never uploaded twice. Signing out, or deleting the account, removes the account's copy from the device, and the guest simulation returns. "Progress" means a transaction, lesson, exercise, draft, setup or budget edit since the simulation started or was last reset (`account/progress.ts`).

## 7. Decision E: sign-in with emailed codes

- **Starting:** `POST /v1/auth/email/start` sends a six-digit code. The answer is the same whether or not an account exists.
- **Finishing:** `POST /v1/auth/email/verify` returns a session token. The first sign-in creates the account and its seed simulation in the same transaction.
- **Codes:**
  - stored only as an HMAC (key `AUTH_CODE_SECRET`, bound to the address);
  - expire after 10 minutes;
  - allow 5 guesses each;
  - each address can request 5 codes an hour and make 15 wrong guesses a day;
  - each network address can start 20 sign-ins and attempt 30 verifications per 10 minutes.
- **Sessions:**
  - the token is 32 random bytes, kept in the device keychain;
  - only its SHA-256 is stored;
  - a session ends after 90 days without use;
  - signing out ends that device's session only.

Why codes rather than the alternatives:
- **Passwords:** we would store password hashes and run resets, and learners reuse passwords.
- **Magic links:** a link opened on another device is awkward in an installed app. A code typed into the app is not.

Not done yet:
- **Email provider.** `MAILER=log` prints codes to the server log, and the server refuses to start with it when `NODE_ENV=production`. Choosing a provider is a cost and licensing decision (non-negotiable 7).
- **Sign in with Apple.** App Store Review Guideline 4.8 asks for an equivalent private sign-in option only when an app offers third-party or social sign-in. Email codes alone do not trigger it. If Google or similar is added later, add Apple at the same time. `identities.provider` is where each provider goes.

## 8. Decision F: the app shell

**Recommended: Tauri 2, one shell for all three platforms.**
- It builds iOS and iPadOS, macOS and Windows apps from the existing Vite build.
- It uses each system's own web view: WKWebView on Apple platforms, WebView2 on Windows. Installers stay small, and there is no bundled browser to patch.
- It is open source (MIT or Apache-2.0).

Alternative: Capacitor for iOS and iPadOS, plus Electron for desktop. That means two shells to maintain, and Electron bundles its own Chromium in every installer.

**Set up 2026-12-16** in `src-tauri/`; see [APP-SHELL.md](APP-SHELL.md). It is built and tested on Linux, and the workflow in `.github/workflows/app-shell.yml` builds it on macOS and Windows when started by hand. Still to do:
- iOS builds need Xcode on a Mac, and an Apple Developer account to ship.
- Windows installers need a code-signing certificate.

What the shell decision means for the code:
- **No website.** The Vite build becomes the shell's front end. Development still uses the browser (`npm run dev`).
- **WebKit testing.** iPhone, iPad and Mac all render with WebKit, so add a Playwright WebKit project next to Chromium.
- **Durable device storage.** A web view's localStorage is not designed to be an app's durable store. In the shell, the guest simulation, its backup and each account's synced copy are files, written whole or not at all (`ShellRepository`, `ShellSyncStore`).
- **Tokens in the keychain.** In the shell, the session is in the OS keychain (Keychain, Credential Manager), never in the web view's storage (`KeychainSessionStore`). Seven small app commands do this; no shell plugin was needed.
- **CORS.** Requests from the web view carry the shell's origin. `ALLOWED_ORIGINS` must list it: for Tauri 2, `tauri://localhost` on Apple platforms and `http://tauri.localhost` on Windows. The shell's end-to-end test confirms `tauri://localhost` on Linux, which uses the same scheme as Apple platforms; confirm `http://tauri.localhost` on a Windows machine. The server refuses any other browser origin.

App Store rules that shaped the server:
- **5.1.1(v), account deletion.** Apps with sign-up must let people delete their account in the app. `DELETE /v1/account` removes the account and everything tied to it.
- **4.8, sign-in services.** See §7.
- **Kids Category and children's privacy.** These apply if the app is aimed at children (§9).

## 9. Audience: what stays open

The server collects only an email address and the simulation. There is no name beyond the learner's chosen display name, no birth date, and no real financial data (non-negotiables 5 and 6).

Before accounts reach real learners, the product owner must choose:
- **13 and over, self sign-up**: works as built. It needs a privacy policy and the App Store privacy labels: email address (account) and user content (progress).
- **Under 13**: needs verifiable parental consent under COPPA in the US, and the Kids Category rules if the app is listed there. Third-party sign-in and analytics become restricted. Email-code sign-in would sit behind a parent flow.
- **School-managed accounts**: needs roster or teacher-created accounts and FERPA-aligned handling. This would add an `organizations` table and teacher roles (Phase 6).

## 10. Risks

| Risk | Mitigation |
|---|---|
| Server rules drift from the device's | It is the same code: `src/services` is bundled into the server. Sync tests run the real engine. |
| One learner's commands race | `SELECT … FOR UPDATE` on the learner row. Tested with 10 parallel syncs. |
| Duplicate or replayed commands | The `commands` log, plus ledger idempotency keys. |
| A database error leaves a half-written state | One transaction per request: on any error nothing is written. |
| Code guessing | HMAC-stored codes, per-code, per-address and per-network limits (§7) |
| A stolen database copy | No passwords, no plaintext codes, only hashes of session tokens |
| The JSON column double-encoded by the driver | Found by the smoke test and fixed (`::text::jsonb`). Tests check that the stored value is an object. |
| The command log grows without limit | A retention rule is still to be decided (KNOWN-ISSUES). Money commands stay safe after pruning, because the ledger keeps their ids. |
| Server hosting and operations are ours | A plain Node process and Postgres 16: any host works. Use managed Postgres for backups. |

## 11. Status and next steps

Done:
- the schema;
- a migration runner (one transaction per file, advisory lock, checksums);
- the server: sign-in, sessions, document read, sync, import, export, backup download, account deletion, CORS, rate limits and configuration checks;
- **the client seam**:
  - `SimulationClient`, the methods the screens use;
  - `SimulationApi` as the guest implementation;
  - `SyncedSimulation` for signed-in learners, with the outbox (§5);
  - one command table shared with the server, so both sides run a command the same way;
- **sign-in and account screens**:
  - `/sign-in` with an emailed code, also reachable from Settings and from first-run setup;
  - the guest-progress choice (§6);
  - Settings → Account: where changes stand, Sync now, download account data, sign out (with a warning when unsent changes would be lost), and delete the account;
  - the account and sync state in the navigation;
  - notices for an ended session and for refused changes;
- 48 integration tests against a real Postgres, 10 of them driving the real client and account code;
- a browser suite against the real server (`npm run test:e2e:account`);
- **the Tauri 2 shell** ([APP-SHELL.md](APP-SHELL.md)):
  - simulations in files written whole or not at all, the session in the OS keychain, the real platform at sign-in;
  - a Content Security Policy that allows only the build's server, and seven commands with no plugins;
  - Rust unit tests, and an end-to-end test of the built app on Linux against the real server (`npm run test:e2e:app`);
  - a hand-started workflow that builds and tests it on macOS and Windows.

Next, each step shippable on its own:
1. **The shell on Apple devices and Windows.** On a Mac with Xcode: `tauri ios init`, a run on an iPhone and an iPad, Playwright WebKit, and signing. Confirm the bundle identifier before the first release (APP-SHELL.md, "Not done yet").
2. **Email provider and hosting.** Choose them after a cost review. Set up TLS and `TRUST_PROXY` behind the host's proxy.
3. **Privacy policy, retention and audience.** This includes the command-log retention rule. The sign-in page says accounts are for people aged 13 and over, following the working assumption in §0; change that line when the audience is decided.

Open decisions for the product owner: audience (§9), email provider, hosting, retention periods, whether to offer Sign in with Apple and Google, the bundle identifier, and signing certificates (Apple Developer Program, Windows code signing).
