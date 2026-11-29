# Phase 1 "Foundation" Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A running Expo app with schema v1, the domain core (Money, entities, validators, balance, invariants), a single-writer persistence layer that asserts INV-01 after every write, deterministic D-01/D-02 generators and a developer harness that records one transaction and reads it back.

**Architecture:** Four layers under `code/src/` (engineering doc 25 §11): `domain/` is pure TypeScript with no imports from other layers; `data/` owns all SQL behind a thin async `SqlDatabase` port with two adapters (`node:sqlite` in Jest, `expo-sqlite` on the device); `application/` exposes `Result<T, DomainError>` services (doc 26); `app/` holds the harness and the one money-formatting utility. `npm run check` (a Node script, no new dependency) gates boundaries, networking, types and tests.

**Tech Stack:** Expo SDK 58 (`expo ~58.0.23`), React Native 0.88.1, React 19.3.0, TypeScript ~6.0.3 strict, Jest ~30.5.2 with `jest-expo ~58.0.14`, `@testing-library/react-native ^14.1.0` (`render` is async: `await render(...)`), Node 22.16.0 `node:sqlite` (SQLite 3.49.1), `expo-sqlite` (added in Task 14).

**Spec:** `docs/engineering/28_Implementation_Plan.md` Phase 1, read with `docs/engineering/{03,05,14,15,20,22,23,25,26,30}_*.md`, `docs/shared/Requirements_Exceptions.md` (EX-07, EX-08), `docs/design/32_Decisions_Log.md`, `.claude/CLAUDE.md`. Brief: `docs/build/tasks/P1-PLAN.md`.

## Global Constraints

- Scope: doc 28 Phase 1 minus every loan behaviour (D-03c, EX-07). Schema v1 keeps `'loan'` in `ck_accounts_subtype`; validators and services reject a loan account with `ConstraintViolation("loan_deferred")`.
- Boundaries (doc 25 §12): no financial arithmetic outside `domain/` · no SQL outside `data/` · no platform or framework type in `domain/` · `app/` never calls a repository or imports `data/` · no money formatted outside `src/app/format/money.ts` · no derived value persisted except `monthly_rollups` · no networking API anywhere · every write path re-asserts invariants before commit.
- Sanctioned exception to "no arithmetic outside `domain/`": `src/testfixtures/` computes its expected-value manifests with its own integer sums, because doc 23 requirement 3 demands an oracle "computed independently of the application's engine".
- Money: "a branded TypeScript type over an integer `number` of paise ... every `Money` constructor and operation also asserts `Number.isSafeInteger` at runtime" (doc 30 §4). No floating-point value in the money path (INV-15).
- Dates `YYYY-MM-DD`; times `HH:MM`; timestamps "ISO-8601 local with offset" (doc 03), for example `2026-08-16T12:00:00+05:30`.
- System row IDs (doc 03 §14): accounts `starting_balance`, `outside`; categories `interest`, `not_recorded`. User rows use UUIDv4 `TEXT`.
- `PRAGMA foreign_keys = ON` · `journal_mode = WAL` · `synchronous = FULL` · `busy_timeout = 5000` at every connection open (doc 14 §1, doc 30 §5).
- Every mutating service operation returns `Result<T, DomainError>` and never throws for an expected failure (doc 26). Every error carries a plain-language `message` and a machine `rule`.
- No error message, log line or `diagnostics_log` row contains an amount, a payee name or a note. IDs only (doc 20 §3, doc 30 §15).
- Dependencies: only `expo-sqlite`, added with `npx expo install expo-sqlite`. `@types/node` (direct devDependency) and `expo-crypto` (`npx expo install`, only if Hermes lacks `crypto.randomUUID`) are pre-approved when needed (BD-22). Any other package needs the owner's approval first. Never `expo-updates`, analytics, crash reporting or ads.
- Read the Expo SDK 58 docs before any Expo or React Native API: https://docs.expo.dev/versions/v58.0.0/sdk/sqlite/ for `expo-sqlite`. Do not rely on memory.
- Test data: seed `pf-tracker-v1`, PRNG mulberry32, anchor `2026-08-16`, seeded IDs, fixed clock (doc 23). Tests compare against each dataset's independently computed manifest.
- Undecided gaps (G-xx in `.claude/CLAUDE.md`): stop and ask the owner. Phase 1 builds no UI choice for G-35 (subtype labels) or G-60 (show paise); the formatter is fixed at 2 decimals.
- No router (asked at Phase 2). No screen beyond the developer harness.
- Git: branch `feat/app-build`. Never commit or push without the owner's approval for that commit. Subagents never commit.
- Tracker (docs/build/README.md): write ahead (`[~]`) before each step, `[x]` with fresh command output after.

### Close-out steps (referenced by every task as C0-C4)

- **C0 (first step):** Copy `docs/build/tasks/_TEMPLATE.md` to `docs/build/tasks/P1-Tnn.md`. Fill Goal, Done when, Files, Mode. Mark it `[~]`. In `docs/build/PROGRESS.md` set Task, Status `[~]` and Next action. Task 1 also adds a "Phase 1 tasks" checklist (the 14 task titles below) to PROGRESS.md.
- **C1:** In `code/`, run `npm test` and `npm run typecheck` (from Task 2 on, also `npm run check`). Expected: every suite passes, exit 0. Quote `Tests: N passed, N total` and each exit code in the task log.
- **C2:** Mark the steps `[x]` in the task log with the evidence. In PROGRESS.md mark the task `[x]`, add a "Last verified state" line, set Next action.
- **C3:** `git add` exactly the task's files plus its task log and PROGRESS.md. Write the proposed message under "Awaiting owner" in PROGRESS.md.
- **C4:** Ask the owner; on approval: `git commit -m "<message>" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"`. Record the hash in the task log. Never push.

## Review Focus

1. **Calendar-impossible dates and times that pass the GLOB CHECKs** (`2026-02-30`, `2026-13-01`, `24:00`, `29:59`): a person expects "not a real date" rejection, not a stored row. Pinned in Task 5.
2. **Local midnight versus UTC:** at 00:30 in India the UTC date is still yesterday. "Today" must be the device's local date, or every entry between 00:00 and 05:30 IST is rejected as a future date. Pinned in Task 10.
3. **Overlapping writes** (a double tap on Save fires two `record()` calls without awaiting): both must commit in order, with no "cannot start a transaction within a transaction" error. Pinned in Task 9.
4. **A failed write leaves nothing behind** except the diagnostics entry: no row, `canonical_version` unchanged, and a `diagnostics_log` row that survives the rollback and holds IDs only. Pinned in Task 9.
5. **Money at its limits** (`NaN`, `1.5`, `-0`, `1e21`, a sum past `Number.MAX_SAFE_INTEGER`, a row read back as REAL): each must fail loudly at the boundary, never round silently. Pinned in Tasks 3 and 8.

## File map

| Path (under `code/`) | Responsibility | Task |
|---|---|---|
| `src/data/schema/v1.ts` | Schema v1 DDL statements, system seed rows | 1 |
| `scripts/scan.js`, `scripts/check.js` | Boundary and no-networking scans; `npm run check` runner | 2 |
| `src/domain/money.ts` | `Money` brand and operations | 3 |
| `src/domain/{result,errors,time,entities,defaultCategories}.ts` | Shared types, ports, constants | 4 |
| `src/domain/validation/{transactionValidator,accountRules}.ts` | Doc 03/04 rules, EX-08 start builder | 5 |
| `src/domain/{balance,invariants}.ts` | BalanceCalculator, InvariantAsserter | 6 |
| `src/data/sqlite/{sqlDatabase,pragmas,nodeSqliteDatabase}.ts`, `src/data/bootstrap.ts` | Port, Node adapter, first-open bootstrap | 7 |
| `src/data/repositories/*.ts`, `src/data/dump.ts` | Row mapping, SQL, canonical dump | 8 |
| `src/data/{writeQueue,writer}.ts` | Single writer, atomic write, post-write INV-01 | 9 |
| `src/application/*.ts` | Services, system clock, composition | 10 |
| `src/testfixtures/*.ts` | PRNG, seeded IDs, clock, D-01, D-02, loader | 11 |
| `src/data/startupChecks.ts` | Startup integrity checks | 12 |
| `src/app/format/money.ts` | The one money formatter | 13 |
| `src/data/sqlite/expoSqliteDatabase.ts`, `src/application/deviceServices.ts`, `src/app/harness/HarnessScreen.tsx`, `App.tsx` | Device adapter, harness | 14 |

Tests live beside the code in `__tests__/` folders. Every test that opens a database starts with `/** @jest-environment node */`.

---

### Task 1: Schema v1 DDL proven in `node:sqlite` (spike, tested) — inline

**Files:**
- Create: `code/src/data/schema/v1.ts`
- Test: `code/src/data/schema/__tests__/v1.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces: `SCHEMA_VERSION = 1`; `SCHEMA_V1_STATEMENTS: readonly string[]` (one `CREATE TABLE` or `CREATE INDEX` per entry); `type SeedStatement = { sql: string; params: readonly (string | number | null)[] }`; `systemSeedStatements(at: string): readonly SeedStatement[]` (the four doc 03 §14 rows, `created_at = updated_at = at`).

**DDL rules (decided here):**
- Table order (FK targets first): `accounts, categories, payees, commitments, transactions, commitment_amount_history, commitment_occurrences, spending_limits, balance_checks, preferences, app_meta, monthly_rollups, diagnostics_log`.
- Every CHECK is written `CONSTRAINT <name> CHECK (...)`, so a failure names the rule. Doc 03 names are used verbatim. Unnamed checks get `<prefix><column>` with suffix `_int` (money `typeof`), `_bool`, `_date` or `_ts`. Prefixes: `ck_accounts_`, `ck_categories_`, `ck_payees_`, `ck_tx_`, `ck_commit_`, `ck_cah_`, `ck_occ_`, `ck_limit_`, `ck_bc_`, `ck_prefs_`, `ck_meta_`, `ck_rollup_`, `ck_diag_`.
- Every FK states `ON DELETE` exactly as doc 03 (§1-§12). No `ON DELETE` is left implicit.
- A column CHECK that repeats a named doc 03 check (for example `amount_paise > 0` and `ck_tx_amount`) is written once, under the doc name. The `outside_label` length check is `ck_tx_outside_label_length`, because `ck_tx_outside_label` is the doc's side rule.
- The second account-date index is named `idx_tx_to_account_date (to_account_id, date)`; doc 03 gives it no name.
- No DDL default for `uuid`, `now`, `next`, `derived` (doc 03 conventions). `sort_order DEFAULT 0`.

- [ ] **Step 0: C0** (also add the Phase 1 checklist to PROGRESS.md).

- [ ] **Step 1: Write the failing test**

```ts
/** @jest-environment node */
import { DatabaseSync } from 'node:sqlite';
import { SCHEMA_V1_STATEMENTS, systemSeedStatements } from '../v1';

const AT = '2026-08-16T12:00:00+05:30';
function freshDb(): DatabaseSync {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON');
  for (const s of SCHEMA_V1_STATEMENTS) db.exec(s);
  for (const s of systemSeedStatements(AT)) db.prepare(s.sql).run(...s.params);
  return db;
}
// Test-local helpers: insertAccount(db, overrides), insertCategory(db, overrides),
// insertTx(db, overrides). Each starts from a valid row: a bank asset 'acc-bank',
// an out category 'cat-food', and an out of 30000 paise on 2026-08-16.

