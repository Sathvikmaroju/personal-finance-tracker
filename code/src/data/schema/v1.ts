/**
 * Schema v1 for the personal finance tracker: a literal transcription of
 * engineering doc 03 (`docs/engineering/03_Data_Model.md`) into SQLite DDL.
 *
 * Conventions (phase 1 plan, task 1):
 * - Every CHECK is a named CONSTRAINT, so a failure names the rule.
 *   Doc 03 names are used verbatim. Other checks are `<prefix><column>` with the
 *   suffix `_int` (money typeof), `_bool`, `_date` or `_ts`.
 * - Every foreign key states ON DELETE.
 * - No DDL default for `uuid`, `now`, `next` or `derived` values: the repository
 *   supplies those on insert. `sort_order` carries DEFAULT 0.
 * - Column checks come first, in column order; checks that span columns follow.
 */

export const SCHEMA_VERSION = 1;

export type SeedStatement = {
  sql: string;
  params: readonly (string | number | null)[];
};

const DATE_GLOB = '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]';
const TS_GLOB = '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9]*';
const YEAR_GLOB = '[0-9][0-9][0-9][0-9]-*';

const check = (name: string, expr: string): string => `CONSTRAINT ${name} CHECK (${expr})`;
const boolCheck = (prefix: string, col: string): string => check(`${prefix}${col}_bool`, `${col} IN (0, 1)`);
const intCheck = (prefix: string, col: string): string =>
  check(`${prefix}${col}_int`, `typeof(${col}) = 'integer'`);
const tsCheck = (prefix: string, col: string): string => check(`${prefix}${col}_ts`, `${col} GLOB '${TS_GLOB}'`);
const dateCheck = (prefix: string, col: string): string =>
  check(`${prefix}${col}_date`, `${col} GLOB '${DATE_GLOB}'`);
const yearCheck = (name: string, col: string): string =>
  check(name, `${col} IS NULL OR ${col} GLOB '${YEAR_GLOB}'`);
const idCheck = (prefix: string): string => check(`${prefix}id`, 'length(id) > 0');

const table = (name: string, parts: readonly string[]): string =>
  `CREATE TABLE ${name} (\n  ${parts.join(',\n  ')}\n)`;

// 1. accounts
const accounts = table('accounts', [
  'id TEXT NOT NULL PRIMARY KEY',
  'name TEXT NOT NULL',
  `icon TEXT NOT NULL DEFAULT 'wallet'`,
  'class TEXT NOT NULL',
  'subtype TEXT NOT NULL',
  'counts_as_available INTEGER NOT NULL DEFAULT 1',
  'due_day INTEGER',
  'is_system INTEGER NOT NULL DEFAULT 0',
  'is_archived INTEGER NOT NULL DEFAULT 0',
  'is_private INTEGER NOT NULL DEFAULT 0',
  'sort_order INTEGER NOT NULL DEFAULT 0',
  'created_at TEXT NOT NULL',
  'updated_at TEXT NOT NULL',
  idCheck('ck_accounts_'),
  check('ck_accounts_name', 'name = trim(name) AND length(name) BETWEEN 1 AND 40'),
  check('ck_accounts_icon', 'length(icon) > 0'),
  check('ck_accounts_class', `class IN ('asset', 'owed', 'system')`),
  boolCheck('ck_accounts_', 'counts_as_available'),
  boolCheck('ck_accounts_', 'is_system'),
  boolCheck('ck_accounts_', 'is_archived'),
  boolCheck('ck_accounts_', 'is_private'),
  check('ck_accounts_sort_order', 'sort_order >= 0'),
  tsCheck('ck_accounts_', 'created_at'),
  tsCheck('ck_accounts_', 'updated_at'),
  check(
    'ck_accounts_subtype',
    `(class = 'asset' AND subtype IN ('cash', 'bank', 'upi_wallet', 'savings')) ` +
      `OR (class = 'owed' AND subtype IN ('card', 'loan')) ` +
      `OR (class = 'system' AND subtype = 'system')`,
  ),
  check('ck_accounts_available', `counts_as_available = 0 OR class = 'asset'`),
  check('ck_accounts_system', `is_system = (class = 'system')`),
  check('ck_accounts_archived', 'NOT (is_system = 1 AND is_archived = 1)'),
  check('ck_accounts_due_day_range', 'due_day IS NULL OR due_day BETWEEN 1 AND 31'),
  check('ck_accounts_due_day_owed', `due_day IS NULL OR class = 'owed'`),
]);

