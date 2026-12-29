# P7 close: phone checks

Added by the whole-phase review. None of these is verified on a device. The other phone checks stay in their task logs
(P7-T14, P7-T19, P7-T31).

## Must run

- [ ] **A mover that is blind only to the live file** (P7-T14, "Deferred, not blocking" item 2). Such a mover, beside a
  saved copy `recovery-damaged.db`, makes the startup report `aside_complete`. "Erase and start again" must not then
  delete a healthy database. On the device:
  1. Make a saved copy exist (restore once from the recovery screen).
  2. Force-close the app and open it again. It must open Home, never the recovery screen.
  3. In Expo Go and in a dev build, check that `mover.size(live)` is not null for the existing live database.
  If step 2 or step 3 fails, do not release: "Erase and start again" would delete the live data.

## Also check

- [ ] **Folder segments in the file name of the toast** (`code/src/application/files/expoFilePort.ts`, `uriName`). Save a
  backup into a subfolder, for example `Documents/Backups`. The "Backup saved as ..." line must show the file name
  only. `uriName` keeps everything after the last `:` of the URI part, which can include folder names
  (`Documents/Backups/pf-backup-....json`).
- [ ] **Erase on a full or nearly full device.** The erase must still report success. A row
  `erase_scrub_failed:<code>` in `diagnostics_log` says that the VACUUM did not run (ND7-12).
- [ ] **Erase time at a large volume.** The VACUUM and the checkpoint run before the erase answers.

- [ ] **A 32 MiB backup, then a restore of it** (senior review M2), not only a 32 MiB read. The app must not be killed. If it is, the data must be unchanged (rollback, or the partial file is refused).
- [ ] **The time of a 10k restore on the phone** (senior review M3). The desktop budget does not measure expo-sqlite's cost per row.

## Senior review (opus, high), 2026-12-29

- Reviewed `git diff 8f2a1ee..101c386 -- code/` (192 files) against plan item 3. Ran 7 suites, 304 tests passed.
- **No HIGH finding.** On every step traced, the live data is never left half-replaced.
  - The in-app restore is one BEGIN IMMEDIATE transaction.
  - The recovery copy is one atomic `sqlite3_backup` transaction.
  - `assertCopied` catches a busy `backup_step`, whose result the native binding ignores.
  - The foreign-key delete order fires no SET NULL or CASCADE.
  - VACUUM works on Android (`SQLITE_TEMP_STORE=2`).
  - Every expo-sqlite and expo-file-system call matches the installed .d.ts files and the Android sources.
- Under plan item 3, MEDIUM and LOW findings go to Deferred (plan, "## Deferred"). They fit Phase 8 (accessibility, security, performance):
  - M1: no size cap at write time (backup and CSV export). Needs new refusal wording, so it is an owner item.
  - M2: memory peaks near 32 MiB.
  - M3: row-by-row inserts in snapshot.ts.
  - L4: `writeDeviceFacts` can fail after `setAside`, which uses up the saved-copy slot.
  - L5: no WAL truncate after `replaceAll`.
  - L6: a size-0 provider means the whole file is read before the cap applies.
- Reasoned only, not verified on a device: the memory peaks, the cost per row, `backupDatabaseAsync` onto an open WAL destination, and SAF read-back on cloud providers. The reviewer thinks the toast folder-name item is probably fine (`Paths.basename` decodes first). The phone check stays.

## Close summary (2026-12-30)

- **Whole-phase review (opus):** CHANGES, then close fixes, then APPROVE (log P7-close-fixes.md). Committed in 101c386.
- **Checks at 101c386:** `npm run check` exit 0, 5330 tests, perf 41. `npx expo-doctor`: 20/20 checks passed.
- **Quiet portability timings** (`npm run perf:portability`, desktop proxy; not gating, doc 30 §17):

| rows | measure | median ms | target ms | |
|---|---|---|---|---|
| 1000 | backup | 35 | 300 | within |
| 1000 | restore | 421 | 500 | within |
| 1000 | export | 56 | 200 | within |
| 1000 | import | 320 | 400 | within |
| 10000 | backup | 232 | 1000 | within |
| 10000 | restore | 4977 | 2000 | OVER |
| 10000 | export | 282 | 800 | within |
| 10000 | import | 3726 | 1500 | OVER |

  The 10k restore and import overruns are known (P7-T29). Senior review M3 (row-by-row inserts) is the likely cause; it goes to Phase 8 with the phone measure.
- **Senior review (opus):** no HIGH finding (section above).
- **Browser check:** 29 of 30 groups pass at 101c386; groups 26-30 all pass (log P7-close-browser.md). REAL F1, the edit-account screen stayed stale after Undo, is fixed test-first in ce80aa4 (combined review APPROVE). The fix was not re-run in the browser.
- **Owner notes:** erase keeps the buffer setting (PL7-14), so a new ₹100 account after an erase shows Left to spend −₹4,900. OQ7-5 (erase payees) is still open, at the default keep with counters reset (ND7-13).
- **Signed off** 2026-12-30 under the owner's authorisation of 2026-12-28. No merge to `main`.
