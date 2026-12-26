import type { BalanceInput } from '../../domain/balance';
import {
  SYSTEM_IDS,
  type AccountId,
  type CategoryId,
  type CategoryKind,
  type PayeeId,
  type Transaction,
  type TransactionId,
  type TransactionKind,
} from '../../domain/entities';
import { paise, type Money } from '../../domain/money';
import type { HhMm, IsoDate, IsoTimestamp } from '../../domain/time';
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

/**
 * What the Transactions list filters in SQL (phase-2 Task 24, doc 17 §2). Every field is optional and they combine with
 * AND. `kind: 'out'` means every spend row (the SQL mirror of the domain `isSpendRow`: `out`, `back`, and a correction
 * that took money out); any other kind matches that stored kind only (prototype line 4345).
 */
export interface TransactionPageFilter {
  /** First and last date of the range, both included. */
  start?: IsoDate;
  end?: IsoDate;
  kind?: 'out' | 'in' | 'move' | 'back' | 'correction';
  /** The row's from or to account. */
  accountId?: AccountId;
  /** The row's own category, or for money back its purchase's (doc 04 §4: a back row stores none). */
  categoryId?: CategoryId;
  /** The row's own payee, or for money back its purchase's (a back row stores none; prototype 4347). */
  payeeId?: PayeeId;
  /** A row is left out when every account it names is in this list (the archived accounts). */
  hideAccountIds?: readonly AccountId[];
  /** `start` rows are left out unless this is true (they are balances, not entries). */
  includeStart?: boolean;
}

/** The sort key of a row: the keyset cursor. `time` is '' for a row without one, which sorts after any time. */
export interface TransactionCursor {
  date: IsoDate;
  time: HhMm | '';
  createdAt: IsoTimestamp;
  id: TransactionId;
}

/**
 * A listed row with its payee's name, read by the same statement so that search needs no second read. A `back` row
 * also carries its purchase's category and payee name (both null on any other row), wherever the purchase's date is.
 */
export interface TransactionListEntry {
  transaction: Transaction;
  payeeName: string | null;
  parentCategoryId: CategoryId | null;
  parentPayeeName: string | null;
}

/** One `back` row of a purchase: what came back. */
export interface BackAmount {
  parentId: TransactionId;
  amount: Money;
}

/** Ids per statement in `backAmountsFor`. */
const BACKS_CHUNK = 500;

export const cursorOf = (t: Transaction): TransactionCursor => ({
  date: t.date,
  time: t.time ?? '',
  createdAt: t.createdAt,
  id: t.id,
});

const QUALIFIED_COLUMNS = FIELDS.map(([c]) => `t.${c}`).join(', ');
const ORDER_BY = `ORDER BY t.date DESC, COALESCE(t.time, '') DESC, t.created_at DESC, t.id DESC`;

/**
 * The page statement and its bound values, exported so a test can ask SQLite for its plan. Only the "?" placeholders
 * are built; every value is bound. `idx_tx_date` answers the date range, which starts at the cursor's day; only the
 * rows of the days read are sorted, so a page costs the same at any depth (SQLite sorts the tail of the order per date).
 */
