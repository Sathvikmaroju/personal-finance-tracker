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