test('system seed rows match doc 03 §14', () => {
  const db = freshDb();
  expect(db.prepare(`SELECT id, name, icon, class, subtype, counts_as_available, due_day,
    is_system, is_archived, is_private, sort_order FROM accounts ORDER BY id`).all()).toEqual([
    { id: 'outside', name: 'Somewhere else (not tracked)', icon: 'wallet', class: 'system', subtype: 'system',
      counts_as_available: 0, due_day: null, is_system: 1, is_archived: 0, is_private: 0, sort_order: 0 },
    { id: 'starting_balance', name: 'StartingBalance', icon: 'wallet', class: 'system', subtype: 'system',
      counts_as_available: 0, due_day: null, is_system: 1, is_archived: 0, is_private: 0, sort_order: 0 },
  ]);
  expect(db.prepare(`SELECT id, name, icon, kind, essential_default, repeating_default, is_system, sort_order
    FROM categories ORDER BY id`).all()).toEqual([
    { id: 'interest', name: 'Interest & charges', icon: 'tag', kind: 'out', essential_default: 1, repeating_default: 1, is_system: 1, sort_order: 0 },
    { id: 'not_recorded', name: 'Not recorded', icon: 'tag', kind: 'out', essential_default: 0, repeating_default: 0, is_system: 1, sort_order: 0 },
  ]);
});

test('T-91: essential on an in record is rejected by CHECK', () => {
  const db = freshDb();
  insertCategory(db, { id: 'cat-salary', kind: 'in' });
  expect(() => insertTx(db, { kind: 'in', from_account_id: null, to_account_id: 'acc-bank',
    category_id: 'cat-salary', essential: 1, repeating: null })).toThrow(/CHECK constraint failed: ck_tx_essential/);
});

test.each(REJECT_CASES)('%s is rejected', (_label, run, message) => {
  const db = freshDb();
  expect(() => run(db)).toThrow(message);
});
test.each(ACCEPT_CASES)('%s is accepted', (_label, run) => {
  expect(() => run(freshDb())).not.toThrow();
});
```

`REJECT_CASES` holds one row per rule, each `[label, (db) => void, RegExp]`. The minimum set:

| Table | Violating write | Expected message |
|---|---|---|
| accounts | `name: ' Bank'`; `name` of 41 chars | `ck_accounts_name` |
| accounts | `class: 'liability'` | `ck_accounts_class` |
| accounts | asset with `subtype: 'card'` | `ck_accounts_subtype` |
| accounts | owed card with `counts_as_available: 1` | `ck_accounts_available` |
| accounts | `class: 'system', is_system: 0` | `ck_accounts_system` |
| accounts | `UPDATE accounts SET is_archived = 1 WHERE id = 'outside'` | `ck_accounts_archived` |
| accounts | owed card `due_day: 32` | `ck_accounts_due_day_range` |
| accounts | bank `due_day: 5` | `ck_accounts_due_day_owed` |
| accounts | `is_private: 2`; `sort_order: -1`; `created_at: '16/08/2026'` | `ck_accounts_is_private_bool`, `ck_accounts_sort_order`, `ck_accounts_created_at_ts` |
| accounts | active `'bank'` beside active `'Bank'` | `UNIQUE constraint failed` |
| categories | `name` of 31 chars; `kind: 'x'` | `ck_categories_name`, `ck_categories_kind` |
| categories | `kind: 'in', essential_default: 1`; `kind: 'in', repeating_default: 1` | `ck_categories_essential_default`, `ck_categories_repeating_default` |
| categories | `'food'` beside `'Food'` | `UNIQUE constraint failed` |
| payees | `name` of 61 chars; `times_used: -1`; duplicate `normalized_name` | `ck_payees_name`, `ck_payees_times_used`, `UNIQUE` |
| transactions | `kind: 'refund'` | `ck_tx_kind` |
| transactions | `amount_paise: 0`; `amount_paise: 1.5` | `ck_tx_amount`; `ck_tx_amount_paise_int` |
| transactions | `date: '2026-8-1'`; `time: '9:30'` | `ck_tx_date_date`; `ck_tx_time` |
| transactions | out with `to_account_id` set; in with `from_account_id` set; move without `to`; back with a category; correction with both sides; correction with `category_id: 'cat-food'`; start with a category; start with neither side `starting_balance` | `ck_tx_shape` |
| transactions | move `outside` → `outside` | `ck_tx_distinct_accounts` |
| transactions | out from `starting_balance` | `ck_tx_system_start_only` |
| transactions | out with `essential: null` | `ck_tx_essential` |
| transactions | move with `repeating: 0` | `ck_tx_repeating` |
| transactions | back with `back_of_id: null`; out with `back_of_id` set | `ck_tx_back_of` |
| transactions | `outside_label: 'MF'` on a bank → cash move | `ck_tx_outside_label` |
| transactions | `note` of 201 chars; `outside_label` of 41 chars; `group_id: ''`; `exclude_from_typical: 2` | `ck_tx_note`, `ck_tx_outside_label_length`, `ck_tx_group_id`, `ck_tx_exclude_from_typical_bool` |
| FK | out from `'ghost'` | `FOREIGN KEY constraint failed` |
| FK | delete an account with a transaction (RESTRICT) | `FOREIGN KEY constraint failed` |
| FK | delete an `out` that has a `back` (RESTRICT) | `FOREIGN KEY constraint failed` |
| commitments | `kind: 'out'` without category; `kind: 'move'` without `to_account_id`; same `account_id` and `to_account_id`; `cadence: 'custom_days'` with `cadence_days: null` | `ck_commit_category`, `ck_commit_to_account`, `ck_commit_accounts_distinct`, `ck_commit_cadence_days` |
| commitment_occurrences | duplicate `(commitment_id, due_date)`; one tx matched twice; `matched_transaction_id` with `status: 'upcoming'` | `UNIQUE`, `UNIQUE`, `ck_occ_matched_transaction_id` |
| spending_limits | second active limit on one category | `UNIQUE constraint failed` |
| balance_checks | `outcome: 'pending'` | `ck_bc_outcome` |
| preferences | `id: 2`; `month_start_day: 29`; `theme: 'blue'`; `palette: 'red'`; `year_start_month: 2`; `lock_delay_seconds: 30`; `notification_settings: '{bad'` | `ck_prefs_id`, `ck_prefs_month_start_day`, `ck_prefs_theme`, `ck_prefs_palette`, `ck_prefs_year_start_month`, `ck_prefs_lock_delay_seconds`, `ck_prefs_notification_settings` |
| app_meta | `install_id` of 35 chars; `canonical_version: -1` | `ck_meta_install_id`, `ck_meta_canonical_version` |
| monthly_rollups | `scope: 'all', scope_id: 'x'`; `income_paise: -1` | `ck_rollup_scope_id`, `ck_rollup_income_paise` |
| diagnostics_log | `event: 'other'`; `rule: ''` | `ck_diag_event`, `ck_diag_rule` |

`ACCEPT_CASES` (each must not throw): a `start` of 4500000 `starting_balance` → bank; a `start` of 1840000 card → `starting_balance` (EX-08, T-15 values); an owed card with `due_day: null` (FX-17); an `out` from the card in category `interest`; a `correction` from bank and one to the card, both `not_recorded`; a move bank → `outside` with `outside_label: 'Mutual fund'` (T-28); `subtype: 'loan'` on an owed account (kept in the CHECK, D-03c); an archived `'Bank'` beside an active `'bank'`; delete a payee and see `transactions.payee_id` become NULL (SET NULL); delete a commitment and see its `commitment_amount_history` rows go (CASCADE); delete a category referenced only by `payees.usual_category_id` and see it become NULL.

Also: `test('every doc 03 index exists')` reads `SELECT name FROM sqlite_master WHERE type = 'index' AND name NOT LIKE 'sqlite_%'` and expects exactly: `idx_accounts_active, uq_accounts_name_active, uq_categories_name, uq_payees_normalized, idx_payees_lookup, idx_payees_frequency, idx_tx_date, idx_tx_account_date, idx_tx_to_account_date, idx_tx_category_date, idx_tx_payee, idx_tx_kind_date, idx_tx_back_of, idx_tx_group, idx_tx_commitment, uq_occurrence, uq_occurrence_tx, uq_limit_active, idx_bc_account_time, idx_diag_time`.

- [ ] **Step 2: Run to verify it fails**

Run: `cd code && npx jest src/data/schema`
Expected: FAIL, `Cannot find module '../v1'`.

- [ ] **Step 3: Write `SCHEMA_V1_STATEMENTS` and `systemSeedStatements(at)` in `code/src/data/schema/v1.ts`**

Transcribe doc 03 §1-§14 literally under the DDL rules above. If any doc 03 rule cannot be expressed in SQLite: **stop**, log it in `docs/shared/Requirements_Exceptions.md` (exact requirement, conflict, proposed resolution), and ask the owner before continuing.

- [ ] **Step 4: Run to verify it passes**

Run: `cd code && npx jest src/data/schema`
Expected: PASS. Measured on 2026-11-29 with Node 22.16.0: `node:sqlite` needs no flag and prints `ExperimentalWarning: SQLite is an experimental feature and might change at any time` to stderr. Record the exact warning text, or its absence, in the task log.

- [ ] **Step 5: Typecheck the `node:sqlite` import**

Run: `cd code && npm run typecheck`. The `node:sqlite` types come only from a transitive `@types/node` (26.6.6), and `tsconfig.json` has `"types": ["jest"]`. If TS cannot resolve `node:sqlite`, add `/// <reference types="node" />` to the test file only. If that still relies on the transitive package, ask the owner whether to add `@types/node` as a direct devDependency. Record the answer in the task log.

- [ ] **Step 6: C1-C3.** Stage `code/src/data/schema/`.
- [ ] **Step 7: C4.** Message: `Add schema v1 DDL proven in node:sqlite (Phase 1 T01)`.

---

### Task 2: `npm run check` with boundary and no-networking scans — dispatch (worker, sonnet)

**Files:**
- Create: `code/scripts/scan.js` (CommonJS), `code/scripts/check.js`
- Modify: `code/package.json` (`scripts.check`)
- Test: `code/scripts/__tests__/scan.test.js`

**Interfaces:**
- Consumes: nothing.
- Produces: `scanSources(files: { path: string; source: string }[]): { rule: string; path: string; line: number; text: string }[]`; `scanPackageJson(pkg: object): Violation[]`; `npm run check` = scans, then `node node_modules/typescript/bin/tsc --noEmit`, then `node node_modules/jest/bin/jest.js`; exit 1 on the first failure. `node scripts/check.js --scan-only --root <dir>` runs the scans on `<dir>` only.

**Rules (paths relative to `code/`; "source" = `.ts .tsx .js .jsx .mjs .cjs`):**

| Rule | Applies to | Fails on |
|---|---|---|
| `B-DOMAIN` | non-test `src/domain/**` | an import or `require` that resolves into `src/{app,application,data,portability,testfixtures}`, or a bare `react`, `react-native`, `expo`, `expo-*`, `@expo/*`, or any `node:*` specifier |
| `B-SQL` | non-test source outside `src/data/**` | a string or template literal matching `/\b(SELECT\b[\s\S]+?\bFROM|INSERT\s+INTO|UPDATE\s+\w+\s+SET|DELETE\s+FROM|CREATE\s+(TABLE|INDEX|UNIQUE)|PRAGMA)\b/i` |
| `B-APP-DATA` | non-test `src/app/**`, `App.tsx` | an import that resolves into `src/data/**` |
| `B-NODE` | non-test source outside `src/data/sqlite/nodeSqliteDatabase.ts` and `src/testfixtures/**` | any `node:*` import |
| `B-FORMAT` | non-test source outside `src/app/format/**` | `Intl.NumberFormat`, `.toLocaleString(`, `.toFixed(`, or a `₹` character |
| `NET` | every source under `src/`, plus `App.tsx`, `index.ts`, tests included | `/\bfetch\s*\(/`, `XMLHttpRequest`, `WebSocket`, `EventSource`, `sendBeacon`, an import of `http`, `https`, `net`, `tls`, `dgram`, `http2` (bare or `node:`), `axios`, `expo-updates`, `expo-network`, `@react-native-community/netinfo` |
| `NET-PKG` | `package.json` `dependencies` and `devDependencies` | `expo-updates`, `expo-network`, `axios`, `@react-native-community/netinfo` |

