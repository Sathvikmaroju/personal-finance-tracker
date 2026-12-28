/** @jest-environment node */
/// <reference types="node" />
import { DatabaseSync } from 'node:sqlite';
import { SCHEMA_V1_STATEMENTS, systemSeedStatements } from '../v1';

const AT = '2026-08-16T12:00:00+05:30';

type Val = string | number | null;
type Row = Record<string, Val>;
type Run = (db: DatabaseSync) => void;

function freshDb(): DatabaseSync {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON');
  for (const s of SCHEMA_V1_STATEMENTS) db.exec(s);
  for (const s of systemSeedStatements(AT)) db.prepare(s.sql).run(...s.params);
  return db;
}

function insertRow(db: DatabaseSync, table: string, row: Row): void {
  const cols = Object.keys(row);
  db.prepare(
    `INSERT INTO ${table} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`,
  ).run(...Object.values(row));
}

function insertAccount(db: DatabaseSync, o: Row = {}): void {
  insertRow(db, 'accounts', {
    id: 'acc-bank', name: 'Bank', icon: 'wallet', class: 'asset', subtype: 'bank',
    counts_as_available: 1, due_day: null, is_system: 0, is_archived: 0, is_private: 0,
    sort_order: 1, created_at: AT, updated_at: AT, ...o,
  });
}

function insertCard(db: DatabaseSync, o: Row = {}): void {
  insertAccount(db, {
    id: 'acc-card', name: 'Card', class: 'owed', subtype: 'card', counts_as_available: 0,
    due_day: 5, ...o,
  });
}

function insertCategory(db: DatabaseSync, o: Row = {}): void {
  insertRow(db, 'categories', {
    id: 'cat-food', name: 'Food', icon: 'tag', kind: 'out', essential_default: 0,
    repeating_default: 0, is_system: 0, sort_order: 1, created_at: AT, updated_at: AT, ...o,
  });
}

function insertPayee(db: DatabaseSync, o: Row = {}): void {
  insertRow(db, 'payees', {
    id: 'pay-1', name: 'Amazon', normalized_name: 'amazon', usual_category_id: null,
    times_used: 0, first_seen: AT, last_seen: AT, ...o,
  });
}

let txSeq = 0;
function insertTx(db: DatabaseSync, o: Row = {}): void {
  insertRow(db, 'transactions', {
    id: `tx-${++txSeq}`, kind: 'out', amount_paise: 30000, date: '2026-08-16', time: null,
    from_account_id: 'acc-bank', to_account_id: null, category_id: 'cat-food', payee_id: null,
    note: null, essential: 0, repeating: 0, back_of_id: null, commitment_id: null,
    group_id: null, outside_label: null, exclude_from_typical: 0, created_at: AT,
    updated_at: AT, ...o,
  });
}

function insertCommitment(db: DatabaseSync, o: Row = {}): void {
  insertRow(db, 'commitments', {
    id: 'com-1', name: 'Rent', kind: 'out', payee_id: null, category_id: 'cat-food',
    account_id: null, to_account_id: null, expected_amount_paise: 100000, cadence: 'monthly',
    cadence_days: null, next_due: '2026-09-01', is_active: 1, source: 'user_added',
    created_at: AT, updated_at: AT, ...o,
  });
}

function insertHistory(db: DatabaseSync, o: Row = {}): void {
  insertRow(db, 'commitment_amount_history', {
    id: 'cah-1', commitment_id: 'com-1', amount_paise: 100000, effective_from: '2026-08-01',
    created_at: AT, ...o,
  });
}

function insertOccurrence(db: DatabaseSync, o: Row = {}): void {
  insertRow(db, 'commitment_occurrences', {
    id: 'occ-1', commitment_id: 'com-1', due_date: '2026-09-01', expected_amount_paise: 100000,
    status: 'upcoming', matched_transaction_id: null, matched_at: null, ...o,
  });
}

function insertLimit(db: DatabaseSync, o: Row = {}): void {
  insertRow(db, 'spending_limits', {
    id: 'lim-1', category_id: 'cat-food', amount_paise: 500000, is_active: 1,
    created_at: AT, updated_at: AT, ...o,
  });
}