export function buildPageQuery(
  filter: TransactionPageFilter,
  limit: number,
  after?: TransactionCursor,
): { sql: string; params: SqlValue[] } {
  const where: string[] = [];
  const params: SqlValue[] = [];
  if (filter.includeStart !== true) where.push(`t.kind <> 'start'`);
  if (filter.start !== undefined) {
    where.push('t.date >= ?');
    params.push(filter.start);
  }
  if (filter.end !== undefined) {
    where.push('t.date <= ?');
    params.push(filter.end);
  }
  if (filter.kind === 'out') where.push(`(t.kind IN ('out', 'back') OR (t.kind = 'correction' AND t.from_account_id IS NOT NULL))`);
  else if (filter.kind !== undefined) {
    where.push('t.kind = ?');
    params.push(filter.kind);
  }
  if (filter.accountId !== undefined) {
    where.push('(t.from_account_id = ? OR t.to_account_id = ?)');
    params.push(filter.accountId, filter.accountId);
  }
  if (filter.categoryId !== undefined) {
    where.push('(t.category_id = ? OR p.category_id = ?)');
    params.push(filter.categoryId, filter.categoryId);
  }
  if (filter.payeeId !== undefined) {
    where.push('(t.payee_id = ? OR p.payee_id = ?)');
    params.push(filter.payeeId, filter.payeeId);
  }
  const hidden = filter.hideAccountIds ?? [];
  if (hidden.length > 0) {
    const marks = hidden.map(() => '?').join(', ');
    where.push(`NOT ((t.from_account_id IS NULL OR t.from_account_id IN (${marks})) AND (t.to_account_id IS NULL OR t.to_account_id IN (${marks})))`);
    params.push(...hidden, ...hidden);
  }
  if (after !== undefined) {
    // `date <= cursor` starts the index range at the cursor's day; the row-value test then settles the ties inside it.
    where.push('t.date <= ?');
    params.push(after.date);
    where.push(`(t.date, COALESCE(t.time, ''), t.created_at, t.id) < (?, ?, ?, ?)`);
    params.push(after.date, after.time, after.createdAt, after.id);
  }
  params.push(limit);
  return {
    sql:
      `SELECT ${QUALIFIED_COLUMNS}, py.name AS payee_name, p.category_id AS parent_category_id, pp.name AS parent_payee_name ` +
      `FROM transactions t LEFT JOIN payees py ON py.id = t.payee_id ` +
      `LEFT JOIN transactions p ON p.id = t.back_of_id LEFT JOIN payees pp ON pp.id = p.payee_id` +
      (where.length > 0 ? ` WHERE ${where.join(' AND ')}` : '') +
      ` ${ORDER_BY} LIMIT ?`,
    params,
  };
}

