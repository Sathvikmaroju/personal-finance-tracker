# 03 — Complete Data Model

Production local schema. Target: SQLite (via a typed ORM). Money is **always** `INTEGER` paise; no floating-point type appears anywhere in the money path (INV-15). All timestamps are ISO-8601 local with offset. All user-created IDs are UUIDv4 `TEXT` so that CSV round-trips and backups remain stable across devices. Four system rows use fixed text IDs (§14).

> Amended 2026-11-15 per EX-08, D-21, D-18a, D-03c, EX-07, G-60.

**Schema v1 conventions.** This document is implemented literally as SQLite schema v1.
- Every column has a type, a nullability, a default and a CHECK, shown in the field tables or the **Checks** lists. A column with no CHECK listed carries none.
- Boolean columns are `INTEGER NOT NULL` with `CHECK (col IN (0, 1))` unless the table says the column is nullable. The CHECK is implied in the field tables and is not repeated.
- Every money column (`*_paise`) also carries `CHECK (typeof(col) = 'integer')`, so a float can never be stored (INV-15).
- A timestamp column carries `CHECK (col GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]*')`. A date column carries `CHECK (col GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]')`.
- SQLite cannot express the defaults `uuid`, `now`, `next` and `derived`. The repository supplies those values on insert. The DDL carries no default for them. `sort_order` carries `DEFAULT 0` in the DDL; the repository writes `MAX(sort_order) + 1`. (assistant's call)
- `PRAGMA foreign_keys = ON` at every connection (doc 14 §1). Every foreign key states its `ON DELETE` action. The action is `RESTRICT` unless the table says otherwise. A delete that removes a group of rows (a `group_id` set, a `back` family, an account with its `start`) is done by the service in one database transaction. The schema never cascades silently.

---

## 1. `accounts`

> Amended 2026-11-15 per D-05, D-05b, FX-17, EX-08, D-03c, EX-07.

| Field | Type | Null | Default | Validation |
|---|---|---|---|---|
| `id` | TEXT PK | No | uuid | `CHECK (length(id) > 0)`. UUIDv4 for user rows. Fixed IDs `starting_balance` and `outside` for the two system rows (§14) |
| `name` | TEXT | No | — | `CHECK (name = trim(name) AND length(name) BETWEEN 1 AND 40)`; unique among non-archived |
| `icon` | TEXT | No | `'wallet'` | `CHECK (length(icon) > 0)`; from icon set |
| `class` | TEXT | No | — | `CHECK (class IN ('asset', 'owed', 'system'))`. `system` is new: it is the class of the two system accounts (prototype line 1054, `cls: 'system'`). It is never offered in the add-account flow |
| `subtype` | TEXT | No | — | See `ck_accounts_subtype`. asset: `cash,bank,upi_wallet,savings` · owed: `card,loan` · system: `system` |
| `counts_as_available` | INTEGER(bool) | No | 1 | Must be 0 unless `class='asset'` (`ck_accounts_available`) |
| `due_day` | INTEGER | Yes | NULL | 1–31; only when `class='owed'`; required for a **new** card by the validator, editable later; may be NULL on an existing, imported or restored card until the user is prompted (FX-17) |
| `is_system` | INTEGER(bool) | No | 0 | 1 only for `StartingBalance`, `Outside`; equals `(class = 'system')` (`ck_accounts_system`) |
| `is_archived` | INTEGER(bool) | No | 0 | Cannot be 1 when `is_system=1` |
| `is_private` | INTEGER(bool) | No | 0 | 1 hides this account's balance and every `in` amount into it, on screen only (D-05, D-05b, D-05c; doc 04 §11.1). Never changes a total or a stored value. Default 0: prototype line 1430 reads an unset flag as not private |
| `sort_order` | INTEGER | No | next | `CHECK (sort_order >= 0)` |
| `created_at` | TEXT | No | now | Timestamp check |
| `updated_at` | TEXT | No | now | Timestamp check |

> Deferred (D-03c, EX-07): not built in P0; see design doc 34. The `loan` subtype stays in the `subtype` CHECK so that a later release needs no table rebuild. In P0, `AccountService`, CSV import and restore reject a loan account. `group_id` on `transactions` stays in the schema.

**Checks:**
- `ck_accounts_subtype`: `(class = 'asset' AND subtype IN ('cash','bank','upi_wallet','savings')) OR (class = 'owed' AND subtype IN ('card','loan')) OR (class = 'system' AND subtype = 'system')`.
- `ck_accounts_available`: `counts_as_available = 0 OR class = 'asset'`.
- `ck_accounts_system`: `is_system = (class = 'system')`.
- `ck_accounts_archived`: `NOT (is_system = 1 AND is_archived = 1)`.
- `ck_accounts_due_day_range`: `due_day IS NULL OR due_day BETWEEN 1 AND 31`.
- `ck_accounts_due_day_owed`: `due_day IS NULL OR class = 'owed'`.

A card without a due day is valid in the database; `TransactionValidator`/`AccountService` require it when a card is created (FX-17).
**Credit-card due day (FX-17).** The add-account flow asks for the due day when `subtype='card'` and offers no "not set" choice. The user can change it later in Edit account. Any day 1–31 is accepted, not only preset days (D-10).
**Card without a due day.** An existing, imported or restored card may have `due_day = NULL`. The app prompts once for it (FX-17). Until then, the card contributes no card due to Promised (doc 06 M-12, "due_day where set").

**Indexes:** `idx_accounts_active (is_archived, sort_order)`.
**Unique:** `uq_accounts_name_active` on `LOWER(name)` where `is_archived=0`.
**Foreign keys:** none.
**Delete behaviour:** permitted only when the account has no transactions other than its `start`; otherwise `RESTRICT`. The service deletes the `start` row (if any) and the account in one transaction. System accounts are never deleted.
**Archive behaviour:** permitted only when computed balance = 0 (EX-01). Archived accounts retain all history, are excluded from *Money available*, and cannot be selected for new transactions.
**Seed rows:** `starting_balance` and `outside`, defined in §14. Both have `is_system=1`, `class='system'`, `subtype='system'`, `counts_as_available=0`, and are never listed in account pickers.

---

## 2. `categories`

> Amended 2026-11-15 per D-18a, EX-08.
> Amended 2026-12-25 per BD-15, BD-34.

| Field | Type | Null | Default | Validation |
|---|---|---|---|---|
| `id` | TEXT PK | No | uuid | `CHECK (length(id) > 0)`. UUIDv4 for user rows. Fixed IDs `interest` and `not_recorded` for the two system rows (§14) |
| `name` | TEXT | No | — | `CHECK (name = trim(name) AND length(name) BETWEEN 1 AND 40)` (40 per BD-15, BD-34; was 30); unique case-insensitively |
| `icon` | TEXT | No | `'tag'` | `CHECK (length(icon) > 0)`; from icon set |
| `kind` | TEXT | No | — | `CHECK (kind IN ('in', 'out'))` |
| `essential_default` | INTEGER(bool) | No | 0 | Only meaningful when `kind='out'`; `CHECK (kind = 'out' OR essential_default = 0)` |
| `repeating_default` | INTEGER(bool) | No | 0 | Only meaningful when `kind='out'`; `CHECK (kind = 'out' OR repeating_default = 0)` |
| `is_system` | INTEGER(bool) | No | 0 | 1 only for `Not recorded` and `Interest & charges` |
| `sort_order` | INTEGER | No | next | `CHECK (sort_order >= 0)` |
| `created_at` | TEXT | No | now | Timestamp check |
| `updated_at` | TEXT | No | now | Timestamp check |

**Unique:** `uq_categories_name` on `LOWER(name)`.
**Foreign keys:** none.
**Delete behaviour:** `RESTRICT` if any transaction, commitment, or limit references it. System categories are never deleted. A **merge** operation reassigns all references to a target category, then deletes the source, in one atomic write.
> Amended 2026-11-29 per BD-20, BD-21: the seed flags follow the prototype (lines 1056-1066). Essential: Food & Groceries, Home & Rent, Bills & Utilities, Health, EMI & Loans, Interest & charges. Repeating: Home & Rent, Bills & Utilities, Subscriptions, EMI & Loans, Interest & charges. Income categories carry no flag. The `*`/`†` marks below are superseded.

**Seed:** out — Food & Groceries*, Eating Out, Transport, Home & Rent*, Bills & Utilities*, Health*, Shopping, Entertainment, Subscriptions, Family & Gifts, EMI & Loans*†, Other (`*` = essential default, `†` = repeating default). in — Salary, Other Income. System — `Not recorded`, `Interest & charges` (§14). Seeded user categories get a UUIDv4 each.
**Category-kind rule.** A transaction of kind `out` uses a category of kind `out`; kind `in` uses kind `in`. The rule spans two tables, so `TransactionValidator` and import/restore validation enforce it. It is not a SQL CHECK. **`correction` is exempt:** `not_recorded` has kind `out`, but a `correction` uses it for both directions, from side or to side (§4). Any trigger written later must exempt `kind='correction'`.

---

## 3. `payees`

| Field | Type | Null | Default | Validation |
|---|---|---|---|---|
| `id` | TEXT PK | No | uuid | `CHECK (length(id) > 0)` |
| `name` | TEXT | No | — | `CHECK (length(name) BETWEEN 1 AND 60)`; as typed |
| `normalized_name` | TEXT | No | derived | `CHECK (length(normalized_name) > 0)`; lowercase, collapse whitespace, strip punctuation |
| `usual_category_id` | TEXT FK→categories | Yes | NULL | `ON DELETE SET NULL` |
| `times_used` | INTEGER | No | 0 | `CHECK (times_used >= 0)` |
| `first_seen` | TEXT | No | now | Timestamp check |
| `last_seen` | TEXT | No | now | Timestamp check |

**Unique:** `uq_payees_normalized` on `normalized_name`.
**Index:** `idx_payees_lookup (normalized_name)`, `idx_payees_frequency (times_used DESC)`.
**Delete behaviour:** allowed; referencing transactions set `payee_id = NULL` (`ON DELETE SET NULL` on `transactions.payee_id`). A **merge** reassigns transactions then deletes the source.
**Maintenance:** `usual_category_id` is set once a payee has ≥2 transactions sharing one category; recomputed on each new transaction.

---

## 4. `transactions`

> Amended 2026-11-15 per EX-08, D-21, D-18a, D-03c, EX-07.

The central table. Constraints are expressed as CHECK clauses so invalid financial states are hard to represent.

| Field | Type | Null | Default | Validation |
|---|---|---|---|---|
| `id` | TEXT PK | No | uuid | `CHECK (length(id) > 0)` |
| `kind` | TEXT | No | — | `CHECK (kind IN ('out','in','move','back','correction','start'))` |
| `amount_paise` | INTEGER | No | — | `CHECK (amount_paise > 0)` always, for every kind and both `start` directions |
| `date` | TEXT (date) | No | — | Date check. **Rule (D-21): `date ≤ today`; and on today, `time ≤ now`.** Enforced by the validator (`TransactionValidator`; import and restore validation), **not** by a SQL CHECK: "today" is not constant |
| `time` | TEXT | Yes | NULL | `CHECK (time IS NULL OR time GLOB '[0-2][0-9]:[0-5][0-9]*')` |
| `from_account_id` | TEXT FK→accounts | Yes | NULL | `ON DELETE RESTRICT`. Per-kind rule below |
| `to_account_id` | TEXT FK→accounts | Yes | NULL | `ON DELETE RESTRICT`. Per-kind rule below |
| `category_id` | TEXT FK→categories | Yes | NULL | `ON DELETE RESTRICT`. Per-kind rule below |
| `payee_id` | TEXT FK→payees | Yes | NULL | `ON DELETE SET NULL`. Always optional |
| `note` | TEXT | Yes | NULL | `CHECK (note IS NULL OR length(note) <= 200)` |
| `essential` | INTEGER(bool) | Yes | from category | Non-null **iff** `kind='out'`; `CHECK (essential IS NULL OR essential IN (0,1))` |
| `repeating` | INTEGER(bool) | Yes | from category | Non-null **iff** `kind='out'`; `CHECK (repeating IS NULL OR repeating IN (0,1))` |
| `back_of_id` | TEXT FK→transactions | Yes | NULL | `ON DELETE RESTRICT` (assistant's call: see Delete behaviour). Non-null **iff** `kind='back'` |
| `commitment_id` | TEXT FK→commitments | Yes | NULL | `ON DELETE SET NULL` |
| `group_id` | TEXT | Yes | NULL | `CHECK (group_id IS NULL OR length(group_id) > 0)`. Shared by records from one user action (EX-03). Stays in the schema while loans are deferred |
| `outside_label` | TEXT | Yes | NULL | `CHECK (outside_label IS NULL OR length(outside_label) <= 40)`; only when a side is `outside` (`ck_tx_outside_label`) |
| `exclude_from_typical` | INTEGER(bool) | No | 0 | UI to set it is P1 |
| `created_at` | TEXT | No | now | Timestamp check; immutable |
| `updated_at` | TEXT | No | now | Timestamp check |

### Per-kind account and category rules (CHECK constraints)

| Kind | `from_account_id` | `to_account_id` | `category_id` |
|---|---|---|---|
| `out` | required | must be NULL | required |
| `in` | must be NULL | required | required |
| `move` | required | required, ≠ from | must be NULL |
| `back` | must be NULL | required | must be NULL (inherits parent's) |
| `correction` | exactly one of from/to set | | required = `not_recorded` |
| `start`, opening balance ≥ 0 | required = `starting_balance` | required, an account other than `starting_balance` | must be NULL |
| `start`, opening balance < 0 | required, an account other than `starting_balance` | required = `starting_balance` | must be NULL |

**`start` direction (EX-08, D-29; prototype lines 1140-1141).** A non-negative opening balance runs StartingBalance → account (`amount_paise` = the balance). A negative opening balance runs account → StartingBalance (`amount_paise` = the absolute value). A negative opening balance covers every owed account (the amount owed) and an overdrawn asset. `amount_paise` stays > 0. A **zero** opening balance writes **no** `start` row (assistant's call, EX-08); INV-01 still holds, because start = 0.

**Checks:**
- `ck_tx_shape` (one clause per kind):
  `(kind='out' AND from_account_id IS NOT NULL AND to_account_id IS NULL AND category_id IS NOT NULL)`
  `OR (kind='in' AND from_account_id IS NULL AND to_account_id IS NOT NULL AND category_id IS NOT NULL)`
  `OR (kind='move' AND from_account_id IS NOT NULL AND to_account_id IS NOT NULL AND category_id IS NULL)`
  `OR (kind='back' AND from_account_id IS NULL AND to_account_id IS NOT NULL AND category_id IS NULL)`
  `OR (kind='correction' AND (from_account_id IS NULL) <> (to_account_id IS NULL) AND category_id = 'not_recorded')`
  `OR (kind='start' AND category_id IS NULL AND ((from_account_id = 'starting_balance' AND to_account_id IS NOT NULL) OR (to_account_id = 'starting_balance' AND from_account_id IS NOT NULL)))`
- `ck_tx_distinct_accounts`: `from_account_id IS NULL OR to_account_id IS NULL OR from_account_id <> to_account_id`. Because `outside` is one fixed row, this also stops `Outside` on both sides of a move.
- `ck_tx_system_start_only`: `kind = 'start' OR (from_account_id IS NOT 'starting_balance' AND to_account_id IS NOT 'starting_balance')`.
- `ck_tx_essential`: `(essential IS NOT NULL) = (kind = 'out')`.
- `ck_tx_repeating`: `(repeating IS NOT NULL) = (kind = 'out')`.
- `ck_tx_back_of`: `(back_of_id IS NOT NULL) = (kind = 'back')`.
- `ck_tx_outside_label`: `outside_label IS NULL OR from_account_id = 'outside' OR to_account_id = 'outside'`.
- `ck_tx_amount`: `amount_paise > 0`.

**`not_recorded` and corrections.** A `correction` uses category `not_recorded` in both directions: from side (money missing) or to side (money found, or the card owed-less case, doc 04 §5). The category-kind rule (§2) therefore exempts corrections. `ck_tx_shape` checks the ID directly.

**Application-enforced (not expressible as CHECK):** cumulative `back` against a parent ≤ parent amount · `back_of_id` must reference a transaction of kind `out` · the D-21 date and time rule · the category-kind rule (§2) · a `start` is the account's only `start` row · no loan account in P0 (D-03c).

**Indexes:**
`idx_tx_date (date DESC)` · `idx_tx_account_date (from_account_id, date)` and `(to_account_id, date)` · `idx_tx_category_date (category_id, date)` · `idx_tx_payee (payee_id)` · `idx_tx_kind_date (kind, date)` · `idx_tx_back_of (back_of_id)` · `idx_tx_group (group_id)` · `idx_tx_commitment (commitment_id)`.

**Delete behaviour:**
- `out` with linked `back` records → on explicit confirmation naming each linked record, the service deletes the `back` rows and then the parent in one transaction. The FK `back_of_id` is `RESTRICT`, so no database path removes refunds silently (assistant's call; earlier text said "cascade").
- `move` → single row; deletion restores both balances atomically (INV-11).
- Any record with a `group_id` → the whole group is deleted as a unit, by the service, in one transaction.
- `start` → deletable only with its account.
- `correction` → deletable; the linked `BalanceCheck.outcome` reverts to `ignored`.

**Update behaviour:** changing `kind` nulls every field the new kind forbids, in the same write. Any create/update/delete triggers recomputation (doc 15) and marks affected closed periods **revised**.

**Audit:** `created_at` is immutable; `updated_at` is set on every write. No soft delete — deletion is real, because a ledger with hidden rows cannot satisfy INV-01 legibly.

---

## 5. `commitments`

> Amended 2026-11-15 per M-12 (doc 06), prototype lines 1151 and 1758-1815, G-45.

| Field | Type | Null | Default | Validation |
|---|---|---|---|---|
| `id` | TEXT PK | No | uuid | `CHECK (length(id) > 0)` |
| `name` | TEXT | No | — | `CHECK (length(name) BETWEEN 1 AND 40)` |
| `kind` | TEXT | No | `'out'` | `CHECK (kind IN ('out', 'move'))`. `out` = a bill or subscription with a category. `move` = a recurring move to an account, for example a payment to a card (M-12, "a move commitment to the card") |
| `payee_id` | TEXT FK→payees | Yes | NULL | `ON DELETE SET NULL` |
| `category_id` | TEXT FK→categories | Yes | NULL | `ON DELETE RESTRICT`. Required **iff** `kind='out'` (`ck_commit_category`) |
| `account_id` | TEXT FK→accounts | Yes | NULL | `ON DELETE SET NULL`. The paying account |
| `to_account_id` | TEXT FK→accounts | Yes | NULL | `ON DELETE RESTRICT`. The receiving account. Required **iff** `kind='move'` (`ck_commit_to_account`) |
| `expected_amount_paise` | INTEGER | No | — | `CHECK (expected_amount_paise > 0)` |
| `cadence` | TEXT | No | — | `CHECK (cadence IN ('monthly','quarterly','annual','custom_days'))`. `custom_days` and the quarterly rule are gap G-45 (undecided); the values stay as specified |
| `cadence_days` | INTEGER | Yes | NULL | Required iff `cadence='custom_days'`; ≥ 1 (`ck_commit_cadence_days`) |
| `next_due` | TEXT (date) | No | — | Date check. Required while `is_active=1` |
| `is_active` | INTEGER(bool) | No | 1 | — |
| `source` | TEXT | No | `'user_added'` | `CHECK (source IN ('user_added','detected'))` |
| `created_at` | TEXT | No | now | Timestamp check |
| `updated_at` | TEXT | No | now | Timestamp check |

**Checks:**
- `ck_commit_category`: `(kind = 'out') = (category_id IS NOT NULL)`.
- `ck_commit_to_account`: `(kind = 'move') = (to_account_id IS NOT NULL)`.
- `ck_commit_accounts_distinct`: `account_id IS NULL OR to_account_id IS NULL OR account_id <> to_account_id`.
- `ck_commit_cadence_days`: `(cadence = 'custom_days') = (cadence_days IS NOT NULL) AND (cadence_days IS NULL OR cadence_days >= 1)`.

The `move` commitment with `to_account_id` a credit card feeds the card-due part of Promised (doc 06 M-12).

## 6. `commitment_amount_history`

> Amended 2026-11-15 per the schema v1 rule (every FK states its action).

| Field | Type | Null | Default | Validation |
|---|---|---|---|---|
| `id` | TEXT PK | No | uuid | `CHECK (length(id) > 0)` |
| `commitment_id` | TEXT FK→commitments | No | — | `ON DELETE CASCADE` (history has no meaning without its commitment) |
| `amount_paise` | INTEGER | No | — | `CHECK (amount_paise > 0)` |
| `effective_from` | TEXT (date) | No | — | Date check |
| `created_at` | TEXT | No | now | Timestamp check |

Appended whenever `expected_amount_paise` changes; drives the price-change alert (F-30).

## 7. `commitment_occurrences`

| Field | Type | Null | Default | Validation |
|---|---|---|---|---|
| `id` | TEXT PK | No | uuid | `CHECK (length(id) > 0)` |
| `commitment_id` | TEXT FK→commitments | No | — | `ON DELETE CASCADE` |
| `due_date` | TEXT (date) | No | — | Date check |
| `expected_amount_paise` | INTEGER | No | — | `CHECK (expected_amount_paise > 0)` |
| `status` | TEXT | No | `'upcoming'` | `CHECK (status IN ('upcoming','matched','overdue','skipped'))` |
| `matched_transaction_id` | TEXT FK→transactions | Yes | NULL | `ON DELETE SET NULL`. `CHECK (matched_transaction_id IS NULL OR status = 'matched')` |
| `matched_at` | TEXT | Yes | NULL | `CHECK (matched_at IS NULL OR matched_at GLOB '[0-9][0-9][0-9][0-9]-*')` |

**Unique:** `uq_occurrence (commitment_id, due_date)`. `uq_occurrence_tx` on `matched_transaction_id` where `matched_transaction_id IS NOT NULL`.
**Invariant:** a transaction may match at most one occurrence; an occurrence matches at most one transaction (INV-08). Occurrences are generated lazily up to a 12-month horizon.

## 8. `spending_limits`

| Field | Type | Null | Default | Validation |
|---|---|---|---|---|
| `id` | TEXT PK | No | uuid | `CHECK (length(id) > 0)` |
| `category_id` | TEXT FK→categories | No | — | `ON DELETE RESTRICT` |
| `amount_paise` | INTEGER | No | — | `CHECK (amount_paise > 0)` |
| `is_active` | INTEGER(bool) | No | 1 | — |
| `created_at` | TEXT | No | now | Timestamp check |
| `updated_at` | TEXT | No | now | Timestamp check |

**Unique:** `uq_limit_active (category_id)` where `is_active=1`.
**Validation:** the category must have `repeating_default = 0` (application-enforced; it spans two tables).

## 9. `balance_checks`

> Amended 2026-11-15 per D-18, D-18a, INV-16, D-03c, EX-07.

| Field | Type | Null | Default | Validation |
|---|---|---|---|---|
| `id` | TEXT PK | No | uuid | `CHECK (length(id) > 0)` |
| `account_id` | TEXT FK→accounts | No | — | `ON DELETE CASCADE` (a deletable account has no transactions; its checks go with it) |
| `checked_at` | TEXT | No | now | Timestamp check |
| `user_reported_paise` | INTEGER | No | — | Signed, in the same convention as `app_balance_paise` (negative = amount owed). (assistant's call) |
| `app_balance_paise` | INTEGER | No | — | **Signed, stored as the derived balance** (`Σ to − Σ from`): negative for an owed account. Doc 04 §10 gives the sign rule for the *difference*, not for storage, so this is (assistant's call) |
| `difference_paise` | INTEGER | No | — | Signed. Computed by the class rule of doc 04 §10 (INV-16), which uses the **owed amount** (`−app_balance_paise`) for an owed account. Negative = more money gone than recorded; positive = more money present, or a card owing less |
| `outcome` | TEXT | No | — | `CHECK (outcome IN ('corrected','ignored'))` |
| `resulting_transaction_id` | TEXT FK→transactions | Yes | NULL | `ON DELETE SET NULL` |
| `undone_at` | TEXT | Yes | NULL | `CHECK (undone_at IS NULL OR undone_at GLOB '[0-9][0-9][0-9][0-9]-*')` |

**Index:** `idx_bc_account_time (account_id, checked_at DESC)`.
**Rule:** editing the resulting transaction's amount updates `difference_paise` atomically (EX-05).
**Owed-less card case (D-18a).** The resulting record is a `correction` to the card (to side) in `not_recorded`, counted in no total (doc 04 §5). The service reports it as direction `OwedLess` (doc 26 §7). The direction is derived, not stored.
> Deferred (D-03c, EX-07): not built in P0; see design doc 34. Loan balance checks (an `out` in `Interest & charges` from the loan) are not built in P0.

## 10. `preferences`

> Amended 2026-11-15 per D-05a, D-15, D-16, D-16a, D-28, D-30a, D-30b, P0-17a, G-60.
> Amended 2026-12-25 per BD-34.

Single row, `id = 1`. All columns, including the ones carried over from the earlier spec:

| Field | Type | Null | Default | Validation |
|---|---|---|---|---|
| `id` | INTEGER PK | No | 1 | `CHECK (id = 1)` |
| `decimals` | INTEGER | No | 2 | `CHECK (decimals BETWEEN 0 AND 2)` |
| `month_start_day` | INTEGER | No | 1 | `CHECK (month_start_day BETWEEN 1 AND 28)` |
| `theme` | TEXT | No | `'light'` | `CHECK (theme IN ('system','light','dark'))`. Default `light` follows the prototype (lines 1008, 1025) |
| `palette` | TEXT | No | `'sage'` | `CHECK (palette IN ('sage','warm','sophisticated','emerald','midnight','berry','ink','slate'))`. Default `sage` follows the prototype (line 1009); user-facing names per BD-14 (doc 13). Added 2026-11-29 per D-04, BD-14 |
| `buffer_paise` | INTEGER | No | 0 | `CHECK (buffer_paise >= 0)` |
| `schema_version` | INTEGER | No | 1 | Mirror of `app_meta.schema_version`; `app_meta` is authoritative. `CHECK (schema_version >= 1)` |
| `last_backup_at` | TEXT | Yes | NULL | `CHECK (last_backup_at IS NULL OR last_backup_at GLOB '[0-9][0-9][0-9][0-9]-*')` |
| `year_start_month` | INTEGER | No | 1 | `CHECK (year_start_month IN (1, 4))`: 1 = January, 4 = April (D-16, D-16a) |
| `app_lock_enabled` | INTEGER(bool) | No | 0 | `CHECK (app_lock_enabled IN (0, 1))`. Renamed from `biometric_enabled` (assistant's call, matches D-10a "app lock"). App lock is off until the user turns it on (prototype line 1025, `lockOn`) |
| `show_notes` | INTEGER(bool) | No | 1 | `CHECK (show_notes IN (0, 1))`. Shows the note in transaction rows (doc 11 S-30; prototype lines 1025, 3881) |
| `hide_all` | INTEGER(bool) | No | 0 | `CHECK (hide_all IN (0, 1))`. Global "Hide all" switch (D-05a). 1 masks every account as if each were private. Display only. Totals stay visible (D-05e) |
| `onboarding_done` | INTEGER(bool) | No | 0 | `CHECK (onboarding_done IN (0, 1))`. 1 once first-run onboarding is done. Added 2026-12-25 per BD-34 |
| `lock_delay_seconds` | INTEGER | No | 60 | `CHECK (lock_delay_seconds IN (0, 60, 300, 900))`: Immediately, 1, 5, 15 minutes; default 1 minute (P0-17a; prototype lines 1025, 1253) |
| `notification_settings` | TEXT (JSON) | No | `'{"notifyBills":false,"notifyCheck":false,"notifyReview":false}'` | `CHECK (json_valid(notification_settings))`. One boolean per reminder; key names from prototype lines 3888-3890. Every reminder is off until the user turns it on (D-28) |

Whether the UI offers 'system' is gap G-60 (undecided). The CHECK keeps `'system'` so that no migration is needed whichever way G-60 is decided.

**App lock (D-30a, D-30b).** The app stores no PIN, passcode or hash, so `passcode_hash` is removed. Unlock uses the phone's biometric, with the phone's own PIN or pattern as the fallback. There is no encrypt-at-rest preference in v1. `app_lock_enabled` holds the app-lock switch; `lock_delay_seconds` holds the background delay.

**Hide all (D-05a).** A value is revealed only by turning `hide_all` or the account's `is_private` off. No tap-to-reveal and no biometric prompt. No decision names a default for `hide_all`; 0 matches the unset per-account flag (prototype line 1430).

**Reminders (D-28).** The notification permission is asked when the user turns the first reminder on, never at install and never when the Reminders screen opens. If the user denies it, the switch stays off. The phone owns the permission state; the app does not store it. The cap is 4 reminders a month.
**Cap counting (assistant's call).** The cap counts reminders whose fire date falls in the current calendar month, from the reminders already scheduled; no counter is stored (INV-14).

**Period labels (D-15, P1-53).** When `month_start_day` is not 1, a period is labelled by its date range, for example "25 Jul - 24 Aug". When it is 1, the label is the month, for example "Aug 2026". This is display behaviour only. The label is computed from `month_start_day` and the period start; no label is stored (INV-14).
> OPEN: G-41 undecided (month start day choices and the period-shift warning). The range 1–28 above is the existing spec value, not a decision.

**Year start (D-16a).** `year_start_month` affects year views only: This year and Last year (doc 17 §2). The rolling 1 Year chip does not change with it. Monthly views keep using `month_start_day`. No stored value is derived from it.

## 11. `app_meta`

> Amended 2026-11-15 per doc 15 §4, doc 26 conventions, doc 05.

Single row, `id = 1` (assistant's call: a typed single row replaces the earlier key/value pair, so each value has a type and a CHECK; the field names `schema_version` etc. are unchanged).

| Field | Type | Null | Default | Validation |
|---|---|---|---|---|
| `id` | INTEGER PK | No | 1 | `CHECK (id = 1)` |
| `schema_version` | INTEGER | No | 1 | `CHECK (schema_version >= 1)`. Authoritative schema version (doc 14 §4, doc 27) |
| `install_id` | TEXT | No | uuid | `CHECK (length(install_id) = 36)`. Local random UUIDv4, never transmitted (doc 20) |
| `last_migration_at` | TEXT | Yes | NULL | `CHECK (last_migration_at IS NULL OR last_migration_at GLOB '[0-9][0-9][0-9][0-9]-*')` |
| `canonical_version` | INTEGER | No | 0 | `CHECK (canonical_version >= 0)`. Monotonic counter. Every money-affecting write increments it **inside the same database transaction** (doc 15 §4, doc 26 conventions). It keys the rollup cache (§11.1). It is a cache key, not a financial value |

### 11.1 `monthly_rollups` (discardable cache)

> Amended 2026-11-15 per doc 15 §5, INV-14.

The only persisted cache (doc 15 §5). It is derived data. If the table is dropped or emptied, the app behaves identically, only slower. It is excluded from backups and CSV exports, dropped on restore, import and migration, and rebuilt lazily.

| Field | Type | Null | Default | Validation |
|---|---|---|---|---|
| `canonical_version` | INTEGER | No | — | `CHECK (canonical_version >= 0)`. Version the row was built from. A row whose value differs from `app_meta.canonical_version` is stale and is discarded |
| `period_start` | TEXT (date) | No | — | Date check. First day of the period, from `month_start_day` |
| `scope` | TEXT | No | — | `CHECK (scope IN ('all','category','account'))` |
| `scope_id` | TEXT | No | `''` | `CHECK ((scope = 'all') = (scope_id = ''))`. A category or account ID. No FK: a deleted row's rollups are stale and discarded by the version bump |
| `spend_paise` | INTEGER | No | 0 | May be negative (a refund received in a later period, cash basis; doc 04 §4) |
| `income_paise` | INTEGER | No | 0 | `CHECK (income_paise >= 0)` |
| `tx_count` | INTEGER | No | 0 | `CHECK (tx_count >= 0)` |

**Primary key:** `(canonical_version, period_start, scope, scope_id)`. This is the cache key of doc 15 §4 `(scope, period, canonical_version)`.
**Content.** Which records count follows doc 15 §6 and INV-09. A `start` and a `move` never count. A correction counts in the `all` scope only; it never counts in a `category` scope row. An owed-less card correction counts nowhere.
**Foreign keys:** none.

### 11.2 `diagnostics_log` (local only)

> Amended 2026-11-15 per doc 05 (intro), doc 14 §2 and §9, doc 20 §3.

A local diagnostics log. It is never transmitted. It holds **record IDs only, never an amount, a payee name or a note** (doc 20 §3). The table has no free-text column, so such data cannot be written. It is excluded from backups and CSV exports. The user can read and export it deliberately (S-45).

| Field | Type | Null | Default | Validation |
|---|---|---|---|---|
| `id` | INTEGER PK AUTOINCREMENT | No | auto | — |
| `logged_at` | TEXT | No | now | Timestamp check |
| `event` | TEXT | No | — | `CHECK (event IN ('invariant_failure','startup_check_failure','timing'))` |
| `rule` | TEXT | No | — | `CHECK (length(rule) BETWEEN 1 AND 40)`. Machine rule or invariant, for example `INV-01` |
| `table_name` | TEXT | Yes | NULL | `CHECK (table_name IS NULL OR length(table_name) <= 40)` |
| `record_id` | TEXT | Yes | NULL | `CHECK (record_id IS NULL OR length(record_id) <= 40)`. An ID, never a value |
| `duration_ms` | INTEGER | Yes | NULL | `CHECK (duration_ms IS NULL OR duration_ms >= 0)`. Set for `timing` events |

**Index:** `idx_diag_time (logged_at DESC)`.
**Foreign keys:** none (a log row must outlive the record it names).

---

## 12. Relationship summary

> Amended 2026-11-15 per the schema v1 rule (every FK states its action).

| Relationship | Cardinality | Delete rule |
|---|---|---|
| Account → Transaction (from/to) | 1 : n | RESTRICT (archive instead) |
| Category → Transaction | 1 : n | RESTRICT (merge instead) |
| Payee → Transaction | 1 : n | SET NULL |
| Payee → Category (`usual_category_id`) | n : 0..1 | SET NULL on category delete |
| Transaction → Transaction (`back_of`) | 1 : n | RESTRICT in the schema; the service deletes the `back` rows and the parent in one transaction, on confirmation |
| Transaction ↔ Transaction (`group_id`) | n : n via group | No FK; the service deletes the group in one transaction |
| Commitment → Occurrence → Transaction | 1 : n : 0..1 | CASCADE / SET NULL |
| Commitment → Amount history | 1 : n | CASCADE |
| Commitment → Transaction (`commitment_id`) | 1 : n | SET NULL |
| Commitment → Category, Account (`to_account_id`) | n : 0..1 | RESTRICT |
| Commitment → Account (`account_id`), Payee | n : 0..1 | SET NULL |
| Category → SpendingLimit | 1 : 0..1 active | RESTRICT |
| Account → BalanceCheck → Transaction | 1 : n : 0..1 | CASCADE / SET NULL |

## 13. Migration considerations

Schema version is stored in `app_meta` and mirrored in every backup and CSV export. Migrations are forward-only, additive-first, and validated post-run (doc 27). Schema v1 is the first released schema (doc 27 §1) and includes `accounts.is_private`, the `preferences` fields in §10, `app_meta.canonical_version`, `monthly_rollups`, `diagnostics_log`, the system rows in §14 and the `commitments.kind` and `to_account_id` columns, so none of them needs a migration. New columns must be nullable or carry defaults so that older backups restore cleanly. No migration may alter historical `amount_paise` or `date` values.

## 14. System rows seeded in schema v1

> Amended 2026-11-15 per EX-08, D-18a, D-29 (prototype lines 1054, 1065 for the IDs and names).
> Amended 2026-12-25 per BD-45.

Schema v1 inserts these four rows. Their IDs are fixed text, not UUIDs. The same four IDs exist in every install, so a CSV import that resolves references by ID alone works across installs (doc 16 §2). User rows keep UUIDv4. Timestamps are set at first launch.

**Accounts**

| id | name | icon | class | subtype | counts_as_available | due_day | is_system | is_archived | is_private | sort_order |
|---|---|---|---|---|---|---|---|---|---|---|
| `starting_balance` | `StartingBalance` | `wallet` | `system` | `system` | 0 | NULL | 1 | 0 | 0 | 0 |
| `outside` | `Somewhere else (not tracked)` | `wallet` | `system` | `system` | 0 | NULL | 1 | 0 | 0 | 0 |

`outside` is the account the docs call `Outside`; its name is the prototype name (D-29). Neither account appears in an account picker. `StartingBalance` takes part only in `start` rows (`ck_tx_system_start_only`).

**Categories**

| id | name | icon | kind | essential_default | repeating_default | is_system | sort_order |
|---|---|---|---|---|---|---|---|
| `interest` | `Interest & charges` | `interest` | `out` | 1 | 1 | 1 | 0 |
| `not_recorded` | `Not recorded` | `not_recorded` | `out` | 0 | 0 | 1 | 0 |

Flags: essential and repeating, as in the prototype (line 1065; BD-20). `not_recorded` is the category of every `correction`, in both directions, from side or to side. System rows are never deleted, renamed or archived by the user.
