# 16 — Backup / Import / Export (Data Portability)

Data portability is part of the ownership model, never a paid feature. Both artefacts are free, local, and unrestricted.

Two artefacts with different jobs, and the distinction is deliberate:

| | **Backup** | **CSV** |
|---|---|---|
| Job | Recovery | Inspection, spreadsheet use, and re-import |
| Fidelity | Lossless, complete | Complete for transactions; readable |
| Semantics | **Replaces** all data | **Additive** merge |
| Contains | Every canonical table (not caches or the diagnostics log, §4) | Transactions (plus reference sheets) |
| Guarantee | Byte-equivalent restore | Round-trip identity (T-73) |

---

## 1. CSV export

> Amended 2026-12-29 per PL7-6, PL7-7, PL7-8, PL7-13, OQ7-4, EX-12.

**Scope options.** All transactions, the current filter of the Transactions screen, or a chosen period. The chosen scope is written into the header comment. With no active filter, the current filter equals all transactions. The reference sheets are always whole (PL7-13).

**Header.** A single comment line precedes the column row:
`# personal-finance-tracker,schema_version=<n>,app_version=<v>,exported_at=<iso>,scope=<all|filter|period>,rows=<n>`
A period export also writes `from=<date>` and `to=<date>`.

**Columns (fixed order, always all present):**
```
id, date, time, kind, amount_paise, from_account_id, from_account_name,
to_account_id, to_account_name, category_id, category_name,
payee_id, payee_name, note, essential, repeating,
back_of_id, commitment_id, group_id, outside_label,
exclude_from_typical, created_at, updated_at
```

**Rules.**
- **IDs are authoritative; names are informational.** Names exist so a spreadsheet is readable; they are never used to resolve references on import (this is why renaming an account cannot break a round trip).
- `amount_paise` is an integer. No currency symbol, no grouping, no decimal point — this is the machine column.
- Booleans are `true` / `false`; empty cells are genuinely empty, never `null` or `0`.
- Encoding UTF-8 with BOM (so Indian-language payee names open correctly in Excel); RFC 4180 quoting; `\r\n` line endings.
- Derived values are **never** exported. There is no balance column, no category share, no typical. Exporting a derived figure would create a second, forkable source of truth.
- `time` is the optional `HH:MM` time of the entry. The cell is empty when the entry has no time (EX-12).
- **Formula text is escaped (PL7-8).** On export, a text field that begins with `=`, `+`, `-`, `@`, tab, CR or `'` gets one leading `'`. On import, a text field that begins with `'` and then one of those characters loses that one `'`. So every note, name and label survives a round trip. An unescaped field that begins with a formula character imports as plain text, with a warning on its row. Number, ID, date, time and boolean columns are never escaped.
- **Files and write.** The five sheets of one export share one prefix: `pf-export-YYYY-MM-DD-HHmm-<sheet>.csv`, MIME `text/csv`. Each file is written to its final name, read back, parsed and compared, and deleted if it differs (PL7-6, PL7-13).

**Reference sheets.** Alongside the transactions file, export writes `accounts.csv`, `categories.csv`, `payees.csv`, and `commitments.csv` with their own IDs and fields, so that an import into an empty database can reconstruct references. All four are optional on import.

> Amended 2026-11-15 per doc 03 §5, §14, D-03c, EX-07.

`commitments.csv` carries `kind` and `to_account_id` (doc 03 §5). The four system rows (`starting_balance`, `outside`, `interest`, `not_recorded`) exist in every install and are not required in the reference sheets.

## 2. CSV import

> Amended 2026-11-15 per D-21, doc 03 §14, D-03c, EX-07.

> Amended 2026-12-29 per PL7-8, PL7-10.

**Mode.** Additive. Import never deletes and never overwrites.

**Procedure.**
1. Read and validate the header. A missing header is tolerated with a warning; a `schema_version` newer than the app's is refused.
2. Parse rows, validating each independently.
3. Resolve references **by ID**. If an ID is absent from the database and from the accompanying reference sheets, the row is invalid — the importer never invents an account or category, and never matches by name. The fixed system IDs `starting_balance`, `outside`, `interest` and `not_recorded` are seeded in schema v1 (doc 03 §14) and always resolve, so an ID-only import works across installs. In P0, a row that references a loan account, or a reference-sheet account with subtype `loan`, is invalid (D-03c, EX-07).
4. Present a **preview**: new rows, skipped rows (ID already present), invalid rows with row numbers and reasons.
5. On confirmation, insert the valid subset in a **single database transaction**.
6. Rebuild rollups and reassert INV-01 for every touched account.

**Duplicate handling.** A row whose `id` already exists is **skipped**, never updated. This is what makes re-importing an export a no-op and guarantees that a nervous user re-running an import cannot double their spending.

**Validation per row.**