function insertCheck(db: DatabaseSync, o: Row = {}): void {
  insertRow(db, 'balance_checks', {
    id: 'bc-1', account_id: 'acc-bank', checked_at: AT, user_reported_paise: 100,
    app_balance_paise: 100, difference_paise: 0, outcome: 'ignored',
    resulting_transaction_id: null, undone_at: null, ...o,
  });
}

function insertPrefs(db: DatabaseSync, o: Row = {}): void {
  insertRow(db, 'preferences', { id: 1, ...o });
}

function insertMeta(db: DatabaseSync, o: Row = {}): void {
  insertRow(db, 'app_meta', { id: 1, install_id: 'a'.repeat(36), ...o });
}

function insertRollup(db: DatabaseSync, o: Row = {}): void {
  insertRow(db, 'monthly_rollups', {
    canonical_version: 0, period_start: '2026-08-01', scope: 'all', scope_id: '',
    spend_paise: 0, income_paise: 0, tx_count: 0, ...o,
  });
}

function insertDiag(db: DatabaseSync, o: Row = {}): void {
  insertRow(db, 'diagnostics_log', {
    logged_at: AT, event: 'invariant_failure', rule: 'INV-01', ...o,
  });
}

/** A fresh database plus the valid base rows the helpers start from. */
function baseDb(): DatabaseSync {
  const db = freshDb();
  insertAccount(db);
  insertAccount(db, { id: 'acc-cash', name: 'Cash', subtype: 'cash', sort_order: 2 });
  insertCategory(db);
  return db;
}

const NOT_OUT = { essential: null, repeating: null };
const MOVE = { kind: 'move', category_id: null, from_account_id: 'acc-bank', to_account_id: 'acc-cash', ...NOT_OUT };

function parentOut(db: DatabaseSync): void {
  insertTx(db, { id: 'tx-parent', amount_paise: 50000 });
}
const BACK = { kind: 'back', from_account_id: null, to_account_id: 'acc-bank', category_id: null, ...NOT_OUT };

