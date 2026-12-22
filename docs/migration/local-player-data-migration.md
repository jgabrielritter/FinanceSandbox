# Local player data migration

How existing Finance Sandbox data reaches the native, local-only app. The rule throughout: **existing
data is never silently discarded or overwritten.**

| Where the data is today | Path into the native app | Status |
|---|---|---|
| React/Tauri guest save on the same iPhone/iPad (same bundle id) | On first launch with no profiles, the app finds the Tauri store, reads it with the ported upgrades, and creates the profile "My Financial Journey". The Tauri files are left as they were. | Implemented (`AppModel.load`, `PreviousAppData`); never run on a device |
| React/Tauri guest save on a Mac | The sandboxed native app cannot read the unsandboxed Tauri folder. The learner exports from the React app (Settings → Export) and restores the file in the native app (Settings → Restore from a backup file). | Implemented (legacy export accepted by `Backup.read`) |
| Browser (localStorage) | Same as Mac: export, then restore. | Implemented |
| Signed-in account on the server | While signed in, the React app's Settings → Export (or the server's `/v1/learner/export`) produces the same JSON. Restore it as a new profile. No account is needed in the native app. | Implemented on the native side; the server is unchanged |
| Earlier native builds (PR 9 JSON store) | Not shipped to anyone; no path needed. | n/a |

## Import behaviour

* Accepted inputs: `.fsbackup` files, the React app's export (`{notice, exportedAt, state}`), the
  stored-document wrapper, or a bare document.
* Documents of schema v1 or v2 are upgraded with the ported migrations; v3 is used as is. A newer
  schema is refused.
* The ledger must reconcile, or the import is refused.
* The learner chooses, per profile, **A new profile**, **Replace the existing profile** (only offered
  when a profile with that id exists, and keeps the replaced progress as a checkpoint by default) or
  **Don't restore**.

## Owner actions before release

* Decide whether the native app keeps the Tauri bundle id (`com.financesandbox.FinanceSandbox`). The
  same-device iOS path depends on it.
* Tell signed-in testers to export from the React app before the server is retired.
