# Phase 7 "Data portability" Implementation Plan

> Drafted 2026-12-28 by the planner (architect, opus), after the planner's own adversarial pass. **Revision 1 (2026-12-28):** revised for two adversarial reviews (feasibility, sonnet, against the SDK 58 `filesystem` and `sqlite` docs; data safety, opus), which both said "changes needed". Every finding is handled; see "Adversarial pass 2 (reviews)". The main-thread decision on the rename problem is applied (PL7-6, EX-13). Not yet approved. The main thread approves it under the owner's authorisation (PROGRESS "Awaiting owner" (e) and the owner's 2026-12-27 instruction to build through Phase 10 with a browser check and an Opus senior review at each close), after it settles the "Owner questions" below or takes their defaults. No merge to `main`.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. UI tasks also follow the phased frontend flow in "UI flow" below.

**Goal:** A person can keep a copy of everything outside the app, move it to a new phone, take a spreadsheet out, bring rows in without doubling anything, erase the device, and get back on their feet when the database is damaged. Doc 28 Phase 7 "Done when": a round trip is identical on every doc 23 dataset that is built, and every D-16 defect is caught and reported by row. This phase builds backup with a verified write (F-21); a staged, validated restore that replaces everything (F-22); CSV export with the fixed column set, reference sheets and injection escaping; CSV import with ID-only resolution, a preview and skip-on-collision (F-23); "Erase everything" (BD-05, FX-10); the migration framework and its chain test; the recovery screen and the newer-version screen (Group J); screens S-27 to S-29; and the Phase 5 carried item, an upper bound on user-entered amounts.

**Architecture:** The same four layers under `code/src/` (engineering doc 25 §11). Doc 25's `portability/` module maps onto them (PL7-1): pure codecs, the import plan and the backup format in `domain/portability/`; snapshot reads, staging loads, the bulk write path, the read-only database check and the migration runner in `data/`; `BackupService`, `CsvService`, `EraseService` and `RecoveryService` in `application/`, which reach files only through one port, `FilePort` (PL7-2). **Restore never touches live data until a full copy has passed every check** (PL7-5): the backup loads into a separate staging database, migrates there, and is checked there; then one SQLite transaction on the live connection deletes and re-inserts every user table and re-checks the result before COMMIT. Any failure rolls back, so the live data stays as it was (T-120). **CSV import is all-or-nothing** (PL7-9): validation writes nothing and returns a preview; the confirmed import re-plans from the same file text inside one `Writer.run` and refuses if the plan differs from the preview. **The damaged database is never deleted by recovery** (PL7-16): it is copied aside first, and a validated backup is copied onto it with the SQLite backup API. Restore, import and erase clear the Undo slot; a backup does not.

**Tech Stack:** As Phase 5 (`docs/build/plans/phase-5.md` header): Expo SDK 58, React Native 0.88.2, React 19.3.0, TypeScript strict, Jest with `jest-expo ~58.0.18`, `@testing-library/react-native`, `expo-sqlite ~58.0.20`, Node 22 `node:sqlite` in Jest, React Navigation (BD-29), Expo web as a test tool only. `expo-crypto` (installed) gives SHA-256. **One new direct dependency, behind gate P7 (OQ7-1): `expo-file-system`** (58.0.18 is already in `node_modules` as a dependency of `expo`; its `Directory.pickDirectoryAsync` and `File.pickFileAsync` use the Android system picker). **No native module and no custom dev client** (main thread, 2026-12-28: keeps Expo Go and the EAS budget). The worker confirms every API against the SDK 58 docs (https://docs.expo.dev/versions/v58.0.0/sdk/filesystem/ and /sqlite/, read offline from the installed package types where possible) and adds the package only with `npx expo install expo-file-system`. No `expo-document-picker` unless the SDK 58 docs show that `expo-file-system` cannot pick a file (then ask). Never `expo-sharing` (doc 16 §9).

**Spec:** `docs/engineering/28_Implementation_Plan.md` Phase 7, read with engineering docs 03 (§13, L29, L49, L118), 05, 14 (§4-§9), 16 (all; §2 L55 and L66 require UUID IDs), 18, 20 (§5, §6, §10, §11), 21 (L41-44), 22 (Group I, Group J, T-73 to T-75), 23 (D-15, D-16, generator requirement 7), 25 (§9, §11, §12), 26 (§10), 27 (all); shared docs 10 (F-21 to F-23), 11 (S-19, S-27 to S-29), 18 (L80-93); design doc 30 (P0-04, P1-37, P1-54, P1-57, §16, §17), design doc 32 (D-03c, D-05d, D-09, D-21, D-29, Q-2, FX-10, FX-17, BD-05, BD-06, BD-17, BD-34, BD-70, BD-75), design doc 33 (FX-10), `docs/shared/Requirements_Exceptions.md` (EX-01, EX-03, EX-07), and the prototype `docs/design/prototype/Personal Finance App.dc.html` (2523, 2723-2732, 3683, 3900-3917). The inventory `docs/build/plans/phase-7-inventory.md` lists every source line read and the planner's corrections at its top.

## Decided

The planner settles these from the sources, or picks the simplest design that meets them. Each is logged in design doc 32 as "PL7-n" by Task 32.

| ID | Question | Decision | Used in |
|---|---|---|---|
| PL7-1 | Where does doc 25's `portability/` module live? | In the existing layers: `src/domain/portability/` (pure), `src/data/portability/` and `src/data/migrations/` (SQL), `src/application/` (services) and `src/application/files/` (the port and its adapters). The per-layer scan rules then hold unchanged. | 1, all |
| PL7-2 | How does the app touch files? | One port, `FilePort` (`src/application/files/filePort.ts`): `pickFolder()`, `pickFiles(kind, multiple)`, `writeTextVerified(folder, name, mime, text, verify)` (returns the file as created, with the name the system gave it), `readText(file, maxBytes)`, `remove(file)`. Three adapters: Node (tests, `src/testfixtures/nodeFilePort.ts`), device (`expoFilePort.ts`, gate P7), web (`webFilePort.ts`, a test tool). Only `expoFilePort.ts` and `src/data/sqlite/expoDatabaseFileMove.ts` (Task 9b, D-C6) import `expo-file-system` (scan rule B-FILES). The `Hasher` port lives in `domain/portability/types.ts`, because domain codecs take it (B-DOMAIN). | 1, 11, 14, 15 |
| PL7-3 | Backup file format | UTF-8 text, two lines. Line 1: a JSON header `{ format: "personal-finance-tracker-backup", format_version: 1, schema_version, app_version, created_at, counts: { <table>: n }, checksum }`. Line 2: the JSON payload `{ tables: { <table>: { columns: [...], rows: [[...]] } } }`, rows in rowid order. `checksum` = SHA-256 hex of the payload line (`expo-crypto` `digestStringAsync` on device, `node:crypto` in tests). Tables are `DUMP_TABLES` minus `app_meta`. File name `pf-backup-YYYY-MM-DD-HHmm.json`, MIME `application/octet-stream` (PL7-6). | 6, 16 |
| PL7-4 | Which values does a restore keep from the device? | `app_meta` is not in the file. The restore keeps the live `install_id` and `last_migration_at`, sets `schema_version` to the current one and `canonical_version` to `live + 1` (it never goes down), and keeps the live `preferences.last_backup_at`. Every other preference comes from the backup (`month_start_day` too: OQ7-6). The four system rows (`starting_balance`, `outside`, `interest`, `not_recorded`) stay as they are on the device; a backup without all four, or with one whose fixed fields (class, subtype, kind, `is_system`) differ from the seed, is refused (`backup_corrupt`). Their timestamps are not compared (PL7-18). | 12, 16 |
| PL7-5 | How does restore replace live data? | Stage, then one transaction: read and check the file → remove any leftover staging file, then open a fresh staging database (PL7-28) → create the schema at the backup's version (`ddlFor`), seed the four system rows with `systemSeedStatements(at)` (`v1.ts:426`, as `bootstrap.ts:33` does) and insert one `app_meta` row at that version → `loadSnapshot` (which checks the file's system rows against the seeded ones on their fixed fields and skips them) in one transaction with `PRAGMA defer_foreign_keys = ON`, tables parents-first → `migrate(staging, { safetyCopy: false })` → `checkDatabase(staging, { integrity: true })` and `assertOccurrenceRows`, and counts against the header → on the live connection, in one transaction (`Writer.replaceAll`): delete the user rows in PL7-19 order, insert from staging in rowid order, re-run `checkDatabase(tx, { integrity: false })` and compare `portableDump(live)` with `portableDump(staging)` → COMMIT. Any failure: ROLLBACK, remove staging, live untouched. No file swap. | 10, 12, 16 |
| PL7-6 | Verified write (main-thread decision, 2026-12-28) | `File.rename` always throws on a picked `content://` folder (SDK 58 `FileSystemPath.kt` renames through `javaFile`), and a move from app storage into a picked folder is a copy and a delete. So `writeTextVerified` writes the **final name** directly, reads it back, runs `verify(readBack)` (a full `decodeBackup` of the read-back text, then a checksum compare; for a CSV, a full `parseCsv`), and deletes the file on any failure. A process killed mid-write can leave a final-named partial file; its checksum fails, so `inspect` refuses it (`backup_corrupt`) and it is never restored. This amends T-121 ("leaves no partial file") as **EX-13** (logged by Task 32; OQ7-8). The device adapter creates files with `application/octet-stream` (backups) or `text/csv` (CSV), because `createFile(name, null)` means `text/plain` and Android may append `.txt` or ` (1)`; it always uses the name of the file it gets back. | 10, 11, 14, 15 |
| PL7-7 | CSV v1 format | Doc 16 §1 exactly, plus a `time` column after `date` (OQ7-4). Header line keys as doc 16 §1, plus `from=` and `to=` for a period export. UTF-8 BOM (written as the escape `\uFEFF`: SRC-CHARS forbids the literal), RFC 4180 quoting, `\r\n`. A reference sheet is known by its column row, not its file name. | 4, 5, 17 |
| PL7-8 | Injection escaping that still round-trips | On export, a text field that begins with `=`, `+`, `-`, `@`, tab, CR or `'` gets one leading `'` (doc 20 §6 plus OWASP's tab and CR). On import, a text field that begins with `'` followed by one of those characters loses that one `'`. So any note, name or label survives T-73 byte for byte. An unescaped field that begins with a formula character imports as plain text, with a warning on its row. Number, ID, date and boolean columns are never escaped. | 4, 5, 8a, 8b |
| PL7-9 | Import write path | `CsvService.validate(files)` reads each file once, writes nothing, holds the texts in memory under a token, and returns `ImportPreview` (rows read, new, already here, invalid with row number and reason, warnings, the token, and a plan digest). `CsvService.importCsv(token)` re-plans **from the held texts** inside `Writer.run`'s `prepare` against the current database and refuses with `import_stale` if the plan digest differs (the database changed). A file edited after the preview cannot change what is written, because the file is not read again. Reference rows go in `otherRows`; transactions in `insertedTransactions`; `keepOtherMatches` runs in `prepare` (PL7-11i). Rows are inserted, never updated; an existing payee's counters are not touched. One `canonical_version` bump; `undo.clear()`. No Undo toast (doc 16: the preview is the safeguard). | 8b, 17 |
| PL7-10 | Row numbers in reasons | The record number a spreadsheet shows: the comment header is row 1, the column row is row 2, the first data row is row 3. With no comment header (a warning), the column row is row 1. | 4, 8a, 8b |
| PL7-11 | Import resolution rules beyond doc 16 §2 | (a) Loans: an account row with subtype `loan` (v1 allows it, `ck_accounts_subtype`) is invalid, and so is every row that uses it (D-03c). (b) A card row without a due day is invalid (FX-17), so the Phase 2 one-time due-day prompt is not needed (closes the carried item). (c) A reference row whose ID is new but whose name clashes with an existing row of another ID (`uq_categories_name`, `uq_accounts_name_active`) is invalid, and so is every row that uses it. A payee row that clashes on `normalized_name` is skipped with a warning; rows that use its ID get a NULL payee with a warning (doc 16 §7). (d) Rows may go into an archived account, but every archived account the import touches must end at zero (EX-01); if one would not, every row that touches it is invalid. (e) An unresolved `payee_id` or `commitment_id` becomes NULL with a warning (doc 16 §7). (f) A NUL character or an invalid UTF-8 sequence makes the row invalid. (g) An amount over the import bound (OQ7-2) is invalid. (h) `date` after today, or today with `time` after now, is invalid (D-21). (i) A commitment row imports through the same rules as a new bill, with the same first amount-history row that `CommitmentService.create` writes (`commitmentService.ts:346`); the import runs `keepOtherMatches` (BD-75, `matching.ts:441`) so a new bill or a new payment never takes a paid month from an existing bill. (j) A back whose parent row is in the file but invalid is itself invalid (`parent_invalid`). (k) Every ID is a UUID or one of the four system IDs (doc 16 §2 L55, L66). | 8a, 8b |
| PL7-12 | File size limit | `readText` refuses a file over **32 MiB** (`file_too_large`), because the device adapter holds the whole text in the Java heap and then in JavaScript. A 100k-transaction export is about 30 MB (inferred: about 300 bytes a row), so the cap may refuse a 100k export; the phone check in the close measures a 10k backup and a 32 MiB read on the owner's phone, and the cap changes only with that evidence. | 11, 14, 16, 17 |
| PL7-13 | Export scope | "Everything", "Current filter" or "A period" (from and to dates, both ≤ today). P1-37 (design doc 30, which outranks the prototype) keeps the prototype's current-filter CSV, named by its scope, and adds the full CSV for round trips (T-73); copy NC7-138 and NC7-139 (`docs/build/design/phase-7-ui-brief.md`, MT7-12). "Current filter" holds the transactions that match the Transactions screen's filter at the moment of export, through `TransactionQueryService` (no new SQL); with no filter it equals "Everything". Header `scope=filter` (doc 16 amended by Task 32). The four reference sheets are always whole. Five files with one timestamp prefix (`pf-export-YYYY-MM-DD-HHmm-transactions.csv`, `-accounts.csv`, `-categories.csv`, `-payees.csv`, `-commitments.csv`) go into the picked folder, each through `writeTextVerified`. Order: date, then time (empty first), then `created_at`, then `id`. | 5, 17, 22 |
| PL7-14 | Erase scope (BD-05, FX-10, doc 11 S-27) | One bulk write, in PL7-19 order, removes commitment occurrences, amount history, balance checks, spending limits, transactions (backs first), commitments and every non-system account. It keeps the system rows, every category (custom ones too), preferences and `last_backup_at`. Payees: kept, as doc 11 says ("and nothing else"), behind one switch `ERASE_REMOVES_PAYEES = false` (OQ7-5). Then `undo.clear()` and Home shows its first-run state (P0-04). | 12, 18a, 24 |
| PL7-15 | Migration framework | `src/data/migrations/`: an ordered registry (empty in this build, so `SCHEMA_VERSION` stays 1) and a runner that follows doc 27 §3: pre-flight (`checkDatabase`) → fingerprint (balances, transaction count, monthly spend; pure, in `domain/portability/fingerprint.ts`) → a safety copy `pre-migration-v<n>.db` beside the live database (`DatabaseFiles.copy`, no file package) → one transaction per step → checks after each step → fingerprint compare (one paisa of drift aborts) → commit the version and set `app_meta.last_migration_at`. **On failure:** roll back, copy the safety copy back onto the live database, then write one `diagnostics_log` row with `event = 'startup_check_failure'` and `rule = 'migration_failed_v<n>'` (v1 allows only three `event` values, `ck_diag_event`, and `app_meta` has fixed columns, `v1.ts:329-340`: no schema change), and open the recovery screen. **The runner refuses to migrate while a `migration_failed_v<n>` row for its target exists** (the same build never tries again; doc 27 §3). The safety copy is kept 7 days after a success: there is no database-list or file-time API in `expo-sqlite` 58, so the runner probes the known names `pre-migration-v2.db` … `pre-migration-v<SCHEMA_VERSION>.db` and ages them by `app_meta.last_migration_at`. A v1 database opens with no migration, no file written and no row changed. The chain is tested with test-only registries (T-122, T-119). Restore staging runs the same chain with `{ safetyCopy: false }`. | 9, 13, 16 |
| PL7-16 | Recovery and newer-version screens (doc 14 §9, Group J) | Phase 7, not Phase 8 (inventory correction 1). A failed startup check, a database that fails to open, or a bootstrap that fails with `write_failed` on an unreadable file opens a read-only recovery screen with three actions in this order: (1) save what can be read as CSV; (2) restore from a backup, in these steps (D-C6): (a) stage and validate the backup; (b) confirm no live handle is open; (c) try `files.copyToName(live, 'recovery-damaged.db')` (verified by Task 9); (d) if the live file cannot be opened, or fails with `SQLITE_NOTADB` or `SQLITE_CORRUPT`, move its bytes aside with `DatabaseFiles.moveAside` (Task 9b): `-wal` and `-journal` first, then the main file, to `recovery-damaged.db*` in the same folder, stopping if a target exists (sidecars first, because SQLite deletes a `-wal` or hot journal that sits beside a zero-page file); (e) check that each moved size equals the original; only then open the live name (a fresh file), run the verified `files.copy(staging → live)` and `reopenLive`; (f) on any failure the bytes stay aside and the screen stays on recovery. Without gate P7 (no `expo-file-system`, so no `moveAside` on device), recovery refuses the restore and offers only "start again"; then reload; (3) start again: after a typed confirmation, close the live handle, remove the live file and `recovery-damaged.db`, re-create v1. **The damaged database is never deleted except by "start again".** **Accepted limitation (D-C12):** to diagnose the damaged live file at every launch, the app opens it (`openForStartup` → `isNewer` → set aside), and SQLite then folds a valid `-wal` into the main file or deletes an unusable `-wal` or `-journal`, even on a NOTADB open. Only the sidecars of an unreadable main file are lost, and nothing in the app could read them. Avoiding it needs a byte-copy primitive (no native module, main-thread decision). Logged as EX-14 (Task 32). Nothing is repaired silently. A database or backup from a newer schema opens a blocking screen with no destructive action and no link (no network, no store listing yet). | 9, 18b, 19, 25, 28 |
| PL7-17 | Rowid order survives a restore | The backup payload keeps rowid order per table, and the restore inserts in that order into emptied tables, so `balanceCheckRepository.ts:81`, `commitmentRepository.ts:274` and the period-read keyset (`transactionRepository.ts:354-371`) see the same order (closes the Phase 3 Deferred line). T-75 checks the per-table ID sequence in rowid order as well as `canonicalDump`. | 6, 10, 27 |
| PL7-18 | What counts as "identical" | `portableDump` = `canonicalDump` without the `app_meta` lines, with `preferences.last_backup_at` blanked and with the `created_at` and `updated_at` of the four system rows blanked (they hold each device's first-launch time, so two phones never agree on them), plus the per-table rowid sequence. T-75 compares `portableDump`. T-73 compares the five CSV files byte for byte, after replacing the `exported_at=` value. | 10, 27 |
| PL7-19 | Delete order under RESTRICT and SET NULL | Two concerns shaped it. (1) RESTRICT: the planner read the SQLite docs as checking `back_of_id … ON DELETE RESTRICT` at once even with deferred foreign keys; **Task 12 measured on `node:sqlite` that with `PRAGMA defer_foreign_keys = ON` the RESTRICT check is also deferred to COMMIT** (D-C10), so that claim was wrong for this build. The backs-first order is kept as defence: it costs nothing, it holds if a path runs without the pragma, and the device SQLite build is not yet measured (the Phase 7 phone check confirms it). Design doc 32 line for the main thread (Task 32): "PL7-19 amended 2026-12-28: under `defer_foreign_keys = ON`, ON DELETE RESTRICT is deferred to COMMIT (measured on node:sqlite, Task 12); bulk deletes keep the backs-first order as defence; device behaviour checked at the Phase 7 phone check." (2) SET NULL: a fired `ON DELETE SET NULL` action (`commitment_occurrences.matched_transaction_id`, `v1.ts:243`; `balance_checks.resulting_transaction_id`, `v1.ts:279`) updates rows the Writer did not declare, which breaks its `total_changes()` check. So every bulk delete runs: occurrences → amount history → balance checks → limits → `kind = 'back'` transactions → other transactions → commitments → (replace only) payees → non-system accounts → non-system categories (RESTRICT: `v1.ts:128, 168, 257`). Erase stops after accounts (payees only when `ERASE_REMOVES_PAYEES`). This matches `TX_DEPENDENT` in `changeSet.ts:72`. No cascade and no SET NULL fires, so the declared change count stays exact. | 12 |
| PL7-20 | Restore and entry bounds | A restore applies the schema CHECKs, INV-01, INV-15, the other startup checks, INV-08 and the loan refusal. It does not apply the entry bound (OQ7-2) or D-21: the file holds this app's own data, and refusing it would lose data (a backup from a phone whose clock ran ahead stays restorable). CSV import applies both. | 8b, 16 |
| PL7-21 | App version in files | `APP_VERSION` in `src/application/appVersion.ts`, with a test that it equals `app.json` `expo.version`. No `expo-constants`. | 1 |
| PL7-22 | Files and masking | Files are never masked (D-05d). Hide all does not change any export or backup. "Your data" works with Hide all on. | 5, 6, 27 |
| PL7-23 | Last backup date, and Undo | `Preferences.lastBackupAt: IsoTimestamp | null` (the column exists, `v1.ts:299`). Written by a new Writer method `recordBackupTime(at)` after a verified write only: one `UPDATE` of that column in its own transaction, **with no `canonical_version` bump**, because the column is a device fact outside `portableDump` and no financial read uses it. So a pending Undo survives a backup (the Undo slot checks `canonical_version`, `undoService.ts:109-111`); a test applies the Undo after a backup. The row shows "Last one: {date}" or "Last one: never" (P1-37). | 12, 16, 20 |
| PL7-24 | Diagnostics | Every Phase 7 failure is logged with a code, a table name and row IDs only: never a file name, path, amount, name, note or CSV cell (doc 20 §3, T-129). Rows use the existing `event` values (`ck_diag_event`). | 16-18b, 27 |
| PL7-25 | Cache rebuild steps | Doc 16 §2 step 6 and doc 16 §5 "rebuild rollups" have nothing to rebuild until Phase 8 builds the cache. Every Phase 7 bulk write bumps `canonical_version`, which is the cache key Phase 8 will check (doc 15). T-128 stays in Phase 8. | 12 |
| PL7-26 | Datasets not built | D-03, D-04, D-11 and D-13 are not built in Phase 7. Task 26b adds a dataset registry; each joins the round-trip tests when its phase builds it. | 26b, 27 |
| PL7-27 | Default categories in an empty import target | T-73's target is the literal "empty database" of doc 16 (system rows only), through `initializeDatabase(db, { clock, newId, seedDefaults: false })`, used only by tests. A separate test imports D-02 into a normal fresh install (Task 27); it depends on OQ7-3. | 3, 27 |
| PL7-28 | Staging files | One staging name, `restore-staging.db`. Every restore removes it before opening it (a killed restore can leave it), and startup removes it (Task 19). `DatabaseFiles.remove` closes an open handle first and treats a missing file as done (`deleteDatabaseAsync` throws on a missing or open database). | 9, 16, 19 |
| PL7-29 | The read-only database check | `checkDatabase(ex: SqlExecutor, opts: { integrity: boolean }): Promise<StartupFinding[]>` runs every startup check and writes nothing, so it can run inside a transaction (`integrity: false`, because `PRAGMA integrity_check` is skipped there) and on staging. `runStartupChecks(db, deps)` becomes `checkDatabase` plus the existing logging. Task 12 owns this split. | 12, 13, 16, 18b |

## Owner questions

Each has a default. The main thread may take the default under the owner's authorisation; the question then goes under "REVIEW WHEN AWAKE" in PROGRESS.md.

| ID | Question | Recommended default | Blocks |
|---|---|---|---|
| OQ7-1 (gate P7) | Add `expo-file-system` as a direct dependency (system folder and file picker, local files only)? Not `expo-document-picker`, not `expo-sharing`. | Yes. The package is already inside `expo`'s own dependencies; the app calls none of its network functions (scan rule NET bans them). | Task 14 only. Everything else runs on the Node and web ports. |
| OQ7-2 | The upper bound on user-entered amounts (Phase 5 Deferred) and its error copy. | The keypad's caps (`calculator.ts:22-25`): ₹99,99,99,999.99 for every amount, ₹9,99,99,99,99,999.99 for a move and an opening or checked balance. Applied to every entry path and to CSV import; not to restore (PL7-20). Copy draft (G7): message "That amount is too large." in `errors.ts`, and a hint "The most is {max}." filled by `src/app/format/` (B-FORMAT forbids `₹` in `errors.ts`). | Task 2 copy; values behind one constant pair. |
| OQ7-3 | Give the 14 default categories fixed IDs in new installs? | Yes, as 14 hard-coded 36-character UUID constants (doc 16 §2 L55, L66 allow only UUIDs and the four system IDs). Without them, a CSV from one fresh install cannot import into another: every default category clashes by name (`uq_categories_name`). Existing installs keep their IDs (doc 27 §7), so a CSV from the owner's current phone still clashes on default categories in a new install; the move-phone path is backup and restore. | Task 3; the fresh-install test in Task 27. |
| OQ7-4 | Add a `time` column after `date` in the CSV (doc 16 §1 lacks it; D-09 keeps an optional time; doc 16 §2 validates it)? | Yes; log as EX-12. Without it, T-73 still passes but every time of day is lost on the CSV path. | Tasks 5, 8b, 32 |
| OQ7-5 | Does "Erase everything" remove payees? Doc 11 says "and nothing else" (payees stay); the name and the prototype body say everything. | Erase them (a list of old payee names is personal data that outlives the erase). Build default is the spec reading (keep) behind `ERASE_REMOVES_PAYEES`, flipped when the owner says so. | Task 18a |
| OQ7-6 (G-41 touched) | A restore copies the backup's `month_start_day`, which can move every report period with no warning. The period-shift warning belongs to G-41, which is undecided. | No extra line in Phase 7. The restore metadata sheet does not mention it; G-41's answer adds the warning to both paths. | Nothing |
| OQ7-7 (gate G7) | May the main thread approve the Phase 7 copy batch (Task 7), as it did for G5 (BD-70), with owner review later? It includes the backup disclosure (doc 20 §5), the About sentence "only your own backup can recover the data" (doc 16 §8, doc 20 §11), the folder hint "choose or create a folder" (Android 11 and later can refuse the storage root and Downloads in the folder picker), the recovery screen and every refusal. | Yes. | Tasks 20-25 |
| OQ7-8 (review only) | EX-13: T-121 is amended. An interrupted backup in a picked folder can leave a final-named partial file, which fails its checksum and is refused by `inspect`; the app deletes it when the failure is caught. This is the main thread's decision (no native module). | Accept, as decided. | Nothing |
| OQ7-9 (review only) | Getting Phase 7 onto the owner's phone needs one EAS build (1 of the 15 free builds, BD-42) once `expo-file-system` is added; Expo Go can test it first. | One build at the Phase 7 close, only when the owner asks. | The phone check (close step 7) |
| OQ7-10 | After a successful recovery restore the saved copy `recovery-damaged.db` stays, so a later recovery finds the slot full and can offer only "start again". Should a successful restore free the slot (numbered aside names, or a "clear saved copy" action)? | Meanwhile: keep one saved copy, replaced only through "start again". The Task 18b reviewer recommends one saved-copy slot per incident: it is the real fix for the remaining refused retry (after a failed copy onto a readable live file that was not moved). | Task 18b (later change) |

**Undecided gaps.** G-41 is touched as data only (OQ7-6). G-30, G-38, G-40 and G-60 are not touched. Nothing here decides any of them.

## Spec conflicts found while planning

Task 32 logs each in design doc 32 (or `Requirements_Exceptions.md` where marked). Inventory §8 lists the sources.

1. **No `time` column** (doc 16 §1 vs §2 and D-09): OQ7-4; EX-12.
2. **Default categories vs "import into an empty database"** (doc 16 §1 vs `bootstrap.ts:39-54`): PL7-27, OQ7-3.
3. **`portability/` module** (doc 25 §11): PL7-1.
4. **File swap vs one transaction** (doc 16 §5, doc 14 §6): PL7-5. Same guarantee, fewer moving parts.
5. **Safety backup as a full backup file** (doc 27 §3): a SQLite copy beside the database (PL7-15); it needs no file package and restores with one copy.
6. **Restore confirm before the file** (prototype 2724): P1-37 wins (file first, then date, count and version, then confirm).
7. **"CSV of transactions in the current filter"** (prototype 3903; doc 11 S-28 offers only all or a period): P1-37 outranks S-28 and keeps the current filter beside the full CSV (PL7-13, D-C5); doc 16 §1's `scope` key gains `filter`.
8. **"Written to Downloads"** (prototype 3903 toasts): doc 20 §5 and P1-37 win (picked folder; no copy names a path).
9. **Fixed import numbers** (prototype 2728): S-29 wins (preview, then real numbers).
10. **One-tap erase of transactions only** (prototype 2523): BD-05, P1-54, FX-10 win (PL7-14).
11. **PDF row and sheet** (prototype 2715-2721, 3903): BD-06; not built.
12. **Escape set vs round trip** (doc 20 §6 vs T-73): PL7-8.
13. **Backup sentence missing** from the prototype About and onboarding (doc 16 §8, doc 20 §11): G7 adds it.
14. **One-time due-day prompt** (doc 03 L29, L49): import refuses a card without a due day (PL7-11b); the prompt is dropped.
15. **"Rebuild rollups"** (doc 16 §2, §5): PL7-25.
16. **Recovery screen phase** (`startupChecks.ts:11` vs doc 28): PL7-16; Task 12 fixes the comment while it splits the file.
17. **Storage permission** (doc 20 §10): the system picker is the consent; no runtime permission (inferred; checked on the phone).
18. **D-21 on restore** (doc 03 L118): PL7-20.
19. **Device facts in "every canonical table"** (doc 16 §4): PL7-3, PL7-4.
20. **Erase and payees** (doc 11 S-27): OQ7-5.
21. **"Missing columns default"** (doc 16 §2, §6): v1 is the first CSV version; a missing required column refuses the file; an unknown extra column is ignored with a warning.
22. **"Or scheduled reminder"** (doc 10 F-21): reminders are not built (D-28).
23. **"With a link to update"** (doc 27 §1): no link (no network, no store listing yet).
24. **Loans are representable in v1** (`ck_accounts_subtype` allows `loan`): import and restore refuse them explicitly (D-03c, EX-07).
25. **T-121 "no partial file"** vs no rename in a picked folder: PL7-6; **EX-13**.
26. **Doc 27 §3 "record the failure"** vs fixed `app_meta` columns and the `ck_diag_event` list: PL7-15 (a `diagnostics_log` row with an existing event value).

## Global Constraints

- **Design brief wins over task text for UI:** `docs/build/design/phase-2-ui-brief.md`, the Phase 3 to Phase 5 addenda, and the Phase 7 addendum `docs/build/design/phase-7-ui-brief.md` (Task 7) once gate G7 passes.
- **Scope:** doc 28 Phase 7 plus the carried items below. No loan or lending data, copy or rows (D-03c, EX-07, L-07). No PDF (BD-06). No reminder (D-28).
- **Boundaries** (doc 25 §12; `npm run check` enforces B-SQL, B-DOMAIN, B-APP-DATA, B-FORMAT, B-NODE, NET, NET-PKG, SQL-AGG, REPORT-ARITH, SRC-CHARS, and the new B-FILES and B-SQLFILE): no financial arithmetic outside `domain/` (the import's balance checks and the fingerprint are domain functions) · no SQL outside `data/` · no platform type in `domain/` (the codecs take and return strings and plain objects; `Hasher` is a domain interface) · `app/` never imports `data/` · no money formatted outside `src/app/format/` (the CSV writes integer paise; no `₹` in `errors.ts`) · no derived value in a file (doc 16 §1) · no networking API · every write path re-asserts the invariants: CSV import through `Writer.run`; restore and erase through the Writer's bulk path (Task 12), which runs `checkDatabase` before COMMIT; recovery's copy only after the staging database passed `checkDatabase(staging, { integrity: true })`.
- **Untrusted input** (doc 20 §6): every file is untrusted. Parameterised SQL only. Table and column names come from the schema, never from the file; a file that names an unknown table or column is refused. Every string from a file is checked before it reaches the UI or the log. No file content is ever evaluated.
- **All-or-nothing:** a restore, an import and an erase each run in one SQLite transaction. A failure at any step leaves the live data as it was (T-120, T-127).
- **Money:** branded integer paise; every operation asserts `Number.isSafeInteger`. `amount_paise` parses with a strict decimal-integer pattern (`^[0-9]{1,16}$`, then the safe-integer check), never `parseFloat` or `Number()` on raw text.
- **Dates and periods:** a period export uses `periodRange` with the stored `month_start_day` (G-41 untouched). Import dates use `isValidIsoDate`, times `isValidHhMm`, timestamps `isValidTimestamp` (`domain/time.ts`).
- **Write budget:** an ordinary save is unchanged; the add-flow save pins in `code/perf/addFlow.perf.tsx` must not move (Tasks 2, 12).
- **Source precedence** (`.claude/CLAUDE.md`): design doc 32 > design doc 33 > design doc 30 §9 > the prototype > the spec.
- **Undecided gaps:** G-41 only as OQ7-6. Any other G-xx a task meets: stop, log it under "Awaiting owner", skip the task and continue with independent tasks.
- **Not built:** prototype scaffolding (G-67, G-68); the PDF row and sheet; the jump-list entry (3071); backup reminders; the Preferences screen; diagnostics export (S-45, Phase 8); app lock text (4012, P1).
- **Visual tokens and copy:** colours through `useTheme()`; copy from the prototype unless design docs 32 or 33 or doc 30 §9 change it; every other line from the approved Phase 7 addendum. "Erase everything" uses the critical colour with contrast ≥ 4.5:1 in all 16 pairs (P1-57). Targets ≥ 48 dp.
- **Reload:** after a restore, an erase or a recovery action, the app rebuilds its service tree and opens Home (Task 19). Every new screen reloads on focus and on the write tick, with the latest-load guard.
- **Screen states:** every new screen renders FirstUse, Empty, Partial, Complete, Loading (skeleton after 300 ms) and Error with Retry through `ScreenState` (T-70). A long operation shows progress (doc 21 L41-44).
- **Masking:** files are never masked (D-05d, PL7-22).
- **Real data:** the owner's phone holds real data. **No schema change** (inventory §9). The migration registry ships empty. A task that finds a schema change necessary stops and asks.
- **Dependencies:** only `expo-file-system`, behind gate P7. No native module, no custom dev client. Never `expo-updates`, `expo-dev-client`, `expo-constants`, `expo-sharing`, analytics, crash reporting, ads or a network package. Read the SDK 58 docs of the installed version before any Expo or React Native API; never rely on memory.
- **Test seams (approved with this plan, global rule A4):** `seedDefaults` (Task 3); a test-only `pause?: (step) => Promise<void>` hook in the Writer's bulk path (Task 12), in `CsvService.importCsv`'s `prepare` (Task 17) and in `nodeFilePort.writeTextVerified` (Task 11), so a child process can stop at a named step, signal the parent and be killed (T-127, T-121); `failAt` fault hooks for in-process rollback tests. Production code passes no hook.
- **Test data and helpers:** seed `pf-tracker-v1`, anchor `2026-08-16`, `testClock(ANCHOR_TIMESTAMP)`, `seededIdGenerator(...)` (doc 23). Reuse `loadDataset(spec)`, the dataset generators, `sha256Hex` and `stableJson`. Every test that opens `node:sqlite` or the Node file port starts with `/** @jest-environment node */`. File tests write only under a per-test temporary folder from `fs.mkdtempSync(os.tmpdir())` and remove it afterwards. Expected values are literals or come from an independent manifest, never from the code under test.
- **UI tests** assert rendered text, roles, accessible labels, state changes, handlers and error states, never pixel values, hex colours or class strings. They use real services over `openNodeSqliteDatabase(':memory:')` and the Node file port.
- **Shared files owned by the main thread:** `src/domain/errors.ts` (Task 7), `docs/build/PROGRESS.md`, `src/app/navigation/routes.ts` and the navigators (Tasks 1, 30), `src/application/createServices.ts` and `deviceServices.ts` (Task 19), `src/app/ServicesContext.tsx` (Task 19), `code/App.tsx` (Task 30), `code/scripts/scan.js` (Task 1), `code/package.json`, the lock file and `code/app.json` (gate P7, Task 14), and every entry in design doc 32 and `Requirements_Exceptions.md`. Agents never edit these files.
- **Git:** branch `feat/app-build`. Standing approval (docs/build/README.md "Task end"): commit and push once `npm run check` is green and the reviewers approve. Ask the owner first for a package (gate P7), an unresolved review finding, merging to `main`, the EAS build, a schema change, or anything irreversible. Subagents never commit or push.
- **Tracker** (docs/build/README.md): write ahead (`[~]`) before each step; `[x]` with fresh command output after.
- **Agents:** at most **4 agents at once, reviewers included**; an inline task counts as one. A dispatched task touches at most 3 source files (tests excluded) unless the task says why. Dispatched workers run in their own git worktree (docs/build/README.md "Worktree agents", rules 1-4, including the node_modules junction rule); the main thread applies each diff in task order and runs C1 on the result.

### Close-out steps (referenced by every task as C0-C4)

- **C0 (first step):** copy `docs/build/tasks/_TEMPLATE.md` to `docs/build/tasks/P7-Tnn.md` (`P7-T08a` and so on for split tasks). Fill Goal, Done when, Files, Mode. Mark it `[~]`. The main thread sets Task, Status `[~]` and Next action in `docs/build/PROGRESS.md`. Before Task 1, the main thread replaces the "Phase 5 tasks" checklist with a "Phase 7 tasks" checklist (the 37 titles below) and sets the Phases table row 7 to "in progress".
- **C1:** in `code/`, run `npm run check` (scans, typecheck, tests, perf gate). Expected: exit 0. Quote `Tests: N passed, N total` and the exit code in the task log. A re-pinned hash or read count is re-pinned on purpose, with old and new values in the log.
- **C2:** mark the steps `[x]` in the task log with the evidence. The main thread marks the task `[x]` in PROGRESS.md, adds a "Last verified state" line and sets Next action.
- **C3:** `git add` exactly the task's files plus its task log. Dispatch the reviewers with the diff. Normal risk: one combined reviewer (sonnet, high). High risk: a spec reviewer and a quality reviewer as separate agents; the spec reviewer is **opus, high** for Tasks 8b, 12, 13, 16, 18a and 18b (reason: they decide whether a person's data survives a restore, an import, a migration, an erase or a recovery). Every reviewer checks "no SQL outside `data/`, no file content used as a table or column name, every write in one transaction, no amount or name in a log" by reading the diff. Fix confirmed findings; re-run C1.
- **C4:** on a green C1 and reviewer approval, the main thread runs `git commit -m "<message>" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"` and `git push`, and records the hash in the task log. If any "ask the owner" condition holds, it writes the proposed message under "Awaiting owner" in PROGRESS.md and stops instead.

### UI flow (global rule F9, for Tasks 7, 20-25, 30, 31)

1. **Decide:** Task 7 writes the addendum with the `ui-ux-pro-max` skill. The prototype is the aesthetic authority (D-29); the addendum maps `scr_data` (3900-3906) and the sheets (2523, 2723-2732), and lists every new line and layout for gate G7.
2. **Build:** each screen task reads the briefs and uses the `frontend-design` skill. It never re-decides direction.
3. **Polish:** Task 31 reviews every Phase 7 screen with `design-taste-frontend` (app-screen mode).
4. **Verify:** RNTL tests in every task; the browser check on Expo web at the phase close; the owner's phone later (the picker, the verified write and the file-size cap need the phone).

## Review Focus

1. **Live data is untouched until everything passes.** A restore that fails at any step, including the last check inside the live transaction, leaves `portableDump(live)` byte-identical (T-120). Recovery never deletes the damaged file before "start again". Pinned in Tasks 12, 16, 18b, 27.
2. **Round trips are lossless.** T-73 (CSV, byte for byte), T-74 (zero rows on re-import) and T-75 (backup, `portableDump` and rowid order) hold on every built dataset. Pinned in Tasks 10, 17, 27.
3. **Every defect is caught and named by row** (doc 28 "Done when"). Each D-16 file gives exactly the manifest's row number and reason, and nothing is written. Pinned in Tasks 8a, 8b, 26a, 27.
4. **Files are untrusted.** No table or column name, SQL text or format string comes from a file; size, encoding, NUL and formula characters are handled; nothing from a file reaches the log. Pinned in Tasks 4, 6, 8a, 8b, 10, 16, 17.
5. **Invariants on every write path.** Import through `Writer.run` (with `keepOtherMatches`); restore and erase through the bulk path with `checkDatabase`; a v1 database opens with no write; the declared change count equals `total_changes()` (no fired cascade or SET NULL). Pinned in Tasks 12, 13, 17, 18a.
6. **No silent repair, no silent write.** The recovery screen only reads until the person chooses; a backup is written only when the person asks (doc 14 §5). Pinned in Tasks 18b, 25, 28.
7. **No network, no sharing.** NET bans the file package's download and upload calls; NET-PKG bans `expo-sharing`. Pinned in Task 1.

## File map

New files (tests beside them in `__tests__/`):

```
code/src/domain/portability/
  types.ts            Task 1    CsvFile, ImportPreview, ImportIssue, BackupHeader, Snapshot, TableRows, TableSpec, Hasher
  csv.ts              Task 4    RFC 4180 parse and write, BOM, CRLF, header line, escape and unescape
  csvRows.ts          Task 5    column sets; transaction and reference rows <-> string records
  backupFormat.ts     Task 6    encode, decode, structure check against a passed table spec
  importReferences.ts Task 8a   reference-sheet planning (accounts, categories, payees, commitments)
  importPlan.ts       Task 8b   transaction planning, ordering, the preview and its digest
  fingerprint.ts      Task 13   balances, transaction count, monthly spend
code/src/domain/amountBounds.ts            Task 2
code/src/data/portability/snapshot.ts      Task 10  tableSpecs, readSnapshot, loadSnapshot, portableDump
code/src/data/portability/bulkWrite.ts     Task 12  replaceAll, eraseUserData, recordBackupTime (called by the Writer)
code/src/data/migrations/registry.ts       Task 13
code/src/data/migrations/runner.ts         Task 13
code/src/application/appVersion.ts         Task 1
code/src/application/files/filePort.ts     Task 1   FilePort, FileRef, FolderRef
code/src/application/files/expoFilePort.ts Task 14  (gate P7)
code/src/application/files/webFilePort.ts  Task 15  (test tool)
code/src/application/backupService.ts      Task 16
code/src/application/csvService.ts         Task 17
code/src/application/eraseService.ts       Task 18a
code/src/application/recoveryService.ts    Task 18b
code/src/testfixtures/nodeFilePort.ts      Task 11  (+ nodeHasher in hash.ts)
code/src/testfixtures/killMidWrite.js      Task 28  child-process entry with a TypeScript require hook
code/src/testfixtures/d16/                 Task 26a 11 CSV files, manifest.json, makeD16.ts
code/src/testfixtures/registry.ts          Task 26b
code/src/testfixtures/d15/                 Task 26b d02-v1.backup.json, manifest.json
code/src/app/screens/data/                 Tasks 20a-24 YourDataScreen, BackupSheet, RestoreSheet, ExportSheet, ImportScreen, EraseSheet
code/src/app/screens/recovery/             Task 25  RecoveryScreen, NewerVersionScreen
code/src/app/viewmodels/yourDataModel.ts, importModel.ts   Tasks 20a, 23
code/perf/portability.perf.ts              Task 29
docs/build/design/phase-7-ui-brief.md      Task 7
```

Changed: `data/bootstrap.ts` (Tasks 3, 13), `domain/defaultCategories.ts` (Task 3), `data/sqlite/{sqlDatabase,expoSqliteDatabase,nodeSqliteDatabase}.ts` (Task 9), `data/writer.ts` and `data/startupChecks.ts` (Task 12), `data/dump.ts` (Task 10), `domain/validation/transactionValidator.ts` (Task 8b, import context), `domain/entities.ts` and `data/repositories/preferencesRepository.ts` (Task 16, `lastBackupAt` read), the amount entry paths (Task 2), `app/screens/settings/SettingsScreen.tsx` (Task 20a), `app/screens/settings/AboutScreen.tsx` and `app/screens/onboarding/OnboardingScreen.tsx` (Task 20b), main-thread files as listed above.

## Order and parallel groups

Groups run in letter order. All tasks in one group start together and share no file. A group has at most 4 tasks; an inline task counts as one. High-risk tasks get both reviews before the next group starts.

**Gate P7.** Task 14 starts only after the owner (or the main thread under OQ7-1's default) approves `expo-file-system` and the main thread runs `npx expo install expo-file-system`. Without it, every flow still works in Jest (Node port) and in the browser check (web port); only the phone build waits.

**Gate G7.** UI Tasks 20-25 start only after the main thread approves the Task 7 addendum and adds the approved error messages to `errors.ts`.

| Group | Tasks | Why they can run together (dependencies already met) |
|---|---|---|
| A | 1 (inline) ∥ 2 ∥ 3 | Contracts and scan vs entry bounds vs default IDs: no shared file |
| B | 4 ∥ 6 ∥ 7 (inline) ∥ 9 | Codec vs backup format (Task 1's types) vs the copy addendum vs SQL-port file operations |
| C | 5 ∥ 10 ∥ 11 ∥ 15 | Row mapping (imports Task 4's escape functions, now landed) vs snapshot (needs 6's spec type) vs Node file port vs web file port |
| D | 8a ∥ 12 ∥ 14 ∥ 26a | Reference planning (needs 5) vs bulk path and `checkDatabase` (needs 10) vs device port (gate P7) vs D-16 corpus (built from 4 and 5 over D-02, no service) |
| E | 8b ∥ 13 ∥ 9b | Transaction planning (needs 8a) vs migrations (needs 9, 10 and 12's `checkDatabase`) vs moving a damaged database aside (needs 9; device part needs gate P7) |
| F | 16 ∥ 17 ∥ 18a ∥ 18b, then 19 (inline) | Backup and restore (needs 6, 9-13) vs CSV (needs 4, 5, 8b, 11) vs erase (needs 12) vs recovery (needs 9, 12, 13); Task 19 wires all four after their diffs land |
| G | 21 ∥ 22 ∥ 23 ∥ 24 | Restore, export, import (needs 26a's files) and erase flows (need 19, G7) |
| H | 20b ∥ 25 ∥ 26b | Backup sheet, About and onboarding sentence vs recovery screens vs D-15 corpus and registry (needs 16) |
| I | 20a ∥ 27 ∥ 28 ∥ 29 | Your data screen, which opens the five flows (needs 20b, 21-24), vs portability acceptance (needs 26a, 26b) vs recovery acceptance vs timings |
| J | 30 (inline) ∥ 32 (inline) | App.tsx and the sweep (needs 20a) vs spec amendments and logs |
| K | 31 (alone) | Polish review over every Phase 7 screen |

## T-id coverage

| T-id | Task(s) | Test file |
|---|---|---|
| T-73 | 5, 17, 27 | `csvRows.test.ts` (one row), `csvService.test.ts` (D-02), `portability.acceptance.test.ts` (every built dataset) |
| T-74 | 8b, 17, 27 | `importPlan.test.ts`, `csvService.test.ts`, `portability.acceptance.test.ts` |
| T-75 | 10, 16, 27 | `snapshot.test.ts`, `backupService.test.ts`, `portability.acceptance.test.ts` |
| T-114 to T-117 | 8b, 27 | `importPlan.test.ts`, `portability.acceptance.test.ts` (D-16) |
| T-118 | 6, 13, 16, 25 | `backupFormat.test.ts`, `runner.test.ts` (database), `backupService.test.ts` (file), `NewerVersionScreen.test.tsx` |
| T-119 | 13, 16 | `runner.test.ts`, `backupService.test.ts` (test-only chain) |
| T-120 | 12, 16 | `bulkWrite.test.ts`, `backupService.test.ts` (a failure at each step) |
| T-121 (as amended by EX-13) | 11, 14, 16, 28 | `nodeFilePort.test.ts`, `backupService.test.ts`, `recovery.acceptance.test.ts` (killed child: the partial is refused), phone check |
| T-122 | 13, 27 | `runner.test.ts` (D-02 copy), `portability.acceptance.test.ts` (D-15 corpus, test-only chain) |
| T-123 | 4, 5, 27 | `csv.test.ts`, `csvRows.test.ts`, D-16 file 11 |
| T-124 to T-127 | 18b, 25, 28 | `recoveryService.test.ts`, `RecoveryScreen.test.tsx`, `recovery.acceptance.test.ts` |
| T-128 | Phase 8 | (no cache yet, PL7-25) |
| T-129 (Phase 7 paths) | 16-18b, 27 | `portability.acceptance.test.ts` (log sweep after every flow) |
| T-70, T-72 | 30 | `screenStates.test.tsx` extended |
| D-05d | 27 | `portability.acceptance.test.ts` (Hide all on: files byte-identical) |
| FX-10, P0-04, P1-54 | 18a, 24, 27 | `eraseService.test.ts`, `EraseSheet.test.tsx` |
| BD-75 on import | 8b, 17 | `importPlan.test.ts`, `csvService.test.ts` |

## Carried items

| Item | Source | Where |
|---|---|---|
| Upper bound on user-entered amounts | Phase 5 Deferred (`phase-5.md:1232, 1243`) | Task 2 (OQ7-2) |
| "Files are never masked" acceptance test | Phase 2 Deferred (`phase-2.md:1239`) | Task 27 |
| One-time due-day prompt | Phase 2 Deferred, Phase 5 Deferred (`phase-5.md:1285`) | Dropped: PL7-11b |
| Restore or import must clear Undo | PROGRESS Deferred, `undoService.ts:84` | Tasks 16, 17, 18a, 18b |
| Restore re-ordering rowids | Phase 3 Deferred (`phase-3.md:874`) | PL7-17 |
| Default categories have no stable ID | PROGRESS Deferred (P2-T16) | Task 3 (OQ7-3) |

---

### Task 1: Phase 7 contracts, app version, routes and scan rules — inline (high risk) · Group A

**Files:**
- Create: `code/src/domain/portability/types.ts`, `code/src/application/files/filePort.ts`, `code/src/application/appVersion.ts`
- Modify: `code/scripts/scan.js`, `code/src/app/navigation/routes.ts`
- Test: `code/scripts/__tests__/scan.test.js` (extend), `code/src/application/__tests__/appVersion.test.ts`

**Interfaces:**

```ts
// domain/portability/types.ts
export type CsvRecord = readonly string[];
export interface CsvFile { header: Readonly<Record<string, string>> | null; columns: readonly string[]; records: readonly CsvRecord[]; firstDataRow: number } // PL7-10
export type ImportReason = 'unknown_account' | 'unknown_category' | 'unknown_parent' | 'parent_invalid' | 'loan_row' | 'card_without_due_day' | 'name_clash'
  | 'partial_group' | 'over_refund' | 'invalid_kind' | 'invalid_amount' | 'amount_too_large' | 'future_date' | 'invalid_date' | 'invalid_time'
  | 'invalid_id' | 'invalid_shape' | 'archived_not_zero' | 'invalid_text' | 'duplicate_in_file';
export type ImportWarning = 'no_header' | 'unknown_column' | 'payee_cleared' | 'bill_cleared' | 'payee_name_clash' | 'formula_text';
export type CsvSheet = 'transactions' | 'accounts' | 'categories' | 'payees' | 'commitments';
export interface ImportIssue { file: CsvSheet; row: number; id: string | null; reason: ImportReason }
export interface ImportNote { file: CsvSheet; row: number; warning: ImportWarning }
export interface ImportPreview { token: string; read: number; added: number; skipped: number; invalid: readonly ImportIssue[]; warnings: readonly ImportNote[]; digest: string }
export interface BackupHeader { format: 'personal-finance-tracker-backup'; formatVersion: 1; schemaVersion: number; appVersion: string; createdAt: IsoTimestamp; counts: Readonly<Record<string, number>>; checksum: string }
export interface TableRows { columns: readonly string[]; rows: readonly (readonly (string | number | null)[])[] } // rowid order
export type Snapshot = Readonly<Record<string, TableRows>>;
export interface TableSpec { name: string; columns: readonly string[] }
export interface Hasher { sha256Hex(text: string): Promise<string> }   // PL7-2: domain codecs take it
// application/files/filePort.ts
export interface FolderRef { readonly uri: string }
export interface FileRef { readonly uri: string; readonly name: string }
export type PickKind = 'backup' | 'csv';
export interface FilePort {
  pickFolder(): Promise<Result<FolderRef | null>>;                                         // null: cancelled
  pickFiles(kind: PickKind, multiple: boolean): Promise<Result<readonly FileRef[]>>;        // [] on cancel
  writeTextVerified(folder: FolderRef, name: string, mime: 'application/octet-stream' | 'text/csv', text: string,
    verify: (readBack: string) => Promise<boolean>): Promise<Result<FileRef>>;              // PL7-6; FileRef.name is the name the system gave
  readText(file: FileRef, maxBytes: number): Promise<Result<string>>;                      // PL7-12
  remove(file: FileRef): Promise<Result<void>>;
}
// application/appVersion.ts
export const APP_VERSION = '1.0.0';
```

- Routes: `SettingsStackParamList` gains `YourData: undefined` and `ImportReview: undefined`; the root gains nothing (recovery and newer-version screens render outside navigation, Task 30).
- Scan rules: NET_PATTERNS gains `downloadFileAsync`, `createDownloadResumable`, `createDownloadTask`, `createUploadTask`, `uploadAsync`, `NetworkTasks` and `/\.upload\s*\(/` (`File.upload`); NET_PKGS gains `expo-sharing` (doc 16 §9); new rule **B-FILES**: `expo-file-system` is imported only by `src/application/files/expoFilePort.ts`; new rule **B-SQLFILE**: `deleteDatabaseAsync` and `backupDatabaseAsync` appear only in `src/data/sqlite/`.

- [ ] **Step 0: C0.** Main thread replaces the PROGRESS checklist (C0 note).
- [ ] **Step 1: Write the failing tests:** scan fixtures: `File.downloadFileAsync(`, `createDownloadTask(` and `file.upload(` in an app file → NET; `"expo-sharing"` in dependencies → NET-PKG; `import { File } from 'expo-file-system'` in `src/application/csvService.ts` → B-FILES, the same in `expoFilePort.ts` → clean; `deleteDatabaseAsync(` in `src/application/x.ts` → B-SQLFILE; `APP_VERSION` equals `app.json` `expo.version`.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest scan appVersion`. Expected: FAIL.
- [ ] **Step 3: Implement.** Types only in the two contract files; no logic.
- [ ] **Step 4: Run to verify they pass.** Same command, then `npm run typecheck`.
- [ ] **Step 5: C1-C3.** High risk: the scan is the boundary. Reviewers: spec (sonnet, high), quality (sonnet, high).
- [ ] **Step 6: C4.** Message: `Add the Phase 7 contracts, the file port, the app version and the file and sharing scan rules (Phase 7 T01)`.

---

### Task 2: An upper bound on every entered amount — dispatch (worker, sonnet, high) · Group A

**Files:**
- Create: `code/src/domain/amountBounds.ts`
- Modify: `code/src/domain/validation/transactionValidator.ts` (rule 1), `code/src/application/limitService.ts` (L141); the worker lists the other entry paths it finds (`preferencesService.ts:64`, `commitmentRules.ts:49`, the opening balance, the balance check) and, if they exceed 3 source files, splits them into a second dispatch (mechanical: one guard line each).
- Test: `code/src/domain/__tests__/amountBounds.test.ts`, the nearest existing test file of each path

**Error rules:** `amount_too_large` (message from G7: "That amount is too large." with no figure; the sheet shows the cap through `src/app/format/`. Until G7, the worker uses the id with `validationError`).

**Interfaces:**

```ts
export const MAX_ENTRY_PAISE: Money;        // 99_99_99_999_99 (₹99,99,99,999.99; OQ7-2)
export const MAX_BALANCE_PAISE: Money;      // 9_99_99_99_99_999_99 (moves, opening and checked balances)
export function withinEntryBound(amount: Money, kind: 'entry' | 'balance'): boolean;
```

- The keypad caps (`calculator.ts:22-25`) and these constants must agree: a test derives both from the same digit counts.
- **Where `amount_too_large` can appear** (D-C1): the keypad and the limit sheet drop extra digits, and the calculator caps its results (`over_cap`), so a person typing never reaches this guard. It appears only for a CSV import row (Task 8b; shown by Task 23) and for a programmatic service call (tests, or a future entry path). A restore never applies it (PL7-20). So no screen shows this message from typing; the guard is a last line of defence.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** each path refuses `MAX + 1` with `amount_too_large` and accepts `MAX`; a move accepts `MAX_ENTRY + 1`; the keypad's largest typed value equals the bound; the add-flow perf pins are unchanged.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest amountBounds transactionValidator limitService preferencesService commitmentRules`. Expected: FAIL.
- [ ] **Step 3: Implement.** One guard per path, after the existing safe-integer check.
- [ ] **Step 4: Run to verify they pass.** Same command.
- [ ] **Step 5: C1-C3.** Normal risk.
- [ ] **Step 6: C4.** Message: `Cap every entered amount at the keypad's limit (Phase 7 T02, Phase 5 carried item)`.

---

### Task 3: Fixed IDs for default categories and the empty-database option — dispatch (worker, sonnet, high) · Group A (high risk)

**Files:**
- Modify: `code/src/domain/defaultCategories.ts`, `code/src/data/bootstrap.ts`
- Test: `code/src/data/__tests__/bootstrap.test.ts`, the dataset hash tests that move

**Interfaces:**

```ts
// defaultCategories.ts: each entry gains a fixed `id`, a hard-coded 36-character UUID constant (doc 16 §2 L55, L66;
// the worker reads `idCheck` in v1.ts first and generates the 14 values once, offline, recording them in the task log)
export interface DefaultCategory { readonly id: CategoryId; /* existing fields */ }
// bootstrap.ts (current signature: initializeDatabase(db, deps: { clock, newId }), bootstrap.ts:17-20)
export async function initializeDatabase(db: SqlDatabase, deps: { clock: Clock; newId: IdGenerator; seedDefaults?: boolean }): Promise<Result<{ created: boolean }>>; // default true; false only in tests (PL7-27)
```

- An existing database is never touched (doc 27 §7): only the first-open path changes.
- The seeded ID stream no longer feeds default categories, so every dataset's later IDs shift. The worker re-pins each changed dataset hash on purpose and lists old and new values in the task log. A changed balance, count or total is a bug, not a re-pin.
- Gate: OQ7-3. If the owner says no, this task keeps only the `seedDefaults` option.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** two fresh installs with different ID seeds have the same 14 category IDs, each a valid UUID; `seedDefaults: false` gives the four system rows and no other category; an existing v1 database opened again keeps its category IDs; every dataset's manifest figures (balances, counts, totals) are unchanged.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest bootstrap dataset`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command, then the full suite.
- [ ] **Step 5: C1-C3.** High risk (seed data). Reviewers: spec (sonnet, high), quality (sonnet, high).
- [ ] **Step 6: C4.** Message: `Give default categories fixed UUIDs in new installs (Phase 7 T03, OQ7-3)`.

---

### Task 4: CSV codec — dispatch (worker, sonnet, medium) · Group B

**Files:**
- Create: `code/src/domain/portability/csv.ts`
- Test: `code/src/domain/portability/__tests__/csv.test.ts`

**Interfaces:**

```ts
export const CSV_FORMAT = 'personal-finance-tracker';
export function writeCsv(header: Readonly<Record<string, string>>, columns: readonly string[], records: readonly CsvRecord[]): string; // BOM, CRLF, quoting
export function parseCsv(text: string): Result<CsvFile>;          // BOM optional; LF or CRLF; refuses unbalanced quotes with the row number
export function escapeText(s: string): string;                    // PL7-8
export function unescapeText(s: string): { text: string; formula: boolean };
export function headerLine(fields: Readonly<Record<string, string>>): string; // '# personal-finance-tracker,key=value,...'
```

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** T-123: `=SUM(A1)` exports as `'=SUM(A1)`; `+1`, `-1`, `@x`, a leading tab and CR each get one `'`; `'abc` exports as `''abc`; every escaped string unescapes to the original (property over 500 seeded strings with commas, quotes, CR, LF and Devanagari); a field with a comma, quote or newline is quoted, and an inner quote is doubled; output starts with the BOM and uses CRLF; parse of a file with LF only works; an unbalanced quote fails with its row number; the header line round-trips; no header gives `header: null` and `firstDataRow: 2`; with a header, `firstDataRow: 3` (PL7-10); a NUL in a field is reported, not stripped.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest portability/__tests__/csv`. Expected: FAIL.
- [ ] **Step 3: Implement.** A single-pass state machine; no regex over the whole file.
- [ ] **Step 4: Run to verify they pass.** Same command.
- [ ] **Step 5: C1-C3.** Normal risk.
- [ ] **Step 6: C4.** Message: `Add the CSV codec with reversible formula escaping (Phase 7 T04, T-123)`.

---

### Task 5: CSV rows for transactions and the reference sheets — dispatch (worker, sonnet, high) · Group C

**Files:**
- Create: `code/src/domain/portability/csvRows.ts`
- Test: `code/src/domain/portability/__tests__/csvRows.test.ts`

**Interfaces:**

```ts
export const TRANSACTION_COLUMNS: readonly string[];   // doc 16 §1, with `time` after `date` (OQ7-4)
export const ACCOUNT_COLUMNS, CATEGORY_COLUMNS, PAYEE_COLUMNS, COMMITMENT_COLUMNS: readonly string[]; // the v1 stored columns; payees without normalized_name
export function sheetOf(columns: readonly string[]): CsvSheet | null;          // PL7-7: by the column row
export function transactionRecord(t: Transaction, names: NameLookup): CsvRecord;  // names come from the export, never derived values
export function accountRecord(a: Account): CsvRecord; // and categoryRecord, payeeRecord, commitmentRecord
export function rawRecord(columns: readonly string[], row: Readonly<Record<string, string | number | null>>): CsvRecord; // salvage (Task 18b): no domain decode
export type ParsedRow<T> = { row: number; value: T } | { row: number; issue: ImportReason };
export function parseTransactionRecord(rec: CsvRecord, columns: readonly string[], row: number): ParsedRow<TransactionDraftWithId>; // and one per sheet
export function sortForExport(txs: readonly Transaction[]): Transaction[];     // PL7-13
```

- Text fields pass through Task 4's `escapeText` and `unescapeText`. Booleans are `true` or `false`; empty is NULL. `amount_paise` parses with `^[0-9]{1,16}$` and the safe-integer check. IDs must be UUIDs or the four system IDs (`invalid_id`). Names in the transaction file are for people only: import ignores them (ID-only, doc 16 §2).

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** one row of each kind (out, in, move, back, correction, start) to a record and back is equal; an `outside` move keeps its label; a note `=cmd` round-trips; `amount_paise` `12.5`, `-1`, `1e3`, `9007199254740993` and empty are `invalid_amount`; kind `loan` is `invalid_kind`; an ID `cat_food` is `invalid_id`; a renamed account name in the file does not change the parsed account ID (T-115 at the row level); `sheetOf` knows each sheet and refuses an unknown column row; `rawRecord` writes a stored row with an invalid amount unchanged.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest csvRows`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command.
- [ ] **Step 5: C1-C3.** Normal risk.
- [ ] **Step 6: C4.** Message: `Map transactions and reference sheets to CSV rows and back (Phase 7 T05)`.

---

### Task 6: Backup file format and checksum — dispatch (worker, sonnet, high) · Group B

**Files:**
- Create: `code/src/domain/portability/backupFormat.ts`
- Test: `code/src/domain/portability/__tests__/backupFormat.test.ts`

**Interfaces:**

```ts
export function encodeBackup(meta: Omit<BackupHeader, 'checksum' | 'counts'>, snapshot: Snapshot, hasher: Hasher): Promise<string>;
export type BackupRefusal = 'backup_not_ours' | 'backup_newer' | 'backup_corrupt' | 'backup_unknown_table' | 'backup_counts' | 'backup_has_loans';
export function decodeHeader(text: string): Result<BackupHeader>;   // reads line 1 only
export function decodeBackup(text: string, current: number, specFor: (version: number) => readonly TableSpec[] | null, hasher: Hasher): Promise<Result<{ header: BackupHeader; snapshot: Snapshot }>>;
```

- `decodeBackup` checks, in order: line 1 parses and `format` matches (`backup_not_ours`) → `schemaVersion ≤ current` (`backup_newer`, T-118) → checksum of line 2 (`backup_corrupt`; this also refuses a killed partial file, PL7-6) → every table and column is in `specFor(schemaVersion)` (`backup_unknown_table`) → counts equal the header (`backup_counts`) → the four system rows are present (`backup_corrupt`, PL7-4) → no account row with subtype `loan` (`backup_has_loans`, D-03c). A value is a string, a safe integer or null; anything else is `backup_corrupt`.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** encode then decode returns the same snapshot; one changed character in the payload is `backup_corrupt`; a file cut in half is `backup_corrupt`; schema 2 against current 1 is `backup_newer`; a `sqlite_master` or `diagnostics_log` table is `backup_unknown_table`; a missing row is `backup_counts`; a missing `outside` row is `backup_corrupt`; a loan account is `backup_has_loans`; a float amount is `backup_corrupt`; a CSV file is `backup_not_ours`; the hasher sees exactly line 2.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest backupFormat`. Expected: FAIL.
- [ ] **Step 3: Implement.** `JSON.parse` only; no reviver that creates objects from keys.
- [ ] **Step 4: Run to verify they pass.** Same command.
- [ ] **Step 5: C1-C3.** Normal risk.
- [ ] **Step 6: C4.** Message: `Add the backup file format with header, counts and SHA-256 checksum (Phase 7 T06, T-118)`.

---

### Task 7: Phase 7 UI brief addendum, error messages and gate G7 — inline · Group B

**Files:**
- Create: `docs/build/design/phase-7-ui-brief.md`
- Modify (after approval): `code/src/domain/errors.ts`

- The addendum (skill `ui-ux-pro-max`) maps `scr_data` 3900-3906, the restore sheet 2723-2725, the import sheet 2727-2732 and the erase sheet 2523, and drafts every line in inventory §2 "No copy in any source": the new export sub-line; the backup disclosure (doc 20 §5, verbatim); the folder hint "choose or create a folder" (Android 11 and later can refuse the storage root and Downloads); the restore metadata sheet and its confirm label; the import preview, the invalid-row list (row number + reason, one line per `ImportReason`) and each `ImportWarning`; "export the failures"; the export scope sheet; the typed-confirmation field ("erase everything", BD-05) and its hint; progress lines; the recovery screen (three actions and the reset confirmation); the newer-version screen (doc 27 §1 "This data was created by a newer version of the app", doc 16 §6 "This backup was created by a newer version"); the About and onboarding sentence (doc 16 §8); every `BackupRefusal`, `file_too_large`, `import_stale`, storage-full and picker-cancel line; `amount_too_large` (OQ7-2). No line names a fixed path (P1-37). **No message in `errors.ts` holds `₹` or a formatted amount** (B-FORMAT); a figure goes in a hint line that the screen fills through `src/app/format/`. Doc 13 tone; plain words; no lending words.
- [ ] **Step 0: C0.**
- [ ] **Step 1: Draft the addendum.**
- [ ] **Step 2: Gate G7.** The main thread approves (OQ7-7) and logs "BD-xx Phase 7 copy batch" in design doc 32.
- [ ] **Step 3: Add the messages** to `errors.ts` with a test that every new id has a message, including the six `backup_*` refusals and `snapshot_invalid`; then remove the `??` fallback in `backupFormat.ts`'s `refuse` helper (Task 6 review note), so a refusal id without a message fails typecheck; run `npm run check` (B-FORMAT must stay clean).
- [ ] **Step 4: C1-C4.** Message: `Add the Phase 7 UI brief addendum and its messages (Phase 7 T07, gate G7)`.

---

### Task 8a: Import planning for the reference sheets — dispatch (worker, sonnet, high) · Group D

**Files:**
- Create: `code/src/domain/portability/importReferences.ts`
- Test: `code/src/domain/portability/__tests__/importReferences.test.ts`

**Interfaces:**

```ts
export interface ReferenceContext { accounts: readonly Account[]; categories: readonly Category[]; payees: readonly Payee[]; commitments: readonly Commitment[]; today: IsoDate }
export interface ReferencePlan {
  accounts: Account[]; categories: Category[]; payees: Payee[]; commitments: Commitment[]; history: AmountChange[]; // new rows only, in insert order
  resolvable: { accounts: ReadonlySet<AccountId>; categories: ReadonlySet<CategoryId>; payees: ReadonlySet<PayeeId>; commitments: ReadonlySet<CommitmentId> }; // existing ∪ new valid
  refused: ReadonlySet<string>;              // IDs of invalid reference rows: rows that use them are invalid (PL7-11a, c)
  clearedPayees: ReadonlySet<PayeeId>;       // payee rows skipped for a name clash: uses become NULL (PL7-11c)
  issues: ImportIssue[]; notes: ImportNote[]; read: number; skipped: number;
}
export function planReferences(files: readonly CsvFile[], ctx: ReferenceContext, newId: IdGenerator): ReferencePlan;
```

- Order: categories, payees, accounts, commitments. Existing ID → skipped (never updated). PL7-11 a, b, c, i (the first history row; `validateCommitment`'s structural rules without the UI date range), k. Duplicate ID in a sheet → `duplicate_in_file` on the later row.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** a loan account row → `loan_row`, its ID in `refused`; a card without due day → `card_without_due_day`; a new category "food & groceries" with another ID → `name_clash` (case-insensitive); an active-account name clash → `name_clash`; a payee name clash → skipped, `payee_name_clash` note, ID in `clearedPayees`; an existing ID with a different name → skipped and the existing row kept (T-115); a commitment row gets exactly one first history row; an ID `food-1` → `invalid_id`; the four system IDs always resolve.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest importReferences`. Expected: FAIL.
- [ ] **Step 3: Implement.** No I/O.
- [ ] **Step 4: Run to verify they pass.** Same command.
- [ ] **Step 5: C1-C3.** Normal risk (Task 8b's opus spec review covers the combined contract).
- [ ] **Step 6: C4.** Message: `Plan reference-sheet imports by ID with loan, due-day and name-clash rules (Phase 7 T08a)`.

---

### Task 8b: Import planning for transactions — dispatch (worker, sonnet, high) · Group E (high risk)

**Files:**
- Create: `code/src/domain/portability/importPlan.ts`
- Modify: `code/src/domain/validation/transactionValidator.ts` (an `import` context: archived accounts allowed, PL7-11d)
- Test: `code/src/domain/portability/__tests__/importPlan.test.ts`

**Interfaces:**

```ts
export interface ImportContext extends ReferenceContext { now: HhMm; schemaVersion: number; existingTxIds: ReadonlySet<TransactionId>; existingGroupIds: ReadonlySet<string>; accountsWithStart: ReadonlySet<AccountId>; parents: ReadonlyMap<TransactionId, { kind: TransactionKind; amount: Money; backsTotal: Money; date: IsoDate }>; balances: ReadonlyMap<AccountId, Money>; billState: BillStateForKeep }
export interface ImportPlan { preview: Omit<ImportPreview, 'token'>; references: ReferencePlan; transactions: Transaction[]; keptMatches: FreezePlan } // transactions in insert order; FreezePlan is the domain's (BD-75)
export function planImport(files: readonly CsvFile[], ctx: ImportContext, newId: IdGenerator): Result<ImportPlan>; // whole-file refusals (e.g. a balance-cap overflow) are errors
// as built and review-approved (D-C10)
export function planDigest(plan: ImportPlan): string;   // stableJson of the sorted planned IDs, issue rows and kept matches
```

- Order of work: `planReferences` (8a) → transactions: existing ID → skipped; duplicate ID in the file → `duplicate_in_file` on the later row → per-row `validateTransaction` with the import context → references by ID against `resolvable`; a row using a `refused` ID is invalid with that sheet's reason; a payee in `clearedPayees` or unresolved → NULL with `payee_cleared`; unresolved commitment → NULL with `bill_cleared` → amount bound (`amount_too_large`) and D-21 → backs: parent in the database or a valid row of the file; a parent row in the file that is invalid makes the back `parent_invalid` (PL7-11j); cumulative backs ≤ parent (`over_refund`) → groups: a `group_id` held by only one row across the batch and the database is partial (app groups have two rows, doc 26 L32: a transfer with interest); a group with any member invalid makes every member `partial_group` (EX-03, T-116). A CSV carries no group size, so a missing third member of a larger group cannot be detected; the rule is "at least two rows"; repeat the back and group passes until nothing changes → archived accounts end at zero (PL7-11d) → `keepOtherMatches` over the old bill state with the new bills and payments (BD-75, PL7-11i) → insert order: references, then non-back rows in file order, then backs (T-117).
- Every refused row keeps its row number (PL7-10) and its ID when the ID is readable.
- A blank column name (a spreadsheet re-save can add trailing empty columns) is ignored and raises no `unknown_column` warning (D-16 file 18); a non-blank unknown name still warns.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** trailing blank column names raise no warning (D-16 file 18), an unknown named column warns once; T-114: an unknown account ID → `unknown_account`, row 7, nothing fabricated; T-115: a renamed account with a valid ID imports into that account; T-116: a `group_id` with one row in the file and none in the database → `partial_group`; a group whose second row is already in the database imports; a group whose member is invalid for another reason → the rest `partial_group`; T-117: a back above its parent in the file imports after it; a back whose parent is skipped as already here still resolves; a back whose parent row in the file has a negative amount → `parent_invalid`; refunds totalling more than the parent → the later back `over_refund`; future date and today-after-now → `future_date`; rows into an archived account that end at zero import, ones that do not → `archived_not_zero` on every such row; BD-75: an imported bill naming a payee whose payment an existing bill matched leaves that month paid on the existing bill (a stored match in `keptMatches`); re-planning the same files against the result gives `added: 0` (T-74 at the plan level); the digest changes when one planned row changes.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest importPlan transactionValidator`. Expected: FAIL.
- [ ] **Step 3: Implement.** Integer maths only; no I/O.
- [ ] **Step 4: Run to verify they pass.** Same command.
- [ ] **Step 5: C1-C3.** High risk. Reviewers: spec (opus, high; covers 8a and 8b together), quality (sonnet, high).
- [ ] **Step 6: C4.** Message: `Plan CSV transaction imports: ID-only resolution, per-row reasons, groups, refund order and kept bill matches (Phase 7 T08b, T-114 to T-117)`.

---

### Task 9: Database file operations on the SQL port — dispatch (worker, sonnet, high) · Group B

**Files:**
- Modify: `code/src/data/sqlite/sqlDatabase.ts`, `expoSqliteDatabase.ts`, `nodeSqliteDatabase.ts`
- Test: `code/src/data/sqlite/__tests__/fileOps.test.ts`

**Interfaces:**

```ts
export interface DatabaseFiles {
  open(name: string): Promise<SqlDatabase>;                         // staging, safety copy; same pragmas as the live database
  copy(from: SqlDatabase, to: SqlDatabase): Promise<void>;          // expo: backupDatabaseAsync({ sourceDatabase, destDatabase }); node: node:sqlite backup()
  copyToName(from: SqlDatabase, toName: string): Promise<void>;     // opens toName, copies, closes it
  remove(name: string): Promise<void>;                              // closes an open handle first; a missing file is done (PL7-28)
  exists(name: string): Promise<boolean>;                           // probe by name: expo-sqlite 58 has no list or file-time API
  reopenLive(): Promise<SqlDatabase>;                               // close and reopen the live handle after a copy onto it (PL7-16)
}
```

- The worker reads the installed `expo-sqlite` 58 types (`SQLiteDatabase.d.ts:347-430`) and the SDK 58 docs before use. `deleteDatabaseAsync` throws on a missing or open database: `remove` closes first and swallows only the "missing" error. If `exists` cannot be done without a file package on device, the worker reports it; the fallback is to open the name read-only and check for `app_meta` (an empty new file is then removed).

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests (Node):** `open` gives foreign keys on; `copy` makes an equal `canonicalDump`; `copy` onto an open database replaces its contents, and `reopenLive` then reads them; `remove` deletes the file and its WAL; removing a missing name is not an error; removing an open database closes it first; `exists` is true after `copyToName` and false after `remove`.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest fileOps`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command.
- [ ] **Step 5: C1-C3.** Normal risk.
- [ ] **Step 6: C4.** Message: `Open, copy, remove and probe database files through the SQL port (Phase 7 T09)`.

---

### Task 9b: Move a damaged database aside — dispatch (worker, sonnet, high) · Group E (high risk) · device part behind gate P7

**Files:**
- Create: `code/src/data/sqlite/expoDatabaseFileMove.ts` (the one `data/sqlite` file allowed to import `expo-file-system`)
- Modify: `code/src/data/sqlite/sqlDatabase.ts` (`DatabaseFiles.moveAside`), `code/src/data/sqlite/nodeSqliteDatabase.ts` (Node version with `fs.rename` and `fs.copyFile`)
- Test: `code/src/data/sqlite/__tests__/moveAside.test.ts`

**Interfaces:**

```ts
export interface DatabaseFiles {
  // Task 9 members ...
  moveAside?(name: string, toName: string): Promise<Result<{ moved: readonly string[] }>>; // absent without gate P7 on device
  asideState?(name: string, toName: string): Promise<Result<AsideState>>; // as built: AsideState = { name: readonly AsideFile[]; toName: readonly AsideFile[] }, AsideFile = 'main' | '-wal' | '-journal'; // size/exists of the mover only, never an open (D-C9)
  undoMoveAside?(name: string, toName: string): Promise<Result<void>>; // moves aside files back to `name` in reverse order; refuses `move_partial` if a target exists
  removeSidecars?(name: string): Promise<Result<void>>; // deletes `<name>-wal` and `<name>-journal` only, never the main file or a database open (D-C8); absent without gate P7 on device
  // moves `<name>-wal`, `<name>-journal`, then `<name>` to `<toName>`, `<toName>-wal`, `<toName>-journal`; refuses `move_target_exists`
  // before moving anything; checks each moved size equals the original (`move_size_mismatch`); refuses while a handle on `name` is open.
  // Atomic for the caller (D-C8): on a failed later move or size check it moves the already-moved files back in reverse order, so a
  // refusal leaves the original state; if a move-back fails it refuses `move_partial` (detail: the moved suffixes, codes only).
  // It never opens a database or calls `exists` on `name` or `toName` (opening a missing name beside an orphan -wal deletes that -wal).
}
```

- Device: `File.move` and `File.size` / `exists` of `expo-file-system` 58 on paths under `defaultDatabaseDirectory` (`expo-sqlite`, `SQLiteDatabase.d.ts:347`); the worker confirms each API against the SDK 58 docs. No network call; no other `expo-file-system` use.
- Scan (main thread, step 0): B-FILES allows exactly `src/application/files/expoFilePort.ts` and `src/data/sqlite/expoDatabaseFileMove.ts`.

- [ ] **Step 0: C0.** Main thread extends B-FILES in `code/scripts/scan.js` with a test.
- [ ] **Step 1: Write the failing tests (Node):** a random-bytes file with a `-wal` and a `-journal` moves all three, sidecars first (an injected failure on the main-file move or its size check moves the sidecars back in reverse order, so every file is where it started; an injected failure during that move-back refuses `move_partial` naming the moved suffixes); no database is opened and no `exists` probe runs during the move (a spy on `open` sees no call); `asideState` reports each of the six files without opening anything; `undoMoveAside` after a simulated kill between renames (aside `-wal`, live main) restores the original layout; an existing target refuses before any move; sizes are compared; an open handle refuses; the device module is exercised with a hand mock that records the call order.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest moveAside scan`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command.
- [ ] **Step 5: C1-C3.** High risk. Reviewers: spec (opus, high), quality (sonnet, high).
- [ ] **Step 6: C4.** Message: `Move an unreadable database and its sidecars aside with size checks (Phase 7 T09b)`.

---

### Task 10: Snapshot read, staging load and the portable dump — dispatch (worker, sonnet, high) · Group C (high risk)

**Files:**
- Create: `code/src/data/portability/snapshot.ts`
- Modify: `code/src/data/dump.ts` (export `portableDump` beside `canonicalDump`)
- Test: `code/src/data/portability/__tests__/snapshot.test.ts`

**Interfaces:**

```ts
export const BACKUP_TABLES: readonly string[];      // DUMP_TABLES minus app_meta
export const LOAD_ORDER: readonly string[];         // parents first: preferences, accounts, categories, payees, commitments, transactions, history, occurrences, limits, balance checks
export async function tableSpecs(ex: SqlExecutor): Promise<TableSpec[]>;   // PRAGMA table_info over BACKUP_TABLES; names never from a file
export async function readSnapshot(ex: SqlExecutor): Promise<Result<Snapshot>>; // SELECT columns FROM t ORDER BY rowid; refuses (`snapshot_invalid`, table and row ID only) any cell that is not a string, a safe integer or null (a float, NaN or Infinity), so `encodeBackup` never writes NaN as null or an unchecked float (Task 6 review note)
export async function loadSnapshot(db: SqlDatabase, s: Snapshot, specs: readonly TableSpec[]): Promise<void>;
// one transaction, PRAGMA defer_foreign_keys = ON, tables in LOAD_ORDER, rows in snapshot (rowid) order; the target must already hold the
// four system rows (seeded by the caller with systemSeedStatements); the file's system rows are checked on their fixed fields, then skipped
export async function portableDump(ex: SqlExecutor): Promise<string>;      // PL7-18
```

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** D-02, D-06 and D-08: `readSnapshot` → `loadSnapshot` into a bare v1 schema seeded only with `systemSeedStatements` at a **different** time from the source → `portableDump` equal and per-table rowid ID sequence equal (T-75 at the data level, PL7-17); a snapshot with tables in reverse order still loads (LOAD_ORDER); a snapshot naming an unknown column throws before any INSERT; the SQL text never contains a value from the snapshot (a column named `x); DROP TABLE accounts;--` is refused by the spec check); a failed load leaves the target empty (one transaction); `readSnapshot` refuses a REAL amount and a NaN written out of band, naming the table and row ID; a target with no system rows refuses the load; a file system row with a changed subtype is refused; `portableDump` ignores `last_backup_at` and `app_meta`.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest snapshot dump`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command.
- [ ] **Step 5: C1-C3.** High risk. Reviewers: spec (sonnet, high), quality (sonnet, high).
- [ ] **Step 6: C4.** Message: `Read and load whole-database snapshots in rowid order; add the portable dump (Phase 7 T10, T-75)`.

---

### Task 11: Node file port and its contract tests — dispatch (worker, sonnet, medium) · Group C

**Files:**
- Create: `code/src/testfixtures/nodeFilePort.ts`
- Modify: `code/src/testfixtures/hash.ts` (add `nodeHasher: Hasher`)
- Test: `code/src/testfixtures/__tests__/nodeFilePort.test.ts` (the contract suite, exported so Task 14 can run its pure parts)

- The Node port takes a root folder, a scripted picker (`queuePick(...)`), a `failAt: 'write' | 'readBack' | 'verify' | null` fault hook, and a `pause` hook (Global Constraints, "Test seams") that runs after half the text is written. It may append ` (1)` to a name that exists, as Android can, so callers must use the returned name.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** a write leaves one file with the returned name; a fault at write, read-back or verify leaves no file; a verify that returns false leaves no file and returns an error; writing a name that exists returns `name (1).json` and leaves the old file; `readText` over `maxBytes` refuses with `file_too_large` without reading the whole file; a cancelled pick returns `null` or `[]`; `remove` of a missing file is not an error.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest nodeFilePort`. Expected: FAIL.
- [ ] **Step 3: Implement** with `node:fs/promises` (B-NODE allows `src/testfixtures`).
- [ ] **Step 4: Run to verify they pass.** Same command.
- [ ] **Step 5: C1-C3.** Normal risk.
- [ ] **Step 6: C4.** Message: `Add the Node file port with verified writes and fault and pause hooks for tests (Phase 7 T11, T-121)`.

---

### Task 12: The Writer's bulk path and the read-only database check — dispatch (worker, opus, high) · Group D (high risk)

Reason for opus: a wrong delete order or a missed check here loses a person's data with no undo.

**Files:**
- Create: `code/src/data/portability/bulkWrite.ts`
- Modify: `code/src/data/writer.ts`, `code/src/data/startupChecks.ts` (PL7-29 split; fix the "Phase 8" comment at L11)
- Test: `code/src/data/portability/__tests__/bulkWrite.test.ts`, `code/src/data/__tests__/startupChecks.test.ts` (extend)

**Interfaces:**

```ts
// startupChecks.ts (today: runStartupChecks(db: SqlDatabase, deps: { clock }), L133, logs through db)
export async function checkDatabase(ex: SqlExecutor, opts: { integrity: boolean }): Promise<StartupFinding[]>; // reads only; no log
export async function runStartupChecks(db: SqlDatabase, deps: { clock: Clock }): Promise<StartupReport>;      // = checkDatabase(db, { integrity: true }) + the existing logging
// writer.ts
export interface Writer {
  // existing run(...)
  replaceAll(staging: SqlExecutor): Promise<Result<void>>; // PL7-4, PL7-5. As built (Task 16 review): the kept facts (install_id, last_migration_at, last_backup_at) are read inside the transaction, so no keep parameter
  eraseUserData(opts: { removePayees: boolean }): Promise<Result<{ removed: Readonly<Record<string, number>> }>>;              // PL7-14
  recordBackupTime(at: IsoTimestamp): Promise<Result<void>>;                                                                   // PL7-23: no canonical_version bump
}
```

- `replaceAll` and `eraseUserData` take the Writer's lock and run in one transaction: `PRAGMA defer_foreign_keys = ON` → deletes in PL7-19 order (user rows only; the four system rows stay) → (replace) inserts table by table from `readSnapshot(staging)` in `LOAD_ORDER`, rows in rowid order, skipping system rows; the preferences row by UPDATE; then device fields per PL7-4 → `PRAGMA foreign_key_check`, `checkDatabase(tx, { integrity: false })`, `assertOccurrenceRows` → (replace) `portableDump(live) === portableDump(staging)` → declared change count equals `total_changes()` → `canonical_version` bump → COMMIT. Any failure → ROLLBACK and an error whose cause is a code only.
- Test seams: `failAt` (after deletes, after inserts, at the check, at the dump compare) and `pause` (Global Constraints).

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** `checkDatabase` inside an open transaction neither deadlocks nor writes (the diagnostics count is unchanged); `runStartupChecks` keeps every existing test green; replace D-02 with D-06 → `portableDump` equals D-06's, rowid order kept, `install_id` and `last_backup_at` unchanged, `canonical_version` = live + 1; each `failAt` step leaves `portableDump(live)` byte-identical to before (T-120); D-02B with stored matched occurrences and a corrected balance check: the replace and the erase fire no SET NULL (the change count equals `total_changes()`); a D-06 back with its parent does not trip RESTRICT; a staging copy with an INV-01 overflow is refused; erase on D-02B leaves 0 transactions, non-system accounts, bills, history, occurrences, limits and balance checks, keeps every category and the preferences (FX-10); `removePayees` false keeps payees, true removes them; `recordBackupTime` leaves `canonical_version` unchanged and a pending Undo still applies; the add-flow pins do not move.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest bulkWrite writer startupChecks`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command.
- [ ] **Step 5: C1-C3.** High risk. Reviewers: spec (opus, high), quality (sonnet, high).
- [ ] **Step 6: C4.** Message: `Add the Writer's checked bulk path and the read-only database check (Phase 7 T12, T-120, FX-10)`.

---

### Task 13: Migration framework, safety copy and the bootstrap hook — dispatch (worker, sonnet, high) · Group E (high risk)

**Files:**
- Create: `code/src/data/migrations/registry.ts`, `code/src/data/migrations/runner.ts`, `code/src/domain/portability/fingerprint.ts`
- Modify: `code/src/data/bootstrap.ts` (call the runner when the stored version is below `SCHEMA_VERSION`); 4 source files, reason: the hook is two lines and the fingerprint is pure.
- Test: `code/src/data/migrations/__tests__/runner.test.ts`, `code/src/domain/portability/__tests__/fingerprint.test.ts`

**Interfaces:**

```ts
export interface Migration { from: number; to: number; up(ex: SqlExecutor): Promise<void> } // additive only (doc 27 §2)
export const MIGRATIONS: readonly Migration[];   // [] in this build
export function ddlFor(version: number, registry?: readonly Migration[]): (ex: SqlExecutor) => Promise<void>; // v1 DDL + steps up to version
export async function migrate(db: SqlDatabase, files: DatabaseFiles, clock: Clock, opts?: { registry?: readonly Migration[]; safetyCopy?: boolean }): Promise<Result<{ from: number; to: number }>>;
export async function pruneSafetyCopies(db: SqlDatabase, files: DatabaseFiles, clock: Clock): Promise<void>; // probe pre-migration-v2..vN; age by app_meta.last_migration_at
// fingerprint.ts
export interface Fingerprint { balances: Readonly<Record<string, Money>>; txCount: number; monthly: Readonly<Record<string, Money>> }
export function fingerprint(accounts: readonly Account[], txs: readonly Transaction[]): Fingerprint;
```

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** a v1 database with `MIGRATIONS = []` opens with no file created (`files.exists('pre-migration-v2.db')` false) and an equal dump; T-122: a test-only chain v1→v2 (adds a nullable column) →v3 (adds an index) on a D-02 copy keeps every balance and the fingerprint, sets `last_migration_at`, and keeps `pre-migration-v3.db`; a step that changes one amount by one paisa aborts, copies the safety copy back, writes one `diagnostics_log` row (`startup_check_failure`, `migration_failed_v3`), and a second open refuses to migrate and asks for recovery; a step that throws does the same; T-118: a stored version above the build's refuses with `newer_schema` and writes nothing; `pruneSafetyCopies` removes a copy 8 days after `last_migration_at` and keeps one at 6 days; `safetyCopy: false` writes no copy; `ddlFor(2, chain)` then load then `migrate` equals direct v1 + chain (one schema path).
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest runner fingerprint bootstrap`. Expected: FAIL.
- [ ] **Step 3: Implement** doc 27 §3 in order, with `checkDatabase` (Task 12) as the pre-flight and per-step check. The safety copy and the copy back on failure use Task 9's verified copy: `database_copy_unverified` on the safety copy aborts before any step runs; on the copy back it leaves the safety copy in place and opens recovery. `pruneSafetyCopies` relies on `exists`, which never deletes a non-empty file (Task 9).
- [ ] **Step 4: Run to verify they pass.** Same command.
- [ ] **Step 5: C1-C3.** High risk. Reviewers: spec (opus, high), quality (sonnet, high).
- [ ] **Step 6: C4.** Message: `Add the forward-only migration runner with fingerprint, safety copy and failure marker (Phase 7 T13, T-118, T-122)`.

---

### Task 14: Device file port over expo-file-system — dispatch (worker, sonnet, high) · Group D · gate P7

**Files:**
- Create: `code/src/application/files/expoFilePort.ts`
- Test: `code/src/application/files/__tests__/expoFilePort.test.ts` (Jest with the package's own `mocks/` where it ships them; otherwise a hand mock of the calls used)

- The worker reads the SDK 58 `expo-file-system` docs first and records the exact APIs used (expected from the installed 58.0.18 types: `Directory.pickDirectoryAsync`, `File.pickFileAsync({ mimeTypes, multipleFiles })`, `Directory.createFile(name, mime)`, `File.write`, `File.text`, `File.size`, `File.delete`). **No `rename`, no `move`** (PL7-6). Never `downloadFileAsync`, network tasks, `upload`, or any URL that is not `file://` or `content://` (a test refuses `http`).
- `createFile` gets `application/octet-stream` for a backup and `text/csv` for a CSV; the port returns the created file's own `name`. CSV picking passes `text/csv`, `text/comma-separated-values` and `text/plain`; backup picking passes `application/json` and `application/octet-stream`. The worker confirms each against the docs.
- Phone check at the close: a backup to a picked (or newly created) folder, its returned name, a kill during the write (the partial is refused by restore), a restore from the good file, a 10k backup time and a 32 MiB read (PL7-12).

- [ ] **Step 0: C0.** Main thread runs `npx expo install expo-file-system` after gate P7 and commits `package.json`, the lock file and `app.json` (if the install adds a config plugin) with this task.
- [ ] **Step 1: Write the failing tests:** the port writes, reads back and deletes on a failed verify; it never calls `rename` or `move`; a `write` failure deletes the file; a cancelled picker returns null; `readText` checks `size` before reading; the returned `FileRef.name` is the created file's name, not the requested one.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest expoFilePort`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command, then `npx expo-doctor`.
- [ ] **Step 5: C1-C3.** Normal risk; the phone check is in the phase close.
- [ ] **Step 6: C4.** Message: `Add the device file port over the system picker with verified writes (Phase 7 T14, gate P7)`.

---

### Task 15: Web file port (test tool) — dispatch (worker, sonnet, medium) · Group C

**Files:**
- Create: `code/src/application/files/webFilePort.ts`
- Test: `code/src/application/files/__tests__/webFilePort.test.ts`

- For the browser check only (owner decision 2026-12-27: Expo web is a test tool). `pickFolder` returns a fixed "Downloads" ref; `writeTextVerified` builds the whole text, runs `verify`, then triggers one download with a Blob and an anchor `download` attribute; `pickFiles` uses a hidden `<input type="file">`; `readText` uses `File.text()` after a size check; `remove` is a no-op. No `fetch`, no URL other than a `blob:` URL that it revokes.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests** (jsdom): verify false → no download; the download name is the requested name; a file over `maxBytes` refuses; cancel returns `[]`.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest webFilePort`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command.
- [ ] **Step 5: C1-C3.** Normal risk.
- [ ] **Step 6: C4.** Message: `Add the web file port for the browser check (Phase 7 T15)`.

---

### Task 16: Backup, inspect and restore — dispatch (worker, opus, high) · Group F (high risk; the riskiest task)

Reason for opus: this is the one path that replaces all of a person's data.

**Files:**
- Create: `code/src/application/backupService.ts`
- Modify: `code/src/domain/entities.ts` and `code/src/data/repositories/preferencesRepository.ts` (`lastBackupAt` read, PL7-23)
- Test: `code/src/application/__tests__/backupService.test.ts`

**Interfaces:**

```ts
export interface BackupService {
  backup(folder: FolderRef): Promise<Result<{ file: FileRef; createdAt: IsoTimestamp }>>;
  inspect(file: FileRef): Promise<Result<{ createdAt: IsoTimestamp; transactions: number; schemaVersion: number; checksum: string }>>; // full decode, no staging (doc 26 §10)
  restore(file: FileRef, confirmed: { checksum: string }): Promise<Result<void>>;  // PL7-5; `restore_stale` if the checksum changed since inspect
  stage(text: string): Promise<Result<SqlDatabase>>;  // shared with Task 18b: decode, remove + open staging, ddlFor, systemSeedStatements, app_meta row (placeholder install_id), load, migrate(safetyCopy: false), checkDatabase(integrity: true), assertOccurrenceRows
}
```

- `backup`: `readSnapshot` inside one read transaction (a consistent copy), which must find every `BACKUP_TABLES` table in the live database (a damaged file missing a table refuses the backup with `snapshot_invalid`, never a silent partial export; D-C11) → `encodeBackup` → `writeTextVerified` with a verify that runs the full `decodeBackup` on the read-back text and compares the checksum (PL7-6) → a `snapshot_invalid` read refuses the backup before any file is written → `writer.recordBackupTime` (no Undo loss).
- `inspect`: `readText` (32 MiB) → `decodeBackup` (checksum included, so a killed partial file is refused, EX-13).
- `restore`: `readText` → `stage` (`files.remove('restore-staging.db')` before `open`, PL7-28) → `writer.replaceAll` → `undo.clear()` → `files.remove('restore-staging.db')` (also on every failure path) → the caller reloads the app.
- Logs: codes and table names only (PL7-24).

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** T-75: backup of D-02, D-02B, D-06, D-08 then restore, through the real `stage` path, into a database holding D-01 **created by an install with a different first-launch time** (the move-phone case; the source has start rows, corrections and outside moves, which need the system rows in staging) → `portableDump` equals the source's, rowid order kept; T-118: a file with `schema_version` 2 → `backup_newer`, live untouched; T-119: a test-only chain, a v1 backup restored into a "v2 build" → migrated and restored, balances equal; T-120: a staging check failure (a hand-edited backup with an INV-06 over-refund and a recomputed checksum), a `replaceAll` fault and a corrupt checksum each leave live untouched and staging removed; a leftover `restore-staging.db` with stale rows does not leak into the next restore; T-121 (EX-13): Node port faults → no backup file, `lastBackupAt` unchanged; a file cut in half → `inspect` refuses `backup_corrupt`; a live database missing one `BACKUP_TABLES` table refuses the backup with `snapshot_invalid` and writes no file; a backup taken during a pending Undo keeps the Undo and the Undo still applies; a restore clears it; `restore_stale` when the file changed after `inspect`; the restore keeps `install_id` and `last_backup_at`; the log holds no file name, amount or name.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest backupService`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command.
- [ ] **Step 5: C1-C3.** High risk. Reviewers: spec (opus, high), quality (sonnet, high).
- [ ] **Step 6: C4.** Message: `Back up, inspect and restore through a validated staging database (Phase 7 T16, T-75, T-118 to T-121)`.

---

### Task 17: CSV export, validate and import — dispatch (worker, sonnet, high) · Group F (high risk)

**Files:**
- Create: `code/src/application/csvService.ts`
- Test: `code/src/application/__tests__/csvService.test.ts`

**Interfaces:**

```ts
export type ExportScope = { kind: 'all' } | { kind: 'filter'; filter: TransactionFilter } | { kind: 'period'; from: IsoDate; to: IsoDate }; // TransactionFilter from transactionQueryService.ts:67
export interface CsvService {
  exportCsv(scope: ExportScope, folder: FolderRef): Promise<Result<{ files: readonly FileRef[]; rows: number }>>;
  validate(files: readonly FileRef[]): Promise<Result<ImportPreview>>;      // reads once, holds the texts under preview.token, writes nothing
  importCsv(token: string): Promise<Result<{ read: number; skipped: number; added: number }>>; // PL7-9: re-plans from the held texts
  discard(token: string): void;                                              // drops held texts (cancel, unmount)
  failuresCsv(token: string, folder: FolderRef): Promise<Result<FileRef>>;  // doc 16 §2: row number, ID, reason
}
```

- Export reads through the repositories (no new SQL here), builds five files with `writeCsv`, writes each with `writeTextVerified` (`text/csv`). A filter export holds exactly the transactions `transactionQuery.list(filter)` returns, page by page (the same resolver as the list, so list and file never disagree); an empty filter equals `all`. A period export holds the period's transactions; a back in the period whose parent is outside it keeps its `back_of_id` (an import then needs the parent present, which a full export gives).
- Import (Task 8b's interface as built, D-C10): `validate` and `prepare` build the full `ImportContext` (`schemaVersion`, `existingGroupIds`, `accountsWithStart`, each parent's date, balances and the bill state) from repositories → `planImport` returns `Result<ImportPlan>`; an error (a whole-file refusal, such as a balance-cap overflow caught in the domain) refuses the file in `validate`, and in `prepare` aborts the write → inside `Writer.run` `prepare`: re-plan from the held texts with the current context → `import_stale` if `planDigest` differs from the preview's → inserts as PL7-9; `keptMatches` (a domain `FreezePlan`) becomes `RowWrite[]` through `freezeWrites(plan, stored)` (`application/commitmentWrites.ts:32`) and goes in `otherRows`; whenever the plan adds any transaction, every card-test match is kept (PL7-11i, BD-75) → `undo.clear()`; the held texts are dropped after success or failure. One pending import at a time; a new `validate` replaces it. The Revised-period tracker marks each period that gained rows (the existing write tick path). `pause` seam in `prepare` for Task 28.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** T-73 on D-02: export → import into `seedDefaults: false` → export → five files byte-identical after the `exported_at` value; T-74: import the same files again → `added: 0`, `skipped` = rows; a period export's header has `scope=period`, `from=`, `to=` and only that period's rows; a filter export (category and account filter on D-02) has `scope=filter` and exactly the IDs the list shows for that filter, in export order; an empty filter gives the same transaction file as `all` except the `scope` value; a filter export's reference sheets are whole; `validate` changes no row and no `canonical_version`; a new transaction between `validate` and `importCsv` that changes a refund total → `import_stale`, nothing written; a file edited on disk after `validate` does not change what `importCsv` writes; confirming a preview with invalid rows writes only the valid rows, all in one transaction; a pending Undo is cleared after an import; BD-75: importing a bill does not take an existing bill's paid month, and importing a payment into a card's paying account keeps every card-test match (the `freezeWrites` rows are in the write); a file whose rows would overflow an account balance is refused whole by `validate` and writes nothing; `failuresCsv` lists row, ID and reason and is itself parseable; the log holds no cell value.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest csvService`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command.
- [ ] **Step 5: C1-C3.** High risk. Reviewers: spec (sonnet, high), quality (sonnet, high).
- [ ] **Step 6: C4.** Message: `Export, validate and import CSV with a preview and all-or-nothing writes (Phase 7 T17, T-73, T-74)`.

---

### Task 18a: Erase — dispatch (worker, sonnet, high) · Group F (high risk)

**Files:**
- Create: `code/src/application/eraseService.ts`
- Test: `code/src/application/__tests__/eraseService.test.ts`

**Interfaces:**

```ts
export const ERASE_CONFIRM_WORD = 'erase everything';    // BD-05; compared after trim and lower-case
export const ERASE_REMOVES_PAYEES = false;               // OQ7-5 switch
export interface EraseService { erase(typed: string): Promise<Result<void>> }   // refuses unless typed matches; then writer.eraseUserData; undo.clear();
// then (D-C4) files.remove of 'recovery-damaged.db', 'restore-staging.db' and every 'pre-migration-v<n>.db' (n = 2..SCHEMA_VERSION): each holds pre-erase data;
// then files.removeSidecars('recovery-damaged.db') when available (D-C9: erase and "start again" are the only callers)
```

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** a wrong word writes nothing; "Erase Everything " erases with the FX-10 counts; after a recovery restore (which keeps `recovery-damaged.db`) and a kept safety copy, erase leaves no data file other than the live database (`files.exists` false for each known name); a missing copy is not an error; a wrong word removes no copy; Undo cleared; erase on an empty install succeeds; `last_backup_at` and preferences survive; with the switch flipped in the test, payees go.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest eraseService`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command.
- [ ] **Step 5: C1-C3.** High risk. Reviewers: spec (opus, high), quality (sonnet, high).
- [ ] **Step 6: C4.** Message: `Add erase with typed confirmation (Phase 7 T18a, BD-05, FX-10)`.

---

### Task 18b: Recovery services and the startup outcome — dispatch (worker, sonnet, high) · Group F (high risk)

**Files:**
- Create: `code/src/application/recoveryService.ts`
- Test: `code/src/application/__tests__/recoveryService.test.ts`

**Interfaces:**

```ts
export type StartupOutcome = { kind: 'ok' } | { kind: 'recovery'; checks: readonly string[] } | { kind: 'newer' };
export async function resolveSplitMove(files: DatabaseFiles, liveName: string): Promise<'clean' | 'rejoined' | 'aside_complete' | 'unknown'>;
// D-C9: runs at startup BEFORE anything opens the live name and before any write. Lone aside sidecar(s) beside a live main without its own
// sidecar → undoMoveAside (never remove: a checkpoint on the live main would make a later rejoin pair the old WAL with changed pages);
// aside complete and live missing (killed after the main-file move) → 'aside_complete', which opens recovery, not a fresh install;
// any other mixed layout → 'unknown' → recovery with no automatic move.
export interface RecoveryService {
  pickFolder(): Promise<Result<FolderRef | null>>;                     // FilePort.pickFolder (D-C3)
  pickBackup(): Promise<Result<FileRef | null>>;                       // FilePort.pickFiles('backup', false)
  inspect(file: FileRef): Promise<Result<{ createdAt: IsoTimestamp; transactions: number; schemaVersion: number; checksum: string }>>; // same decode as BackupService.inspect; needs no live database
  salvageCsv(folder: FolderRef): Promise<Result<{ files: readonly FileRef[]; unreadTables: readonly string[]; skippedRows: number }>>; // table by table; rawRecord
  canRestore(): Promise<boolean>;   // D-C12, D-C13 (as built: async): gate P7 met and the saved-copy slot allows a restore
  restoreFromBackup(file: FileRef, confirmed: { checksum: string }): Promise<Result<void>>; // PL7-16 (2)
  reset(typed: string): Promise<Result<void>>;   // PL7-16 (3); typed word from G7
}
```

- `restoreFromBackup`: `backupService.stage(text)` must pass first → **write the device facts into staging** (D-C12): the live `install_id` (read from the damaged database when readable; otherwise the staging placeholder stays), `canonical_version` = live value + 1 (or 1 when unreadable) and `last_migration_at` per PL7-4, so they arrive in the same verified copy and no kill window remains between the copy and a later write → **put in place** (`putInPlace`), with no open live handle:
  - **Slot rule (D-C12):** read `files.asideState(liveName, 'recovery-damaged.db')` first. (i) If the aside name holds `main` and the live name is empty (a killed or failed earlier restore), **or** the live main holds zero `sqlite_master` rows **and** `page_count ≤ 1` **and** the aside name holds `main` (an empty file left by an earlier attempt, with the saved copy present; D-C13), skip steps (c)-(d): nothing is copied aside and nothing is removed; copy staging onto live; a failed copy removes only the new live file. (ii) If the aside name is completely empty, run steps (c)-(e): `files.copyToName(live, 'recovery-damaged.db')` (verified by Task 9; if it fails after opening its target, remove that target); on open failure, NOTADB or CORRUPT, `files.moveAside(liveName, 'recovery-damaged.db')` with the size check; open the live name; `files.copy(staging, live)` (verified; `database_copy_unverified` stops here). (iii) **Refuse in every other case**: `move_target_exists` when the slot is occupied; an empty-looking live file with no saved copy is refused with `recovery_copy_failed` and never overwritten (D-C13).
  - Then `files.reopenLive()` → `runStartupChecks` → remove staging → the caller reloads. The result always has the four system rows (seeded in staging) and a real `app_meta` row.
  - **No `diagnostics_log` write into the damaged live database** (PL7-16 is read-only): recovery logs only into a database it has just written (the restored live file) or not at all.
  - D-C8/D-C9 rules: (a) nothing opens or probes `exists` on `recovery-damaged.db` before `moveAside` (an open beside an orphan `-wal` deletes it), except step (c), which runs only in case (ii); (b) a target left by a failed `copyToName` is removed before step (d); (c) on device, `remove` of a missing main file leaves orphan sidecars (`SQLiteHelpers.kt` throws `DatabaseNotFound` first and `expoSqliteDatabase.ts` swallows it); a lone `recovery-damaged.db-wal` or `-journal` may be the damaged database's moved WAL after a kill between renames, so it is **never removed here** (invariant: damaged data is deleted only by "start again"); `DatabaseFiles.removeSidecars` on the aside name runs only in `reset` and in erase (Task 18a).
  - **`canRestore`** (D-C12, D-C13): `RecoveryService.canRestore(): Promise<boolean>` resolves true only when `moveAside` and `asideState` exist (gate P7) and the slot rule allows case (i) or (ii); when false the screen offers only "start again" (Task 25).
  - Refusals and their own lines at G7 (owner approved 2026-12-29, BD-80; the app has no support contact, so no line mentions one): `move_target_exists`: "A saved copy of earlier damaged data is already on this phone, so the app cannot put this one aside. Start again to clear it." · `move_partial`: "The app could not finish putting the damaged data aside. Nothing was restored. Close the app and open it again before you choose Start again." · `recovery_restore_unavailable`: "This version of the app cannot restore here. You can save what can be read, or start again." If any step fails, the damaged bytes stay in `recovery-damaged.db*` and the screen stays on recovery.
- `reset`: close the live handle, remove the live file, `recovery-damaged.db` (and its sidecars through `removeSidecars`), `restore-staging.db` and every `pre-migration-v<n>.db` (n = 2..SCHEMA_VERSION; after a reset `last_migration_at` is null, so `pruneSafetyCopies` would never remove them, D-C11), then `initializeDatabase`, reload.
- Salvage reads raw rows (no domain decode: rows may be invalid) and writes them with Task 5's `rawRecord` and column sets; a row that fails to read is skipped and counted.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** `resolveSplitMove`: a lone aside `-wal` beside a live main with no `-wal` is moved back (never deleted) and no database was opened first (spy); aside complete with the live main missing gives `aside_complete`; a clean layout gives `clean`; `pickBackup` and `pickFolder` return null on cancel; `inspect` on a damaged live database returns the backup's date, count, version and checksum, and refuses a cut file with `backup_corrupt`; `restoreFromBackup` refuses with `restore_stale` when the checksum differs from the inspected one; T-124 (service level): a database file of random bytes, opened through the Node adapter, gives `recovery` (from the open failure and from a bootstrap `write_failed`), not a throw; T-125 and T-126 (labelled): an FK violation and an out-of-band INV-06 give `recovery` with the check codes; salvage on a database with one unreadable table writes the others and names it; `restoreFromBackup` with a bad backup changes nothing and removes no file; with a live file of random bytes (and a `-wal` beside it), the restore moves the main file and its `-wal` aside with equal sizes, then installs the backup; with an existing `recovery-damaged.db` it stops before moving anything and shows the `move_target_exists` guidance; a `move_partial` refusal shows its own guidance; a failed `copyToName` leaves no `recovery-damaged.db` behind before the move; a lone `recovery-damaged.db-wal` is kept by the restore path (refused with `move_target_exists`) and removed only by `reset`; step (c) does not run when the aside name holds any file; no `open` or `exists` call touches `recovery-damaged.db` before `moveAside` (spy); without `moveAside` it refuses with `recovery_restore_unavailable` and `canRestore` is false; with the aside name holding `main` and the live name empty, a restore copies staging onto live and removes nothing; with a zero-table, one-page live main and a saved copy, the same; an empty-looking live file with no saved copy is refused with `recovery_copy_failed` and left as it is; with the aside slot full and a damaged live main, it refuses `move_target_exists` and `canRestore` is false; the restored live database already holds the device facts after the copy (no later write); the damaged live database gains no `diagnostics_log` row; a failed verified copy onto live leaves the moved bytes aside; with a good backup made on another install (different first-launch time) it keeps `recovery-damaged.db`, the live database then holds the four system rows, the damaged database's `install_id`, passes `runStartupChecks` and equals the backup's `portableDump`; `reset` with a wrong word does nothing; with the word it removes the live file, `recovery-damaged.db*`, `restore-staging.db` and every `pre-migration-v<n>.db` (D-C11); a newer schema gives `newer` and no action can write.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest recoveryService`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command.
- [ ] **Step 5: C1-C3.** High risk. Reviewers: spec (opus, high), quality (sonnet, high).
- [ ] **Step 6: C4.** Message: `Add the read-only recovery services that keep the damaged database (Phase 7 T18b, T-124 to T-126)`.

---

### Task 19: Wiring, write scopes and the reload after restore — inline (high risk) · Group F (after 16-18b land)

**Files:**
- Modify: `code/src/application/createServices.ts` (return `StartupOutcome`; replace its own startup logging with `recoveryService.openForStartup`, which checks read-only and logs only to a database that passed its checks (D-C13); run the portability actions (backup, restore, import, erase, recovery) one at a time through one queue, so two never overlap; map an open failure and a bootstrap `write_failed` to `recovery`; call `resolveSplitMove` first, before the live name is opened or written (D-C9), and map `aside_complete` and `unknown` to `recovery`; then remove a leftover `restore-staging.db`; run `pruneSafetyCopies` only after `runStartupChecks` passes, inside a catch that logs a code and never fails startup (D-C11); error mapping: `startup_check_failed` whose cause is `migration_failed_v<n>` or `preflight` → `recovery`; `database_copy_unverified` → `recovery` (with Retry), never `ok` and never a fresh install; build `services.portability = { backup, csv, erase }` and `services.recovery`), `code/src/application/deviceServices.ts` (pick `expoFilePort` or `webFilePort` by platform; `expo-crypto` hasher; the database files), `code/src/app/ServicesContext.tsx` (write scopes for import, restore, erase and the backup time; a `reload()` that closes and reopens the live handle, rebuilds the service tree and opens Home)
- Test: `code/src/data/__tests__/startupChecks.test.ts` (extend its `createServices` cases at L270 and L350), `code/src/app/__tests__/ServicesContext.test.tsx` (new)

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** `createServices` on a clean database gives `ok` and the portability services; on a corrupted one gives `recovery` with codes; on a file of random bytes gives `recovery`; on a newer one gives `newer`; a leftover staging file is removed; after `reload()` every screen reads the restored data (a Home figure changes to D-06's). Also (D-C11): a test migration chain run through `createServices` migrates and gives `ok`; a failing step gives `recovery` and a second start still gives `recovery`; a `database_copy_unverified` safety copy gives `recovery`, never `ok` or a fresh install; a throwing `pruneSafetyCopies` leaves the outcome `ok` and logs a code.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest startupChecks ServicesContext`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command.
- [ ] **Step 5: C1-C3.** High risk. Reviewers: spec (sonnet, high), quality (sonnet, high).
- [ ] **Step 6: C4.** Message: `Wire the portability and recovery services and the reload after restore (Phase 7 T19)`.

---

### Task 20a: Your data screen and the Settings row — dispatch (worker, sonnet, high) · Group I · gate G7

**Files:**
- Create: `code/src/app/screens/data/YourDataScreen.tsx`, `code/src/app/viewmodels/yourDataModel.ts`
- Modify: `code/src/app/screens/settings/SettingsScreen.tsx` ("Your data" first in "App")
- Test: `code/src/app/screens/data/__tests__/YourDataScreen.test.tsx`

- Rows and sections as prototype 3900-3906 with the G7 sub-lines; no PDF row. **The screen opens the five flows built in Tasks 20b and 21-24** (backup sheet, restore sheet, export sheet, import screen, erase sheet). The "Export a backup file" row shows "Last one: {date}" or "Last one: never" from `lastBackupAt`. Hide all changes nothing here (D-05d).

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** Settings shows "Your data" / "Backup, export, erase" and opens the screen; "Last one: never" then, after a backup through the backup sheet with the Node port, "Last one: {formatted date}"; each of the five rows opens its flow; no PDF row; Back returns to Settings (T-72).
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest YourDataScreen SettingsScreen`. Expected: FAIL.
- [ ] **Step 3: Implement** (skill `frontend-design`).
- [ ] **Step 4: Run to verify they pass.** Same command.
- [ ] **Step 5: C1-C3.** Normal risk.
- [ ] **Step 6: C4.** Message: `Add the Your data screen and its Settings row (Phase 7 T20a, S-27)`.

---

### Task 20b: Backup sheet, and the backup sentence in About and onboarding — dispatch (worker, sonnet, high) · Group H · gate G7

**Files:**
- Create: `code/src/app/screens/data/BackupSheet.tsx`
- Modify: `code/src/app/screens/settings/AboutScreen.tsx` (the G7 sentence "only your own backup can recover the data", doc 16 §8, doc 20 §11), `code/src/app/screens/onboarding/OnboardingScreen.tsx` (the same sentence at the step the brief names)
- Test: `code/src/app/screens/data/__tests__/BackupSheet.test.tsx`, `code/src/app/screens/settings/__tests__/Settings.test.tsx` and `code/src/app/screens/onboarding/__tests__/Onboarding.test.tsx` (extend)

- A self-contained sheet with an `onClose` prop (Task 20a opens it): the disclosure (doc 20 §5) and the folder hint, then the folder picker, progress, then a result with the created file's name. Cancel in the picker leaves everything as it was.
- **Amended 2026-12-29 (Task 24 review):** the sheet also takes an optional `onSaved(name)` prop. Call it only after a verified write (PL7-6), never on cancel or failure. The erase flow (Task 24, `EraseSheet.tsx`) passes it to learn that a backup was made. TypeScript does not catch a missing call, so `BackupSheet.test.tsx` asserts that `onSaved` is called once with the file name after a verified write, and not at all on cancel or a refusal.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** the disclosure and the folder hint appear before the picker; a backup with the Node port shows the returned file name and sets `lastBackupAt`; a cancelled pick shows no error; a storage error shows the G7 message; About shows the backup sentence; onboarding shows it once, at its step.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest BackupSheet Settings Onboarding`. Expected: FAIL.
- [ ] **Step 3: Implement** (skill `frontend-design`).
- [ ] **Step 4: Run to verify they pass.** Same command.
- [ ] **Step 5: C1-C3.** Normal risk.
- [ ] **Step 6: C4.** Message: `Add the backup sheet and the backup sentence in About and onboarding (Phase 7 T20b, F-21, doc 16 §8)`.

---

### Task 21: Restore flow — dispatch (worker, sonnet, high) · Group G · gate G7

**Files:**
- Create: `code/src/app/screens/data/RestoreSheet.tsx`
- Test: `code/src/app/screens/data/__tests__/RestoreSheet.test.tsx`

- A self-contained sheet with an `onClose` prop (Task 20a opens it). File first, then a sheet with the file's date, transaction count and schema version, then the prototype's warning (2724) and the G7 confirm label (P1-37). The destructive button is never shown before the metadata. On success: `reload()` and Home. On refusal: the G7 reason, and the screen stays as it was.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** no destructive button before a file is chosen; the sheet shows date, count and version; confirm restores D-06 into a D-02 app and Home shows D-06's figure; a newer backup shows "This backup was created by a newer version" and changes nothing; a corrupt or cut file shows its reason; cancel at each step writes nothing.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest RestoreSheet`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command.
- [ ] **Step 5: C1-C3.** Normal risk.
- [ ] **Step 6: C4.** Message: `Add the restore flow: file, details, then confirm (Phase 7 T21, F-22, P1-37)`.

---

### Task 22: Export sheet — dispatch (worker, sonnet, medium) · Group G · gate G7

**Files:**
- Create: `code/src/app/screens/data/ExportSheet.tsx`, `code/src/app/state/currentTransactionFilter.ts` (an in-memory holder of the Transactions screen's current filter; cleared on restart)
- Modify: `code/src/app/screens/transactions/TransactionsScreen.tsx` (publish its filter to the holder on every change)
- Test: `code/src/app/screens/data/__tests__/ExportSheet.test.tsx`, `code/src/app/screens/transactions/__tests__/filters.test.tsx` (extend)

- Scope "Everything", "Current filter" (NC7-138, with the NC7-139 line under it) or "A period" (two date fields, both ≤ today, from ≤ to), a line that states what the files contain (doc 20 §6), the picker, progress, then a result with the row count. "Current filter" reads the holder (MT7-12).

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** default scope is everything; the "Current filter" option shows NC7-138 and NC7-139; with a category filter set on the Transactions screen, a current-filter export writes the count the list shows; with no filter it writes every row; a period with from after to keeps Export disabled with the G7 reason; export with the Node port writes five files and shows the count; cancel writes nothing.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest ExportSheet`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command.
- [ ] **Step 5: C1-C3.** Normal risk.
- [ ] **Step 6: C4.** Message: `Add the CSV export sheet with whole, current-filter or period scope (Phase 7 T22, S-28, P1-37)`.

---

### Task 23: Import preview, result and the failures file — dispatch (worker, sonnet, high) · Group G · gate G7

**Files:**
- Create: `code/src/app/screens/data/ImportScreen.tsx`, `code/src/app/viewmodels/importModel.ts`
- Test: `code/src/app/screens/data/__tests__/ImportScreen.test.tsx`

- Pick one to five files → preview (new, already here, invalid with row number and reason, warnings) → confirm → the prototype result (2728-2732: "Rows read", "Already here — skipped", "Added", and its body line) with real numbers. "Export the failures" when there are invalid rows. A long invalid list is a `FlatList`. Leaving the screen calls `csv.discard(token)`. **Owns the cap hint** (D-C2): an `amount_too_large` row shows its reason and "The most is {max}.", with `{max}` filled from `MAX_ENTRY_PAISE` through `src/app/format/` in `importModel.ts`.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** the D-16 "unknown account" file (Task 26a) shows "Row 7" and its reason before any write; confirm with only invalid rows is disabled; a valid file shows the right new and skipped counts, then the result; a second import shows "Added 0"; `import_stale` shows its message and writes nothing; "Export the failures" writes a file; leaving the screen discards the held texts; a row above the cap shows "The most is ₹99,99,99,999.99." (formatted by the app's money formatter, not by `errors.ts`).
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest ImportScreen`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command.
- [ ] **Step 5: C1-C3.** Normal risk.
- [ ] **Step 6: C4.** Message: `Add the import preview and result with row-numbered reasons (Phase 7 T23, S-29)`.

---

### Task 24: Erase flow — dispatch (worker, sonnet, medium) · Group G · gate G7

**Files:**
- Create: `code/src/app/screens/data/EraseSheet.tsx`
- Test: `code/src/app/screens/data/__tests__/EraseSheet.test.tsx`

- First a backup prompt with "Back up now" (BD-05, P1-54), then the prototype sheet (2523) with the typed field; "Erase everything" stays disabled until the word matches. Then "Everything erased" and Home in its first-run state (P0-04).

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** "Back up now" starts the backup flow; the button is disabled for "erase", enabled for "erase everything"; after erase Home shows the empty state with no negative figure and no error (FX-10, P0-04); custom categories remain in Settings; the button's role and label are announced.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest EraseSheet`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command.
- [ ] **Step 5: C1-C3.** Normal risk.
- [ ] **Step 6: C4.** Message: `Add the erase flow with a backup prompt and typed confirmation (Phase 7 T24, BD-05, FX-10)`.

---

### Task 25: Recovery and newer-version screens — dispatch (worker, sonnet, high) · Group H · gate G7

**Files:**
- Create: `code/src/app/screens/recovery/RecoveryScreen.tsx`, `code/src/app/screens/recovery/NewerVersionScreen.tsx`
- Test: `code/src/app/screens/recovery/__tests__/RecoveryScreen.test.tsx`, `NewerVersionScreen.test.tsx`

- Recovery: the G7 explanation, then three actions in order (doc 14 §9). The copy tells the person to save what can be read first, before "start again" (D-C13; line at G7). Each action states what it does before it runs. Salvage uses `recovery.pickFolder`; restore uses `recovery.pickBackup`, then shows the file's date, transaction count and schema version from `recovery.inspect` before the confirm (as Task 21, P1-37), and passes the inspected checksum to `restoreFromBackup`. When `await recovery.canRestore()` is false, the restore action is not offered and only salvage and "start again" show. A `move_target_exists`, `move_partial` or `recovery_restore_unavailable` refusal shows its own guidance line (Task 18b D-C8 drafts, NEEDS-COPY at G7), and a test checks each. Reset needs the typed word. Newer-version: the doc 27 §1 line and nothing that writes. Both work with no services tree (they receive `RecoveryService` only).

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** the three actions appear in order; restore shows date, count and version before any destructive button; salvage writes files and names any unread table; restore from a valid backup reloads into Home; a bad backup keeps the screen and the data; reset needs the word; the newer screen has no button that writes.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest RecoveryScreen NewerVersionScreen`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command.
- [ ] **Step 5: C1-C3.** Normal risk.
- [ ] **Step 6: C4.** Message: `Add the read-only recovery screen and the newer-version screen (Phase 7 T25, T-124)`.

---

### Task 26a: D-16 defect files — dispatch (worker, sonnet, high) · Group D

**Files:**
- Create: `code/src/testfixtures/d16/makeD16.ts` (the generator, run by hand), `code/src/testfixtures/d16/` (11 CSV files, `manifest.json`); fixture files beyond 3, reason: data only.
- Test: `code/src/testfixtures/__tests__/d16.test.ts`

- Built from D-02 with Task 4's `writeCsv` and Task 5's record functions (no service needed). Eleven files, one defect each (doc 23 L99-103): unknown account ID, renamed account with a valid ID, partial group, refund over its parent, refund before its parent, invalid kind, negative amount, future date, missing header, newer schema version, a field beginning with `=`. The manifest names file, row number, ID and the expected reason or warning (generator requirement 7); the expected values are written by hand from the defect, never read back from the import code.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** every D-16 file differs from the clean D-02 export in exactly the manifest's row; regenerating gives the same bytes.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest d16`. Expected: FAIL.
- [ ] **Step 3: Implement and generate.**
- [ ] **Step 4: Run to verify they pass.** Same command.
- [ ] **Step 5: C1-C3.** Normal risk.
- [ ] **Step 6: C4.** Message: `Add the D-16 defect files with a hand-written manifest (Phase 7 T26a)`.

---

### Task 26b: D-15 backup corpus and the dataset registry — dispatch (worker, sonnet, medium) · Group H

**Files:**
- Create: `code/src/testfixtures/registry.ts`, `code/src/testfixtures/d15/` (`d02-v1.backup.json`, `manifest.json`), `code/src/testfixtures/d15/makeD15.ts`
- Test: `code/src/testfixtures/__tests__/d15.test.ts`

- D-15: one v1 backup of D-02 made by `backupService` with the test clock, committed; its manifest holds counts, balances and the monthly totals **copied from D-02's existing manifest**, not from the backup. The registry lists every built dataset; D-03, D-04, D-11 and D-13 are listed as "not built" with their phase (PL7-26).

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** the D-15 checksum is valid and its counts equal D-02's manifest; regenerating gives the same bytes; the registry names every generator in `src/testfixtures/`.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest d15`. Expected: FAIL.
- [ ] **Step 3: Implement and generate.**
- [ ] **Step 4: Run to verify they pass.** Same command.
- [ ] **Step 5: C1-C3.** Normal risk.
- [ ] **Step 6: C4.** Message: `Add the D-15 backup corpus and the dataset registry (Phase 7 T26b)`.

---

### Task 27: Portability acceptance — dispatch (worker, sonnet, high) · Group I

**Files:**
- Test only: `code/src/__tests__/portability.acceptance.test.ts`

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the tests:** for every built dataset in the registry: T-73 (into `seedDefaults: false`; also with a filter active on the Transactions query, because P1-37 requires the full CSV to round-trip from any filter state), a current-filter export on D-02 equals the filtered list's IDs, T-74, T-75 (into a database holding another dataset); every D-16 file: exactly its manifest row and reason, nothing written (doc 28 "Done when"), with the "missing header" file importing with a `no_header` warning and the "newer schema" file refused; T-123 through D-16 file 11; T-122 on the D-15 corpus with the test-only chain; D-05d: with Hide all on, backup and CSV bytes equal those with it off; fresh-install import of D-02 (OQ7-3): defaults skipped as already here, every transaction added; T-129 for Phase 7 paths: after every flow above, no `diagnostics_log` row holds an amount, payee name, note, file name or CSV cell (search for each dataset's names and amounts).
- [ ] **Step 2: Run.** Run: `cd code && npx jest portability.acceptance`. Expected: PASS. A failure is a defect in Tasks 4-18b: fix it there with a RED test first.
- [ ] **Step 3: C1-C3.** Normal risk.
- [ ] **Step 4: C4.** Message: `Add the portability acceptance suite over every built dataset, D-15 and D-16 (Phase 7 T27)`.

---

### Task 28: Recovery acceptance — dispatch (worker, sonnet, high) · Group I

**Files:**
- Test only: `code/src/__tests__/recovery.acceptance.test.ts`, the child entry `code/src/testfixtures/killMidWrite.js`

- `killMidWrite.js` is plain JavaScript, because a child `.ts` cannot run app code on Node 22.16 (extensionless imports; parameter properties in `writer.ts`). It installs a `require` hook that compiles `.ts` with `typescript.transpileModule` (CommonJS, the repo's `tsconfig` options) and resolves extensionless paths, then runs one scenario (import, restore, backup write) against a file database. At the named `pause` step it writes `ready <step>` to stdout and waits; the parent kills it with SIGKILL. (`failAt` cannot model a kill: it unwinds through ROLLBACK.)

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the tests:** T-124: a file of random bytes, a truncated database and a database with a damaged page open the recovery screen (App level with RNTL), never a crash; T-125 and T-126 open it with codes; T-127: the child is killed mid-import (after half the inserts) and, in a second case, mid-restore (after the deletes); the parent opens the file, the startup checks pass, and `portableDump` equals the dump before the write; a killed restore's leftover `restore-staging.db` is removed at the next startup; a child killed between the sidecar move and the main-file move (pause hook in `moveAside`) leaves a split layout that the next startup rejoins before opening anything, and the database then equals the pre-move dump; a child killed after the main-file move opens the recovery screen, not an empty first-run Home; T-121 as amended (EX-13): a child killed during `writeTextVerified` can leave a final-named file, and `inspect` and `restore` refuse it with `backup_corrupt`.
- [ ] **Step 2: Run.** Run: `cd code && npx jest recovery.acceptance`. Expected: PASS.
- [ ] **Step 3: C1-C3.** Normal risk.
- [ ] **Step 4: C4.** Message: `Add the recovery acceptance suite with killed-process writes (Phase 7 T28, T-121, T-124 to T-127)`.

---

### Task 29: Portability timings — dispatch (worker, sonnet, medium) · Group I

**Files:**
- Create: `code/perf/portability.perf.ts`

- Records backup, restore, export and import (validate + write) at 1k and 10k (D-14) on the Node adapter against doc 21 L41-44. Non-gating (doc 30 §17: do not optimise portability); it fails only on a 3× overrun, as a signal. The add-flow pins stay.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write and run.** Run: `cd code && npm run perf`. Record the medians in the task log.
- [ ] **Step 2: C1-C4.** Message: `Record portability timings at 1k and 10k (Phase 7 T29)`.

---

### Task 30: App startup states, navigation and the screen-state sweep — inline · Group J

**Files:**
- Modify: `code/App.tsx` (render `RecoveryScreen` or `NewerVersionScreen` from `StartupOutcome`; the plain-text line goes), the Settings stack navigator (`YourData`, `ImportReview`)
- Test: `code/src/app/__tests__/screenStates.test.tsx` (extend), `code/__tests__/App.test.tsx`

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** every new screen renders its six states (T-70); Back from each returns to its origin (T-72); App with a corrupted database shows the recovery screen; with a newer one, the newer screen.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest screenStates App`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command.
- [ ] **Step 5: C1-C3.** Normal risk.
- [ ] **Step 6: C4.** Message: `Route startup failures to the recovery and newer-version screens; sweep Phase 7 screen states (Phase 7 T30)`.

---

### Task 31: Polish and accessibility review — dispatch (reviewer, sonnet, high), fixes inline or by a worker · Group K

- `design-taste-frontend` (app-screen mode) over Tasks 20-25 against the briefs: hierarchy, the critical colour and its contrast in all 16 pairs (P1-57), 200 % text on 360 dp, screen-reader labels for row numbers and reasons, progress announcements. Fixes follow F4 (a RED test where behaviour changes).
- [ ] **C0-C4.** Message: `Polish Phase 7 screens and fix accessibility findings (Phase 7 T31)`.

---

### Task 32: Spec amendments and logs — inline · Group J

**Files:** `docs/engineering/16_Data_Portability_Spec.md` (the backup format of PL7-3, the `time` column, `scope=filter` in the header line (PL7-13), the escape rule, row numbers, the verified write of PL7-6, each with an "Amended" line), `docs/engineering/27_Database_Migrations.md` (the failure marker of PL7-15; and, because the marker is keyed by target version, a fix for a failed migration must ship as a higher schema version, never as a changed step for the same version), `docs/engineering/22_Acceptance_Test_Suite.md` (T-121 note pointing at EX-13), `docs/shared/Requirements_Exceptions.md` (EX-12: the `time` column; EX-13: T-121 in a picked folder; EX-14: recovery opens the damaged database to diagnose it at every launch, so SQLite may fold a valid -wal into the main file or delete an unusable -wal or -journal, even when the main file is not a database. Only the sidecars of an unreadable main file are lost, and nothing in the app could read them. Avoiding this needs a byte-copy primitive, which needs a native module (not used: keeps Expo Go and the EAS budget). PL7-16, D-C12; EX-15: startup writes `diagnostics_log` only to a database that passed its checks, which departs from doc 14 §9 "the reason is written to diagnostics_log" (D-C13)), `docs/engineering/26_Domain_Service_Contracts.md` §10 (restore "swaps": superseded by PL7-5's one transaction, which the build matches; also logged in design doc 32), `docs/design/32_Decisions_Log.md` (PL7-1 to PL7-29, the owner answers, conflicts 1-26).

- No behaviour change: the B3 signal is a re-read of the diff and a grep that each cited ID exists.
- [ ] **C0-C4.** Message: `Amend docs 16, 22 and 27 for the built formats and log Phase 7 decisions (Phase 7 T32)`.

---

## Phase close (docs/build/README.md "Phase end"; owner rule 2026-12-27; format as `docs/build/tasks/P5-close.md`)

Log: `docs/build/tasks/P7-close.md`.

1. **Whole-phase review.** A reviewer subagent (opus, high; reason: Phase 7 decides whether data survives a restore, import, migration, erase or recovery) reviews the phase against this plan and doc 28 Phase 7 "Done when". It checks that each T-id in the coverage table maps to a passing test; that every write path in Phase 7 runs in one transaction with the invariant checks; that no file value reaches SQL text or the log; that the NET, NET-PKG, B-FILES and B-SQLFILE rules hold; that recovery never deletes the damaged file before "start again"; and that every Deferred item tagged Phase 7 landed or is re-deferred with a reason.
2. **Checks.** `cd code && npm run check && npx expo-doctor`. Quote the output, the test count, the perf count and every re-pinned hash.
3. **Senior review.** One agent, model **opus**, high effort, briefed as a senior engineer expert in Expo SDK 58, React Native, SQLite and strict TypeScript. It reviews the Phase 7 diff (`git diff 8f2a1ee..HEAD -- code/`) for: the restore transaction and its rollback; SQLite foreign-key actions and WAL behaviour inside the bulk path; the verified write on Android SAF; memory use when reading a 32 MiB file on a modest phone; the backup-API copy onto an open live database; and the migration runner's failure paths. HIGH findings are fixed (with tests) before sign-off; others go to Deferred.
4. **Browser check on Expo web** (`docs/build/browser-scenarios.md`). `cd code && npx expo start --web --port 8082`, Playwright at 360 × 760, fresh profile. Re-run groups 1-25, then add and run the Phase 7 groups:
   - **26 Your data:** Settings row and sub-line; the screen's rows; "Last one: never"; About sentence.
   - **27 Backup and restore:** back up (the download), see "Last one: {date}"; a pending Undo still works after the backup; add a transaction; restore the file (upload): the metadata sheet, then confirm; Home shows the earlier figure (hand sum); Undo is gone.
   - **28 CSV:** export everything, the current filter (set a category filter on Transactions first; the file count equals the list's count) and a period; import the export into the same app (all skipped, "Added 0"); import a hand-edited file with an unknown account ID (row and reason shown, nothing written); export the failures.
   - **29 Erase:** backup prompt; disabled until "erase everything"; Home empty with no negative figure; custom categories remain.
   - **30 Amount bound:** on the keypad and in the limit sheet, digits past the cap are not accepted (the existing silent cap, `typedDigitCap`; no message); importing a CSV with one row above the cap shows that row with the `amount_too_large` reason and the hint "The most is {max}.", and nothing is written until confirm (which then skips that row).
   The recovery and newer-version screens are covered by Jest only (a damaged database cannot be made from the web UI). A REAL failure is fixed with a RED test first, re-reviewed and re-checked; a web-only issue is logged only. Two failed attempts at one failure: stop and report.
5. **Quiet perf re-measure.** On a quiet machine, `npm run perf`; record the Phase 7 timings and the Phase 5 rows in a table as in P5-close.
6. **Sign-off.** Under the owner's authorisation, Phase 7 counts as signed off once every task passes check and review, the browser check passes and the reviews' HIGH findings are fixed. Record it in PROGRESS.md, with the owner questions taken by default under "REVIEW WHEN AWAKE". **No merge to `main`.**
7. **Later, with the owner:** the phone check in Expo Go (gate P7): a backup to a picked or newly created folder (Android 11 and later may refuse the storage root and Downloads), its returned file name, a restore from it, a kill during the write (the partial is refused), a 10k backup time and a 32 MiB read (PL7-12), an export opened in a spreadsheet app, an import from it, an erase. One EAS build (1 of 15) when the owner asks (OQ7-9).
8. Then the next phase (Phase 6 if G-30, G-38 and G-40 are answered; otherwise Phase 8).

## Deliberately out of scope

Every loan and lending behaviour, word and row (D-03c, EX-07) · PDF export (BD-06) · backup reminders and scheduled backups (doc 14 §5, D-28) · sharing to any app or service (doc 16 §9) · encryption of backups (doc 20 §5: disclosed instead) · a native module or custom dev client for an atomic rename (main thread, 2026-12-28) · the rollup cache and T-128 (Phase 8) · the diagnostics export S-45 and the full T-129 sweep (Phase 8) · the cold-start cost of the startup checks (Phase 8) · merge on restore · a schema change of any kind (the registry ships empty) · datasets D-03, D-04, D-11, D-13 · G-30, G-38, G-40, G-41 (beyond OQ7-6), G-60.

## Deferred

- [closed by Task 13, D-C11] (Task 10 review; fix in Task 13 or 16, before any v2 schema) `tableSpecs` lists every BACKUP_TABLES name even when the staging schema at an older version lacks that table (columns []), and `assertShape` requires a snapshot entry for every spec. With v1 only this is harmless; with v2, a valid v1 backup would be refused. `tableSpecs` must drop tables that have no columns.

- (Task 18b review, D-C12) Salvage from the saved copy `recovery-damaged.db`: opening it would fold or delete its sidecars, so it needs a byte-copy first. Not in Phase 7.

- **RELEASE GATE before any v2 schema** (Task 13 review, D-C11): `contentsOf` (`code/src/data/sqlite/sqlDatabase.ts`, about L279) must compare the tables both sides hold; otherwise a verified copy of a v1 database is checked by schema only.

- (Task 8a review) A bill's usual category that is in no import file and not in the database is dropped without a warning. Doc 16 §7 implies a warning; that needs a new ImportWarning and owner copy. Owner question; fix in Task 23 or Phase 9.

- (Senior review, 2026-12-29; to Phase 8) **M1** backupService.ts:298-315 and the CSV export: refuse before the write when the UTF-8 length is over MAX_BACKUP_BYTES. Otherwise a backup is recorded as "Last one" but can never be restored. Needs owner copy for the new refusal.

- (Senior review; Phase 8) **M2** Memory near 32 MiB: drop references before verify and replace, compare per-table hashes instead of whole `portableDump` strings, and cap the total CSV bytes in `validate`.

- (Senior review; Phase 8) **M3** snapshot.ts:153-157: batch the inserts into multi-row INSERTs, staying under 32766 parameters. Measure a 10k restore on the phone.

- (Senior review; Phase 8) **L4** recoveryService.ts:326-332: write the device facts before `setAside`, or remove the just-made saved copy and refuse. Otherwise a fault there uses up the saved-copy slot.

- (Senior review; Phase 8) **L5** Run `wal_checkpoint(TRUNCATE)` after `replaceAll` commits, or set `journal_size_limit`.

- (Senior review; Phase 8) **L6** expoFilePort.ts:122-126: read in chunks up to maxBytes+1 when the provider reports size 0.

## Planner's adversarial pass

One deliberate attempt to break this plan. Each finding names what fails and what changed.

1. **T-73 cannot pass into a fresh install.** The 14 default categories get random UUIDs at first open, and `uq_categories_name` is unique on `LOWER(name)`, so every imported default category clashes by name and every transaction in it is invalid. A test that uses the same ID seed on both sides would pass by coincidence and hide this. **Changed:** PL7-27 (T-73 into the literal empty database through `seedDefaults: false`); OQ7-3 (fixed IDs for new installs); a separate fresh-install test in Task 27; Task 3 states the hash re-pin cost.
2. **A bulk delete fails on RESTRICT.** `back_of_id … ON DELETE RESTRICT` is checked at once even with deferred foreign keys (corrected by D-C10: on `node:sqlite` it is deferred under `defer_foreign_keys`; the order stays as defence). **Changed:** PL7-19 (backs first); Task 12 tests it on D-06. Revision 1 extends the order for SET NULL (pass 2, D-M4).
3. **A restore re-orders rowids.** Three reads break ties by rowid. **Changed:** PL7-17; T-75 compares the rowid sequence too.
4. **Import into an archived account breaks EX-01.** **Changed:** PL7-11d; Task 8b tests both cases.
5. **The CSV loses the time of day.** **Changed:** OQ7-4 (EX-12).
6. **Restore could lower `canonical_version` and leave a stale Undo.** **Changed:** PL7-4 (live + 1) and `undo.clear()` after restore, import and erase.
7. **SAF rename may not exist.** **Changed** in revision 1: it does not exist (pass 2, F-H1); PL7-6 and EX-13.
8. **`expo-file-system` can reach the network.** **Changed:** Task 1 bans its download and upload calls and confines the package to one file (B-FILES); Task 14 refuses any non-file URL.
9. **The entry bound on restore would destroy data.** **Changed:** PL7-20.
10. **Preview and commit can disagree.** **Changed:** PL7-9 (re-plan in `prepare`; in revision 1, from the held texts).
11. **Recovery could delete the only readable copy.** **Changed** in revision 1: recovery never deletes it (pass 2, D-H2).
12. **Loans can enter through a file.** v1's `ck_accounts_subtype` allows `loan`. **Changed:** `backup_has_loans` (Task 6) and `loan_row` (Task 8a).
13. **Generating D-15 with the code under test is circular.** **Changed:** Task 26b copies the manifest figures from D-02's existing manifest.
14. **Task 13 exceeds 3 files.** **Changed:** the reason is stated; the file operations sit in their own Task 9.

## Adversarial pass 2 (reviews)

Two reviews of the first draft, both "changes needed". F = feasibility (sonnet, SDK 58 docs), D = data safety (opus). Each line names the finding and how this revision handles it. The planner checked the load-bearing claims against the code before applying them (`bootstrap.ts:17-20`, `v1.ts:243, 279, 363-375`, `changeSet.ts:72`, `startupChecks.ts:133`, `undoService.ts:100-111`, `matching.ts:441`, doc 16 L55, L66).

- **F-H1 `File.rename` throws on a picked folder; a move is copy and delete.** Accepted, with the main-thread decision: PL7-6 writes the final name, reads it back, verifies the checksum and deletes on failure; `inspect` refuses a killed partial; T-121 amended as EX-13 (OQ7-8, Task 32); no native module. Tasks 1, 11, 14, 15, 16, 28 changed; Q-P7b removed.
- **F-H2 a child `.ts` cannot run app code on Node 22.16.** Accepted: Task 28 uses `killMidWrite.js` with a `typescript.transpileModule` require hook, and `pause` hooks in the bulk path (Task 12), the import `prepare` (Task 17) and the Node port (Task 11); listed under "Test seams".
- **F-H3 `runStartupChecks` takes `SqlDatabase` and logs through it.** Accepted: Task 12 owns `startupChecks.ts` and adds `checkDatabase(ex, { integrity })` (PL7-29); Task 18b no longer edits it.
- **F-H4 order.** Accepted: Task 5 moved to Group C after Task 4; D-16 became Task 26a in Group D, before Task 23; Task 20 moved to Group H after Tasks 21-24 and now opens all four flows.
- **F-M B-FORMAT and `₹` in `errors.ts`.** Accepted: Tasks 2 and 7 and OQ7-2 keep figures out of messages; the screen fills a hint through `src/app/format/`.
- **F-M no list or file-time API in `expo-sqlite` 58; `deleteDatabaseAsync` throws if missing or open.** Accepted: Task 9 drops `list` for `exists` by known name; PL7-15 ages copies by `last_migration_at`; `remove` closes first and swallows "missing" (PL7-28, also used by reset).
- **F-M `createFile(name, null)` and renamed files; CSV MIME types.** Accepted: PL7-6, Task 14 (explicit MIME, returned name, extra CSV types); the Node port imitates ` (1)` (Task 11); the ".partial replace" step is gone with the rename.
- **F-M Android 11+ picker roots.** Accepted: G7 folder hint (Task 7, OQ7-7), Task 20b test, close step 7 phone check.
- **F-M NET rule gaps.** Accepted: `createDownloadTask` and `.upload(` added (Task 1).
- **F-L 64 MiB may run out of memory.** Accepted: 32 MiB with a phone measurement (PL7-12).
- **F-L Task 3 signature.** Accepted: `seedDefaults` in `deps` (Task 3, PL7-27; same as D-L13).
- **F-L garbage file fails at open or bootstrap.** Accepted: both map to recovery (PL7-16, Tasks 18b, 19).
- **F-L `app.json` may change on install.** Accepted: Task 14 step 0 and the main-thread file list.
- **F-L one EAS build.** Accepted: OQ7-9, close step 7.
- **D-H1 `app_meta` has fixed columns.** Accepted with one change: the reviewer's `event = 'migration_failed'` would fail `ck_diag_event` (`v1.ts:372` allows three values), so the marker is a `diagnostics_log` row with `event = 'startup_check_failure'` and `rule = 'migration_failed_v<n>'`. The kept safety copy is **not** used as the marker, because a successful migration also keeps its copy for 7 days (doc 27 §3), which would block a later step. PL7-15, Task 13. A Phase 8 log-retention rule must keep these rows (Deferred line below).
- **D-H2 never delete the damaged database.** Accepted: PL7-16 copies it to `recovery-damaged.db`, copies the validated staging database onto the live database with the backup API, reopens the handle; only "start again" removes it. Tasks 9 (`copy`, `reopenLive`), 18b, 19.
- **D-H3 slug IDs break doc 16 §2.** Accepted: 14 hard-coded UUID constants (Task 3, OQ7-3); Task 5 and 8a refuse non-UUID IDs (PL7-11k).
- **D-M4 SET NULL actions break the change count.** Accepted: PL7-19 order as proposed; Task 12 tests D-02B with stored matches and a corrected check.
- **D-M5 the backup time kills Undo.** Accepted, first option: `recordBackupTime` writes with no `canonical_version` bump (PL7-23); tests apply an Undo after a backup (Tasks 12, 16; browser group 27).
- **D-M6 the digest misses edited cells.** Accepted, second option: the service holds the file texts from `validate` and imports from them; the plan digest catches database changes (PL7-9, Task 17).
- **D-M7 imported bills skip BD-75.** Accepted: `keepOtherMatches` in the import `prepare` (PL7-11i, Tasks 8b, 17), with tests.
- **D-M8 deadlock inside the transaction; staging has no `app_meta`; staging safety copy.** Accepted: `checkDatabase` (PL7-29); staging gets an `app_meta` row at the header's version; `migrate(..., { safetyCopy: false })` (PL7-5, Task 16 `stage`).
- **D-M9 a killed restore leaves staging.** Accepted: remove before open and at startup (PL7-28, Tasks 16, 19, 28).
- **D-M10 split Tasks 8 and 18.** Accepted: 8a/8b and 18a/18b.
- **D-L11 `Hasher` in application used by domain.** Accepted: moved to `domain/portability/types.ts` (PL7-2, Task 1).
- **D-L12 load order and system rows.** Accepted: `LOAD_ORDER`, one transaction with deferred keys (Task 10); a backup without the four system rows is refused (PL7-4, Task 6).
- **D-L13 Task 3 signature.** Accepted (see F-L).
- **D-L14 EX-13; a back whose parent row is invalid.** Accepted: EX-13 (Task 32); `parent_invalid` (PL7-11j, Task 8b).

- **D-V1 (verifier, HIGH, found in revision 1): staging had no system rows.** `ddlFor` creates tables only and `loadSnapshot` skipped the four system rows, so any backup with a start, correction or outside move failed the deferred foreign-key check, and the recovery copy would install a database with no system rows and a placeholder `app_meta`. Second fault: the system rows carry each device's first-launch time (`systemSeedStatements(at)`), so `portableDump(live) === portableDump(staging)` would abort every restore from another phone. The tests missed it because Task 10 loaded into an `initializeDatabase`-seeded target and the fixtures share one clock. **Changed:** PL7-5 and Task 16 `stage` seed the system rows with `systemSeedStatements`; `loadSnapshot` checks the file's system rows on their fixed fields and skips them (PL7-4, Task 10); PL7-18 blanks the system rows' timestamps in `portableDump`, so T-75 and the replace compare ignore them; Task 18b writes the live `install_id` and `canonical_version` back after the copy; Tasks 10, 16 and 18b test a restore through the real `stage` path of a backup made on an install with a different first-launch time.

- **D-C1 (copy brief §7.5): an over-cap amount cannot be typed.** The keypad and the limit sheet drop extra digits and the calculator caps its results, so the proposed browser group 30 tested a message that cannot appear. **Changed:** browser group 30 now checks the silent cap and the CSV-import path; Task 2 states where `amount_too_large` can appear (CSV import, programmatic calls; never restore).
- **D-C2 (copy brief §7.5): three copy items had no owner.** **Changed:** Task 20 is split: 20a (Your data screen, Settings row; Group I) and 20b (BackupSheet, About and onboarding sentence; Group H), 3 source files each; the cap hint "The most is {max}." belongs to Task 23 (import reasons). Groups I-K re-ordered (Task 30 to J, Task 31 to K).
- **D-C3 (copy brief §7.5): recovery could not show restore details.** `RecoveryService` had no picker and no inspect. **Changed:** Task 18b adds `pickFolder`, `pickBackup` and `inspect`, with tests; Task 25 shows date, count and version before the confirm.

- **D-C4 (copy review): erase left old data on the device.** The erase sheet says every transaction is removed, but `recovery-damaged.db`, a leftover staging file and kept safety copies would survive. **Changed:** Task 18a removes them after the erase, with a test that no data file other than the live database remains. Two Task 6 review notes carried: `readSnapshot` refuses a non-integer or NaN cell before encoding (Task 10, Task 16), and PL7-6's verify runs the full `decodeBackup` (Task 16); Task 7 removes the `??` fallback in `refuse` once the messages exist.

- **D-C5 (copy review, PC7-C, MT7-12): the current-filter export was dropped wrongly.** P1-37 (design doc 30) outranks both the prototype and doc 11 S-28, and it keeps the current-filter CSV beside the full CSV. The planner's PL7-13 had read P1-37 as removing it. **Changed:** PL7-13, conflict 7 and the out-of-scope line; Task 17 `ExportScope` gains `filter`, exported through `TransactionQueryService`, with tests; Task 22 adds the option (NC7-138, NC7-139) and a filter holder published by the Transactions screen (3 source files); Task 27 runs T-73 with a filter active and checks the filter export; browser group 28 exports the current filter; Task 32 amends doc 16's `scope` key.

- **D-C6 (Task 9 data review, opus): an unreadable live file cannot be copied aside or used as a backup destination.** `expo-sqlite` has no byte-level file operation. **Changed:** PL7-16 step (2) and Task 18b adopt the proposal in full: copy aside when SQLite can read the file; otherwise move `-wal`, `-journal`, then the main file to `recovery-damaged.db*` (stop if a target exists), check sizes, then open a fresh live file and run the verified copy. New Task 9b adds `DatabaseFiles.moveAside` (Node: `fs.rename` / `fs.copyFile`; device: `expo-file-system` in the one named file `src/data/sqlite/expoDatabaseFileMove.ts`, which B-FILES now allows). Without gate P7, recovery refuses the restore and offers only "start again". Tasks 13 and 18b now rely on Task 9's verified copy (`database_copy_unverified`) and on `exists` never deleting a non-empty file. Accepted limitation, added by D-C12: the launch-time open of the damaged file can fold or delete its sidecars before any move (EX-14).

- **D-C7 (Task 8b review): group size and blank columns.** A CSV carries no group size, so "a group of three with one missing" cannot be detected. **Changed:** Task 8b treats a `group_id` held by only one row across the batch and the database as partial (app groups have two rows, doc 26 L32), rewords the T-116 test, and ignores blank column names from a spreadsheet re-save (D-16 file 18).

- **D-C8 (Task 9b data review, opus, probes run): a refused move must undo itself.** Opening a missing name beside an orphan `-wal` with the connection pragmas makes SQLite delete that `-wal`, so a retry after a half-done move could destroy the WAL that was moved aside. **Changed:** Task 9b's `moveAside` moves files back in reverse order on a later failure and refuses `move_partial` if a move-back fails, never opening or probing a name; Task 18b never opens or probes the target before the move, removes a target left by a failed `copyToName`, removes orphan `recovery-damaged.db` sidecars (device `remove` leaves them when the main file is missing; `removeSidecars` at gate P7), and maps `move_target_exists` and `move_partial` to their own guidance (draft copy marked NEEDS-COPY for G7).

- **D-C9 (Task 9b data re-review, opus): D-C8 could delete the moved WAL, and a killed move had no owner.** A lone `recovery-damaged.db-wal` after a kill between renames is the damaged database's WAL, and step (c) opened the aside name despite rule (a). **Changed:** `removeSidecars` on the aside name runs only in "start again" and erase; step (c) runs only when `asideState` shows the aside name empty; Task 9b adds `asideState` and `undoMoveAside` (mover size and move only, no open); Task 18b adds `resolveSplitMove`, which Task 19 runs at startup before anything opens or writes the live name (a lone aside sidecar is moved back, never removed; "aside complete, live missing" opens recovery, not a fresh install); Task 28 pins both killed-process cases.

- **D-C10 (Task 8b as built; Task 12 measurement).** Task 17's text predated Task 8b's approved interface. **Changed:** Task 8b's interface block and Task 17 now use `Result<ImportPlan>` (whole-file refusals, a balance-cap overflow included), the added context fields (`schemaVersion`, `existingGroupIds`, `accountsWithStart`, the parent's date), `keptMatches` as a domain `FreezePlan` converted by `freezeWrites`, and "every card-test match is kept when the plan adds any transaction"; Task 17 tests both. PL7-19 is corrected: Task 12 measured that `defer_foreign_keys = ON` also defers ON DELETE RESTRICT on `node:sqlite`; the backs-first order stays as defence; the design doc 32 line is quoted in PL7-19 for Task 32.

- **D-C11 (Task 13 data review, opus).** **Changed:** Task 19 runs `pruneSafetyCopies` only after the startup checks pass and never lets it fail startup, and maps `migration_failed_v<n>`, `preflight` and `database_copy_unverified` to recovery (never `ok`, never a fresh install), tested through `createServices` with a test chain; Task 16's backup requires every `BACKUP_TABLES` table; Task 18b's reset removes the `pre-migration-v*` copies (Task 18a already does); Deferred gains a release gate on `contentsOf` before any v2 schema; the `tableSpecs` Deferred line is closed by Task 13; Task 32's doc 27 amendment says a fix for a failed migration ships as a higher schema version.

- **D-C12 (Task 18b data review, opus, probes run): the saved-copy slot could trap the person in "start again".** **Changed:** Task 18b's put-in-place step skips the copy-aside and removes nothing when the aside holds the main file and the live name is empty, or the live main has no tables, and refuses every other occupied case; device facts are written into staging before the verified copy; no `diagnostics_log` write goes into the damaged file; `canRestore` lets Task 25 offer only "start again" when a restore cannot run; the three refusal lines are drafted (NEEDS OWNER COPY, no support contact). PL7-16 records the accepted limitation (EX-14). Deferred gains salvage from the saved copy. OQ7-10 asks whether a successful restore should free the slot.

- **D-C13 (Task 18b and Task 16 data reviews, opus).** **Changed:** `canRestore` is async as built; the slot rule's "empty live" also needs `page_count ≤ 1` and a saved copy, and an empty-looking live file with no saved copy is refused (`recovery_copy_failed`), never overwritten; Task 19 uses `recoveryService.openForStartup` for startup checks and logging and runs portability actions one at a time; Task 25's copy says to salvage first; Task 32 logs EX-15 (diagnostics only to a database that passed its checks, departing from doc 14 §9) and records that PL7-5 supersedes doc 26 §10's "swap"; OQ7-10 carries the reviewer's one-slot-per-incident recommendation. A duplicated EX-14 entry in Task 32 is merged into one.
- **D-C14 (Task 24 review, 2026-12-29): the erase_copy_remains notice is not timed.** NC7-143 asks the person to act ("Erase again to remove it"). Doc 19 times only notices that ask for no response (doc 19:16), and doc 19:119 says "Nothing is timed". **Changed:** after the reload, NC7-143 stays until it is dismissed: a non-timed toast through the Task 21 `toastAfterReload` seam, same approved copy, no new wording. Wired in Task 20a (or Task 30), with a test that the notice remains after 5 s and goes on dismiss.
- **D-C15 (Task 20a review, 2026-12-29): routes.** Task 20a registers `YourData` and `ImportReview` in RootNavigator, because the navigator guard needs every `navigate` target registered, and the import row would otherwise lead nowhere. Navigators are main-thread files; Task 30 no longer lists the navigator and keeps the screen-state sweep. **Deferred:** the D-C14 notice is held in memory only; a restart, process death or a later restore before it is dismissed loses it while the older copy remains. A saved "copy remains" state is the fix, if the phone check shows it matters.

Disagreed: none in substance. One adaptation: D-H1's marker uses an allowed `event` value and does not rely on the safety copy's presence (reason above).

New owner questions: OQ7-8 (EX-13, review only) and OQ7-9 (one EAS build, review only). Q-P7b is removed (decided by the main thread).

Deferred line added by this pass (moves to the Deferred section when the plan is approved): "(Phase 8) Diagnostics retention or sanitisation must keep `diagnostics_log` rows whose `rule` starts with `migration_failed_`: they stop a failed migration from running again (PL7-15)."