const REJECT_CASES: [string, Run, RegExp][] = [
  // accounts
  ['accounts: name with leading space', (db) => insertAccount(db, { id: 'a2', name: ' Bank' }), /ck_accounts_name/],
  ['accounts: name of 41 chars', (db) => insertAccount(db, { id: 'a2', name: 'x'.repeat(41) }), /ck_accounts_name/],
  ['accounts: class liability', (db) => insertAccount(db, { id: 'a2', name: 'L', class: 'liability' }), /ck_accounts_class/],
  ['accounts: asset with subtype card', (db) => insertAccount(db, { id: 'a2', name: 'C', subtype: 'card' }), /ck_accounts_subtype/],
  ['accounts: owed card counted as available', (db) => insertCard(db, { counts_as_available: 1 }), /ck_accounts_available/],
  ['accounts: class system with is_system 0', (db) =>
    insertAccount(db, { id: 'a2', name: 'S', class: 'system', subtype: 'system', counts_as_available: 0, is_system: 0 }), /ck_accounts_system/],
  ['accounts: archive the outside account', (db) => { db.exec(`UPDATE accounts SET is_archived = 1 WHERE id = 'outside'`); }, /ck_accounts_archived/],
  ['accounts: owed card due_day 32', (db) => insertCard(db, { due_day: 32 }), /ck_accounts_due_day_range/],
  ['accounts: bank with due_day 5', (db) => insertAccount(db, { id: 'a2', name: 'D', due_day: 5 }), /ck_accounts_due_day_owed/],
  ['accounts: is_private 2', (db) => insertAccount(db, { id: 'a2', name: 'P', is_private: 2 }), /ck_accounts_is_private_bool/],
  ['accounts: sort_order -1', (db) => insertAccount(db, { id: 'a2', name: 'P', sort_order: -1 }), /ck_accounts_sort_order/],
  ['accounts: created_at 16/08/2026', (db) => insertAccount(db, { id: 'a2', name: 'P', created_at: '16/08/2026' }), /ck_accounts_created_at_ts/],
  ['accounts: active bank beside active Bank', (db) => insertAccount(db, { id: 'a2', name: 'bank' }), /UNIQUE constraint failed/],
  // categories
  ['categories: name of 41 chars (BD-34)', (db) => insertCategory(db, { id: 'c2', name: 'x'.repeat(41) }), /ck_categories_name/],
  ['categories: kind x', (db) => insertCategory(db, { id: 'c2', name: 'K', kind: 'x' }), /ck_categories_kind/],
  ['categories: in with essential_default 1', (db) => insertCategory(db, { id: 'c2', name: 'K', kind: 'in', essential_default: 1 }), /ck_categories_essential_default/],
  ['categories: in with repeating_default 1', (db) => insertCategory(db, { id: 'c2', name: 'K', kind: 'in', repeating_default: 1 }), /ck_categories_repeating_default/],
  ['categories: food beside Food', (db) => insertCategory(db, { id: 'c2', name: 'food' }), /UNIQUE constraint failed/],
  // payees
  ['payees: name of 61 chars', (db) => insertPayee(db, { name: 'x'.repeat(61) }), /ck_payees_name/],
  ['payees: times_used -1', (db) => insertPayee(db, { times_used: -1 }), /ck_payees_times_used/],
  ['payees: duplicate normalized_name', (db) => { insertPayee(db); insertPayee(db, { id: 'pay-2', name: 'AMAZON' }); }, /UNIQUE constraint failed/],
  // transactions
  ['transactions: kind refund', (db) => insertTx(db, { kind: 'refund' }), /ck_tx_kind/],
  ['transactions: amount 0', (db) => insertTx(db, { amount_paise: 0 }), /ck_tx_amount/],
  ['transactions: amount 1.5', (db) => insertTx(db, { amount_paise: 1.5 }), /ck_tx_amount_paise_int/],
  ['transactions: date 2026-8-1', (db) => insertTx(db, { date: '2026-8-1' }), /ck_tx_date_date/],
  ['transactions: time 9:30', (db) => insertTx(db, { time: '9:30' }), /ck_tx_time/],
  ['transactions: out with to_account_id', (db) => insertTx(db, { to_account_id: 'acc-cash' }), /ck_tx_shape/],
  ['transactions: in with from_account_id', (db) => {
    insertCategory(db, { id: 'cat-salary', name: 'Salary', kind: 'in' });
    insertTx(db, { kind: 'in', from_account_id: 'acc-bank', to_account_id: 'acc-cash', category_id: 'cat-salary', ...NOT_OUT });
  }, /ck_tx_shape/],
  ['transactions: move without to', (db) => insertTx(db, { ...MOVE, to_account_id: null }), /ck_tx_shape/],
  ['transactions: back with a category', (db) => { parentOut(db); insertTx(db, { ...BACK, back_of_id: 'tx-parent', category_id: 'cat-food' }); }, /ck_tx_shape/],
  ['transactions: correction with both sides', (db) =>
    insertTx(db, { kind: 'correction', from_account_id: 'acc-bank', to_account_id: 'acc-cash', category_id: 'not_recorded', ...NOT_OUT }), /ck_tx_shape/],
  ['transactions: correction with category cat-food', (db) =>
    insertTx(db, { kind: 'correction', from_account_id: 'acc-bank', to_account_id: null, category_id: 'cat-food', ...NOT_OUT }), /ck_tx_shape/],
  ['transactions: start with a category', (db) =>
    insertTx(db, { kind: 'start', from_account_id: 'starting_balance', to_account_id: 'acc-bank', category_id: 'cat-food', ...NOT_OUT }), /ck_tx_shape/],
  ['transactions: start with neither side starting_balance', (db) =>
    insertTx(db, { kind: 'start', from_account_id: 'acc-bank', to_account_id: 'acc-cash', category_id: null, ...NOT_OUT }), /ck_tx_shape/],
  ['transactions: move outside to outside', (db) =>
    insertTx(db, { ...MOVE, from_account_id: 'outside', to_account_id: 'outside' }), /ck_tx_distinct_accounts/],
  ['transactions: out from starting_balance', (db) => insertTx(db, { from_account_id: 'starting_balance' }), /ck_tx_system_start_only/],
  ['transactions: out with essential null', (db) => insertTx(db, { essential: null }), /ck_tx_essential/],
  ['transactions: move with repeating 0', (db) => insertTx(db, { ...MOVE, repeating: 0 }), /ck_tx_repeating/],
  ['transactions: back with back_of_id null', (db) => insertTx(db, { ...BACK, back_of_id: null }), /ck_tx_back_of/],
  ['transactions: out with back_of_id set', (db) => { parentOut(db); insertTx(db, { back_of_id: 'tx-parent' }); }, /ck_tx_back_of/],
  ['transactions: outside_label on a bank to cash move', (db) => insertTx(db, { ...MOVE, outside_label: 'MF' }), /ck_tx_outside_label/],
  ['transactions: note of 201 chars', (db) => insertTx(db, { note: 'x'.repeat(201) }), /ck_tx_note/],
  ['transactions: outside_label of 41 chars', (db) =>
    insertTx(db, { ...MOVE, to_account_id: 'outside', outside_label: 'x'.repeat(41) }), /ck_tx_outside_label_length/],
  ['transactions: group_id empty', (db) => insertTx(db, { group_id: '' }), /ck_tx_group_id/],
  ['transactions: exclude_from_typical 2', (db) => insertTx(db, { exclude_from_typical: 2 }), /ck_tx_exclude_from_typical_bool/],
  // foreign keys
  ['FK: out from ghost', (db) => insertTx(db, { from_account_id: 'ghost' }), /FOREIGN KEY constraint failed/],
  ['FK: delete an account with a transaction (RESTRICT)', (db) => {
    insertTx(db);
    db.exec(`DELETE FROM accounts WHERE id = 'acc-bank'`);
  }, /FOREIGN KEY constraint failed/],
  ['FK: delete an out that has a back (RESTRICT)', (db) => {
    parentOut(db);
    insertTx(db, { ...BACK, amount_paise: 1000, back_of_id: 'tx-parent' });
    db.exec(`DELETE FROM transactions WHERE id = 'tx-parent'`);
  }, /FOREIGN KEY constraint failed/],
  // commitments
  ['commitments: out without category', (db) => insertCommitment(db, { category_id: null }), /ck_commit_category/],
  ['commitments: move without to_account_id', (db) => insertCommitment(db, { kind: 'move', category_id: null, to_account_id: null }), /ck_commit_to_account/],
  ['commitments: same account_id and to_account_id', (db) =>
    insertCommitment(db, { kind: 'move', category_id: null, account_id: 'acc-bank', to_account_id: 'acc-bank' }), /ck_commit_accounts_distinct/],
  ['commitments: custom_days with null cadence_days', (db) => insertCommitment(db, { cadence: 'custom_days', cadence_days: null }), /ck_commit_cadence_days/],
  // commitment_occurrences
  ['occurrences: duplicate (commitment_id, due_date)', (db) => {
    insertCommitment(db);
    insertOccurrence(db);
    insertOccurrence(db, { id: 'occ-2' });
  }, /UNIQUE constraint failed/],
  ['occurrences: one transaction matched twice', (db) => {
    insertCommitment(db);
    insertTx(db, { id: 'tx-m' });
    insertOccurrence(db, { status: 'matched', matched_transaction_id: 'tx-m' });
    insertOccurrence(db, { id: 'occ-2', due_date: '2026-10-01', status: 'matched', matched_transaction_id: 'tx-m' });
  }, /UNIQUE constraint failed/],
  ['occurrences: matched_transaction_id with status upcoming', (db) => {
    insertCommitment(db);
    insertTx(db, { id: 'tx-m' });
    insertOccurrence(db, { status: 'upcoming', matched_transaction_id: 'tx-m' });
  }, /ck_occ_matched_transaction_id/],
  // spending_limits
  ['spending_limits: second active limit on one category', (db) => {
    insertLimit(db);
    insertLimit(db, { id: 'lim-2' });
  }, /UNIQUE constraint failed/],
  // balance_checks
  ['balance_checks: outcome pending', (db) => insertCheck(db, { outcome: 'pending' }), /ck_bc_outcome/],
  // preferences
  ['preferences: id 2', (db) => insertPrefs(db, { id: 2 }), /ck_prefs_id/],
  ['preferences: month_start_day 29', (db) => insertPrefs(db, { month_start_day: 29 }), /ck_prefs_month_start_day/],
  ['preferences: theme blue', (db) => insertPrefs(db, { theme: 'blue' }), /ck_prefs_theme/],
  ['preferences: palette red', (db) => insertPrefs(db, { palette: 'red' }), /ck_prefs_palette/],
  ['preferences: year_start_month 2', (db) => insertPrefs(db, { year_start_month: 2 }), /ck_prefs_year_start_month/],
  ['preferences: lock_delay_seconds 30', (db) => insertPrefs(db, { lock_delay_seconds: 30 }), /ck_prefs_lock_delay_seconds/],
  ['preferences: onboarding_done 2 (BD-34)', (db) => insertPrefs(db, { onboarding_done: 2 }), /ck_prefs_onboarding_done_bool/],
  ['preferences: notification_settings {bad', (db) => insertPrefs(db, { notification_settings: '{bad' }), /ck_prefs_notification_settings/],
  // app_meta
  ['app_meta: install_id of 35 chars', (db) => insertMeta(db, { install_id: 'a'.repeat(35) }), /ck_meta_install_id/],
  ['app_meta: canonical_version -1', (db) => insertMeta(db, { canonical_version: -1 }), /ck_meta_canonical_version/],
  // monthly_rollups
  ['monthly_rollups: scope all with scope_id x', (db) => insertRollup(db, { scope: 'all', scope_id: 'x' }), /ck_rollup_scope_id/],
  ['monthly_rollups: income_paise -1', (db) => insertRollup(db, { income_paise: -1 }), /ck_rollup_income_paise/],
  // diagnostics_log
  ['diagnostics_log: event other', (db) => insertDiag(db, { event: 'other' }), /ck_diag_event/],
  ['diagnostics_log: empty rule', (db) => insertDiag(db, { rule: '' }), /ck_diag_rule/],
];