"Test" = a path containing `/__tests__/` or `.test.`. `scripts/` is never scanned (it holds the patterns as data). Boundary rules 1, 5 (beyond `B-FORMAT`), 6 and 8 are review-enforced (doc 25 §12 "at review and in CI").

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing test**

```js
/** @jest-environment node */
const { scanSources, scanPackageJson } = require('../scan');
const rules = (files) => scanSources(files).map((v) => v.rule);

test.each([
  ['B-DOMAIN', 'src/domain/money.ts', "import { db } from '../data/db';"],
  ['B-DOMAIN', 'src/domain/x.ts', "import { View } from 'react-native';"],
  ['B-DOMAIN', 'src/domain/x.ts', "import { randomUUID } from 'node:crypto';"],
  ['B-SQL', 'src/application/x.ts', "const q = 'SELECT id FROM accounts';"],
  ['B-APP-DATA', 'src/app/x.tsx', "import { accountRepository } from '../data/repositories/accountRepository';"],
  ['B-APP-DATA', 'App.tsx', "import { openExpoSqliteDatabase } from './src/data/sqlite/expoSqliteDatabase';"],
  ['B-NODE', 'src/application/x.ts', "import fs from 'node:fs';"],
  ['B-FORMAT', 'src/app/harness/X.tsx', 'const s = n.toFixed(2);'],
  ['NET', 'src/data/x.ts', "await fetch('https://example.com');"],
  ['NET', 'src/app/x.ts', 'new WebSocket(url);'],
  ['NET', 'src/domain/__tests__/x.test.ts', "import https from 'https';"],
  ['NET', 'index.ts', "import * as Updates from 'expo-updates';"],
])('%s fails on %s', (rule, path, source) => {
  expect(rules([{ path, source }])).toContain(rule);
});

test('clean files pass', () => {
  expect(scanSources([
    { path: 'src/domain/money.ts', source: "import { ok } from './result';" },
    { path: 'src/data/x.ts', source: "const q = 'SELECT id FROM accounts';" },
    { path: 'src/data/__tests__/x.test.ts', source: "import { DatabaseSync } from 'node:sqlite';" },
    { path: 'src/app/x.ts', source: 'prefetch(); const fetchCount = 1;' },
  ])).toEqual([]);
});

test('NET-PKG fails on expo-updates', () => {
  expect(scanPackageJson({ dependencies: { 'expo-updates': '~1.0.0' } }).map((v) => v.rule)).toEqual(['NET-PKG']);
});

test('check.js --scan-only exits 1 and names the rule', () => {
  // mkdtemp under os.tmpdir(), write src/domain/bad.ts importing 'react', spawnSync node scripts/check.js --scan-only --root <tmp>
  expect(result.status).toBe(1);
  expect(result.stdout + result.stderr).toMatch(/B-DOMAIN/);
});
```

- [ ] **Step 2: Run to verify it fails.** Run: `cd code && npx jest scripts`. Expected: FAIL, `Cannot find module '../scan'`.
- [ ] **Step 3: Implement `scanSources`, `scanPackageJson` in `scripts/scan.js` and the runner in `scripts/check.js`.** Resolve relative specifiers with `path.posix` against the file's folder. Walk `src/` with `fs.readdirSync({ recursive: true })`. Add `"check": "node scripts/check.js"` to `package.json`. Use no shell and no new dependency.
- [ ] **Step 4: Run to verify it passes.** Run: `cd code && npx jest scripts && npm run check`. Expected: PASS; `npm run check` exits 0 on the current tree.
- [ ] **Step 5: C1-C3.** Stage `code/scripts/`, `code/package.json`.
- [ ] **Step 6: C4.** Message: `Add npm run check: boundary and no-networking scans (Phase 1 T02)`.

---

### Task 3: `Money` (INV-15) and T-94 — dispatch (worker, sonnet)

**Files:**
- Create: `code/src/domain/money.ts`
- Test: `code/src/domain/__tests__/money.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces: `type Money = number & { readonly __brand: 'Money' }`; `class MoneyIntegrityError extends Error { readonly rule = 'INV-15' }`; `paise(n: number): Money`; `ZERO_MONEY: Money`; `addMoney(a: Money, b: Money): Money`; `subtractMoney(a: Money, b: Money): Money`; `negateMoney(a: Money): Money`; `absMoney(a: Money): Money`; `sumMoney(xs: readonly Money[]): Money`; `compareMoney(a: Money, b: Money): -1 | 0 | 1`; `isNegative(a: Money): boolean`; `isZero(a: Money): boolean`.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing test**

```ts
import { paise, addMoney, subtractMoney, negateMoney, absMoney, sumMoney, compareMoney, ZERO_MONEY, MoneyIntegrityError } from '../money';

