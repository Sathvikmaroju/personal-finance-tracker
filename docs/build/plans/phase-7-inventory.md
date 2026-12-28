# Phase 7 inventory (planner, read-only, 2026-12-28)

Scope: doc 28 Phase 7 "Data portability" (L63-69: F-20, F-21; backup with atomic write and verification; staged, validated restore; CSV export with the fixed column set and injection escaping; CSV import with ID-only resolution, preview and skip-on-collision; reference sheets; the migration framework and the chain test; screens S-27 to S-29; tests Group I T-114 to T-123, T-73 to T-75, Group J T-124 to T-129; "Done when": round-trip identity on every doc 23 dataset, and every D-16 defect caught and reported by row), plus the items earlier phases moved here.
Repo state read: branch `feat/app-build`, HEAD `8f2a1ee`, tree clean. Paths are relative to the repo root; `code/src` is shortened to `src/`.
One planner (architect) read the sources directly; no scouts ran. Load-bearing lines read: doc 28 L63-69, L97-116; doc 16 (all, L1-139); doc 27 (all, L1-94); doc 14 §2, §4-§9 (L15-88); doc 20 §1 L13-17, §5 L60-66, §6 L68-72, §10 L94-102, §11 L106; doc 21 L41-44, L68, L95, L99; doc 18 L80-93; doc 22 L82, L114-120; doc 23 L93-115; doc 24 L23, L51-52; doc 25 §2 L37, §4 L83, L94-96, §9 L116-118, §11-§12 L139-155; doc 26 §10 L149-165; doc 30 §13, §16 L104-126; doc 03 L29, L37, L49, L84, L118, L295, L336, L356, L393-402; doc 15 L34, L71; doc 31 rows 5.5, 8.6, 8.7, 9.1-9.4, 10.1-10.5, 13.5; shared doc 09 L29, L59-61, L120; doc 10 F-21 to F-23 (L184-200); doc 11 S-19 L117-136, S-27 to S-29 (L161-184); design doc 30 P0-04 (L149-156), P1-37 (L582-589), P1-54 (L742-747), P1-57 (L769-774); design doc 32 D-05d (L131), D-09 (L32), D-17 (L39), D-21 (L44), Q-2 (L58), FX-10 (L96), FX-17 (L98), BD-05 (L143), BD-06 (L144), BD-17 (L155), BD-22 (L159), BD-34 (L177); design doc 33 FX-10 (L49, L87); `Requirements_Exceptions.md` EX-03, EX-07, EX-10, EX-11; prototype 2523, 2715-2732, 3071, 3683, 3900-3917, 4012; `src/data/bootstrap.ts:17-62`; `src/data/dump.ts:7-37`; `src/data/startupChecks.ts:1-176`; `src/data/writer.ts:1-60`; `src/data/schema/v1.ts:15, 291-340`; `src/data/sqlite/{sqlDatabase,expoSqliteDatabase,nodeSqliteDatabase,pragmas}.ts`; `src/application/{createServices,deviceServices}.ts`; `src/application/undoService.ts:1-60, 84`; `src/domain/changeSet.ts:1-80`; `src/domain/validation/transactionValidator.ts:14-60, 108-118, 208-214`; `src/domain/calculator.ts:22-25`; `src/domain/defaultCategories.ts`; `src/domain/invariants.ts:100-140`; `src/application/limitService.ts:141`; `src/application/preferencesService.ts:64`; `src/domain/validation/commitmentRules.ts:49`; `src/app/screens/settings/{SettingsScreen,AboutScreen}.tsx`; `src/app/ServicesContext.tsx:77-153`; `App.tsx`; `code/scripts/scan.js`; `code/package.json`; `src/testfixtures/{hash,load,dataset}.ts`; `node_modules/expo/node_modules/expo-file-system` 58.0.18 (`src/internal/NativeFileSystem.types.ts`, `build/Directory.d.ts`, `build/File.d.ts`); `node_modules/expo-sqlite/build/SQLiteDatabase.d.ts:347-430`; `node_modules/expo-crypto/build/Crypto.d.ts:22-41`.
"(inferred)" = a reading, not a quoted source. Prototype = `docs/design/prototype/Personal Finance App.dc.html` (bare numbers are its lines).

