import type { RowSnapshot } from '../../domain/changeSet';
import type { AccountId, BalanceCheck, TransactionId } from '../../domain/entities';
import { paise } from '../../domain/money';
import type { SqlExecutor, SqlValue } from '../sqlite/sqlDatabase';
import { RowDecodeError } from './rowDecodeError';

/** Raw `balance_checks` row (doc 03 §9). Never leaves `data/` (doc 25 §5). */
interface BalanceCheckRow {
  id: string;
  account_id: string;
  checked_at: string;
  user_reported_paise: number;
  app_balance_paise: number;
  difference_paise: number;
  outcome: string;
  resulting_transaction_id: string | null;
  undone_at: string | null;
}

/** Stored text to outcome. Anything else is corruption: fail loudly, naming the column and never the value. */
function outcomeFromText(value: string): BalanceCheck['outcome'] {
  if (value === 'corrected' || value === 'ignored') return value;
  throw new RowDecodeError('Stored value in balance_checks.outcome is not a known outcome');
}

/** Row to domain. `paise()` asserts a safe integer on every amount (INV-15). */
function mapBalanceCheckRow(r: BalanceCheckRow): BalanceCheck {
  return {
    id: r.id,
    accountId: r.account_id,
    checkedAt: r.checked_at,
    userReported: paise(r.user_reported_paise),
    appBalance: paise(r.app_balance_paise),
    difference: paise(r.difference_paise),
    outcome: outcomeFromText(r.outcome),
    resultingTransactionId: r.resulting_transaction_id,
    undoneAt: r.undone_at,
  };
}

/** Domain to row: every column of `balance_checks`, `id` first. */
function toBalanceCheckRow(c: BalanceCheck): BalanceCheckRow {
  return {
    id: c.id,
    account_id: c.accountId,
    checked_at: c.checkedAt,
    user_reported_paise: c.userReported,
    app_balance_paise: c.appBalance,
    difference_paise: c.difference,
    outcome: c.outcome,
    resulting_transaction_id: c.resultingTransactionId,
    undone_at: c.undoneAt,
  };
}

/** The `balance_checks` row as a column-keyed snapshot: what a write declares in `otherRows`. */
export function balanceCheckSnapshot(c: BalanceCheck): RowSnapshot {
  return { ...toBalanceCheckRow(c) };
}

const COLUMN_NAMES: readonly (keyof BalanceCheckRow)[] = [
  'id',
  'account_id',
  'checked_at',
  'user_reported_paise',
  'app_balance_paise',
  'difference_paise',
  'outcome',
  'resulting_transaction_id',
  'undone_at',
];
const COLUMNS = COLUMN_NAMES.join(', ');

/** Every column but `id`, then the id in the WHERE clause. */
const UPDATE_SQL = `UPDATE balance_checks SET ${COLUMN_NAMES.slice(1).map((c) => `${c} = ?`).join(', ')} WHERE id = ?`;

/** Ids per statement in `findByResultingTransactions`. */
const RESULTING_CHUNK = 500;

/** Newest first. Timestamps are whole seconds, so the later inserted row wins a tie. */
const NEWEST_FIRST = 'checked_at DESC, rowid DESC';

export interface BalanceCheckRepository {
  insert(c: BalanceCheck): Promise<void>;
  /** Writes every column except the id of the row with `c.id`. */
  update(c: BalanceCheck): Promise<void>;
  /** Deletes the row with `id` (one statement). */
  deleteById(id: string): Promise<void>;
  getById(id: string): Promise<BalanceCheck | null>;
  latestForAccount(accountId: AccountId): Promise<BalanceCheck | null>;
  /** The latest check of each account that has one, ordered by account id (one statement). */
  latestPerAccount(): Promise<BalanceCheck[]>;
  findByResultingTransaction(id: TransactionId): Promise<BalanceCheck | null>;
  /** The checks that wrote any of `ids`, in no set order; 500 ids per statement, none for no ids. */
  findByResultingTransactions(ids: readonly TransactionId[]): Promise<BalanceCheck[]>;
  /** Every check of the account, newest first. */
  listForAccount(accountId: AccountId): Promise<BalanceCheck[]>;
  /** Every check, ordered by id. */
  listAll(): Promise<BalanceCheck[]>;
}

export function balanceCheckRepository(ex: SqlExecutor): BalanceCheckRepository {
  async function one(sql: string, params: readonly SqlValue[]): Promise<BalanceCheck | null> {
    const row = await ex.get<BalanceCheckRow>(sql, params);
    return row === undefined ? null : mapBalanceCheckRow(row);
  }
  async function many(sql: string, params: readonly SqlValue[] = []): Promise<BalanceCheck[]> {
    return (await ex.all<BalanceCheckRow>(sql, params)).map(mapBalanceCheckRow);
  }

  return {
    async insert(c) {
      const row = toBalanceCheckRow(c);
      await ex.run(
        `INSERT INTO balance_checks (${COLUMNS}) VALUES (${COLUMN_NAMES.map(() => '?').join(', ')})`,
        COLUMN_NAMES.map((name) => row[name]),
      );
    },
    async update(c) {
      const row = toBalanceCheckRow(c);
      await ex.run(UPDATE_SQL, [...COLUMN_NAMES.slice(1).map((name) => row[name]), c.id]);
    },
    async deleteById(id) {
      await ex.run('DELETE FROM balance_checks WHERE id = ?', [id]);
    },
    getById: (id) => one(`SELECT ${COLUMNS} FROM balance_checks WHERE id = ?`, [id]),
    latestForAccount: (accountId) =>
      one(`SELECT ${COLUMNS} FROM balance_checks WHERE account_id = ? ORDER BY ${NEWEST_FIRST} LIMIT 1`, [accountId]),
    latestPerAccount: () =>
      many(
        `SELECT ${COLUMNS} FROM balance_checks AS c WHERE c.rowid = (
           SELECT l.rowid FROM balance_checks AS l WHERE l.account_id = c.account_id ORDER BY ${NEWEST_FIRST} LIMIT 1
         ) ORDER BY account_id`,
      ),
    findByResultingTransaction: (id) =>
      one(`SELECT ${COLUMNS} FROM balance_checks WHERE resulting_transaction_id = ?`, [id]),
    async findByResultingTransactions(ids) {
      const found: BalanceCheck[] = [];
      for (let from = 0; from < ids.length; from += RESULTING_CHUNK) {
        const chunk = ids.slice(from, from + RESULTING_CHUNK);
        // Only the "?" placeholders are built; every value is bound.
        found.push(...(await many(`SELECT ${COLUMNS} FROM balance_checks WHERE resulting_transaction_id IN (${chunk.map(() => '?').join(', ')})`, chunk)));
      }
      return found;
    },
    listForAccount: (accountId) =>
      many(`SELECT ${COLUMNS} FROM balance_checks WHERE account_id = ? ORDER BY ${NEWEST_FIRST}`, [accountId]),
    listAll: () => many(`SELECT ${COLUMNS} FROM balance_checks ORDER BY id`),
  };
}