const ACCEPT_CASES: [string, Run][] = [
  ['start of 4500000 from starting_balance to bank', (db) =>
    insertTx(db, { kind: 'start', amount_paise: 4500000, from_account_id: 'starting_balance', to_account_id: 'acc-bank', category_id: null, ...NOT_OUT })],
  ['start of 1840000 from card to starting_balance (EX-08, T-15)', (db) => {
    insertCard(db);
    insertTx(db, { kind: 'start', amount_paise: 1840000, from_account_id: 'acc-card', to_account_id: 'starting_balance', category_id: null, ...NOT_OUT });
  }],
  ['owed card with due_day null (FX-17)', (db) => insertCard(db, { due_day: null })],
  ['out from the card in category interest', (db) => {
    insertCard(db);
    insertTx(db, { from_account_id: 'acc-card', category_id: 'interest', essential: 1, repeating: 1 });
  }],
  ['correction from bank in not_recorded', (db) =>
    insertTx(db, { kind: 'correction', from_account_id: 'acc-bank', to_account_id: null, category_id: 'not_recorded', ...NOT_OUT })],
  ['correction to the card in not_recorded', (db) => {
    insertCard(db);
    insertTx(db, { kind: 'correction', from_account_id: null, to_account_id: 'acc-card', category_id: 'not_recorded', ...NOT_OUT });
  }],
  ['move bank to outside with outside_label (T-28)', (db) =>
    insertTx(db, { ...MOVE, to_account_id: 'outside', outside_label: 'Mutual fund' })],
  ['subtype loan on an owed account (D-03c)', (db) => insertCard(db, { id: 'acc-loan', name: 'Loan', subtype: 'loan' })],
  ['categories: name of 40 chars (BD-34)', (db) => insertCategory(db, { id: 'c2', name: 'x'.repeat(40) })],
  ['preferences: onboarding_done 1 (BD-34)', (db) => insertPrefs(db, { onboarding_done: 1 })],
  ['archived BANK beside active Bank', (db) => insertAccount(db, { id: 'a2', name: 'BANK', is_archived: 1 })],
  ['delete a payee: transactions.payee_id becomes NULL (SET NULL)', (db) => {
    insertPayee(db);
    insertTx(db, { id: 'tx-p', payee_id: 'pay-1' });
    db.exec(`DELETE FROM payees WHERE id = 'pay-1'`);
    expect(db.prepare(`SELECT payee_id FROM transactions WHERE id = 'tx-p'`).get()).toEqual({ payee_id: null });
  }],
  ['delete a commitment: amount history rows go (CASCADE)', (db) => {
    insertCommitment(db);
    insertHistory(db);
    db.exec(`DELETE FROM commitments WHERE id = 'com-1'`);
    expect(db.prepare('SELECT COUNT(*) AS n FROM commitment_amount_history').get()).toEqual({ n: 0 });
  }],
  ['delete a category referenced only by payees.usual_category_id (SET NULL)', (db) => {
    insertCategory(db, { id: 'cat-x', name: 'Only payee' });
    insertPayee(db, { usual_category_id: 'cat-x' });
    db.exec(`DELETE FROM categories WHERE id = 'cat-x'`);
    expect(db.prepare(`SELECT usual_category_id FROM payees WHERE id = 'pay-1'`).get()).toEqual({ usual_category_id: null });
  }],
];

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
    { id: 'interest', name: 'Interest & charges', icon: 'interest', kind: 'out', essential_default: 1, repeating_default: 1, is_system: 1, sort_order: 0 },
    { id: 'not_recorded', name: 'Not recorded', icon: 'not_recorded', kind: 'out', essential_default: 0, repeating_default: 0, is_system: 1, sort_order: 0 },
  ]);
  expect(db.prepare(`SELECT COUNT(*) AS n FROM accounts WHERE created_at = ? AND updated_at = ?`).get(AT, AT)).toEqual({ n: 2 });
  expect(db.prepare(`SELECT COUNT(*) AS n FROM categories WHERE created_at = ? AND updated_at = ?`).get(AT, AT)).toEqual({ n: 2 });
});

