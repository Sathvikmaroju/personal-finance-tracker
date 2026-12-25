import type { BalanceInput } from '../../domain/balance';
import type { AccountId, Transaction, TransactionId, TransactionKind } from '../../domain/entities';
import { paise } from '../../domain/money';
import type { SqlExecutor, SqlValue } from '../sqlite/sqlDatabase';
import { boolFromInt } from './accountRepository';
import { RowDecodeError } from './rowDecodeError';

/** Raw `transactions` row (doc 03 §4). Never leaves `data/` (doc 25 §5). */
export interface TransactionRow {
  id: string;
  kind: string;
  amount_paise: number;
  date: string;
  time: string | null;
  from_account_id: string | null;
  to_account_id: string | null;
  category_id: string | null;
  payee_id: string | null;
  note: string | null;
  essential: number | null;
  repeating: number | null;
  back_of_id: string | null;
  commitment_id: string | null;
  group_id: string | null;
  outside_label: string | null;
  exclude_from_typical: number;
  created_at: string;
  updated_at: string;
}

// A Record keyed by the union, so adding a kind to `TransactionKind` fails to compile until it is listed here.
const KINDS: Record<TransactionKind, true> = { out: true, in: true, move: true, back: true, correction: true, start: true };

/** Stored kind to domain kind. Anything else is corruption: fail loudly, naming the column and never the value. */
function kindFromText(value: string): TransactionKind {
  if (Object.prototype.hasOwnProperty.call(KINDS, value)) return value as TransactionKind;
  throw new RowDecodeError('Stored value in transactions.kind is not a known transaction kind');
}

const nullableBool = (value: number | null, column: string): boolean | null =>
  value === null ? null : boolFromInt(value, column);

/**
 * Row to domain. `paise()` asserts a safe integer, so a REAL, NaN, string or null amount read
 * back from storage throws MoneyIntegrityError (INV-15) and is never rounded.
 */