test.each([NaN, 1.5, 0.1 + 0.2, Infinity, 1e21, Number.MAX_SAFE_INTEGER + 1])('paise(%p) throws INV-15', (n) => {
  expect(() => paise(n)).toThrow(MoneyIntegrityError);
});
test('paise(-0) is 0, never -0', () => { expect(Object.is(paise(-0), 0)).toBe(true); });
test('operations', () => {
  expect(addMoney(paise(10000000), paise(-300000))).toBe(9700000); // T-02: Bank ₹1,00,000 − ₹3,000
  expect(subtractMoney(paise(0), paise(1840000))).toBe(-1840000);   // T-15 owed card
  expect(negateMoney(paise(5))).toBe(-5);
  expect(absMoney(paise(-1840000))).toBe(1840000);
  expect(sumMoney([])).toBe(ZERO_MONEY);
  expect(compareMoney(paise(1), paise(2))).toBe(-1);
});
test('overflow past MAX_SAFE_INTEGER throws', () => {
  expect(() => addMoney(paise(Number.MAX_SAFE_INTEGER), paise(1))).toThrow(MoneyIntegrityError);
  expect(() => sumMoney([paise(Number.MAX_SAFE_INTEGER), paise(1)])).toThrow(MoneyIntegrityError);
});
test('T-94: sum of 10,000 random amounts equals the exact integer total', () => {
  // Inline mulberry32 (Task 11 body) seeded 0x51664a58; amounts = 1 + floor(r() * 10_000_000) paise.
  const amounts = Array.from({ length: 10_000 }, () => paise(1 + Math.floor(rnd() * 10_000_000)));
  const exact = amounts.reduce((t, a) => t + BigInt(a), 0n);
  expect(BigInt(sumMoney(amounts))).toBe(exact);
});
```

- [ ] **Step 2: Run to verify it fails.** Run: `cd code && npx jest src/domain/__tests__/money`. Expected: FAIL, `Cannot find module '../money'`.
- [ ] **Step 3: Implement the `Produces` list in `code/src/domain/money.ts`.** Every function checks its result with `Number.isSafeInteger` and throws `MoneyIntegrityError` (message names INV-15, never the value). `paise` normalises `-0` to `0`.
- [ ] **Step 4: Run to verify it passes.** Same command. Expected: PASS.
- [ ] **Step 5: C1-C3.** Stage `code/src/domain/money.ts`, its test.
- [ ] **Step 6: C4.** Message: `Add Money type with INV-15 assertions and T-94 (Phase 1 T03)`.

---

### Task 4: Entity types, `Result`, `DomainError`, time ports, default categories — inline

**Files:**
- Create: `code/src/domain/result.ts`, `code/src/domain/errors.ts`, `code/src/domain/time.ts`, `code/src/domain/entities.ts`, `code/src/domain/defaultCategories.ts`
- Test: `code/src/domain/__tests__/time.test.ts`, `code/src/domain/__tests__/errors.test.ts`

**Interfaces:**
- Consumes: `Money` (Task 3).
- Produces:
  - `type Result<T, E = DomainError> = { ok: true; value: T } | { ok: false; error: E }`; `ok<T>(value: T)`; `err<E>(error: E)`.
  - `type DomainError` = union on `type`: `ValidationError { field; rule; message }` · `NotFound { entity; id; rule: 'not_found'; message }` · `ConstraintViolation { rule; message }` · `InvariantViolation { invariant; recordIds: string[]; rule; message }` · `ReferenceInUse { entity; count; rule; message }` · `StorageError { cause: string; rule; message }`. Constructors `validationError(field, rule)`, `notFound(entity, id)`, `constraintViolation(rule)`, `invariantViolation(invariant, recordIds)`, `storageError(rule, cause?)`. A message is a plain sentence with no ID, amount or invariant code. Messages come from one table `ERROR_MESSAGES: Record<string, string>` in `errors.ts`. (`InsufficientData` and `ImportError` arrive with Phases 4 and 7.)
  - `type IsoDate = string; type HhMm = string; type IsoTimestamp = string`; `interface Clock { today(): IsoDate; nowTime(): HhMm; nowTimestamp(): IsoTimestamp }`; `type IdGenerator = () => string`; `isValidIsoDate(s: string): boolean` (a real calendar date, years 1900-2999); `isValidHhMm(s: string): boolean` (`00:00`-`23:59`); `isValidTimestamp(s: string): boolean`.
  - `type AccountId = string` (likewise `CategoryId`, `TransactionId`, `PayeeId`); `AccountClass = 'asset' | 'owed' | 'system'`; `AccountSubtype = 'cash' | 'bank' | 'upi_wallet' | 'savings' | 'card' | 'loan' | 'system'`; `interface Account { id; name; icon; class; subtype; countsAsAvailable: boolean; dueDay: number | null; isSystem: boolean; isArchived: boolean; isPrivate: boolean; sortOrder: number; createdAt; updatedAt }`; `CategoryKind = 'in' | 'out'`; `interface Category { id; name; icon; kind; essentialDefault: boolean; repeatingDefault: boolean; isSystem: boolean; sortOrder: number; createdAt; updatedAt }`; `TransactionKind = 'out' | 'in' | 'move' | 'back' | 'correction' | 'start'`; `interface Transaction { id; kind; amount: Money; date: IsoDate; time: HhMm | null; fromAccountId: AccountId | null; toAccountId: AccountId | null; categoryId: CategoryId | null; payeeId: PayeeId | null; note: string | null; essential: boolean | null; repeating: boolean | null; backOfId: TransactionId | null; commitmentId: string | null; groupId: string | null; outsideLabel: string | null; excludeFromTypical: boolean; createdAt; updatedAt }`; `SYSTEM_IDS = { startingBalance: 'starting_balance', outside: 'outside', interest: 'interest', notRecorded: 'not_recorded' } as const`.
  - `DEFAULT_CATEGORIES: readonly { name: string; kind: CategoryKind; essentialDefault: boolean; repeatingDefault: boolean }[]`, in doc 03 §2 order: out Food & Groceries (E), Eating Out, Transport, Home & Rent (E, R), Bills & Utilities (E, R), Health (E), Shopping, Entertainment, Subscriptions (R), Family & Gifts, EMI & Loans (E, R), Other; in Salary, Other Income (BD-20, BD-21).

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests**

```ts
test.each(['2026-08-16', '2024-02-29', '2026-12-31'])('%s is a valid date', (d) => expect(isValidIsoDate(d)).toBe(true));
test.each(['2026-02-30', '2026-13-01', '2025-02-29', '2026-8-1', '2026-08-16T00:00'])('%s is not', (d) => expect(isValidIsoDate(d)).toBe(false));
test.each(['00:00', '23:59'])('%s is a valid time', (t) => expect(isValidHhMm(t)).toBe(true));
test.each(['24:00', '29:59', '9:30', '12:60'])('%s is not', (t) => expect(isValidHhMm(t)).toBe(false));
test('every DomainError has a non-empty message and no digits', () => {
  for (const e of [validationError('amount', 'amount_positive'), constraintViolation('self_transfer'),
    constraintViolation('loan_deferred'), notFound('account', 'acc-1'), invariantViolation('INV-01', ['acc-1'])]) {
    expect(e.message.length).toBeGreaterThan(0);
    expect(e.message).not.toMatch(/\d/); // no amounts in messages (doc 20 §3)
  }
});
test('prototype copy is used where it exists', () => {
  expect(constraintViolation('self_transfer').message).toBe('Pick two different accounts');
  expect(validationError('categoryId', 'category_required').message).toBe('Choose a category');
  expect(validationError('amount', 'amount_positive').message).toBe('Enter an amount');
  expect(validationError('name', 'name_taken').message).toBe('That name is taken');
});
```

- [ ] **Step 2: Run to verify it fails.** Run: `cd code && npx jest src/domain/__tests__/time src/domain/__tests__/errors`. Expected: FAIL, module not found.
- [ ] **Step 3: Default category flags (decided: BD-20, BD-21).** Seed the prototype flags (lines 1056-1066): essential = Food & Groceries, Home & Rent, Bills & Utilities, Health, EMI & Loans; repeating = Home & Rent, Bills & Utilities, Subscriptions, EMI & Loans. Income categories carry no flag. Keep "EMI & Loans" (BD-21). Add a test that pins these flags.
- [ ] **Step 4: Write the `Produces` list.** Prototype copy above; other messages are plain sentences with no amount. `date_in_future` has no prototype copy: use "Choose today or an earlier date" and add a Deferred line "copy review for date_in_future at Phase 2".
- [ ] **Step 5: Run to verify it passes.** Same command. Expected: PASS.
- [ ] **Step 6: C1-C3.** Stage the five domain files and two tests.
- [ ] **Step 7: C4.** Message: `Add domain entities, Result, DomainError and time ports (Phase 1 T04)`.

---

### Task 5: `TransactionValidator`, account rules, EX-08 start builder — inline

**Files:**
- Create: `code/src/domain/validation/transactionValidator.ts`, `code/src/domain/validation/accountRules.ts`
- Test: `code/src/domain/validation/__tests__/transactionValidator.test.ts`, `code/src/domain/validation/__tests__/accountRules.test.ts`

**Interfaces:**
- Consumes: Tasks 3, 4.
- Produces:
  - `interface TransactionValidationContext { today: IsoDate; nowTime: HhMm; accounts: ReadonlyMap<AccountId, Account>; categories: ReadonlyMap<CategoryId, Category>; backParent: Transaction | null; refundedSoFar: Money; accountsWithStart: ReadonlySet<AccountId> }`
  - `validateTransaction(tx: Transaction, ctx: TransactionValidationContext): Result<Transaction>`; returns the first failure in the order of the rule table below.
  - `interface NewAccountDraft { name: string; icon: string; subtype: AccountSubtype; countsAsAvailable: boolean; dueDay: number | null; isPrivate: boolean }`
  - `classForSubtype(s: AccountSubtype): AccountClass`; `validateNewAccount(d: NewAccountDraft, activeNames: readonly string[]): Result<NewAccountDraft>` (returns the draft with `name` trimmed and `countsAsAvailable` forced false for owed, T-103); `openingBalanceFor(cls: AccountClass, entered: Money): Money` (owed: the entered owed amount, ≥ 0, becomes negative; asset: unchanged); `buildStartTransaction(a: { account: Account; opening: Money; date: IsoDate; id: TransactionId; at: IsoTimestamp }): Transaction | null`.

**Rule order for `validateTransaction` (rule id → source):**

| # | Rule id (error type) | Rejects | Source |
|---|---|---|---|
| 1 | `amount_positive` (Validation) | amount ≤ 0 | doc 03 §4 |
| 2 | `date_invalid`, `time_invalid` (Validation) | not a calendar date; not `00:00`-`23:59` | Review Focus 1 |
| 3 | `date_in_future` (Validation) | `date > today`, or `date = today` and `time > nowTime` | D-21 |
| 4 | `shape` (Validation) | per-kind from/to/category presence, doc 03 §4 table | doc 03 §4 |
| 5 | `not_found` (NotFound) | an unknown account or category ID | doc 26 §1 |
| 6 | `loan_deferred` (Constraint) | any side is a `loan` account | D-03c, EX-07 |
| 7 | `archive_account_selected` (Constraint) | any side is archived | doc 26 §1 |
| 8 | `system_account` (Constraint) | `starting_balance` outside a `start`; `outside` outside a `move` | doc 03 §4, doc 26 §1 |
| 9 | `self_transfer` (Constraint) | from = to | doc 26 §1, T-78 |
| 10 | `category_kind` (Validation) | `out`/`in` category kind mismatch; `correction` category ≠ `not_recorded` | doc 03 §2 |
| 11 | `flags_out_only` (Validation) | `essential`/`repeating` null on `out` or set on any other kind | INV-12 |
| 12 | `back_parent_missing`, `back_parent_not_out`, `back_exceeds_parent` (Validation) | no parent; parent kind ≠ `out`; `refundedSoFar + amount > parent.amount` | INV-06, T-90 |
| 13 | `start_shape`, `start_duplicate` (Validation) | start whose non-system side is a system account; second start for an account | doc 03 §4 |
| 14 | `outside_label`, `note_length` (Validation) | label without an `outside` side or > 40 chars; note > 200 chars | doc 03 §4 |

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests.** Fixture: doc 22 default preconditions (one bank "Bank" with a `start` of 10000000 paise, default categories), `today = '2026-08-16'`, `nowTime = '12:00'`.

```ts
test('T-02 shape: Spent ₹3,000 Food from Bank is valid', () => {
  expect(validateTransaction(out({ amount: paise(300000), fromAccountId: BANK, categoryId: FOOD }), ctx).ok).toBe(true);
});
test.each([
  ['date_in_future', out({ date: '2026-08-17' })],
  ['date_in_future', out({ date: '2026-08-16', time: '12:01' })],
  ['date_invalid', out({ date: '2026-02-30' })],
  ['time_invalid', out({ time: '24:00' })],
  ['amount_positive', out({ amount: paise(0) })],
  ['shape', out({ toAccountId: CASH })],
  ['self_transfer', move({ fromAccountId: BANK, toAccountId: BANK })],       // T-78
  ['system_account', out({ fromAccountId: 'starting_balance' })],
  ['system_account', out({ fromAccountId: 'outside' })],
  ['loan_deferred', move({ fromAccountId: BANK, toAccountId: LOAN })],
  ['archive_account_selected', out({ fromAccountId: ARCHIVED })],
  ['category_kind', out({ categoryId: SALARY })],
  ['flags_out_only', inTx({ essential: true })],                            // T-91 at the validator
  ['back_parent_missing', back({ backOfId: 'ghost' }), { backParent: null }],            // T-90
  ['back_parent_not_out', back({ backOfId: SALARY_TX.id }), { backParent: SALARY_TX }],
  ['back_exceeds_parent', back({ amount: paise(50000) }, { refundedSoFar: paise(300000) })], // T-08 shape
  ['start_duplicate', start({ toAccountId: BANK })],
  ['outside_label', move({ fromAccountId: BANK, toAccountId: CASH, outsideLabel: 'MF' })],
])('%s', (rule, tx, extra = {}) => {
  const r = validateTransaction(tx, { ...ctx, ...extra });
  expect(r.ok).toBe(false);
  if (!r.ok) expect(r.error.rule).toBe(rule);
});
test('today with time equal to now is valid (D-21 boundary)', () => {
  expect(validateTransaction(out({ date: '2026-08-16', time: '12:00' }), ctx).ok).toBe(true);
});
test('a move to Outside with a label is valid (T-28)', () => {
  expect(validateTransaction(move({ fromAccountId: BANK, toAccountId: 'outside', amount: paise(2000000), outsideLabel: 'Mutual fund' }), ctx).ok).toBe(true);
});
```

`accountRules.test.ts`:

```ts
test('EX-08: non-negative opening runs StartingBalance → account', () => {
  expect(buildStartTransaction({ account: bank, opening: paise(4500000), date: D, id: 'tx-1', at: AT }))
    .toMatchObject({ kind: 'start', fromAccountId: 'starting_balance', toAccountId: bank.id, amount: 4500000, categoryId: null, essential: null });
});
test('EX-08 / T-15: card owed ₹18,400 runs account → StartingBalance with the absolute amount', () => {
  const opening = openingBalanceFor('owed', paise(1840000));
  expect(opening).toBe(-1840000);
  expect(buildStartTransaction({ account: card, opening, date: D, id: 'tx-2', at: AT }))
    .toMatchObject({ fromAccountId: card.id, toAccountId: 'starting_balance', amount: 1840000 });
});
test('EX-08: zero opening writes no start row', () => {
  expect(buildStartTransaction({ account: bank, opening: paise(0), date: D, id: 'tx-3', at: AT })).toBeNull();
});
test.each([
  ['loan_deferred', { subtype: 'loan' }],
  ['due_day_required', { subtype: 'card', dueDay: null }],     // FX-17: required for a new card
  ['due_day_range', { subtype: 'card', dueDay: 32 }],
  ['name_length', { name: '' }],
  ['name_taken', { name: 'bank' }],                            // T-96: case-insensitive vs active 'Bank'
  ['system_account', { subtype: 'system' }],
])('validateNewAccount rejects %s', (rule, patch) => {
  const r = validateNewAccount({ ...draft, ...patch }, ['Bank']);
  expect(r.ok).toBe(false);
  if (!r.ok) expect(r.error.rule).toBe(rule);
});
test('name is trimmed and owed accounts never count as available (T-103)', () => {
  const r = validateNewAccount({ ...draft, name: ' Card ', subtype: 'card', dueDay: 20, countsAsAvailable: true }, []);
  expect(r.ok && r.value).toMatchObject({ name: 'Card', countsAsAvailable: false });
});
```

- [ ] **Step 2: Run to verify it fails.** Run: `cd code && npx jest src/domain/validation`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement the `Produces` list.** One function per row of the rule table, run in order. Trimming account names is this plan's call (`ck_accounts_name` demands `name = trim(name)`); record it in the task log.
- [ ] **Step 4: Run to verify it passes.** Same command. Expected: PASS.
- [ ] **Step 5: C1-C3.** Stage `code/src/domain/validation/`.
- [ ] **Step 6: C4.** Message: `Add TransactionValidator, account rules and EX-08 start builder (Phase 1 T05)`.

---

### Task 6: `BalanceCalculator` (INV-01) and `InvariantAsserter` — dispatch (worker, sonnet)

**Files:**
- Create: `code/src/domain/balance.ts`, `code/src/domain/invariants.ts`
- Test: `code/src/domain/__tests__/balance.test.ts`, `code/src/domain/__tests__/invariants.test.ts`

**Interfaces:**
- Consumes: Tasks 3, 4.
- Produces:
  - `balanceOf(accountId: AccountId, txs: readonly Transaction[]): Money` = Σ amount where `toAccountId = id` − Σ amount where `fromAccountId = id` (doc 05 INV-01, every kind, system accounts included).
  - `balanceDeltas(txs: readonly Transaction[]): ReadonlyMap<AccountId, Money>`.
  - `type InvariantId = 'INV-01' | 'INV-06' | 'INV-10' | 'INV-11' | 'INV-12' | 'INV-15'`; `interface InvariantFailure { invariant: InvariantId; recordIds: string[] }` (IDs only; no amounts).
  - `assertBalanceIdentity(accountId: AccountId, before: Money, delta: Money, after: Money): InvariantFailure | null`.
  - `checkRows(rows: readonly Transaction[], ledger: readonly Transaction[]): InvariantFailure[]`: INV-06 (Σ back of a parent ≤ parent), INV-10 (a `start` has `starting_balance` on exactly one side; `starting_balance` appears in no other kind), INV-11 (every `backOfId` names a row in `ledger`), INV-12 (flags iff `out`), INV-15 (every amount a safe integer > 0).
  - `checkLedger(accounts: readonly Account[], txs: readonly Transaction[]): InvariantFailure[]`: `checkRows(txs, txs)`, plus INV-11 (every account ID in a row exists in `accounts`) and INV-01 (the derived balance of every account, system accounts included, is a safe integer).
  - Later phases add: INV-02, 03, 04, 05 (Phase 3), INV-07 (deferred, D-03c), INV-08 (Phase 5), INV-09, 16 (Phase 3), INV-13 (Phase 4), INV-14 (architecture, doc 15 test in Phase 8), INV-17 (Phase 6).

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests**

```ts
test('T-02 / T-04 / T-19 balances', () => {
  const txs = [start(BANK, 10000000), out(BANK, 300000), out(CARD, 300000), move(BANK, CARD, 300000), move(BANK, CASH, 500000)];
  expect(balanceOf(BANK, txs)).toBe(10000000 - 300000 - 300000 - 500000);
  expect(balanceOf(CARD, txs)).toBe(0);           // T-04: owed 0 after payment
  expect(balanceOf(CASH, txs)).toBe(500000);      // T-19
  expect(balanceOf('starting_balance', txs)).toBe(-10000000);
});
test('T-15: card start of 1840000 to StartingBalance gives -1840000', () => {
  expect(balanceOf(CARD, [startOwed(CARD, 1840000)])).toBe(-1840000);
});
test('property: Σ all balances = Σ(in, back, correction-to) − Σ(out, correction-from), 500 random ledgers', () => {
  // mulberry32 seeded 0x51664a58; random valid rows across 4 accounts + both system accounts.
  for (const ledger of ledgers) expect(sumOfAllBalances(ledger)).toBe(independentNet(ledger));
});
test('assertBalanceIdentity flags drift with IDs only', () => {
  expect(assertBalanceIdentity(BANK, paise(100), paise(-30), paise(70))).toBeNull();
  expect(assertBalanceIdentity(BANK, paise(100), paise(-30), paise(71))).toEqual({ invariant: 'INV-01', recordIds: [BANK] });
});
test.each([
  ['INV-06', [parentOut('p', 300000), back('b1', 'p', 200000), back('b2', 'p', 200000)]],
  ['INV-10', [{ ...out(BANK, 100), fromAccountId: 'starting_balance' }]],
  ['INV-11', [back('b', 'ghost', 100)]],
  ['INV-12', [{ ...inTx(BANK, 100), essential: true }]],
  ['INV-15', [{ ...out(BANK, 100), amount: 1.5 as Money }]],
])('checkRows reports %s', (inv, rows) => {
  expect(checkRows(rows, rows).map((f) => f.invariant)).toContain(inv);
});
```

- [ ] **Step 2: Run to verify it fails.** Run: `cd code && npx jest src/domain/__tests__/balance src/domain/__tests__/invariants`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement the `Produces` list** using only `money.ts` operations.
- [ ] **Step 4: Run to verify it passes.** Same command. Expected: PASS.
- [ ] **Step 5: C1-C3.** Stage both files and tests.
- [ ] **Step 6: C4.** Message: `Add BalanceCalculator and InvariantAsserter (Phase 1 T06)`.

---

### Task 7: `SqlDatabase` port, `node:sqlite` adapter, first-open bootstrap — inline

**Files:**
- Create: `code/src/data/sqlite/sqlDatabase.ts`, `code/src/data/sqlite/pragmas.ts`, `code/src/data/sqlite/nodeSqliteDatabase.ts`, `code/src/data/bootstrap.ts`
- Test: `code/src/data/sqlite/__tests__/nodeSqliteDatabase.test.ts`, `code/src/data/__tests__/bootstrap.test.ts`

**Interfaces:**
- Consumes: Task 1 (`SCHEMA_V1_STATEMENTS`, `systemSeedStatements`), Task 4 (`Clock`, `IdGenerator`, `Result`, `storageError`, `DEFAULT_CATEGORIES`).
- Produces:
  - `type SqlValue = string | number | null`; `interface SqlExecutor { exec(sql: string): Promise<void>; run(sql: string, params?: readonly SqlValue[]): Promise<{ changes: number }>; get<R>(sql: string, params?: readonly SqlValue[]): Promise<R | undefined>; all<R>(sql: string, params?: readonly SqlValue[]): Promise<R[]> }`; `interface SqlDatabase extends SqlExecutor { transaction<T>(fn: (tx: SqlExecutor) => Promise<T>): Promise<T>; close(): Promise<void> }`. `transaction` runs `BEGIN IMMEDIATE`, then `COMMIT`, or `ROLLBACK` and rethrow.
  - `CONNECTION_PRAGMAS: readonly string[] = ['PRAGMA foreign_keys = ON', 'PRAGMA journal_mode = WAL', 'PRAGMA synchronous = FULL', 'PRAGMA busy_timeout = 5000']`.
  - `openNodeSqliteDatabase(path: string): SqlDatabase` (applies `CONNECTION_PRAGMAS`; returns rows as plain objects, not null-prototype objects).
  - `initializeDatabase(db: SqlDatabase, deps: { clock: Clock; newId: IdGenerator }): Promise<Result<{ created: boolean }>>`. On an empty file, in one transaction: schema v1, the four system rows (`at = clock.nowTimestamp()`), `app_meta (id 1, schema_version 1, install_id newId(), canonical_version 0)`, `preferences (id 1)` with DDL defaults, and `DEFAULT_CATEGORIES` with `newId()` IDs and `sort_order` 1..14 in list order. On an existing file: read `app_meta.schema_version`; above 1 returns `StorageError` rule `newer_schema`, message "This data was created by a newer version of the app" (doc 14 §4).

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests**

```ts
/** @jest-environment node */
test('pragmas on a file database (WAL needs a file; :memory: reports "memory")', async () => {
  const db = openNodeSqliteDatabase(join(mkdtempSync(join(tmpdir(), 'pf-')), 'a.db'));
  expect(await db.get('PRAGMA foreign_keys')).toEqual({ foreign_keys: 1 });
  expect(await db.get('PRAGMA journal_mode')).toEqual({ journal_mode: 'wal' });
  expect(await db.get('PRAGMA synchronous')).toEqual({ synchronous: 2 }); // FULL
  expect(await db.get('PRAGMA busy_timeout')).toEqual({ timeout: 5000 }); // key as SQLite names it; the value is fixed
});
test('transaction rolls back on throw', async () => {
  // create table t; await expect(db.transaction(async (tx) => { await tx.run('INSERT ...'); throw new Error('x'); })).rejects.toThrow('x');
  expect(await db.all('SELECT * FROM t')).toEqual([]);
});
test('bootstrap seeds a fresh database once', async () => {
  const db = openNodeSqliteDatabase(':memory:');
  expect(await initializeDatabase(db, deps)).toEqual({ ok: true, value: { created: true } });
  expect(await initializeDatabase(db, deps)).toEqual({ ok: true, value: { created: false } });
  expect(await db.get('SELECT schema_version, canonical_version, length(install_id) AS n FROM app_meta'))
    .toEqual({ schema_version: 1, canonical_version: 0, n: 36 });
  expect(await db.get('SELECT decimals, month_start_day, theme, palette FROM preferences'))
    .toEqual({ decimals: 2, month_start_day: 1, theme: 'light', palette: 'sage' });
  expect((await db.all('SELECT name FROM categories WHERE is_system = 0 ORDER BY sort_order')).map((r: any) => r.name))
    .toEqual(DEFAULT_CATEGORIES.map((c) => c.name));
  expect(await db.get('SELECT COUNT(*) AS n FROM accounts')).toEqual({ n: 2 });
});
test('a newer schema is refused (doc 14 §4)', async () => {
  // after init: UPDATE app_meta SET schema_version = 2
  const r = await initializeDatabase(db, deps);
  expect(r.ok === false && r.error.rule).toBe('newer_schema');
});
```

- [ ] **Step 2: Run to verify it fails.** Run: `cd code && npx jest src/data/sqlite src/data/__tests__/bootstrap`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement the port, the pragma list, the adapter and `initializeDatabase`.** The adapter wraps `DatabaseSync` (`prepare(...).run/get/all`) in resolved promises and spreads each row into a plain object.
- [ ] **Step 4: Run to verify it passes.** Same command. Expected: PASS.
- [ ] **Step 5: C1-C3.** Stage the four files and two tests.
- [ ] **Step 6: C4.** Message: `Add SqlDatabase port, node:sqlite adapter and schema bootstrap (Phase 1 T07)`.

---

### Task 8: Repositories and the canonical dump — dispatch (worker, sonnet)

**Files:**
- Create: `code/src/data/repositories/accountRepository.ts`, `categoryRepository.ts`, `transactionRepository.ts`, `metaRepository.ts`, `diagnosticsRepository.ts`, `code/src/data/dump.ts`
- Test: `code/src/data/repositories/__tests__/repositories.test.ts`, `code/src/data/__tests__/dump.test.ts`

**Why these five:** accounts, categories and transactions are Phase 1 scope. `app_meta` carries `canonical_version` (doc 15 §4) and `schema_version`. `diagnostics_log` records invariant failures (doc 05 intro). Payees wait for Phase 2 (`RecordTransactionCommand` has no `payeeName` in Phase 1). Preferences wait for the first reader (Phase 2). Commitments, limits, balance checks and rollups wait for Phases 3-5 and 8.

**Interfaces:**
- Consumes: Task 4 entities, Task 3 `paise`, Task 7 `SqlExecutor`.
- Produces (each a factory over an executor, so the same code runs inside a write transaction):
  - `accountRepository(ex: SqlExecutor): { insert(a: Account): Promise<void>; getById(id): Promise<Account | null>; listAll(): Promise<Account[]>; listActiveUser(): Promise<Account[]> /* not system, not archived, by sort_order */; activeNames(): Promise<string[]>; nextSortOrder(): Promise<number> }`
  - `categoryRepository(ex): { insert(c: Category): Promise<void>; getById(id): Promise<Category | null>; list(f?: { kind?: CategoryKind; includeSystem?: boolean }): Promise<Category[]> }`
  - `transactionRepository(ex): { insert(t: Transaction): Promise<void>; getById(id): Promise<Transaction | null>; listTouching(ids: readonly AccountId[]): Promise<Transaction[]>; listBacksOf(parentId): Promise<Transaction[]>; listAll(): Promise<Transaction[]>; accountIdsWithStart(): Promise<Set<AccountId>> }`
  - `metaRepository(ex): { schemaVersion(): Promise<number>; canonicalVersion(): Promise<number>; bumpCanonicalVersion(): Promise<number> }`
  - `diagnosticsRepository(ex): { log(e: { loggedAt: IsoTimestamp; event: 'invariant_failure' | 'startup_check_failure' | 'timing'; rule: string; tableName: string | null; recordId: string | null; durationMs: number | null }): Promise<void> }`
  - `DUMP_TABLES = ['accounts', 'categories', 'payees', 'transactions', 'commitments', 'commitment_amount_history', 'commitment_occurrences', 'spending_limits', 'balance_checks', 'preferences', 'app_meta']` (excludes `monthly_rollups`, a cache, and `diagnostics_log`, a local log); `canonicalDump(ex: SqlExecutor): Promise<string>`: for each table in that order, rows `ORDER BY id`, columns in `PRAGMA table_info` order, one line per row `<table>\t<JSON.stringify(values)>`, joined by `\n`, with a trailing `\n`.
- Mapping rules: `0/1` ↔ `boolean`; NULL ↔ `null`; `amount_paise` → `paise(value)` (so a REAL read back throws `MoneyIntegrityError`); snake_case ↔ camelCase. Every query is parameterised (doc 30 §19).

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests**

```ts
/** @jest-environment node */
test('round-trips an account, a category and an out transaction exactly', async () => {
  await accountRepository(db).insert(bank);
  await transactionRepository(db).insert(spend3000);   // T-02 values: 300000 paise, Food, Bank, 2026-08-16
  expect(await accountRepository(db).getById(bank.id)).toEqual(bank);
  expect(await transactionRepository(db).getById(spend3000.id)).toEqual(spend3000);
});
test('listActiveUser hides system and archived accounts', async () => {
  expect((await accountRepository(db).listActiveUser()).map((a) => a.id)).toEqual([bank.id]);
});
test('a REAL amount smuggled in out of band throws INV-15 on read', async () => {
  await db.exec('PRAGMA ignore_check_constraints = ON');
  await db.run('UPDATE transactions SET amount_paise = 1.5 WHERE id = ?', [spend3000.id]);
  await expect(transactionRepository(db).getById(spend3000.id)).rejects.toThrow(MoneyIntegrityError);
});
test('bumpCanonicalVersion increments by one', async () => {
  expect(await metaRepository(db).bumpCanonicalVersion()).toBe(1);
  expect(await metaRepository(db).canonicalVersion()).toBe(1);
});
test('canonicalDump is order-independent', async () => {
  // Insert the same rows into two databases in opposite orders.
  expect(await canonicalDump(dbA)).toBe(await canonicalDump(dbB));
  expect((await canonicalDump(dbA)).startsWith('accounts\t')).toBe(true);
});
```

- [ ] **Step 2: Run to verify it fails.** Run: `cd code && npx jest src/data/repositories src/data/__tests__/dump`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement the five repositories and `canonicalDump`** with the mapping rules above.
- [ ] **Step 4: Run to verify it passes.** Same command. Expected: PASS.
- [ ] **Step 5: C1-C3.** Stage `code/src/data/repositories/`, `code/src/data/dump.ts`, tests.
- [ ] **Step 6: C4.** Message: `Add account, category, transaction, meta and diagnostics repositories (Phase 1 T08)`.

---

### Task 9: Single writer, atomic write, post-write INV-01, `canonical_version` — inline

**Files:**
- Create: `code/src/data/writeQueue.ts`, `code/src/data/writer.ts`
- Test: `code/src/data/__tests__/writeQueue.test.ts`, `code/src/data/__tests__/writer.test.ts`

The writer lives in `data/` because it issues SQL (`BEGIN`, `COMMIT`, the version bump). Application services own *which* rows a use case writes. The writer owns *how* they are committed (doc 25 §4, rule 2).

**Interfaces:**
- Consumes: Task 6 (`balanceOf`, `balanceDeltas`, `assertBalanceIdentity`, `checkRows`), Task 7 (`SqlDatabase`), Task 8 (repositories), Task 4 (`Clock`, `invariantViolation`, `storageError`).
- Produces:
  - `createWriteQueue(): { enqueue<T>(job: () => Promise<T>): Promise<T> }`. Jobs run one at a time in call order. A rejected job does not block later jobs.
  - `interface WritePlan { touchedAccountIds: readonly AccountId[]; insertedTransactions: readonly Transaction[] }`; `interface WriteOutcome<T> { value: T; assertedAccountIds: AccountId[]; canonicalVersion: number }`.
  - `interface Writer { write<T>(plan: WritePlan, fn: (tx: SqlExecutor) => Promise<T>): Promise<Result<WriteOutcome<T>>> }`; `createWriter(db: SqlDatabase, deps: { clock: Clock }): Writer`.
- `write` algorithm (one queue slot):

```
enqueue:
  try db.transaction(tx =>
    before[a] = balanceOf(a, txRepo(tx).listTouching([a]))   for a in touched
    value = fn(tx)
    ledgerRows = txRepo(tx).listTouching(touched)
    for a: after[a] = balanceOf(a, ledgerRows); delta[a] = balanceDeltas(plan.insertedTransactions)[a] ?? 0
           f = assertBalanceIdentity(a, before[a], delta[a], after[a]); if f: throw InvariantAbort(f)
    ledger = ledgerRows + (for each inserted back: its parent (getById) and all its backs (listBacksOf))   // a parent may sit on another account
    rowFailures = checkRows(plan.insertedTransactions, ledger); if any: throw InvariantAbort(first)
    version = metaRepo(tx).bumpCanonicalVersion()        // every write bumps (doc 26 "Writes always bump")
    return { value, assertedAccountIds: touched, canonicalVersion: version })
  catch InvariantAbort f:           // the transaction is already rolled back
    diagnosticsRepo(db).log({ event: 'invariant_failure', rule: f.invariant, tableName: 'accounts' or 'transactions',
                              recordId: f.recordIds[0], loggedAt: clock.nowTimestamp(), durationMs: null })
    return err(invariantViolation(f.invariant, f.recordIds))
  catch other e: return err(storageError('write_failed', <SQLite message, which names the constraint, never a value>))