**Corrections to earlier claims** (each is applied in the tables below):
1. `src/data/startupChecks.ts:11` says "The recovery screen is Phase 8 (doc 14 §9)". Doc 28 Phase 7 lists Group J (T-124 "corrupt database opens the recovery screen"), and doc 28 Phase 8's scope names no recovery screen. The recovery screen is Phase 7.
2. Doc 16 §1's fixed column list has no `time` column, but doc 16 §2 validates `time` (D-21) and design doc 32 D-09 keeps an optional time. As written, a CSV round trip drops every time of day. Owner question OQ7-4.
3. Doc 16 §1 says the reference sheets let "an import into an empty database … reconstruct references", and doc 16 §1 (amended) names only the four system rows as present in every install. `src/data/bootstrap.ts:39-54` also seeds the 14 default categories with fresh UUIDs, and `uq_categories_name` is unique on `LOWER(name)`. So an import of `categories.csv` into a fresh install collides by name on every default category, and every transaction in them is invalid. T-73 fails as specified unless the test cheats (same ID seed on both sides). Owner question OQ7-3.
4. Doc 25 §11 and doc 30 list a top-level `portability/` module. The scan rules are per layer (`code/scripts/scan.js`: B-SQL allows SQL only in `src/data`; `DOMAIN_FORBIDDEN_DIRS` already names `portability`). The plan maps portability onto the existing layers (plan PL7-1).
5. Phase 2 Deferred (`docs/build/plans/phase-2.md:1239`) moved two acceptance tests here: "files are never masked" (D-05d) and "an existing card with no due day is prompted once" (only import can create one). The plan builds the first and drops the second: import refuses a card without a due day (plan PL7-11b), so no such card can exist.
6. Doc 20 §10 says storage access is requested "at first backup, export, or import". The installed `expo-file-system` picks folders and files through the Android Storage Access Framework (`Directory.pickDirectoryAsync`, `File.pickFileAsync`), which needs no runtime permission: the picker is the consent (inferred; the worker confirms on the phone).
7. Doc 16 §5 and doc 14 §6 say "atomic swap, reopen". The plan replaces the live contents in one SQLite transaction from a validated staging database instead of a file swap (plan PL7-5). The guarantee (live data untouched until every check passes) is the same; the moving parts are fewer.
8. The Phase 5 Deferred line "upper bound on user-entered amounts … fix before the Phase 7 import" (`docs/build/plans/phase-5.md:1232, 1243`) has no copy and no value. The keypad already caps typed rupee digits at 9, or 12 for a move (`src/domain/calculator.ts:22-25`). Owner question OQ7-2.