test('T-91: essential on an in record is rejected by CHECK', () => {
  const db = baseDb();
  insertCategory(db, { id: 'cat-salary', name: 'Salary', kind: 'in' });
  expect(() => insertTx(db, { kind: 'in', from_account_id: null, to_account_id: 'acc-bank',
    category_id: 'cat-salary', essential: 1, repeating: null })).toThrow(/CHECK constraint failed: ck_tx_essential/);
});

test.each(REJECT_CASES)('%s is rejected', (_label, run, message) => {
  const db = baseDb();
  expect(() => run(db)).toThrow(message);
});

test.each(ACCEPT_CASES)('%s is accepted', (_label, run) => {
  expect(() => run(baseDb())).not.toThrow();
});

test('every doc 03 index exists', () => {
  const rows = freshDb()
    .prepare(`SELECT name FROM sqlite_master WHERE type = 'index' AND name NOT LIKE 'sqlite_%' ORDER BY name`)
    .all() as { name: string }[];
  expect(rows.map((r) => r.name)).toEqual([
    'idx_accounts_active', 'uq_accounts_name_active', 'uq_categories_name', 'uq_payees_normalized',
    'idx_payees_lookup', 'idx_payees_frequency', 'idx_tx_date', 'idx_tx_account_date',
    'idx_tx_to_account_date', 'idx_tx_category_date', 'idx_tx_payee', 'idx_tx_kind_date',
    'idx_tx_back_of', 'idx_tx_group', 'idx_tx_commitment', 'uq_occurrence', 'uq_occurrence_tx',
    'uq_limit_active', 'idx_bc_account_time', 'idx_diag_time',
  ].sort());
});

describe('the system rows are pinned (Phase 7 Task 12 data review)', () => {
  test('systemSeedStatements writes exactly these rows', () => {
    const AT = '2026-08-16T12:00:00+05:30';
    const pinned = [
      ['starting_balance', 'StartingBalance', 'wallet', 'system', 'system', 0, null, 1, 0, 0, 0, AT, AT],
      ['outside', 'Somewhere else (not tracked)', 'wallet', 'system', 'system', 0, null, 1, 0, 0, 0, AT, AT],
      ['interest', 'Interest & charges', 'interest', 'out', 1, 1, 1, 0, AT, AT],
      ['not_recorded', 'Not recorded', 'not_recorded', 'out', 0, 0, 1, 0, AT, AT],
    ];
    const actual = systemSeedStatements(AT).map((seed) => seed.params);
    if (JSON.stringify(actual) !== JSON.stringify(pinned)) {
      throw new Error(
        'systemSeedStatements changed. Ship a migration that UPDATEs the stored system rows of existing installs to the ' +
          'new values, because restore compares the device system rows with freshly seeded ones (PL7-18); then re-pin here.',
      );
    }
    expect(actual).toEqual(pinned);
  });
});