export function mapTransactionRow(r: TransactionRow): Transaction {
  return {
    id: r.id,
    kind: kindFromText(r.kind),
    amount: paise(r.amount_paise),
    date: r.date,
    time: r.time,
    fromAccountId: r.from_account_id,
    toAccountId: r.to_account_id,
    categoryId: r.category_id,
    payeeId: r.payee_id,
    note: r.note,
    essential: nullableBool(r.essential, 'transactions.essential'),
    repeating: nullableBool(r.repeating, 'transactions.repeating'),
    backOfId: r.back_of_id,
    commitmentId: r.commitment_id,
    groupId: r.group_id,
    outsideLabel: r.outside_label,
    excludeFromTypical: boolFromInt(r.exclude_from_typical, 'transactions.exclude_from_typical'),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

const flag = (b: boolean | null): number | null => (b === null ? null : b ? 1 : 0);

/** The one source of the stored columns and their values, in order (`id` first). Every read, insert and update uses it. */
const FIELDS: readonly (readonly [column: keyof TransactionRow, value: (t: Transaction) => SqlValue])[] = [
  ['id', (t) => t.id],
  ['kind', (t) => t.kind],
  ['amount_paise', (t) => t.amount],
  ['date', (t) => t.date],
  ['time', (t) => t.time],
  ['from_account_id', (t) => t.fromAccountId],
  ['to_account_id', (t) => t.toAccountId],
  ['category_id', (t) => t.categoryId],
  ['payee_id', (t) => t.payeeId],
  ['note', (t) => t.note],
  ['essential', (t) => flag(t.essential)],
  ['repeating', (t) => flag(t.repeating)],
  ['back_of_id', (t) => t.backOfId],
  ['commitment_id', (t) => t.commitmentId],
  ['group_id', (t) => t.groupId],
  ['outside_label', (t) => t.outsideLabel],
  ['exclude_from_typical', (t) => (t.excludeFromTypical ? 1 : 0)],
  ['created_at', (t) => t.createdAt],
  ['updated_at', (t) => t.updatedAt],
];
const NON_ID_FIELDS = FIELDS.slice(1);

const COLUMNS = FIELDS.map(([c]) => c).join(', ');
const INSERT_SQL = `INSERT INTO transactions (${COLUMNS}) VALUES (${FIELDS.map(() => '?').join(', ')})`;
/** Every column but `id`, then the id in the WHERE clause. */
const UPDATE_SQL = `UPDATE transactions SET ${NON_ID_FIELDS.map(([c]) => `${c} = ?`).join(', ')} WHERE id = ?`;

export interface TransactionRepository {
  insert(t: Transaction): Promise<void>;
  /** Rewrites every column of the row with `t.id` except `id` (one statement, at most one row changed). */
  update(t: Transaction): Promise<void>;
  /** Deletes the row with `id` (one statement). A `back` that still points at it fails the RESTRICT foreign key. */
  deleteById(id: TransactionId): Promise<void>;
  getById(id: TransactionId): Promise<Transaction | null>;
  /** Rows whose from or to account is in `ids`, each once, ordered by id. */
  listTouching(ids: readonly AccountId[]): Promise<Transaction[]>;
  /**
   * The lean balance read (phase-2 Task 4, BD-33): only the amount and the two account columns of every row whose
   * from or to account is in `ids`, each row once, in no set order. Every amount passes `paise()`.
   */
  balanceInputs(ids: readonly AccountId[]): Promise<BalanceInput[]>;
  /** The `back` rows that point at `parentId`, ordered by id. */
  listBacksOf(parentId: TransactionId): Promise<Transaction[]>;
  /** The rows that share `groupId`, ordered by id (D-22 linked records). */
  listByGroup(groupId: string): Promise<Transaction[]>;
  listAll(): Promise<Transaction[]>;
  /** Accounts that already have a `start` row (the real account on the other side of `starting_balance`). */
  accountIdsWithStart(): Promise<Set<AccountId>>;
}

export function transactionRepository(ex: SqlExecutor): TransactionRepository {
  return {
    async insert(t) {
      await ex.run(INSERT_SQL, FIELDS.map(([, value]) => value(t)));
    },
    async update(t) {
      await ex.run(UPDATE_SQL, [...NON_ID_FIELDS.map(([, value]) => value(t)), t.id]);
    },
    async deleteById(id) {
      await ex.run('DELETE FROM transactions WHERE id = ?', [id]);
    },
    async getById(id) {
      const row = await ex.get<TransactionRow>(`SELECT ${COLUMNS} FROM transactions WHERE id = ?`, [id]);
      return row === undefined ? null : mapTransactionRow(row);
    },
    async listTouching(ids) {
      if (ids.length === 0) return [];
      // Only the "?" placeholders are built; every value is bound as a parameter.
      const marks = ids.map(() => '?').join(', ');
      const rows = await ex.all<TransactionRow>(
        `SELECT ${COLUMNS} FROM transactions WHERE from_account_id IN (${marks}) OR to_account_id IN (${marks}) ORDER BY id`,
        [...ids, ...ids],
      );
      return rows.map(mapTransactionRow);
    },
    async balanceInputs(ids) {
      if (ids.length === 0) return [];
      // Only the "?" placeholders are built; every value is bound. The OR of two IN lists is answered by a
      // MULTI-INDEX OR over idx_tx_account_date and idx_tx_to_account_date; no ORDER BY, so no sort.
      const marks = ids.map(() => '?').join(', ');
      const rows = await ex.all<Pick<TransactionRow, 'amount_paise' | 'from_account_id' | 'to_account_id'>>(
        `SELECT amount_paise, from_account_id, to_account_id FROM transactions WHERE from_account_id IN (${marks}) OR to_account_id IN (${marks})`,
        [...ids, ...ids],
      );
      return rows.map((r) => ({ amount: paise(r.amount_paise), fromAccountId: r.from_account_id, toAccountId: r.to_account_id }));
    },
    async listBacksOf(parentId) {
      const rows = await ex.all<TransactionRow>(
        `SELECT ${COLUMNS} FROM transactions WHERE kind = 'back' AND back_of_id = ? ORDER BY id`,
        [parentId],
      );
      return rows.map(mapTransactionRow);
    },
    async listByGroup(groupId) {
      const rows = await ex.all<TransactionRow>(`SELECT ${COLUMNS} FROM transactions WHERE group_id = ? ORDER BY id`, [groupId]);
      return rows.map(mapTransactionRow);
    },
    async listAll() {
      return (await ex.all<TransactionRow>(`SELECT ${COLUMNS} FROM transactions ORDER BY id`)).map(mapTransactionRow);
    },
    async accountIdsWithStart() {
      const rows = await ex.all<{ account_id: string }>(
        `SELECT CASE WHEN from_account_id = 'starting_balance' THEN to_account_id ELSE from_account_id END AS account_id ` +
          `FROM transactions WHERE kind = 'start'`,
      );
      return new Set(rows.map((r) => r.account_id));
    },
  };
}
