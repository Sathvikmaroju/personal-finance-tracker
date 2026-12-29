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
