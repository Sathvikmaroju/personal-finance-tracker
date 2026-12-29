# P7 close fixes (whole-phase review)

- **Status:** [~] (built in the held-screens worktree, unstaged; review and commit are the main thread's)
- **Mode:** dispatch (worker), high risk: recovery, erase and shutdown on the person's database
- **Started:** 2026-12-29 · **Commit:** not committed

No new user-facing wording. No new package. Paths are under `code/src/` unless they start with `code/`.

## 1. A fault after the restore's copy is not a refusal

**Problem.** After the copy onto the live file, a failed check returned `restore_check_failed` ("your data was not
changed"). The live file was already replaced. "Choose a different file" then always failed with `move_target_exists`,
whose line leads to "Erase and start again", which deletes the saved copy.

**Design.**

- `RecoveryService.restoreFromBackup` returns `Result<RestoreEnd>`, with `type RestoreEnd = 'unchecked' | undefined`.
- A refusal means that the backup is not in place.
- Once `files.copy` has succeeded, no path refuses. `reopenLive` and `runStartupChecks` run in one `try`. Checks that
  pass give `ok(undefined)`. Checks that fail, or either call throwing, give `ok('unchecked')`.
- `RecoveryRestoreSheet` calls `onReload` on every `ok`. It shows "Backup restored" only when the result is not
  `'unchecked'`. The sheet stays busy until the app unmounts it, so it offers no other file.
- The next start runs the startup checks and opens Home or recovery. On recovery, restore is not offered
  (`move_target_exists` in the slot rule), and save and start again are.
- `restore_check_failed` from staging (before anything is touched) is unchanged and still offers another file.

**Added on review: the copy fails after the live database was copied aside.** A readable live database is copied aside,
then writing the device facts into staging, or the copy onto the live file, fails. The saved-copy slot is then full, so
"Choose a different file" always refused `move_target_exists`.

- The service now returns `ok('unchecked')` on that path. It neither opens, writes nor removes the saved copy, and it
  does not touch the live file.
- When the live database is left as it was (the expected case), the next start gives recovery for the live database's
  own check codes, not `aside_complete`. Restore is then not offered; save and start again are.
- When the live file is left empty, the next start gives `aside_complete`, and restore is offered again.
- The person sees no message about the failed restore (no new wording).
- When the live file was moved (not copied), the path is unchanged: `recovery_copy_failed`, and another attempt works.
- RED: `+ "rule": "recovery_copy_failed",` for `- "value": "unchecked",` (4 tests). Two existing tests flipped to
  `ok('unchecked')`; their other assertions are unchanged.

## 2. Erase resets the payee use counters (ND7-13)

**Decision ND7-13 (main thread, 2026-12-29).** Payees stay (OQ7-5 is open; `ERASE_REMOVES_PAYEES` is not flipped), but
the erase transaction sets `times_used = 0` and `last_seen = first_seen` on every payee, so no recent-payee chip
appears. `first_seen` and `usual_category_id` stay. `last_seen` is `NOT NULL`, so it takes `first_seen`. The change count
assertion includes these rows.

## 3. Erased rows leave the file (ND7-12)

**Decision ND7-12 (main thread, 2026-12-29).** After the erase commits, `removeErasedPages`
(`data/portability/bulkWrite.ts`) runs `VACUUM`, then `PRAGMA wal_checkpoint(TRUNCATE)`.

- It runs in the Writer, on the same queue slot as the erase, so no write can run beside it.
- A failure, or a busy checkpoint, does not fail the erase. It writes `erase_scrub_failed:<code>` to
  `diagnostics_log` (`invariant_failure`, no table or record ID) in the database that the erase just checked.

## 4. The advised recovery path has an acceptance test

`__tests__/recovery.acceptance.test.ts`, "save what can be read, start again, then import it", for D-02B, D-06 and
D-12. The database is made unopenable by deleting `app_meta`, so every record still reads. Salvage, start again and
import give no invalid row, skip the 14 default categories and the system rows, and give the same transactions as an
import of a normal export (categories compared by name). One row in each image gets a note, a time and an edit stamp,
because the datasets hold none. No source change was needed.

## 5. `close()` drains both queues

`startServices` makes the session queue and the recovery queue. `createRecoveryService` takes the second one as `lock`.
`close()` awaits an empty job on each, then closes the live handle.

## 6. The clock of the recovery restore sheet

`AppStartup` carries `clock` when `services` is null. `App.tsx` passes it to `RecoveryScreen`, which passes it to
`RecoveryRestoreSheet`.

## 7. A pending toast is dropped

`ToastHost.dropToastAfterReload()`. `App.tsx` calls it when a start lands on the recovery screen or fails.

## Evidence

RED, each before its source change:

| Fix | RED line |
|---|---|
| 1 service | `+ "rule": "restore_check_failed",` for `- "value": "unchecked",` |
| 1 screen | `Expected number of calls: 0 / Received number of calls: 1` (`1: "Backup restored"`) |
| 2 | `- Array []` / `+ Array [ "Corner shop", ]` |
| 3 free pages | `expect(diskBytes().includes(NOTE)).toBe(false)` gave `Received: true` |
| 3 log, queue | `+ Array []` for the log row; `- "vacuum start", - "vacuum end",` for the order |
| 4 | none: a test gap, green on the first run; proved by mutation |
| 5 | `- Array []` / `+ Array [ "closed", ]` (recovery and session) |
| 6 | `Unable to find an element with accessibility label: Made on, 3 Nov, 9:07 pm` |
| 7 | `Received: <Text accessibilityLabel="Backup restored" ...>` (3 tests) |

Existing assertions changed, each for the decided behaviour:

- `recoveryService.test.ts`: the failed startup check and the failed reopen now expect `ok('unchecked')`. Their other
  assertions are unchanged.
- `eraseService.test.ts` and `bulkWrite.test.ts`: the payee rows now expect the reset counters.

Mutations: 29, each from a copy, restored from the copy and byte-compared. All caught. The first run of 4b (salvage
blanks note, time and edit stamp) survived because the datasets hold none; the typed row was added, and 4b then failed
3 tests.

`npm run check` from `code/` (log outside the repo): exit 0; `check: scans passed`; typecheck passed; `Test Suites: 200
passed, 200 total`, `Tests: 5330 passed, 5330 total`; perf `Test Suites: 3 passed, 3 total`, `Tests: 41 passed, 41 total`.

## Open items (not changed)

1. **After a failed copy onto a copied-aside database, restore is not offered on the recovery screen.** The saved
   copy holds the slot until "Erase and start again" (see OQ7-10).
2. **After `unchecked` leads to recovery,** salvage reads the restored file only. "Erase and start again" deletes the
   saved copy of the earlier damaged data. Salvage from the saved copy is already deferred (D-C12).
3. **An action that never ends now also holds Retry** at "Opening the database…", because `close()` waits for it.
4. **`recovery.inspect` without services is not in the recovery queue.** Only the modal restore sheet calls it, so Retry
   cannot be pressed beside it.
5. **A kill between the erase commit and the VACUUM** leaves the erased rows in free pages until the next erase.

Phone checks: `docs/build/tasks/P7-close.md`.
- Whole-phase re-review (opus): APPROVE (307 tests re-run). Fix 1 and its sibling leave the saved copy untouched; startup is safe with live intact, empty or missing. ND7-12 VACUUM and the checkpoint run after COMMIT on the Writer slot (judged safe; device run at the phone check). ND7-13 resets the counters in the erase transaction. Assertion flips only add stronger checks. Nits: the scrub-fault log uses event invariant_failure (writer.ts:432); the newer-version state does not drop pending toasts (unreachable from a restore).