// 2. categories
const categories = table('categories', [
  'id TEXT NOT NULL PRIMARY KEY',
  'name TEXT NOT NULL',
  `icon TEXT NOT NULL DEFAULT 'tag'`,
  'kind TEXT NOT NULL',
  'essential_default INTEGER NOT NULL DEFAULT 0',
  'repeating_default INTEGER NOT NULL DEFAULT 0',
  'is_system INTEGER NOT NULL DEFAULT 0',
  'sort_order INTEGER NOT NULL DEFAULT 0',
  'created_at TEXT NOT NULL',
  'updated_at TEXT NOT NULL',
  idCheck('ck_categories_'),
  check('ck_categories_name', 'name = trim(name) AND length(name) BETWEEN 1 AND 40'),
  check('ck_categories_icon', 'length(icon) > 0'),
  check('ck_categories_kind', `kind IN ('in', 'out')`),
  boolCheck('ck_categories_', 'essential_default'),
  boolCheck('ck_categories_', 'repeating_default'),
  boolCheck('ck_categories_', 'is_system'),
  check('ck_categories_sort_order', 'sort_order >= 0'),
  tsCheck('ck_categories_', 'created_at'),
  tsCheck('ck_categories_', 'updated_at'),
  check('ck_categories_essential_default', `kind = 'out' OR essential_default = 0`),
  check('ck_categories_repeating_default', `kind = 'out' OR repeating_default = 0`),
]);

// 3. payees
const payees = table('payees', [
  'id TEXT NOT NULL PRIMARY KEY',
  'name TEXT NOT NULL',
  'normalized_name TEXT NOT NULL',
  'usual_category_id TEXT REFERENCES categories (id) ON DELETE SET NULL',
  'times_used INTEGER NOT NULL DEFAULT 0',
  'first_seen TEXT NOT NULL',
  'last_seen TEXT NOT NULL',
  idCheck('ck_payees_'),
  check('ck_payees_name', 'length(name) BETWEEN 1 AND 60'),
  check('ck_payees_normalized_name', 'length(normalized_name) > 0'),
  check('ck_payees_times_used', 'times_used >= 0'),
  tsCheck('ck_payees_', 'first_seen'),
  tsCheck('ck_payees_', 'last_seen'),
]);

// 5. commitments (created before transactions: transactions.commitment_id references it)
const commitments = table('commitments', [
  'id TEXT NOT NULL PRIMARY KEY',
  'name TEXT NOT NULL',
  `kind TEXT NOT NULL DEFAULT 'out'`,
  'payee_id TEXT REFERENCES payees (id) ON DELETE SET NULL',
  'category_id TEXT REFERENCES categories (id) ON DELETE RESTRICT',
  'account_id TEXT REFERENCES accounts (id) ON DELETE SET NULL',
  'to_account_id TEXT REFERENCES accounts (id) ON DELETE RESTRICT',
  'expected_amount_paise INTEGER NOT NULL',
  'cadence TEXT NOT NULL',
  'cadence_days INTEGER',
  'next_due TEXT NOT NULL',
  'is_active INTEGER NOT NULL DEFAULT 1',
  `source TEXT NOT NULL DEFAULT 'user_added'`,
  'created_at TEXT NOT NULL',
  'updated_at TEXT NOT NULL',
  idCheck('ck_commit_'),
  check('ck_commit_name', 'length(name) BETWEEN 1 AND 40'),
  check('ck_commit_kind', `kind IN ('out', 'move')`),
  check('ck_commit_expected_amount_paise', 'expected_amount_paise > 0'),
  intCheck('ck_commit_', 'expected_amount_paise'),
  check('ck_commit_cadence', `cadence IN ('monthly', 'quarterly', 'annual', 'custom_days')`),
  dateCheck('ck_commit_', 'next_due'),
  boolCheck('ck_commit_', 'is_active'),
  check('ck_commit_source', `source IN ('user_added', 'detected')`),
  tsCheck('ck_commit_', 'created_at'),
  tsCheck('ck_commit_', 'updated_at'),
  check('ck_commit_category', `(kind = 'out') = (category_id IS NOT NULL)`),
  check('ck_commit_to_account', `(kind = 'move') = (to_account_id IS NOT NULL)`),
  check('ck_commit_accounts_distinct', 'account_id IS NULL OR to_account_id IS NULL OR account_id <> to_account_id'),
  check(
    'ck_commit_cadence_days',
    `(cadence = 'custom_days') = (cadence_days IS NOT NULL) AND (cadence_days IS NULL OR cadence_days >= 1)`,
  ),
]);

