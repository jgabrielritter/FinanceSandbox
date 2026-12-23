# Legacy account architecture retirement

The native Apple app no longer uses accounts or the server. **Nothing on the server or in its
infrastructure has been deleted or changed.** Retiring it is the owner's decision.

## Dependency inventory

| Component | Location | Used by native app | Used by React/Tauri app |
|---|---|---|---|
| Email-code sign-in, sessions, devices | `server/src/auth*`, `/v1/auth/*` | No | Yes (accounts) |
| Learner document and sync | `/v1/learner`, `/v1/learner/sync`, `server/src/commands.ts` | No | Yes |
| Export / backup / import | `/v1/learner/export`, `/backup`, `/import` | No (legacy export file only) | Yes |
| Account deletion | `DELETE /v1/account` | No | Yes |
| Postgres database, hosting | `render.yaml`, `docs/release/deploy-render.md` | No | Yes |
| Email provider | `docs/development/hosting-and-email-options.md` | No | Yes |
| React account UI | `src/services/account/*`, `src/services/sync/*`, `features/account/*`, `AccountSection.tsx`, `src-tauri/src/session.rs` | No | Yes |
| Swift `FinanceNetworking` | removed in PR 9 | Removed | n/a |

## Suggested retirement order (needs owner approval at each step)

1. Ship the native app with local profiles; keep the server running.
2. Announce to signed-in users: export from Settings while signed in.
3. Decide whether the React/Tauri app (Windows) also goes local-only. If yes, remove its account UI in
   a separate change.
4. Turn off sign-up, then sign-in, keeping export available for a notice period.
5. Export or delete server data according to the privacy policy, then shut down hosting and email.
6. Remove `server/` from the repository only after the above.

No step above has been taken.