export interface TransactionRepository {
  insert(t: Transaction): Promise<void>;
  /** Rewrites every column of the row with `t.id` except `id` (one statement, at most one row changed). */
  update(t: Transaction): Promise<void>;
  /** Deletes the row with `id` (one statement). A `back` that still points at it fails the RESTRICT foreign key. */
  deleteById(id: TransactionId): Promise<void>;
  getById(id: TransactionId): Promise<Transaction | null>;
  /** Rows whose from or to account is in `ids`, each once, ordered by id. */
  listTouching(ids: readonly AccountId[]): Promise<Transaction[]>;
  /** Rows with the Outside account on either side, each once, in no set order (EX-06): the domain sorts and groups them. */
  listOutside(): Promise<Transaction[]>;
  /**
   * The lean balance read (phase-2 Task 4, BD-33): only the amount and the two account columns of every row whose
   * from or to account is in `ids`, each row once, in no set order. Every amount passes `paise()`.
   */
  balanceInputs(ids: readonly AccountId[]): Promise<BalanceInput[]>;
  /** The `back` rows that point at `parentId`, ordered by id. */
  listBacksOf(parentId: TransactionId): Promise<Transaction[]>;
  /** The amount of every `back` row of any of `parentIds`, in no set order; 500 ids per statement, none for no ids. */
  backAmountsFor(parentIds: readonly TransactionId[]): Promise<BackAmount[]>;
  /** The rows that share `groupId`, ordered by id (D-22 linked records). */
  listByGroup(groupId: string): Promise<Transaction[]>;
  listAll(): Promise<Transaction[]>;
  /**
   * One page of the list in display order (date, time, `created_at`, id, all descending): at most `limit` rows strictly
   * after the cursor, which is the key of the last row of the page before. Keyset paging: the index range starts at the cursor's day.
   */
  queryPage(filter: TransactionPageFilter, limit: number, after?: TransactionCursor): Promise<TransactionListEntry[]>;
  /** The category and date of every `kind` row from `since` on that has a category (quick categories, BD-47). */
  recentCategoryUses(kind: CategoryKind, since: IsoDate): Promise<{ categoryId: CategoryId; date: IsoDate }[]>;
  /**
   * The account of the most recently entered `kind` row (BD-41; by `created_at`, so a backdated entry counts): the source
   * account of a Spent or a Moved, the account a Received went into. Null when there is no such entry.
   */
  lastAccountForKind(kind: 'out' | 'in' | 'move'): Promise<AccountId | null>;
  /**
   * Whether any entry exists: a row that is not `start` and names at least one live (not archived) account, the same
   * rows `queryPage` returns with the archived accounts hidden. One statement that stops at the first such row.
   */
  hasUserTransactions(): Promise<boolean>;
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
    async listOutside() {
      // The OR is answered by a MULTI-INDEX OR over idx_tx_account_date and idx_tx_to_account_date.
      const rows = await ex.all<TransactionRow>(`SELECT ${COLUMNS} FROM transactions WHERE from_account_id = ? OR to_account_id = ?`, [
        SYSTEM_IDS.outside,
        SYSTEM_IDS.outside,
      ]);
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
    async backAmountsFor(parentIds) {
      const found: BackAmount[] = [];
      for (let from = 0; from < parentIds.length; from += BACKS_CHUNK) {
        const ids = parentIds.slice(from, from + BACKS_CHUNK);
        // Only the "?" placeholders are built; every value is bound. Only a `back` row has a `back_of_id` (ck_tx_back_of).
        const rows = await ex.all<{ back_of_id: string; amount_paise: number }>(
          `SELECT back_of_id, amount_paise FROM transactions WHERE back_of_id IN (${ids.map(() => '?').join(', ')})`,
          ids,
        );
        for (const r of rows) found.push({ parentId: r.back_of_id, amount: paise(r.amount_paise) });
      }
      return found;
    },
    async listByGroup(groupId) {
      const rows = await ex.all<TransactionRow>(`SELECT ${COLUMNS} FROM transactions WHERE group_id = ? ORDER BY id`, [groupId]);
      return rows.map(mapTransactionRow);
    },
    async listAll() {
      return (await ex.all<TransactionRow>(`SELECT ${COLUMNS} FROM transactions ORDER BY id`)).map(mapTransactionRow);
    },
    async queryPage(filter, limit, after) {
      const { sql, params } = buildPageQuery(filter, limit, after);
      const rows = await ex.all<
        TransactionRow & { payee_name: string | null; parent_category_id: string | null; parent_payee_name: string | null }
      >(sql, params);
      return rows.map((r) => ({
        transaction: mapTransactionRow(r),
        payeeName: r.payee_name,
        parentCategoryId: r.parent_category_id,
        parentPayeeName: r.parent_payee_name,
      }));
    },
    async recentCategoryUses(kind, since) {
      // `idx_tx_kind_date` answers the kind and the date bound.
      const rows = await ex.all<{ category_id: string; date: string }>(
        'SELECT category_id, date FROM transactions WHERE kind = ? AND date >= ? AND category_id IS NOT NULL',
        [kind, since],
      );
      return rows.map((r) => ({ categoryId: r.category_id, date: r.date }));
    },
    async lastAccountForKind(kind) {
      const column = kind === 'in' ? 'to_account_id' : 'from_account_id';
      const row = await ex.get<{ account_id: string | null }>(
        `SELECT ${column} AS account_id FROM transactions WHERE kind = ? ORDER BY created_at DESC, id DESC LIMIT 1`,
        [kind],
      );
      return row?.account_id ?? null;
    },
    async hasUserTransactions() {
      const row = await ex.get<{ found: number }>(
        `SELECT EXISTS(SELECT 1 FROM transactions t WHERE t.kind <> 'start' AND NOT (` +
          `(t.from_account_id IS NULL OR t.from_account_id IN (SELECT id FROM accounts WHERE is_archived = 1)) AND ` +
          `(t.to_account_id IS NULL OR t.to_account_id IN (SELECT id FROM accounts WHERE is_archived = 1)))) AS found`,
      );
      return row?.found === 1;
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