// 4. transactions
const transactions = table('transactions', [
  'id TEXT NOT NULL PRIMARY KEY',
  'kind TEXT NOT NULL',
  'amount_paise INTEGER NOT NULL',
  'date TEXT NOT NULL',
  'time TEXT',
  'from_account_id TEXT REFERENCES accounts (id) ON DELETE RESTRICT',
  'to_account_id TEXT REFERENCES accounts (id) ON DELETE RESTRICT',
  'category_id TEXT REFERENCES categories (id) ON DELETE RESTRICT',
  'payee_id TEXT REFERENCES payees (id) ON DELETE SET NULL',
  'note TEXT',
  'essential INTEGER',
  'repeating INTEGER',
  'back_of_id TEXT REFERENCES transactions (id) ON DELETE RESTRICT',
  'commitment_id TEXT REFERENCES commitments (id) ON DELETE SET NULL',
  'group_id TEXT',
  'outside_label TEXT',
  'exclude_from_typical INTEGER NOT NULL DEFAULT 0',
  'created_at TEXT NOT NULL',
  'updated_at TEXT NOT NULL',
  idCheck('ck_tx_'),
  check('ck_tx_kind', `kind IN ('out', 'in', 'move', 'back', 'correction', 'start')`),
  check('ck_tx_amount', 'amount_paise > 0'),
  intCheck('ck_tx_', 'amount_paise'),
  dateCheck('ck_tx_', 'date'),
  check('ck_tx_time', `time IS NULL OR time GLOB '[0-2][0-9]:[0-5][0-9]*'`),
  check('ck_tx_note', 'note IS NULL OR length(note) <= 200'),
  check('ck_tx_essential_bool', 'essential IS NULL OR essential IN (0, 1)'),
  check('ck_tx_repeating_bool', 'repeating IS NULL OR repeating IN (0, 1)'),
  check('ck_tx_group_id', 'group_id IS NULL OR length(group_id) > 0'),
  check('ck_tx_outside_label_length', 'outside_label IS NULL OR length(outside_label) <= 40'),
  boolCheck('ck_tx_', 'exclude_from_typical'),
  tsCheck('ck_tx_', 'created_at'),
  tsCheck('ck_tx_', 'updated_at'),
  check(
    'ck_tx_shape',
    `(kind = 'out' AND from_account_id IS NOT NULL AND to_account_id IS NULL AND category_id IS NOT NULL) ` +
      `OR (kind = 'in' AND from_account_id IS NULL AND to_account_id IS NOT NULL AND category_id IS NOT NULL) ` +
      `OR (kind = 'move' AND from_account_id IS NOT NULL AND to_account_id IS NOT NULL AND category_id IS NULL) ` +
      `OR (kind = 'back' AND from_account_id IS NULL AND to_account_id IS NOT NULL AND category_id IS NULL) ` +
      `OR (kind = 'correction' AND (from_account_id IS NULL) <> (to_account_id IS NULL) AND category_id = 'not_recorded') ` +
      `OR (kind = 'start' AND category_id IS NULL AND ` +
      `((from_account_id = 'starting_balance' AND to_account_id IS NOT NULL) ` +
      `OR (to_account_id = 'starting_balance' AND from_account_id IS NOT NULL)))`,
  ),
  check(
    'ck_tx_distinct_accounts',
    'from_account_id IS NULL OR to_account_id IS NULL OR from_account_id <> to_account_id',
  ),
  check(
    'ck_tx_system_start_only',
    `kind = 'start' OR (from_account_id IS NOT 'starting_balance' AND to_account_id IS NOT 'starting_balance')`,
  ),
  check('ck_tx_essential', `(essential IS NOT NULL) = (kind = 'out')`),
  check('ck_tx_repeating', `(repeating IS NOT NULL) = (kind = 'out')`),
  check('ck_tx_back_of', `(back_of_id IS NOT NULL) = (kind = 'back')`),
  check(
    'ck_tx_outside_label',
    `outside_label IS NULL OR from_account_id = 'outside' OR to_account_id = 'outside'`,
  ),
]);