| Check | Failure handling |
|---|---|
| `id` is a valid UUID (a referenced ID is a UUID or one of the four system IDs) | Invalid — reported |
| `kind` in the six kinds | Invalid |
| `amount_paise` positive integer | Invalid |
| `date` parseable, ≤ today; a row dated today with a `time` after now is invalid (D-21; enforced by import validation, not a SQL CHECK) | Invalid |
| Per-kind account and category rules (doc 03 §4) | Invalid, with the specific rule named |
| Referenced IDs resolvable | Invalid — missing reference named |
| `back_of_id` resolves to an `out`, cumulative refunds ≤ parent | Invalid |
| `group_id` members all present in the batch or the database | Invalid — partial groups are refused (EX-03) |

**Ordering.** The importer topologically orders rows so parents precede refunds and group members arrive together, regardless of file order.

**Error reporting.** A results screen lists every invalid row by number with a plain-language reason, and offers to export the failures as their own CSV for correction. The user may proceed with the valid subset.

**Row numbers (PL7-10).** A row number is the record number that a spreadsheet shows. The comment header is row 1, the column row is row 2, and the first data row is row 3. With no comment header (a warning), the column row is row 1.

## 3. Round-trip guarantee

**Requirement (T-73).** `export → import into an empty database → export` produces byte-identical transaction files, ignoring the header's `exported_at`.

**Requirement (T-74).** `export → import into the same database` inserts zero rows and reports every row as skipped.

Both are mandatory CI tests, run against all datasets in doc 23.

## 4. Backup

> Amended 2026-11-15 per doc 03 §11.1-§11.2, D-03c, EX-07.

> Amended 2026-12-29 per PL7-3, PL7-4, PL7-6, EX-13.

**Format.** One UTF-8 text file of two lines (PL7-3). Line 1 is a JSON header. Line 2 is the JSON payload: a complete logical dump.
**Header fields.** `format` (`personal-finance-tracker-backup`), `format_version` (1), `schema_version`, `app_version`, `created_at`, `counts` (rows per table), and `checksum` (SHA-256 hex of the payload line).
**Payload.** `{ "tables": { "<table>": { "columns": [...], "rows": [[...]] } } }`, rows in rowid order. It holds every canonical table except `app_meta` (PL7-4 says which device values a restore keeps). A file with a missing or unknown table or column is refused.
**File name.** `pf-backup-YYYY-MM-DD-HHmm.json`, MIME `application/octet-stream`.
**Write (PL7-6).** The app writes the final name in the picked folder, because a picked folder has no rename. It reads the file back, decodes it in full, compares the checksum, and deletes the file on any failure. A process killed during the write can leave a partial file with the final name. That file fails the checks, so it is never restored (EX-13). Earlier backup files are not touched.
**Excluded.** Monthly rollups (`monthly_rollups`) and any other cache (doc 15 §5), because a cache in a backup is a stale value waiting to be restored. Also excluded: `diagnostics_log` (doc 03 §11.2), which is device-local (assistant's call).
> Deferred (D-03c, EX-07): not built in P0; see design doc 34. In P0, restore rejects a backup that holds a loan account.
**Location.** A user-chosen local directory via the system picker. No cloud integration exists; if the user picks a synced folder, that is an explicit choice of theirs.

## 5. Restore

Staged and validated before anything is replaced:
1. Validate header, `schema_version` ≤ current, checksum.
2. Migrate the payload forward in memory if older.
3. Write to a staging database.
4. Validate the staging database: foreign keys, CHECK constraints, INV-01 for every account, row counts against the header.
5. Atomic swap, reopen, rebuild rollups.

The live database is untouched until step 5. Any failure reports the specific reason and changes nothing.

**Semantics.** Restore **replaces** all data. The confirmation says so explicitly and shows the backup's date and transaction count. There is no merge-restore; merging is what CSV import is for, and offering both would blur two very different guarantees.

## 6. Version compatibility

| Situation | Behaviour |
|---|---|
| Backup older than current schema | Migrated forward in memory, then restored |
| Backup newer than current schema | **Refused** — "This backup was created by a newer version" |
| CSV older | Missing columns default; extra known columns ignored |
| CSV newer | Refused with the version named |
| Unknown extra columns | Ignored with a warning, so third-party tooling can annotate files harmlessly |

Migration mechanics: doc 27.

## 7. Missing references and invalid records

The importer resolves only by ID and never fabricates entities. A transaction referencing an unknown account is invalid; it is reported, not silently attached to a default account. Optional references (`payee_id`, `commitment_id`) that cannot be resolved are set to `NULL` with a warning rather than failing the row, because neither affects a balance.

## 8. Recovery paths

> Amended 2026-12-29 per PL7-6, EX-13.

| Failure | Recovery |
|---|---|
| Corrupt database | Recovery screen: salvage to CSV → restore from backup → reset (doc 14 §9) |
| Backup write interrupted | Earlier backups intact; a partial new file is refused at restore; retry |
| Restore validation fails | Live data untouched; reason named |
| Import partially valid | Proceed with the valid subset; failures exportable for correction |
| Device lost | Only the user's own backup file can recover the data — stated plainly at onboarding and in Settings → About, because with no cloud there is no other path |

## 9. What is deliberately absent

No cloud backup, no account, no sync, no share-to-service integration, no proprietary encrypted container that only this app can read. The backup format is documented in this specification precisely so the user's data outlives the app.