```

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests**

```ts
/** @jest-environment node */
test('queue runs jobs one at a time, in call order, and survives a rejection', async () => {
  const log: string[] = [];
  const q = createWriteQueue();
  const job = (n: string, fail = false) => q.enqueue(async () => { log.push(`start ${n}`); await tick(); log.push(`end ${n}`); if (fail) throw new Error(n); });
  await Promise.allSettled([job('a'), job('b', true), job('c')]);
  expect(log).toEqual(['start a', 'end a', 'start b', 'end b', 'start c', 'end c']);
});
test('a valid write commits, asserts touched accounts and bumps canonical_version', async () => {
  const r = await writer.write({ touchedAccountIds: [BANK], insertedTransactions: [spend3000] },
    (tx) => transactionRepository(tx).insert(spend3000));
  expect(r).toEqual({ ok: true, value: { value: undefined, assertedAccountIds: [BANK], canonicalVersion: 1 } });
});
test('Review Focus 3: two writes fired together both commit', async () => {
  const [a, b] = await Promise.all([writer.write(planFor(t1), ins(t1)), writer.write(planFor(t2), ins(t2))]);
  expect(a.ok && b.ok).toBe(true);
  expect(await metaRepository(db).canonicalVersion()).toBe(2);
});
test('T-86 fault injection / Review Focus 4: a row that differs from the plan rolls back and logs IDs only', async () => {
  const declared = { ...spend3000 };                                // 300000 paise
  const actual = { ...spend3000, amount: paise(310000) };           // what the faulty path writes
  const r = await writer.write({ touchedAccountIds: [BANK], insertedTransactions: [declared] },
    (tx) => transactionRepository(tx).insert(actual));
  expect(r.ok === false && r.error).toMatchObject({ type: 'InvariantViolation', invariant: 'INV-01', recordIds: [BANK] });
  expect(await transactionRepository(db).getById(spend3000.id)).toBeNull();
  expect(await metaRepository(db).canonicalVersion()).toBe(0);
  expect(await db.all('SELECT event, rule, record_id FROM diagnostics_log'))
    .toEqual([{ event: 'invariant_failure', rule: 'INV-01', record_id: BANK }]);
});
test('a CHECK failure inside fn returns StorageError and rolls back', async () => {
  const r = await writer.write(planFor(badFlags), ins(badFlags)); // in with essential = true
  expect(r.ok === false && r.error.type).toBe('StorageError');
  expect(await metaRepository(db).canonicalVersion()).toBe(0);
});
```

- [ ] **Step 2: Run to verify it fails.** Run: `cd code && npx jest src/data/__tests__/write`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement `createWriteQueue` and `createWriter`** per the algorithm.
- [ ] **Step 4: Run to verify it passes.** Same command. Expected: PASS.
- [ ] **Step 5: C1-C3.** Stage both files and tests.
- [ ] **Step 6: C4.** Message: `Add single-writer queue with post-write INV-01 assertion (Phase 1 T09)`.

---

### Task 10: Application services — inline

**Files:**
- Create: `code/src/application/transactionService.ts`, `accountService.ts`, `categoryService.ts`, `systemClock.ts`, `createServices.ts`
- Test: `code/src/application/__tests__/services.test.ts`, `code/src/application/__tests__/systemClock.test.ts`

**Interfaces:**
- Consumes: Tasks 4-9.
- Produces:
  - `interface RecordTransactionCommand { chip: 'Spent' | 'Received' | 'Moved'; amount: Money; date: IsoDate; time?: HhMm; accountId: AccountId; destinationAccountId?: AccountId; categoryId?: CategoryId; note?: string; essential?: boolean; repeating?: boolean; outsideLabel?: string }` (doc 26 §1 minus `payeeName` (Phase 2) and `interestAmount` (deferred, D-03c)). Chip mapping: Spent → `out` from `accountId`; Received → `in` to `accountId`; Moved → `move` from `accountId` to `destinationAccountId`. For `out`, a missing `essential`/`repeating` takes the category default (doc 03 §4).
  - `TransactionService { record(cmd): Promise<Result<TransactionId>>; get(id): Promise<Result<Transaction>> }`. `record` loads the validation context, builds the row (`newId()`, `createdAt = updatedAt = clock.nowTimestamp()`), runs `validateTransaction`, then `writer.write`.
  - `interface CreateAccountCommand { name: string; icon?: string; subtype: AccountSubtype; openingBalance: Money /* owed: the amount owed, ≥ 0 */; dueDay?: number; countsAsAvailable?: boolean; isPrivate?: boolean }`; `AccountService { create(cmd): Promise<Result<AccountId>>; listActive(): Promise<Account[]>; balance(id): Promise<Result<Money>> }`. `create` writes the account and its `start` (dated `clock.today()`) in one write, touching the account and `starting_balance` (doc 26 §2).
  - `CategoryService { list(f?: { kind?: CategoryKind; includeSystem?: boolean }): Promise<Category[]> }`.
  - `createSystemClock(now: () => Date = () => new Date()): Clock` (local calendar fields plus the local offset, for example `+05:30`).
  - `interface AppServices { transactions: TransactionService; accounts: AccountService; categories: CategoryService }`; `createServices(deps: { db: SqlDatabase; clock: Clock; newId: IdGenerator; writer?: Writer }): Promise<Result<AppServices>>` (runs `initializeDatabase`; `writer` defaults to `createWriter(db, { clock })`, so all services share one queue; Task 12 adds startup checks).
- AccountService and CategoryService exist in Phase 1 only because `record()` needs an account and a category to write into. Phase 2 consumes them as they are.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests** (node:sqlite `:memory:`, fixed clock `2026-08-16T12:00:00+05:30`, counter IDs; test helper `unwrap(r)` returns `r.value` or fails the test)

```ts
/** @jest-environment node */
test('doc 28 done-when: a transaction can be written and read back (T-02)', async () => {
  const bank = await s.accounts.create({ name: 'Bank', subtype: 'bank', openingBalance: paise(10000000) });
  const food = (await s.categories.list({ kind: 'out' })).find((c) => c.name === 'Food & Groceries')!;
  const id = await s.transactions.record({ chip: 'Spent', amount: paise(300000), date: '2026-08-16', accountId: unwrap(bank), categoryId: food.id });
  expect(await s.transactions.get(unwrap(id))).toMatchObject({ ok: true, value: { kind: 'out', amount: 300000,
    fromAccountId: unwrap(bank), toAccountId: null, categoryId: food.id, essential: true, repeating: false } });
  expect(await s.accounts.balance(unwrap(bank))).toEqual({ ok: true, value: 9700000 });
});
test('T-15: card owed ₹18,400, due day 20 → balance -1840000', async () => {
  const card = await s.accounts.create({ name: 'Card', subtype: 'card', openingBalance: paise(1840000), dueDay: 20 });
  expect(await s.accounts.balance(unwrap(card))).toEqual({ ok: true, value: -1840000 });
});
test('T-19: Moved ₹5,000 Bank→Cash', async () => { /* Bank 9500000, Cash 500000 */ });
test('zero opening writes no start row (EX-08)', async () => { /* listTouching(cash) is [] */ });
test('loan account is rejected (D-03c)', async () => {
  expect(await s.accounts.create({ name: 'Home loan', subtype: 'loan', openingBalance: paise(0) }))
    .toMatchObject({ ok: false, error: { rule: 'loan_deferred' } });
});
test('self transfer is rejected with prototype copy (T-78)', async () => {
  expect(await s.transactions.record({ chip: 'Moved', amount: paise(100), date: '2026-08-16', accountId: bank, destinationAccountId: bank }))
    .toMatchObject({ ok: false, error: { rule: 'self_transfer', message: 'Pick two different accounts' } });
});
test('T-96: duplicate active name, case-insensitive', async () => { /* 'bank' after 'Bank' → rule name_taken */ });
```

`systemClock.test.ts` (Review Focus 2):

```ts
test('00:30 IST is still the IST date, not the UTC date', () => {
  process.env.TZ = 'Asia/Kolkata';
  const c = createSystemClock(() => new Date('2026-08-15T19:00:00Z'));   // 2026-08-16 00:30 IST
  expect(c.today()).toBe('2026-08-16');
  expect(c.nowTime()).toBe('00:30');
  expect(c.nowTimestamp()).toBe('2026-08-16T00:30:00+05:30');
});
```

- [ ] **Step 2: Run to verify it fails.** Run: `cd code && npx jest src/application`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement the `Produces` list.** If `process.env.TZ` does not take effect on Windows, record that and run the test with `TZ=Asia/Kolkata` set in `scripts/check.js` and the `test` script.
- [ ] **Step 4: Run to verify it passes.** Same command. Expected: PASS.
- [ ] **Step 5: C1-C3.** Stage `code/src/application/`.
- [ ] **Step 6: C4.** Message: `Add TransactionService.record and minimal account and category services (Phase 1 T10)`.

---

### Task 11: Deterministic generators D-01 and D-02, manifests, T-93 — dispatch (worker, sonnet, high effort)

**Files:**
- Create: `code/src/testfixtures/prng.ts`, `ids.ts`, `clock.ts`, `hash.ts`, `dataset.ts`, `d01.ts`, `d02.ts`, `load.ts`
- Test: `code/src/testfixtures/__tests__/prng.test.ts`, `code/src/testfixtures/__tests__/datasets.test.ts`

**Interfaces:**
- Consumes: Tasks 3, 4, 5 (`validateTransaction`), 7, 8 (`canonicalDump`), 9 (`createWriter`, `Writer`), 10 (`createServices` with its `writer` option).
- Produces:
  - `fnv1a32(s: string): number` (string → seed; this plan's call, logged in the task log); `mulberry32(seed: number): () => number`; `rngFromSeed(s: string): () => number`.
  - `seededIdGenerator(seed: string): IdGenerator` (UUIDv4: 16 bytes `Math.floor(r() * 256)`, `b[6] = (b[6] & 0x0f) | 0x40`, `b[8] = (b[8] & 0x3f) | 0x80`, lowercase hex `8-4-4-4-12`).
  - `DATASET_SEED = 'pf-tracker-v1'`; `ANCHOR_DATE = '2026-08-16'`; `ANCHOR_TIMESTAMP = '2026-08-16T12:00:00+05:30'`; `testClock(at: IsoTimestamp): Clock & { set(at: IsoTimestamp): void }`.
  - `sha256Hex(s: string): string` (`node:crypto`).
  - `interface GeneratedAccount { name: string; subtype: AccountSubtype; opening: Money; dueDay: number | null; openedOn: IsoDate }`; `interface GeneratedTransaction { ref: string; kind: 'out' | 'in' | 'move' | 'back'; amount: Money; date: IsoDate; from: string | null; to: string | null; category: string | null; backOfRef: string | null }` (accounts and categories by name); `interface Manifest { datasetId: 'D-01' | 'D-02'; transactionCount: number /* excludes start rows */; kindCounts: Record<TransactionKind, number>; balancesByAccount: Record<string, Money>; spentByMonth: Record<string, Money> /* 'YYYY-MM' → Σ out − Σ back */ }`; `interface DatasetSpec { id; accounts: GeneratedAccount[]; transactions: GeneratedTransaction[]; manifest: Manifest }`.
  - `buildD01(): DatasetSpec`; `buildD02(): DatasetSpec`. Streams: amounts `rngFromSeed('pf-tracker-v1:<id>')`, IDs `seededIdGenerator('pf-tracker-v1:<id>:ids')`.
  - `loadDataset(spec: DatasetSpec): Promise<{ db: SqlDatabase; services: AppServices; outcomes: Result<WriteOutcome<unknown>>[]; accountIds: Record<string, AccountId> }>`: opens `:memory:`, creates one `Writer` wrapped in a recorder that appends every `write` result to `outcomes`, passes it to `createServices` with the seeded IDs and `testClock`, creates each account through `AccountService.create` (clock set to `openedOn`), then sets the clock to `ANCHOR_TIMESTAMP` and writes each row in order. `out`/`in`/`move` go through `TransactionService.record`. A `back` (to the parent's account) goes through `validateTransaction` and the same writer directly, because `recordMoneyBack` is Phase 3.
- Generator rules: only `+ - * /`, `Math.floor` and mulberry32. No `Math.exp/log/pow/sin/random` (their last bits vary across engines, which breaks cross-machine determinism). All `time` values are null. Manifests come from the generator's own running integer sums, never from `domain/balance.ts` (doc 23 requirement 3).
- **D-01** (doc 23): account "Bank" (`bank`, opening 4500000, opened 2026-08-14); 6 `out` rows, 2 per day on 2026-08-14, 15, 16; categories Food & Groceries, Eating Out, Transport; ₹50-₹1,500 each; no income.
- **D-02** (doc 23): "Bank" (`bank`, 12000000), "Cash" (`cash`, 300000), "UPI wallet" (`upi_wallet`, 200000), "Card" (`card`, 0, due day 20 per doc 23 requirement 6); all opened 2025-07-01; history 2025-07-01 to 2026-08-16 (13 complete months plus 16 days). Each complete month: Salary 9500000 `in` to Bank on the 1st; Home & Rent 2200000 `out` from Bank on the 3rd; Bills & Utilities ₹1,800-₹2,600 from Bank on the 10th and ₹599 from UPI wallet on the 12th; Subscriptions ₹649 on Card on the 15th; a `move` Bank → Card of the full amount owed on the 20th; two `move` Bank → Cash of ₹2,000-₹5,000 (7th, 21st); two `move` Bank → UPI wallet of ₹1,000-₹3,000 (5th, 18th); 0-2 `back` rows against an earlier Shopping or Eating Out `out` of that month, each ≤ the parent's remainder; discretionary `out` rows (Food & Groceries, Eating Out, Transport, Shopping, Entertainment, Health, Family & Gifts, Other) up to 90 rows a month, paid from Card 40%, UPI wallet 25%, Cash 20%, Bank 15%. A spend that would take Cash or UPI wallet below 0 moves to Card. Amounts are right-skewed (a product of two or three uniforms) and tuned so complete months average ₹52,000-₹64,000 of spending (doc 23: typical ≈ ₹58,000). August 2026 gets `round(90 × 16 / 31) = 46` rows on days 1-16. No commitments (Phase 5) and no payees (Phase 2).

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests**

```ts
/** @jest-environment node */
test('PRNG vectors (computed 2026-11-29 with Node 22.16.0)', () => {
  expect(fnv1a32('pf-tracker-v1')).toBe(1365658200); // 0x51664a58
  const r = rngFromSeed('pf-tracker-v1');
  expect([r(), r(), r()]).toEqual([0.0068783576134592295, 0.8031444456428289, 0.06636252976022661]);
  const ids = seededIdGenerator('pf-tracker-v1');
  expect([ids(), ids()]).toEqual(['01cd1092-7cc3-4968-8f9b-7e294402ae46', '1d24c809-2dfc-4aa4-a208-55abd598c1c3']);
});
test('D-01 shape', () => {
  const d = buildD01();
  expect(d.accounts).toHaveLength(1);
  expect(d.manifest.transactionCount).toBe(6);
  expect(d.manifest.kindCounts.in).toBe(0);
});
test('D-02 shape', () => {
  const d = buildD02();
  expect(d.manifest.transactionCount).toBeGreaterThanOrEqual(1150);
  expect(d.manifest.transactionCount).toBeLessThanOrEqual(1300);
  expect(d.accounts.find((a) => a.subtype === 'card')!.dueDay).toBe(20);
  const complete = Object.entries(d.manifest.spentByMonth).filter(([m]) => m < '2026-08').map(([, v]) => v);
  expect(complete).toHaveLength(13);
  const mean = complete.reduce((t, v) => t + v, 0) / complete.length;
  expect(mean).toBeGreaterThanOrEqual(5200000);
  expect(mean).toBeLessThanOrEqual(6400000);
  expect(d.transactions.every((t) => t.date <= ANCHOR_DATE)).toBe(true);
});
test.each(['D-01', 'D-02'])('%s loads with every write Ok and balances equal the manifest', async (id) => {
  const spec = id === 'D-01' ? buildD01() : buildD02();
  const { services, outcomes, accountIds } = await loadDataset(spec);
  expect(outcomes.filter((o) => !o.ok)).toEqual([]);
  for (const [name, expected] of Object.entries(spec.manifest.balancesByAccount)) {
    expect(await services.accounts.balance(accountIds[name])).toEqual({ ok: true, value: expected });
  }
});
test('T-93: two builds give byte-identical dumps and identical balances', async () => {
  const a = await loadDataset(buildD02()); const b = await loadDataset(buildD02());
  const [da, db2] = [await canonicalDump(a.db), await canonicalDump(b.db)];
  expect(da).toBe(db2);
  expect(sha256Hex(da)).toBe(D02_DUMP_SHA256);   // pinned below
  // also: balances computed twice from a.db are deep-equal
});
```

- [ ] **Step 2: Run to verify it fails.** Run: `cd code && npx jest src/testfixtures`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement `prng.ts`** with this exact body (it determines every dataset):

```ts
export function mulberry32(seed: number): () => number {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function fnv1a32(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h >>> 0;
}
```

- [ ] **Step 4: Implement `ids.ts`, `clock.ts`, `hash.ts`, `dataset.ts`, `d01.ts`, `d02.ts`, `load.ts`** per the rules above.
- [ ] **Step 5: Pin the dump hash.** Run the T-93 test once with `D02_DUMP_SHA256 = ''`. Read the first 20 dump lines and the counts, and check them against the D-02 rules. Then paste the printed hash into the test. Record the hash and the exact transaction count in the task log (C7: never pin a value you have not inspected).
- [ ] **Step 6: Run to verify it passes.** Run: `cd code && npx jest src/testfixtures`. Expected: PASS. Record the suite time.
- [ ] **Step 7: C1-C3.** Stage `code/src/testfixtures/`.
- [ ] **Step 8: C4.** Message: `Add deterministic D-01 and D-02 generators with manifests and T-93 (Phase 1 T11)`.

---

### Task 12: T-86 replay and startup checks — inline

**Files:**
- Create: `code/src/data/startupChecks.ts`
- Modify: `code/src/application/createServices.ts` (run the checks after `initializeDatabase`)
- Test: `code/src/data/__tests__/startupChecks.test.ts`, `code/src/testfixtures/__tests__/t86.test.ts`

**Interfaces:**
- Consumes: Tasks 6, 8, 10, 11.
- Produces: `interface StartupReport { ok: boolean; failures: { check: 'integrity_check' | 'foreign_key_check' | InvariantId; recordIds: string[] }[] }`; `runStartupChecks(db: SqlDatabase, deps: { clock: Clock }): Promise<StartupReport>` runs `PRAGMA integrity_check`, `PRAGMA foreign_key_check`, a type scan (`SELECT id FROM transactions WHERE typeof(amount_paise) <> 'integer' OR amount_paise <= 0` gives INV-15, so a bad row is reported, not thrown), then, only if the scan is clean, `checkLedger(accounts, transactions)` (doc 14 §8 steps 1-3; the `group_id` singleton check waits for loans, D-03c). Each failure is logged as `startup_check_failure` with IDs only. `createServices` returns `StorageError` rule `startup_check_failed` when `ok` is false. The recovery screen (doc 14 §9) is Phase 8.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests**

```ts
/** @jest-environment node */
test('T-86 (Phase 1 form): every D-02 write asserted INV-01 for exactly its touched accounts', async () => {
  const spec = buildD02();
  const { outcomes, accountIds } = await loadDataset(spec);
  expect(outcomes).toHaveLength(spec.accounts.length + spec.manifest.transactionCount);
  outcomes.forEach((o, i) => {
    expect(o.ok).toBe(true);
    if (o.ok) expect([...o.value.assertedAccountIds].sort()).toEqual(expectedTouched(spec, accountIds, i));
  });
  // canonical_version equals outcomes.length
});
// expectedTouched: an account write touches [account, 'starting_balance']; a row touches its non-null from/to account IDs; sorted.
test('a clean D-02 passes the startup checks', async () => {
  const { db } = await loadDataset(buildD02());
  expect(await runStartupChecks(db, { clock })).toEqual({ ok: true, failures: [] });
});
test('T-125: an FK violation written with foreign_keys off is detected', async () => {
  await db.exec('PRAGMA foreign_keys = OFF');
  await db.run("UPDATE transactions SET to_account_id = 'ghost' WHERE kind = 'in'");
  expect((await runStartupChecks(db, { clock })).failures.map((f) => f.check)).toContain('foreign_key_check');
});
test('an over-refund written out of band is detected (INV-06)', async () => {
  // PRAGMA ignore_check_constraints = ON; raise one back above its parent
  expect((await runStartupChecks(db, { clock })).failures.map((f) => f.check)).toContain('INV-06');
});
test('a REAL amount written out of band is reported as INV-15, not thrown', async () => {
  // PRAGMA ignore_check_constraints = ON; UPDATE one amount_paise to 1.5
  expect((await runStartupChecks(db, { clock })).failures.map((f) => f.check)).toContain('INV-15');
});
test('createServices refuses a corrupted database', async () => {
  expect(await createServices({ db, clock, newId })).toMatchObject({ ok: false, error: { rule: 'startup_check_failed' } });
});
```

- [ ] **Step 2: Run to verify it fails.** Run: `cd code && npx jest startupChecks t86`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement `runStartupChecks` and wire it into `createServices`.**
- [ ] **Step 4: Run to verify it passes.** Same command. Expected: PASS.
- [ ] **Step 5: C1-C3.** Stage the new files and `createServices.ts`.
- [ ] **Step 6: C4.** Message: `Add T-86 D-02 replay and startup integrity checks (Phase 1 T12)`.

---

### Task 13: The one money-formatting utility — dispatch (worker, sonnet)

**Files:**
- Create: `code/src/app/format/money.ts`
- Test: `code/src/app/format/__tests__/money.test.ts`

**Interfaces:**
- Consumes: `Money` (Task 3).
- Produces: `formatMoney(amount: Money): string` — `₹` prefixed with no space, Indian grouping, always 2 decimals, negative as U+2212 `−` before `₹` (doc 13 §9). Owed display, the D-13 row signs, the `decimals` preference and abbreviation wait for Phase 2 (G-60 is undecided).

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing test**

```ts
test.each([
  [0, '₹0.00'], [5, '₹0.05'], [99, '₹0.99'], [34000, '₹340.00'],
  [10000000, '₹1,00,000.00'], [123456700, '₹12,34,567.00'], [-120000, '−₹1,200.00'],
  [1234567890123, '₹12,34,56,78,901.23'], [Number.MAX_SAFE_INTEGER, '₹9,00,71,99,25,47,409.91'],
])('formatMoney(%p) = %p', (p, s) => expect(formatMoney(paise(p))).toBe(s));
```

- [ ] **Step 2: Run to verify it fails.** Run: `cd code && npx jest src/app/format`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement `formatMoney`** by slicing `String(Math.abs(amount)).padStart(3, '0')`: the last 2 digits are paise, the last 3 rupee digits form one group, and the remaining digits form pairs. Use no floating-point division and no `Intl`.
- [ ] **Step 4: Run to verify it passes.** Same command. Expected: PASS.
- [ ] **Step 5: C1-C3.** Stage the file and its test.
- [ ] **Step 6: C4.** Message: `Add the single money formatter with Indian grouping (Phase 1 T13)`.

---

### Task 14: `expo-sqlite` adapter, device composition, developer harness — inline

**Files:**
- Create: `code/src/data/sqlite/expoSqliteDatabase.ts`, `code/src/application/deviceServices.ts`, `code/src/app/harness/HarnessScreen.tsx`
- Modify: `code/App.tsx`, `code/__tests__/App.test.tsx`, `code/package.json` (via `npx expo install expo-sqlite`)
- Test: `code/src/app/harness/__tests__/HarnessScreen.test.tsx`

**Interfaces:**
- Consumes: Tasks 7, 10, 12, 13; Task 11 (`testClock`, `seededIdGenerator`, `ANCHOR_TIMESTAMP`) in the test.
- Produces: `openExpoSqliteDatabase(name: string): Promise<SqlDatabase>` (applies `CONNECTION_PRAGMAS`); `createDeviceServices(): Promise<Result<AppServices>>` (expo adapter, `createSystemClock()`, a device `IdGenerator`); `HarnessScreen({ services }: { services: AppServices }): JSX.Element`; `App` shows the heading "Personal Finance Tracker", then "Opening the database…" until `createDeviceServices` resolves, then `HarnessScreen` or the error's `message`.
- Harness behaviour: the button "Record a test expense" ensures an account "Harness bank" (opening `paise(100000)`) exists, records Spent `paise(34000)` today in the first non-system `out` category, then calls `transactions.get(id)` and `accounts.balance(accountId)`. It shows "Read back: out <formatMoney(amount)> on <date>" and "Harness bank balance: <formatMoney(balance)>". The screen does no arithmetic and formats only through `formatMoney`.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Read the Expo SDK 58 `expo-sqlite` docs** (https://docs.expo.dev/versions/v58.0.0/sdk/sqlite/). Note in the task log: the open call, the parameterised `run`/`get`/`all` calls, and the exclusive-transaction API that stops other queries interleaving with a transaction. Also check whether Hermes in RN 0.88 provides `crypto.randomUUID`. If it does not, ask the owner to approve `npx expo install expo-crypto` for the device `IdGenerator`; do not write a `Math.random` UUID.
- [ ] **Step 2: Write the failing tests**

```tsx
/** @jest-environment node */  // drop this line if RNTL needs the jest-expo environment; see Step 4
test('records one transaction through the service and shows it read back', async () => {
  const services = unwrap(await createServices({ db: openNodeSqliteDatabase(':memory:'), clock: testClock(ANCHOR_TIMESTAMP), newId: seededIdGenerator('harness') }));
  await render(<HarnessScreen services={services} />);
  await fireEvent.press(screen.getByRole('button', { name: 'Record a test expense' }));
  expect(await screen.findByText('Read back: out ₹340.00 on 2026-08-16')).toBeOnTheScreen();
  expect(screen.getByText('Harness bank balance: ₹660.00')).toBeOnTheScreen();
});
```

`App.test.tsx`: mock `../src/application/deviceServices`. (a) A never-resolving promise: the heading "Personal Finance Tracker" and "Opening the database…" show. (b) `err(storageError('startup_check_failed'))`: its `message` shows.

- [ ] **Step 3: Run to verify it fails.** Run: `cd code && npx jest src/app/harness __tests__/App`. Expected: FAIL, module not found.
- [ ] **Step 4: Implement.** Run `npx expo install expo-sqlite`. Write the adapter from Step 1's notes, then `createDeviceServices`, `HarnessScreen` and `App.tsx`. If `node:sqlite` cannot load in the jest-expo React Native environment, give the harness test a fake `AppServices` built over the real services' types, and record the reason.
- [ ] **Step 5: Run to verify it passes.** Run: `cd code && npm run check && npx expo-doctor`. Expected: exit 0; expo-doctor reports no issues for `expo-sqlite`.
- [ ] **Step 6: Device smoke test.** Ask the owner to run `npx expo start` and open the app in Expo Go. Tap "Record a test expense" twice. Expected: the second tap reads "Harness bank balance: ₹320.00". Record the result as owner-observed evidence (it is not automated).
- [ ] **Step 7: C1-C3.** Stage the three new files, `App.tsx`, `__tests__/App.test.tsx`, `package.json`, `package-lock.json`.
- [ ] **Step 8: C4.** Message: `Add expo-sqlite adapter and the developer harness (Phase 1 T14)`.

---

## Phase close (docs/build/README.md "Phase end")

1. A subagent reviews the whole phase against this plan and doc 28 Phase 1 "Done when": a transaction can be written and read back (Tasks 10, 14), INV-01 is asserted after every write (Tasks 9, 12), and the boundary checks fail the build if violated (Task 2).
2. `npm run check` passes. Quote the output.
3. The owner signs off; record it in PROGRESS.md. Then write `plans/phase-2.md`.

## Deliberately out of scope

Doc 28 Phase 2 and later · every loan behaviour (D-03c, EX-07) · populating `monthly_rollups` (DDL only) · portability, the migration framework (doc 27) and backups · payees, commitments, limits, balance checks, preferences reads · edit and delete paths · the recovery screen · any UI beyond the harness · a router.

## Deferred (one line each; move to the phase that owns them)

- Phase 2: payee resolution in `record()` (`payeeName`); `PreferencesRepository`; the D-13 sign and owed display in `formatMoney`; copy review for `date_in_future`; G-35 subtype labels; the router decision. If Expo Router is chosen, its route folder `src/app/` collides with the doc 25 `app/` layer, so settle that with the router.
- Phase 3: `recordMoneyBack` (D-02 `back` rows then go through it); INV-02-05, 09, 16 in `InvariantAsserter`.
- Phase 5: D-02's four commitment rows (rent, electricity, phone, streaming). Phase 2: D-02 payees. Re-pin `D02_DUMP_SHA256` on purpose when each lands.
- Phase 8: T-126. No balance is stored, so "out-of-band balance corruption" needs a definition; Phase 1 detects FK, CHECK-bypass, INV-06, INV-10, INV-11, INV-12 and INV-15 corruption.