// 6. commitment_amount_history
const commitmentAmountHistory = table('commitment_amount_history', [
  'id TEXT NOT NULL PRIMARY KEY',
  'commitment_id TEXT NOT NULL REFERENCES commitments (id) ON DELETE CASCADE',
  'amount_paise INTEGER NOT NULL',
  'effective_from TEXT NOT NULL',
  'created_at TEXT NOT NULL',
  idCheck('ck_cah_'),
  check('ck_cah_amount_paise', 'amount_paise > 0'),
  intCheck('ck_cah_', 'amount_paise'),
  dateCheck('ck_cah_', 'effective_from'),
  tsCheck('ck_cah_', 'created_at'),
]);

// 7. commitment_occurrences
const commitmentOccurrences = table('commitment_occurrences', [
  'id TEXT NOT NULL PRIMARY KEY',
  'commitment_id TEXT NOT NULL REFERENCES commitments (id) ON DELETE CASCADE',
  'due_date TEXT NOT NULL',
  'expected_amount_paise INTEGER NOT NULL',
  `status TEXT NOT NULL DEFAULT 'upcoming'`,
  'matched_transaction_id TEXT REFERENCES transactions (id) ON DELETE SET NULL',
  'matched_at TEXT',
  idCheck('ck_occ_'),
  dateCheck('ck_occ_', 'due_date'),
  check('ck_occ_expected_amount_paise', 'expected_amount_paise > 0'),
  intCheck('ck_occ_', 'expected_amount_paise'),
  check('ck_occ_status', `status IN ('upcoming', 'matched', 'overdue', 'skipped')`),
  check('ck_occ_matched_transaction_id', `matched_transaction_id IS NULL OR status = 'matched'`),
  yearCheck('ck_occ_matched_at', 'matched_at'),
]);

// 8. spending_limits
const spendingLimits = table('spending_limits', [
  'id TEXT NOT NULL PRIMARY KEY',
  'category_id TEXT NOT NULL REFERENCES categories (id) ON DELETE RESTRICT',
  'amount_paise INTEGER NOT NULL',
  'is_active INTEGER NOT NULL DEFAULT 1',
  'created_at TEXT NOT NULL',
  'updated_at TEXT NOT NULL',
  idCheck('ck_limit_'),
  check('ck_limit_amount_paise', 'amount_paise > 0'),
  intCheck('ck_limit_', 'amount_paise'),
  boolCheck('ck_limit_', 'is_active'),
  tsCheck('ck_limit_', 'created_at'),
  tsCheck('ck_limit_', 'updated_at'),
]);

// 9. balance_checks
const balanceChecks = table('balance_checks', [
  'id TEXT NOT NULL PRIMARY KEY',
  'account_id TEXT NOT NULL REFERENCES accounts (id) ON DELETE CASCADE',
  'checked_at TEXT NOT NULL',
  'user_reported_paise INTEGER NOT NULL',
  'app_balance_paise INTEGER NOT NULL',
  'difference_paise INTEGER NOT NULL',
  'outcome TEXT NOT NULL',
  'resulting_transaction_id TEXT REFERENCES transactions (id) ON DELETE SET NULL',
  'undone_at TEXT',
  idCheck('ck_bc_'),
  tsCheck('ck_bc_', 'checked_at'),
  intCheck('ck_bc_', 'user_reported_paise'),
  intCheck('ck_bc_', 'app_balance_paise'),
  intCheck('ck_bc_', 'difference_paise'),
  check('ck_bc_outcome', `outcome IN ('corrected', 'ignored')`),
  yearCheck('ck_bc_undone_at', 'undone_at'),
]);