**Revision 1 corrections (2026-12-28, from two adversarial reviews; see the plan's "Adversarial pass 2"):**
9. `File.rename` always throws for a file in a picked `content://` folder (SDK 58 `FileSystemPath.kt` renames through `javaFile`, per the feasibility review of the SDK 58 docs), and a move from app storage into a picked folder is a copy and a delete. No rename-based atomic write is possible without a native module. Plan PL7-6 (main-thread decision) and EX-13 amend T-121.
10. `expo-sqlite` 58 has no API that lists database files or reads their times, and `deleteDatabaseAsync` throws on a missing or open database (feasibility review). Plan PL7-15 and PL7-28 probe known names and age safety copies by `app_meta.last_migration_at`.
11. `app_meta` has fixed columns (`src/data/schema/v1.ts:329-340`) and `diagnostics_log.event` allows only `invariant_failure`, `startup_check_failure` and `timing` (`v1.ts:372`). A migration failure is therefore recorded as a `diagnostics_log` row with `rule = 'migration_failed_v<n>'` (plan PL7-15).
12. Two foreign keys fire `ON DELETE SET NULL` when transactions are deleted: `commitment_occurrences.matched_transaction_id` (`v1.ts:243`) and `balance_checks.resulting_transaction_id` (`v1.ts:279`). A bulk delete must remove those rows first (plan PL7-19), or the Writer's change-count check fails.
13. Doc 16 §2 (L55, L66) allows only UUIDs and the four system IDs. Fixed default-category IDs must be UUID constants, not slugs (plan OQ7-3).
14. `runStartupChecks(db: SqlDatabase, deps)` (`src/data/startupChecks.ts:133`) logs through the database, so it cannot run inside an open transaction. Plan PL7-29 splits out a read-only `checkDatabase(ex, opts)`.
15. `initializeDatabase` takes `(db, deps: { clock, newId })` (`src/data/bootstrap.ts:17-20`); `seedDefaults` goes in `deps`.
16. Writing `last_backup_at` through `Writer.run` would bump `canonical_version` and end a pending Undo (`src/application/undoService.ts:109-111`). Plan PL7-23 writes it with no bump.

---

## 1. Scope items

Status key: BUILT / PARTIAL / MISSING (code under `src/`).

| # | Item | Spec sources | Decisions | Prototype | Status in code |
|---|---|---|---|---|---|
| 1 | Backup: one file, header + logical dump, checksum, counts | doc 16 §4; doc 14 §5; doc 25 §9; doc 26 §10 `backup` | D-05d, BD-17 ("Backups you save are not locked") | row 3903 ("Export a backup file", toast only) | MISSING. `canonicalDump` (`data/dump.ts:26`) is a hash input, not a file format |
| 2 | Backup write: temp → verify → atomic rename; user-chosen location | doc 16 §4; doc 14 §5; doc 20 §5; F-21 | P1-37 | toast "Backup written to Downloads" (a defect, P1-37) | MISSING. No file package is a direct dependency |
| 3 | Last backup date on the row | doc 11 S-27 | P1-37 | "Last one: never" (3903) | PARTIAL: `preferences.last_backup_at` exists (`v1.ts:299`); not in `Preferences` (`entities.ts:90-101`), never written |
| 4 | Restore: inspect, confirm, stage, migrate, validate, replace | doc 16 §5, §6; doc 14 §6; doc 26 §10 `inspectBackup`, `restore`; F-22 | P1-37, D-03c | sheet 2723-2725 (confirm before choosing the file: a defect) | MISSING |
| 5 | CSV export: fixed columns, header line, BOM, CRLF, escaping, scopes | doc 16 §1; doc 20 §6; doc 11 S-28; F-23 | D-05d, D-17, P1-37 | row 3903 ("CSV of transactions in the current filter") | MISSING |
| 6 | Reference sheets (accounts, categories, payees, commitments) | doc 16 §1 (amended) | D-03c | none | MISSING |
| 7 | CSV import: ID-only resolution, per-row validation, preview, skip on collision, one transaction | doc 16 §2, §7; doc 14 §7; doc 26 §10 `validateCsv`, `importCsv`; doc 20 §6 | D-21, EX-03, EX-07 | sheet 2727-2732 ("Import finished", fixed numbers: a defect) | MISSING |
| 8 | Import results and "export the failures" | doc 16 §2; doc 18 L89 | P1-37 | 2728-2732 (rows read / already here / added) | MISSING |
| 9 | Erase everything | doc 11 S-27; design doc 30 P1-54 | Q-2, FX-10, BD-05 | 2523 (one confirm, clears transactions only: a defect), row 3904 | MISSING |
| 10 | Migration framework and chain test | doc 27 (all); doc 14 §4; doc 03 §13 | BD-34 (amend-in-place ended; the owner's phone holds real data) | none | MISSING: `initializeDatabase` creates v1 or refuses a newer version (`bootstrap.ts:22-27`); no runner |
| 11 | Recovery screen (salvage CSV → restore → reset) | doc 14 §8-§9; doc 16 §8; doc 18 L90 | — | none (design doc 30 P2-13: no states board) | MISSING: a blocking startup failure shows one plain line (`App.tsx:71`, text from `src/domain/errors.ts:56`) |
| 12 | Newer-version refusal (database and backup) | doc 27 §1; doc 14 §4; doc 16 §6; doc 18 L92 | — | none | PARTIAL: `storageError('newer_schema')` (`bootstrap.ts:26`); no screen |
| 13 | Settings row "Your data" | doc 11 S-19; doc 09 L120 | BD-07 | 3683 ("Your data", "Backup, export, erase") | MISSING (`SettingsScreen.tsx:103`, section "App") |
| 14 | "Only your own backup can recover the data" at onboarding and in About | doc 16 §8; doc 20 §11 | — | not in `scr_about` (3909-3917) or onboarding | MISSING |
| 15 | Entry amount upper bound (carried) | Phase 5 Deferred | — | none | PARTIAL: keypad digit caps only (`calculator.ts:22-25`); limit and buffer services check only `isSafeInteger` (`limitService.ts:141`, `preferencesService.ts:64`) |
| 16 | Not in Phase 7 | doc 28 L71-74; BD-06 | BD-06, D-28 | PDF sheet 2715-2721, PDF row 3903 | PDF export (after P0, BD-06); backup reminders (doc 14 §5; reminders are off and S-30 is not built, D-28); the rollup cache and T-128 (Phase 8); diagnostics export S-45 (Phase 8) |

---

## 2. Screens and copy (map for the Phase 7 brief, gate G7)

Screen IDs (doc 09): S-27 Your data, with S-28 Export and S-29 Import as its sections; S-19 Settings row; the recovery screen (doc 14 §9, no ID).

- **Settings** (3683): row "Your data", sub "Backup, export, erase". The prototype's "App" order is Preferences, App lock, Widget, Your data, Getting started, About; only Getting started and About exist, so "Your data" goes first in "App".
- **S-27 Your data** (3900-3906): section "Backup": "Export a backup file", sub "Last one: never · everything, restorable into this app" (the date is real, P1-37); "Export a spreadsheet", sub "CSV of transactions in the current filter" (wrong for a Settings screen with no filter; P1-37 asks for the full CSV: new sub in G7); "Export a report as PDF" (not built, BD-06); "Restore from backup", sub "Replaces everything on this device"; "Import a spreadsheet", sub "Adds rows, skips ones you already have". Section "Danger": "Erase everything", sub "Cannot be undone", in the critical colour (P1-57: contrast ≥ 4.5:1 in all 16 pairs).
- **Backup disclosure** (doc 20 §5, release row 8.7, blocking): "This file contains all your financial data in readable form. Keep it somewhere private." No prototype line exists; the spec line is the only source.
- **Restore** (2724): title "Restore from a backup?"; body "Everything currently on this device is replaced by the contents of the backup file. There is no merge and no undo. Export a backup of what is here first if you are unsure."; confirm "Choose a file and restore". P1-37 puts the file choice first, then the file's date, transaction count and schema version, then the confirm (doc 11 S-27, F-22): the confirm label changes (G7).
- **Import** (2728-2732): title "Import finished"; rows "Rows read", "Already here — skipped", "Added"; body "Rows are matched on their own id, so importing the same file twice never doubles anything." The numbers are placeholders (S-29). P1-37 adds a preview before the write (new / skipped / invalid with row numbers) and the failures export (doc 16 §2).
- **Erase** (2523): title "Erase everything?"; body "Every transaction, account, bill and limit on this device is removed. There is no cloud copy. Export a backup first if you might want it back."; confirm "Erase everything"; toast "Everything erased". BD-05 and P1-54 add a "Back up first" prompt with "Back up now", then a typed confirmation "erase everything" that keeps the button disabled until typed.
- **Export** (doc 11 S-28, doc 20 §6): scope "all" or "a period"; the screen states what the file contains before writing. No prototype sheet exists (the PDF sheet 2715-2721 is not built).
- **Errors** (doc 18 L86-92): storage full on backup (dialog: free space or choose another location); backup file corrupt (dialog naming the reason); restore validation failed (dialog naming the failed check; existing data untouched); import rows invalid (results screen with row numbers and reasons); database integrity failure (recovery screen); schema newer than app (blocking screen). Doc 27 §1: "This data was created by a newer version of the app". Doc 16 §6: "This backup was created by a newer version".
- **About** (3909-3917): no backup sentence. Doc 16 §8 and doc 20 §11 require "if you lose the device, only your own backup can recover the data" in About and at onboarding.
- **Scaffolding not built** (G-67, G-68): the jump-list entry "S-33 Your data" (3071).
- **No copy in any source** (gate G7 drafts it): every progress step, the export scope sheet, the import preview screen and its reasons, the invalid-rows list, the warnings, "export the failures", the restore metadata sheet and its new confirm label, every restore and backup refusal reason, the typed-confirmation field and its hint, the recovery screen (three actions, the reset confirmation), the newer-version screen, the About and onboarding backup sentence, and the amount-bound refusal (owner question OQ7-2).

---

## 3. Formats and rules

- **CSV header line** (doc 16 §1): `# personal-finance-tracker,schema_version=<n>,app_version=<v>,exported_at=<iso>,scope=<all|period>,rows=<n>`.
- **CSV columns, fixed order** (doc 16 §1): `id, date, kind, amount_paise, from_account_id, from_account_name, to_account_id, to_account_name, category_id, category_name, payee_id, payee_name, note, essential, repeating, back_of_id, commitment_id, group_id, outside_label, exclude_from_typical, created_at, updated_at` (no `time`: correction 2).
- **CSV encoding** (doc 16 §1): UTF-8 with BOM; RFC 4180 quoting; `\r\n`; integers without symbols or grouping; booleans `true` / `false`; empty cells empty; no derived value.
- **Injection escaping** (doc 20 §6, doc 30 §16, T-123): a field that begins with `=`, `+`, `-` or `@` gets a leading single quote on export.
- **Import procedure** (doc 16 §2): header (missing: warning; newer: refused) → parse and validate each row → resolve by ID only (system IDs always resolve; loan accounts invalid) → preview → one database transaction → rollups and INV-01 for touched accounts. Duplicate `id`: skipped, never updated. Ordering: parents before refunds, group members together.
- **Per-row checks** (doc 16 §2 table): UUID `id` (references: UUID or a system ID); kind in six; `amount_paise` positive integer; date ≤ today and, on today, time ≤ now (D-21); per-kind account and category rules (doc 03 §4); references resolvable; `back_of_id` resolves to an `out` and cumulative refunds ≤ parent; all `group_id` members present (EX-03).
- **Optional references** (doc 16 §7): an unresolved `payee_id` or `commitment_id` becomes NULL with a warning.
- **Backup** (doc 16 §4): header `schema_version`, `app_version`, `created_at`, per-table counts, content checksum; every canonical table; excludes `monthly_rollups` and `diagnostics_log`; restore rejects a loan account (D-03c).
- **Restore** (doc 16 §5): header, version ≤ current, checksum → migrate forward in memory → staging database → foreign keys, CHECKs, INV-01 for every account, counts against the header → swap. The live database is untouched until the swap. Replace only; no merge.
- **Migration** (doc 27 §3): pre-flight (integrity, foreign keys, INV-01) → fingerprint (balances, transaction count, monthly spend) → automatic safety backup `pre-migration-v<n>` in app-private storage → one transaction per version → validate after each step → compare the fingerprint (one paisa of drift aborts) → commit the version, discard caches → on failure: roll back, restore the safety backup, recovery mode, keep the safety backup, refuse to migrate again on that build. Safety backup kept 7 days after success. Forward only; no down migrations; never mutate historical money (doc 27 §2).
- **Recovery** (doc 14 §9): read-only screen; in order: salvage readable data to CSV, restore the most recent backup, reset. Never repair silently. Reason and tables to `diagnostics_log` (IDs only).
- **Erase** (doc 11 S-27, FX-10): transactions, accounts, bills and limits, "and nothing else"; custom categories and preferences stay; then the empty first-run state with no negative figure.
- **Performance** (doc 21 L41-44, 10k column): backup 1 s, restore + validate 2 s, export 800 ms, import + validate 1.5 s; "Low (progress shown)". Doc 30 §17: do not optimise portability operations.

---

## 4. Tests

| ID | P | Doc 22 meaning | Code today | Phase 7? |
|---|---|---|---|---|
| T-73 | P0 | CSV export → import → export byte-identical | missing | yes, over every built dataset |
| T-74 | P0 | re-import into the same database inserts zero rows | missing | yes |
| T-75 | P0 | backup restore is lossless | missing | yes |
| T-114 | P0 | unknown account ID → row invalid, reported, not fabricated | missing | yes (D-16) |
| T-115 | P0 | renamed account, same ID → imports correctly | missing | yes (D-16) |
| T-116 | P0 | partial group → refused | missing | yes (D-16) |
| T-117 | P0 | refunds after parents regardless of file order | missing | yes (D-16) |
| T-118 | P0 | backup with newer schema → refused with a clear message | DB refusal only (`bootstrap.ts:26`) | yes |
| T-119 | P0 | backup with older schema → migrated then restored | missing | yes, with a test-only chain (no v2 exists) |
| T-120 | P0 | restore validation failure leaves live data untouched | missing | yes |
| T-121 | P0 | interrupted backup leaves no partial file | missing | yes |
| T-122 | P0 | migration from each prior version preserves all balances | missing | yes: D-15 v1 corpus plus a test-only chain |
| T-123 | P0 | a field beginning with `=` is escaped on export | missing | yes |
| T-124 | P0 | corrupt database opens the recovery screen, never crashes | startup refusal only (`createServices.ts:61-68`) | yes |
| T-125 | P0 | foreign-key violation detected at startup | `startupChecks.test.ts:138` | routes to recovery now |
| T-126 | P0 | out-of-band balance corruption caught by the startup assertion | `startupChecks.test.ts:147-191, 281` (INV-01, 06, 10, 11, 12, 15; not labelled T-126) | labelled; routes to recovery |
| T-127 | P0 | interrupted write rolled back on next open | missing | yes (a killed child process) |
| T-128 | P0 | rollup cache dropped → every report identical | no cache exists | no: Phase 8 builds the cache and its equivalence test |
| T-129 | P0 | diagnostics log holds no amounts, payee names or notes | `startupChecks.test.ts:255` (startup only) | Phase 7 paths (import, restore, erase, migration, recovery); the full sweep and S-45 stay Phase 8 |
| T-70, T-72 | P0 | non-blank first use; Back returns to origin | Phase 5 sweep | extended to the new screens |

Design accept lines with fixed cases: P1-37 (restore shows date, count and version before any destructive button; import preview with row-numbered errors before it writes; T-73 through the full CSV; no copy names a fixed path); P1-54 (Erase disabled until the word is typed; backup prompt first; Home empty with no error after erase); FX-10 (after erase: transactions, accounts, bills and limits all 0; Left to spend not negative); P0-04 (Home empty state after erase, no console error); P1-57 (Erase button contrast ≥ 4.5:1, 16 pairs).

---

## 5. Datasets

| Dataset | Doc 23 | In code | Phase 7 use |
|---|---|---|---|
| D-01, D-02, D-02B, D-05, D-06, D-08, D-09, D-10, D-12 | L10-81 | yes (`src/testfixtures/d01.ts` … `d12.ts`, `d02bills.ts`) | T-73, T-74, T-75 on each; D-06 has refunds (the FK-order trap); D-08 has balance checks (rowid order); D-02B has bills, limits and stored occurrences |
| D-14 | L88-91 | yes (`d14.ts`, `d14bills.ts`) | timings at 1k and 10k (non-gating, doc 30 §17); T-73 at 1k |
| D-15 | L93-97 ("a stored backup file for every released schema version, each generated from D-02") | **no** | built now: one stored v1 backup of D-02 plus a sidecar manifest, committed as a fixture |
| D-16 | L99-103 (11 one-defect files) | **no** | built now from a D-02 export: unknown account ID, renamed account with a valid ID, partial group, refund over its parent, refund before its parent, invalid kind, negative amount, future date, missing header, newer schema version, a field beginning with `=` |
| D-03, D-04, D-11, D-13 | L22-31, L71-86 | **no** | not built in Phase 7. Each joins the round-trip registry when its phase builds it (D-03, D-04, D-11: Phase 6; D-13: Phase 8 or 10, migration rehearsal) |
| D-07 | L45-51 | deferred (D-03c) | none |

Generator requirement 7 (doc 23 L115): D-16's manifest names each defect, its file, its row number and the expected reason.

---

## 6. Code that Phase 7 reuses

- **Schema v1** (`data/schema/v1.ts`): `SCHEMA_VERSION = 1` (L15); `preferences.last_backup_at` (L299); `app_meta.schema_version`, `install_id`, `last_migration_at`, `canonical_version` (L329-340); `monthly_rollups` and `diagnostics_log` (excluded from files). No schema change is needed (§9).
- **Dump** (`data/dump.ts`): `DUMP_TABLES` (L7-19, the canonical tables without the cache and the log) and `canonicalDump` (L26). The backup payload and the T-75 comparison start here.
- **Bootstrap** (`data/bootstrap.ts:17-62`): fresh install in one transaction; newer version refused. The migration hook goes here.
- **Startup checks** (`data/startupChecks.ts:133-176`): integrity, foreign keys, INV-15 type scan, `checkLedger`, balance-check links (flag only), IDs-only logging. Restore staging and the bulk write path reuse them.
- **Writer** (`data/writer.ts`): `WritePlan` (L44) with `otherRows` for accounts, categories, payees and commitments (`domain/changeSet.ts:4-13`); per-row read-back; change count; INV-01, row invariants, INV-08; `canonical_version` bump; `causeOf` keeps codes only. CSV import goes through `run`.
- **Undo** (`application/undoService.ts`): `clear()`; L84 "A restore or import that lowers `canonical_version` must call clear()" (also PROGRESS Deferred).
- **Validation** (`domain/validation/transactionValidator.ts`): `validateTransaction(tx, ctx)` with every doc 03 §4 rule; rule 7 `archive_account_selected` (L108-118) refuses an archived side for a new row. `normalizePayeeName` (`domain/payees.ts:32`), `validateCommitment` (`commitmentRules.ts:105`), `assertOccurrenceRows` (`invariants.ts:134`), `checkLedger` (`invariants.ts:105`).
- **Hashing:** `expo-crypto` is installed (`digestStringAsync(SHA256, data)`, hex by default, `Crypto.d.ts:22-41`); tests have `node:crypto` (`testfixtures/hash.ts`).
- **SQLite files:** `expo-sqlite` 58 exports `deleteDatabaseAsync(name)` and `backupDatabaseAsync` (`SQLiteDatabase.d.ts:398, 419`), so staging, safety and reset databases need no file package.
- **Files:** `expo-file-system` 58.0.18 is already in `node_modules` as a dependency of `expo` (`node_modules/expo/node_modules/expo-file-system`), not a direct dependency. Its API offers `Directory.pickDirectoryAsync`, `File.pickFileAsync({ multipleFiles, mimeTypes })`, `Directory.createFile(name, mime)`, `File.write`, `File.text()`, `File.rename`, `File.move`, `File.delete`, and network calls (`File.downloadFileAsync`, `NetworkTasks`) that must never be used. On web, `pickDirectoryAsync` and `pickFileAsync` are empty stubs (`ExpoFileSystem.web.d.ts:41-42`). `rename` does not work on a SAF `content://` file (revision correction 9); `createFile(name, null)` means `text/plain`, and Android may append `.txt` or ` (1)` to the name.
- **App:** `ServicesContext` `WRITE_SCOPES` (L77-153), `ScreenState`, `BottomSheet`, `ConfirmSheet`, `OptionList`, `TextField`, `RowGroup`, `ScreenParts`, `EmptyState`, `InlineAlert`, `LoadingSkeleton`, `Banner`, the Undo toast host; formatters (`app/format/`).
- **Scan** (`code/scripts/scan.js`): B-DOMAIN, B-APP-DATA, B-SQL, SQL-AGG, REPORT-ARITH, B-FORMAT, NET (patterns and `NET_PKGS`), B-NODE (node builtins only in the node adapter and `testfixtures`), B-FIXTURES, SRC-CHARS.
- **Fixtures:** `loadDataset(spec)` (`testfixtures/load.ts`), `seededIdGenerator`, `testClock(ANCHOR_TIMESTAMP)`, `sha256Hex`, `stableJson`, the dataset manifests.

---

## 7. Undecided gaps and OPEN lines

| Gap | Phase 7 status |
|---|---|
| G-41 (month start day) | **Touched as data only.** A restore copies the backup's `month_start_day`, so report periods can shift with no warning; the period-shift warning is part of G-41. Export by period uses the stored day. Owner question OQ7-6; nothing about G-41's choices or warning is decided. |
| G-60 (show paise, follow system) | Not decided. A restored `theme = 'system'` behaves as today. |
| G-30, G-38, G-40 | Not touched. |
| `.claude/CLAUDE.md` gap table | Lists the five still undecided (G-30, G-38, G-40, G-41, G-60); current. |

---

## 8. Conflicts found while reading

Precedence: design doc 32 > design doc 33 > design doc 30 §9 > prototype > spec. The plan's "Spec conflicts" section holds the resolutions.

1. Doc 16 §1 columns lack `time`; doc 16 §2 and D-09 need it (correction 2).
2. "Import into an empty database" vs default categories seeded with random UUIDs and unique names (correction 3).
3. Doc 25 §11 `portability/` module vs the per-layer scan (correction 4).
4. Doc 16 §5 / doc 14 §6 file swap vs a one-transaction replace (correction 7).
5. Doc 27 §3 "full backup" file for the safety copy vs a SQLite copy in the app's database folder (needs no file package).
6. Prototype 2724 confirms before choosing the file vs P1-37 (file first).
7. Prototype 3903 "CSV of transactions in the current filter" vs P1-37, S-27 and S-28 (full CSV; scope all or a period).
8. Prototype "written to Downloads" toasts (3903) vs doc 20 §5 and P1-37 (user-picked location only).
9. Prototype 2728 fixed "Import finished" numbers vs S-29 (preview, real numbers).
10. Prototype erase (2523): one confirm, transactions only, vs BD-05, P1-54, FX-10.
11. Prototype PDF row and sheet vs BD-06 (not built).
12. Doc 20 §6 escape set (`=`, `+`, `-`, `@`) vs a reversible round trip (T-73): a text that starts with `'` must round-trip too.
13. Doc 16 §8 and doc 20 §11 "only your own backup can recover the data" vs the prototype About and onboarding (no such line).
14. Doc 03 L29, L49 (an imported or restored card may lack a due day and is prompted once, FX-17) vs Phase 5's note to drop the prompt "unless an import path can create one".
15. Doc 16 §2 step 6 "rebuild rollups" vs no rollup cache yet (doc 15; Phase 8).
16. Doc 28 Group J in Phase 7 vs the startup-checks comment (correction 1); T-128 needs the Phase 8 cache.
17. Doc 20 §10 storage permission vs SAF (correction 6).
18. Doc 03 L118 (D-21 on restore) vs a backup taken on a phone whose clock ran ahead.
19. Doc 16 §1 "every canonical table" includes `app_meta` (install ID, cache version) and `preferences.last_backup_at`, which are facts of the device, not of the data.
20. Doc 11 S-27 erase "and nothing else" (payees stay) vs the name "Erase everything".
21. Doc 16 §2, §6 "missing columns default" vs v1 being the first CSV version (no older CSV exists).
22. Doc 10 F-21 "or scheduled reminder" vs D-28 and S-30 not built.
23. Doc 27 §1 newer database "with a link to update" vs no store listing yet (Phase 10) and no network.
24. Rowid order: `src/data/repositories/balanceCheckRepository.ts:81` (latest check: `checked_at DESC, rowid DESC`), `src/data/repositories/commitmentRepository.ts:274` (history tie-break by rowid) and the chunked period-read keyset (`src/data/repositories/transactionRepository.ts:354-371`: date, then rowid) depend on insertion order, which a restore by `id` order would change (Phase 3 Deferred, `phase-3.md:874`).
25. FK `back_of_id … ON DELETE RESTRICT` is checked at once, not at statement or transaction end, so a bulk delete of all transactions fails unless `back` rows go first (SQLite foreign-key docs; inferred for the plan). Deleting transactions also fires two `ON DELETE SET NULL` actions (revision correction 12).

---

## 9. Schema impact

**None.** Every Phase 7 fact fits schema v1: `preferences.last_backup_at` holds the last backup time; `app_meta.last_migration_at` holds the last migration time; a failed migration is marked by a `diagnostics_log` row (`event = 'startup_check_failure'`, `rule = 'migration_failed_v<n>'`, both within the v1 CHECKs); the migration registry ships empty, so `SCHEMA_VERSION` stays 1. The migration framework is built and tested with test-only chains. If a task finds a schema change necessary, it stops: the owner's phone holds real data, so the change needs a forward v2 migration through this framework, a stored v1 D-15 backup that restores under it, and owner approval.

Stable default category IDs (OQ7-3) change seed values for new installs only. No existing row changes; doc 27 §7 forbids renaming an ID, so existing installs keep theirs.

---

## 10. Items carried into Phase 7

1. Phase 5 Deferred (`phase-5.md:1232, 1243`): an upper bound on user-entered amounts before the import (OQ7-2).
2. Phase 5 Deferred (`phase-5.md:1285`) and Phase 2 Deferred (`phase-2.md:1239`): the one-time due-day prompt (dropped: import refuses a card without a due day) and "files are never masked" (D-05d, built).
3. PROGRESS Deferred and `undoService.ts:84`: any restore or import must call `undo.clear()`.
4. Phase 3 Deferred (`phase-3.md:874`): a restore that re-orders rowids can make an older balance check look latest (conflict 24).
5. PROGRESS Deferred: default categories have no stable seed ID (P2-T16), now load-bearing for T-73 (OQ7-3).
6. PROGRESS Deferred (Phase 8): cold start decodes every transaction in the startup checks. Restore and recovery reuse those checks; the cost stays a Phase 8 item.