// 10. preferences (single row, id = 1)
const preferences = table('preferences', [
  'id INTEGER NOT NULL PRIMARY KEY DEFAULT 1',
  'decimals INTEGER NOT NULL DEFAULT 2',
  'month_start_day INTEGER NOT NULL DEFAULT 1',
  `theme TEXT NOT NULL DEFAULT 'light'`,
  `palette TEXT NOT NULL DEFAULT 'sage'`,
  'buffer_paise INTEGER NOT NULL DEFAULT 0',
  'schema_version INTEGER NOT NULL DEFAULT 1',
  'last_backup_at TEXT',
  'year_start_month INTEGER NOT NULL DEFAULT 1',
  'app_lock_enabled INTEGER NOT NULL DEFAULT 0',
  'show_notes INTEGER NOT NULL DEFAULT 1',
  'hide_all INTEGER NOT NULL DEFAULT 0',
  'onboarding_done INTEGER NOT NULL DEFAULT 0',
  'lock_delay_seconds INTEGER NOT NULL DEFAULT 60',
  `notification_settings TEXT NOT NULL DEFAULT '{"notifyBills":false,"notifyCheck":false,"notifyReview":false}'`,
  check('ck_prefs_id', 'id = 1'),
  check('ck_prefs_decimals', 'decimals BETWEEN 0 AND 2'),
  check('ck_prefs_month_start_day', 'month_start_day BETWEEN 1 AND 28'),
  check('ck_prefs_theme', `theme IN ('system', 'light', 'dark')`),
  check(
    'ck_prefs_palette',
    `palette IN ('sage', 'warm', 'sophisticated', 'emerald', 'midnight', 'berry', 'ink', 'slate')`,
  ),
  check('ck_prefs_buffer_paise', 'buffer_paise >= 0'),
  intCheck('ck_prefs_', 'buffer_paise'),
  check('ck_prefs_schema_version', 'schema_version >= 1'),
  yearCheck('ck_prefs_last_backup_at', 'last_backup_at'),
  check('ck_prefs_year_start_month', 'year_start_month IN (1, 4)'),
  boolCheck('ck_prefs_', 'app_lock_enabled'),
  boolCheck('ck_prefs_', 'show_notes'),
  boolCheck('ck_prefs_', 'hide_all'),
  boolCheck('ck_prefs_', 'onboarding_done'),
  check('ck_prefs_lock_delay_seconds', 'lock_delay_seconds IN (0, 60, 300, 900)'),
  check('ck_prefs_notification_settings', 'json_valid(notification_settings)'),
]);

// 11. app_meta (single row, id = 1)
const appMeta = table('app_meta', [
  'id INTEGER NOT NULL PRIMARY KEY DEFAULT 1',
  'schema_version INTEGER NOT NULL DEFAULT 1',
  'install_id TEXT NOT NULL',
  'last_migration_at TEXT',
  'canonical_version INTEGER NOT NULL DEFAULT 0',
  check('ck_meta_id', 'id = 1'),
  check('ck_meta_schema_version', 'schema_version >= 1'),
  check('ck_meta_install_id', 'length(install_id) = 36'),
  yearCheck('ck_meta_last_migration_at', 'last_migration_at'),
  check('ck_meta_canonical_version', 'canonical_version >= 0'),
]);

// 11.1 monthly_rollups (discardable cache)
const monthlyRollups = table('monthly_rollups', [
  'canonical_version INTEGER NOT NULL',
  'period_start TEXT NOT NULL',
  'scope TEXT NOT NULL',
  `scope_id TEXT NOT NULL DEFAULT ''`,
  'spend_paise INTEGER NOT NULL DEFAULT 0',
  'income_paise INTEGER NOT NULL DEFAULT 0',
  'tx_count INTEGER NOT NULL DEFAULT 0',
  'PRIMARY KEY (canonical_version, period_start, scope, scope_id)',
  check('ck_rollup_canonical_version', 'canonical_version >= 0'),
  dateCheck('ck_rollup_', 'period_start'),
  check('ck_rollup_scope', `scope IN ('all', 'category', 'account')`),
  intCheck('ck_rollup_', 'spend_paise'),
  check('ck_rollup_income_paise', 'income_paise >= 0'),
  intCheck('ck_rollup_', 'income_paise'),
  check('ck_rollup_tx_count', 'tx_count >= 0'),
  check('ck_rollup_scope_id', `(scope = 'all') = (scope_id = '')`),
]);

// 11.2 diagnostics_log (local only, IDs only)
const diagnosticsLog = table('diagnostics_log', [
  'id INTEGER PRIMARY KEY AUTOINCREMENT',
  'logged_at TEXT NOT NULL',
  'event TEXT NOT NULL',
  'rule TEXT NOT NULL',
  'table_name TEXT',
  'record_id TEXT',
  'duration_ms INTEGER',
  tsCheck('ck_diag_', 'logged_at'),
  check('ck_diag_event', `event IN ('invariant_failure', 'startup_check_failure', 'timing')`),
  check('ck_diag_rule', 'length(rule) BETWEEN 1 AND 40'),
  check('ck_diag_table_name', 'table_name IS NULL OR length(table_name) <= 40'),
  check('ck_diag_record_id', 'record_id IS NULL OR length(record_id) <= 40'),
  check('ck_diag_duration_ms', 'duration_ms IS NULL OR duration_ms >= 0'),
]);

export const SCHEMA_V1_STATEMENTS: readonly string[] = [
  accounts,
  'CREATE INDEX idx_accounts_active ON accounts (is_archived, sort_order)',
  'CREATE UNIQUE INDEX uq_accounts_name_active ON accounts (LOWER(name)) WHERE is_archived = 0',
  categories,
  'CREATE UNIQUE INDEX uq_categories_name ON categories (LOWER(name))',
  payees,
  'CREATE UNIQUE INDEX uq_payees_normalized ON payees (normalized_name)',
  'CREATE INDEX idx_payees_lookup ON payees (normalized_name)',
  'CREATE INDEX idx_payees_frequency ON payees (times_used DESC)',
  commitments,
  transactions,
  'CREATE INDEX idx_tx_date ON transactions (date DESC)',
  'CREATE INDEX idx_tx_account_date ON transactions (from_account_id, date)',
  'CREATE INDEX idx_tx_to_account_date ON transactions (to_account_id, date)',
  'CREATE INDEX idx_tx_category_date ON transactions (category_id, date)',
  'CREATE INDEX idx_tx_payee ON transactions (payee_id)',
  'CREATE INDEX idx_tx_kind_date ON transactions (kind, date)',
  'CREATE INDEX idx_tx_back_of ON transactions (back_of_id)',
  'CREATE INDEX idx_tx_group ON transactions (group_id)',
  'CREATE INDEX idx_tx_commitment ON transactions (commitment_id)',
  commitmentAmountHistory,
  commitmentOccurrences,
  'CREATE UNIQUE INDEX uq_occurrence ON commitment_occurrences (commitment_id, due_date)',
  'CREATE UNIQUE INDEX uq_occurrence_tx ON commitment_occurrences (matched_transaction_id) ' +
    'WHERE matched_transaction_id IS NOT NULL',
  spendingLimits,
  'CREATE UNIQUE INDEX uq_limit_active ON spending_limits (category_id) WHERE is_active = 1',
  balanceChecks,
  'CREATE INDEX idx_bc_account_time ON balance_checks (account_id, checked_at DESC)',
  preferences,
  appMeta,
  monthlyRollups,
  diagnosticsLog,
  'CREATE INDEX idx_diag_time ON diagnostics_log (logged_at DESC)',
];

const ACCOUNT_SEED_SQL =
  'INSERT INTO accounts (id, name, icon, class, subtype, counts_as_available, due_day, is_system, ' +
  'is_archived, is_private, sort_order, created_at, updated_at) ' +
  'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)';

const CATEGORY_SEED_SQL =
  'INSERT INTO categories (id, name, icon, kind, essential_default, repeating_default, is_system, ' +
  'sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)';

/** The four system rows of doc 03 §14. Timestamps are the first-launch instant `at`. */
export function systemSeedStatements(at: string): readonly SeedStatement[] {
  return [
    {
      sql: ACCOUNT_SEED_SQL,
      params: ['starting_balance', 'StartingBalance', 'wallet', 'system', 'system', 0, null, 1, 0, 0, 0, at, at],
    },
    {
      sql: ACCOUNT_SEED_SQL,
      params: ['outside', 'Somewhere else (not tracked)', 'wallet', 'system', 'system', 0, null, 1, 0, 0, 0, at, at],
    },
    {
      sql: CATEGORY_SEED_SQL,
      params: ['interest', 'Interest & charges', 'interest', 'out', 1, 1, 1, 0, at, at],
    },
    {
      sql: CATEGORY_SEED_SQL,
      params: ['not_recorded', 'Not recorded', 'not_recorded', 'out', 0, 0, 1, 0, at, at],
    },
  ];
}
