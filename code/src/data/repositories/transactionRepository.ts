import type { BalanceInput } from '../../domain/balance';
import type { BillWindows, MatchKey, MatchWindows } from '../../domain/commitments/matching';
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
import type { MatchCandidate } from '../../domain/planning';
import type { FigureRow, ReportRow } from '../../domain/reports';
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
  /**
   * The rows behind a report figure; only a drill sets it (G-65). `spent` is the same rows as `kind: 'out'`;
   * `received` is the SQL mirror of the domain `isIncomeRow`: `in`, and a correction into an asset account.
   */
  scope?: 'spent' | 'received';
  /** Like `categoryId`, for any of these; only a drill sets it. An empty list matches no rows, never every row. */
  categoryIds?: readonly CategoryId[];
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

/** The keys of the payments that may match a bill (P5-4, PL5-5), inside `start` to `end`, both included. */
export interface BillCandidateQuery {
  start: IsoDate;
  end: IsoDate;
  /** `out` rows with one of these payees. */
  payeeIds: readonly PayeeId[];
  /** `out` rows with one of these categories. */
  categoryIds: readonly CategoryId[];
  /** `move` rows into one of these accounts. */
  toAccountIds: readonly AccountId[];
}

/** A balance input with its date, so that the domain can take later rows back out of a balance. */
export type DatedBalanceInput = BalanceInput & { date: IsoDate };

/** A spending row for a category's typical month (PL5-19). */
export interface TypicalRow {
  id: TransactionId;
  kind: 'out' | 'back';
  date: IsoDate;
  amount: Money;
  /** For money back, the purchase's category (a back row stores none). */
  categoryId: CategoryId | null;
  /** For money back, the purchase's flag: only spending carries one (doc 04 §1 and §4). */
  excludeFromTypical: boolean;
  /** The purchase a money-back row belongs to, so it leaves a baseline with its purchase. */
  backOfId: TransactionId | null;
}

/** Ids per statement in `byIds`. */
const ID_CHUNK = 500;
/** Rows per statement in `billCandidates`. */
const CANDIDATE_CHUNK = 500;
/** Bound values per statement in `billWindowCandidates`. */
const WINDOW_PARAM_CHUNK = 400;

/** Ids per statement in `backAmountsFor`. */
const BACKS_CHUNK = 500;

/** Rows per statement in `reportRows`. */
const REPORT_CHUNK = 500;
/** Rows per statement in `figureRows`: a lean row is small, so each statement can hold more. */
const FIGURE_CHUNK = 2000;

/** The columns of a `ReportRow`, the parent's two, and the rowid that carries the keyset. */
type ReportQueryRow = Pick<
  TransactionRow,
  'id' | 'kind' | 'amount_paise' | 'date' | 'from_account_id' | 'to_account_id' | 'category_id' | 'payee_id' | 'essential' | 'back_of_id'
> & { parent_category_id: string | null; parent_payee_id: string | null; row_no: number };

const mapReportRow = (r: ReportQueryRow): ReportRow => ({
  id: r.id,
  kind: kindFromText(r.kind),
  amount: paise(r.amount_paise),
  date: r.date,
  fromAccountId: r.from_account_id,
  toAccountId: r.to_account_id,
  categoryId: r.category_id,
  payeeId: r.payee_id,
  essential: nullableBool(r.essential, 'transactions.essential'),
  backOfId: r.back_of_id,
  parentCategoryId: r.parent_category_id,
  parentPayeeId: r.parent_payee_id,
});

/** The columns of a `FigureRow` and the rowid. */
type FigureQueryRow = Pick<TransactionRow, 'kind' | 'amount_paise' | 'date' | 'from_account_id' | 'to_account_id'> & { row_no: number };

const mapFigureRow = (r: FigureQueryRow): FigureRow => ({
  kind: kindFromText(r.kind),
  amount: paise(r.amount_paise),
  date: r.date,
  fromAccountId: r.from_account_id,
  toAccountId: r.to_account_id,
});

const CANDIDATE_COLUMNS = `t.id, t.kind, t.amount_paise, t.date, t.payee_id, t.category_id, t.from_account_id, t.to_account_id`;

type CandidateQueryRow = Pick<
  TransactionRow,
  'id' | 'kind' | 'amount_paise' | 'date' | 'payee_id' | 'category_id' | 'from_account_id' | 'to_account_id'
>;

/**
 * `billCandidates` selects `out` and `move` rows only. `byIds` gives whatever kind a held row has now: a stored row
 * only needs its date and amount, and no matching rule takes a held or other-kind row.
 */
const mapCandidateRow = (r: CandidateQueryRow): MatchCandidate => ({
  id: r.id,
  kind: kindFromText(r.kind) as MatchCandidate['kind'],
  date: r.date,
  amount: paise(r.amount_paise),
  payeeId: r.payee_id,
  categoryId: r.category_id,
  fromAccountId: r.from_account_id,
  toAccountId: r.to_account_id,
});

type TypicalQueryRow = Pick<TransactionRow, 'id' | 'kind' | 'amount_paise' | 'date' | 'category_id' | 'exclude_from_typical' | 'back_of_id'> & {
  row_no: number;
};

const mapTypicalRow = (r: TypicalQueryRow): TypicalRow => ({
  id: r.id,
  kind: kindFromText(r.kind) as TypicalRow['kind'],
  date: r.date,
  amount: paise(r.amount_paise),
  categoryId: r.category_id,
  excludeFromTypical: boolFromInt(r.exclude_from_typical, 'transactions.exclude_from_typical'),
  backOfId: r.back_of_id,
});

/** What one chunked period read selects. Both selects name `t.date` and `t.rowid AS row_no`: the keyset. */
interface ReadShape {
  columns: string;
  join: string;
  chunk: number;
  /** An extra condition with no bound value. */
  only?: string;
}
const TYPICAL_SHAPE: ReadShape = {
  columns:
    `t.id, t.kind, t.amount_paise, t.date, ` +
    `CASE WHEN t.kind = 'back' THEN p.category_id ELSE t.category_id END AS category_id, ` +
    `CASE WHEN t.kind = 'back' THEN p.exclude_from_typical ELSE t.exclude_from_typical END AS exclude_from_typical, ` +
    `t.back_of_id`,
  join: ` LEFT JOIN transactions p ON p.id = t.back_of_id`,
  chunk: REPORT_CHUNK,
  // The unary + keeps the planner on `idx_tx_date`, which also gives the order.
  only: `+t.kind IN ('out', 'back')`,
};
const REPORT_SHAPE: ReadShape = {
  columns:
    `t.id, t.kind, t.amount_paise, t.date, t.from_account_id, t.to_account_id, t.category_id, t.payee_id, ` +
    `t.essential, t.back_of_id, p.category_id AS parent_category_id, p.payee_id AS parent_payee_id`,
  join: ` LEFT JOIN transactions p ON p.id = t.back_of_id`,
  chunk: REPORT_CHUNK,
};
const FIGURE_SHAPE: ReadShape = {
  columns: `t.kind, t.amount_paise, t.date, t.from_account_id, t.to_account_id`,
  join: '',
  chunk: FIGURE_CHUNK,
};

export const cursorOf = (t: Transaction): TransactionCursor => ({
  date: t.date,
  time: t.time ?? '',
  createdAt: t.createdAt,
  id: t.id,
});

const QUALIFIED_COLUMNS = FIELDS.map(([c]) => `t.${c}`).join(', ');
const ORDER_BY = `ORDER BY t.date DESC, COALESCE(t.time, '') DESC, t.created_at DESC, t.id DESC`;

/** The SQL mirrors of the domain `isSpendRow` and `isIncomeRow`. */
const SPENT_SQL = `(t.kind IN ('out', 'back') OR (t.kind = 'correction' AND t.from_account_id IS NOT NULL))`;
const RECEIVED_SQL = `(t.kind = 'in' OR (t.kind = 'correction' AND t.to_account_id IN (SELECT id FROM accounts WHERE class = 'asset')))`;

/** Only the "?" placeholders are built; every value is bound. */
const marksFor = (values: readonly unknown[]): string => values.map(() => '?').join(', ');

/** Leaves out a row when every account it names is in `ids`. The list and the report read share it (PL4-9). */
function hideAccounts(ids: readonly AccountId[], where: string[], params: SqlValue[]): void {
  if (ids.length === 0) return;
  const marks = marksFor(ids);
  where.push(`NOT ((t.from_account_id IS NULL OR t.from_account_id IN (${marks})) AND (t.to_account_id IS NULL OR t.to_account_id IN (${marks})))`);
  params.push(...ids, ...ids);
}

/**
 * Keeps a row whose own category, or its purchase's for money back (BD-73), is in `ids`; the statement must join the
 * purchase as `p`. No ids keeps no row, never every row: a zero Must-pay must not drill to all spending. The drill list
 * and the report read share it.
 */
function inCategories(ids: readonly CategoryId[], where: string[], params: SqlValue[]): void {
  if (ids.length === 0) {
    where.push('0');
    return;
  }
  const marks = marksFor(ids);
  where.push(`(t.category_id IN (${marks}) OR p.category_id IN (${marks}))`);
  params.push(...ids, ...ids);
}

/**
 * One chunk of a period read. `idx_tx_date` (date DESC, then rowid) gives both the range and the order, so nothing
 * is sorted; `after` is the last row of the chunk before and moves the upper bound down to its day.
 */
function buildPeriodQuery(
  shape: ReadShape,
  start: IsoDate,
  end: IsoDate,
  hideAccountIds: readonly AccountId[],
  categoryIds?: readonly CategoryId[],
  after?: { date: IsoDate; row_no: number },
): { sql: string; params: SqlValue[] } {
  const where = [`t.kind <> 'start'`, 't.date >= ?', 't.date <= ?'];
  const params: SqlValue[] = [start, after?.date ?? end];
  if (shape.only !== undefined) where.push(shape.only);
  if (categoryIds !== undefined) inCategories(categoryIds, where, params);
  hideAccounts(hideAccountIds, where, params);
  if (after !== undefined) {
    where.push('(t.date < ? OR t.rowid > ?)');
    params.push(after.date, after.row_no);
  }
  params.push(shape.chunk);
  return {
    sql:
      `SELECT ${shape.columns}, t.rowid AS row_no FROM transactions t${shape.join} ` +
      `WHERE ${where.join(' AND ')} ORDER BY t.date DESC, t.rowid LIMIT ?`,
    params,
  };
}

/** Reads a period chunk by chunk, each chunk after the last row of the one before, and maps every row. */
async function readPeriod<R extends { date: IsoDate; row_no: number }, T>(
  ex: SqlExecutor,
  shape: ReadShape,
  map: (row: R) => T,
  start: IsoDate,
  end: IsoDate,
  hideAccountIds: readonly AccountId[],
  categoryIds?: readonly CategoryId[],
): Promise<T[]> {
  const found: T[] = [];
  let after: R | undefined;
  for (;;) {
    const { sql, params } = buildPeriodQuery(shape, start, end, hideAccountIds, categoryIds, after);
    const rows = await ex.all<R>(sql, params);
    for (const r of rows) found.push(map(r));
    if (rows.length < shape.chunk) return found;
    after = rows[rows.length - 1];
  }
}

/**
 * One chunk of `billCandidates`, or null when every key list is empty. The unary + keeps the planner on `idx_tx_date`
 * (date range and order), so no chunk is sorted.
 */
function buildCandidateQuery(
  q: BillCandidateQuery,
  after?: { date: IsoDate; row_no: number },
): { sql: string; params: SqlValue[] } | null {
  const keys: string[] = [];
  const keyParams: SqlValue[] = [];
  const spend: string[] = [];
  const oneOf = (column: string, values: readonly string[], into: string[]) => {
    if (values.length === 0) return;
    into.push(`+${column} IN (${marksFor(values)})`);
    keyParams.push(...values);
  };
  oneOf('t.payee_id', q.payeeIds, spend);
  oneOf('t.category_id', q.categoryIds, spend);
  if (spend.length > 0) keys.push(`(+t.kind = 'out' AND (${spend.join(' OR ')}))`);
  const moves: string[] = [];
  oneOf('t.to_account_id', q.toAccountIds, moves);
  if (moves.length > 0) keys.push(`(+t.kind = 'move' AND ${moves[0]})`);
  if (keys.length === 0) return null;

  const where = ['t.date >= ?', 't.date <= ?', `(${keys.join(' OR ')})`];
  const params: SqlValue[] = [q.start, after?.date ?? q.end, ...keyParams];
  if (after !== undefined) {
    where.push('(t.date < ? OR t.rowid > ?)');
    params.push(after.date, after.row_no);
  }
  params.push(CANDIDATE_CHUNK);
  return {
    sql:
      `SELECT ${CANDIDATE_COLUMNS}, t.rowid AS row_no FROM transactions t ` +
      `WHERE ${where.join(' AND ')} ORDER BY t.date DESC, t.rowid LIMIT ?`,
    params,
  };
}

/**
 * Each key with the column that leads to its own index: `idx_tx_payee`, `idx_tx_category_date`,
 * `idx_tx_to_account_date`. The unary + keeps the planner off `idx_tx_kind_date`.
 */
const KEY_SQL: Record<MatchKey['kind'], string> = {
  payee: `t.payee_id = ? AND +t.kind = 'out'`,
  category: `t.category_id = ? AND +t.kind = 'out'`,
  // Any from account: the domain leaves a self-move out (`movesInto`).
  moveTo: `t.to_account_id = ? AND +t.kind = 'move'`,
};

const keyValue = (key: MatchKey): string =>
  key.kind === 'payee' ? key.payeeId : key.kind === 'category' ? key.categoryId : key.toAccountId;

/**
 * The statements of `billWindowCandidates`: one OR arm per bill, key AND band AND any of its windows, and at most
 * `WINDOW_PARAM_CHUNK` bound values in each statement. A bill whose windows do not fit goes on in the next statement,
 * with its key and band again.
 */
function buildWindowQueries(bills: readonly BillWindows[]): { sql: string; params: SqlValue[] }[] {
  const queries: { sql: string; params: SqlValue[] }[] = [];
  let arms: string[] = [];
  let params: SqlValue[] = [];
  const close = () => {
    if (arms.length === 0) return;
    queries.push({ sql: `SELECT ${CANDIDATE_COLUMNS} FROM transactions t WHERE ${arms.join(' OR ')}`, params });
    arms = [];
    params = [];
  };
  for (const { key, band, windows } of bills) {
    const head: SqlValue[] = band === null ? [keyValue(key)] : [keyValue(key), band.min, band.max];
    const amount = band === null ? '' : ' AND t.amount_paise BETWEEN ? AND ?';
    for (let from = 0; from < windows.length; ) {
      // A window binds two values.
      const room = Math.floor((WINDOW_PARAM_CHUNK - params.length - head.length) / 2);
      if (room < 1) {
        close();
        continue;
      }
      const part = windows.slice(from, from + room);
      arms.push(`(${KEY_SQL[key.kind]}${amount} AND (${part.map(() => 't.date BETWEEN ? AND ?').join(' OR ')}))`);
      params.push(...head, ...part.flatMap((w) => [w.start, w.end]));
      from += part.length;
    }
  }
  close();
  return queries;
}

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
  if (filter.kind === 'out') where.push(SPENT_SQL);
  else if (filter.kind !== undefined) {
    where.push('t.kind = ?');
    params.push(filter.kind);
  }
  if (filter.scope !== undefined) where.push(filter.scope === 'spent' ? SPENT_SQL : RECEIVED_SQL);
  if (filter.accountId !== undefined) {
    where.push('(t.from_account_id = ? OR t.to_account_id = ?)');
    params.push(filter.accountId, filter.accountId);
  }
  if (filter.categoryId !== undefined) {
    where.push('(t.category_id = ? OR p.category_id = ?)');
    params.push(filter.categoryId, filter.categoryId);
  }
  if (filter.categoryIds !== undefined) inCategories(filter.categoryIds, where, params);
  if (filter.payeeId !== undefined) {
    where.push('(t.payee_id = ? OR p.payee_id = ?)');
    params.push(filter.payeeId, filter.payeeId);
  }
  hideAccounts(filter.hideAccountIds ?? [], where, params);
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
  /**
   * The payments that may match a bill (PL5-4, PL5-5): `out` rows by payee or category and `move` rows into the
   * targets, in no set order for the caller. One statement per 500 rows; none when every key list is empty.
   */
  billCandidates(q: BillCandidateQuery): Promise<MatchCandidate[]>;
  /**
   * The bounded form of `billCandidates` (Task 28b): every `out` or `move` row that a bill's key, amount band and one
   * of its inclusive date windows admit, as `matchWindows` gives them, each row once, in no set order. At most 400
   * bound values per statement; no statement when there is no window. Held rows are not part of it (`byIds`).
   */
  billWindowCandidates(windows: Pick<MatchWindows, 'bills'>): Promise<MatchCandidate[]>;
  /** The rows with these ids, whatever their date (M7); 500 ids per statement, none for no ids. */
  byIds(ids: readonly TransactionId[]): Promise<MatchCandidate[]>;
  /**
   * The dated balance inputs of the rows after `date` that touch any of `accountIds`, each once, in no set order.
   * `start` rows are left out: an opening balance stands for what was there before the app's history, so it is never
   * "later" than a date, though it is dated the day the account was added.
   */
  rowsAfter(accountIds: readonly AccountId[], date: IsoDate): Promise<DatedBalanceInput[]>;
  /**
   * The `out` and `back` rows from `start` to `end`, both included, for a category's typical month; `hideAccountIds`
   * hides rows as `reportRows` does (PL4-9). One statement per 500 rows.
   */
  typicalRows(start: IsoDate, end: IsoDate, hideAccountIds: readonly AccountId[]): Promise<TypicalRow[]>;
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
  /**
   * Every row from `start` to `end`, both included, `start` rows excluded, with its purchase's category and payee for
   * money back; in no set order for the caller. `hideAccountIds` hides rows as `queryPage` does. `categoryIds` keeps the
   * rows of those categories only (own, or the purchase's for money back; an empty list keeps none). One statement per
   * 500 rows; no aggregate and no arithmetic (the domain adds).
   */
  reportRows(start: IsoDate, end: IsoDate, hideAccountIds: readonly AccountId[], categoryIds?: readonly CategoryId[]): Promise<ReportRow[]>;
  /**
   * The rows of `reportRows` with only the fields that Spent, the comparison and the reliability facts read: no id, no
   * category, no purchase lookup. One statement per 2,000 rows. The Home read.
   */
  figureRows(start: IsoDate, end: IsoDate, hideAccountIds: readonly AccountId[]): Promise<FigureRow[]>;
  /**
   * The dates of the earliest and latest entry (`start` rows are not entries); both null when there is none.
   * `hideAccountIds` hides rows as `reportRows` does (PL4-9), so a month of hidden rows never starts the history.
   */
  firstAndLastEntry(hideAccountIds?: readonly AccountId[]): Promise<{ first: IsoDate | null; last: IsoDate | null }>;
  /**
   * The distinct dates that hold an entry, newest first (`start` rows are not entries); `hideAccountIds` hides rows as
   * `reportRows` does (PL4-9). Dates only, no amount: the domain maps them to periods (the R-02 chips).
   */
  entryDates(hideAccountIds: readonly AccountId[]): Promise<IsoDate[]>;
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
    async billCandidates(q) {
      const found: MatchCandidate[] = [];
      let after: { date: IsoDate; row_no: number } | undefined;
      for (;;) {
        const query = buildCandidateQuery(q, after);
        if (query === null) return found;
        const rows = await ex.all<CandidateQueryRow & { row_no: number }>(query.sql, query.params);
        for (const r of rows) found.push(mapCandidateRow(r));
        if (rows.length < CANDIDATE_CHUNK) return found;
        after = rows[rows.length - 1];
      }
    },
    async billWindowCandidates({ bills }) {
      // By id: a row that bills of two statements admit comes back from both. Within one statement the OR gives it once.
      const found = new Map<TransactionId, MatchCandidate>();
      for (const { sql, params } of buildWindowQueries(bills)) {
        for (const r of await ex.all<CandidateQueryRow>(sql, params)) found.set(r.id, mapCandidateRow(r));
      }
      return [...found.values()];
    },
    async byIds(ids) {
      const found: MatchCandidate[] = [];
      for (let from = 0; from < ids.length; from += ID_CHUNK) {
        const chunk = ids.slice(from, from + ID_CHUNK);
        // Only the "?" placeholders are built; every value is bound.
        const rows = await ex.all<CandidateQueryRow>(
          `SELECT ${CANDIDATE_COLUMNS} FROM transactions t WHERE t.id IN (${marksFor(chunk)})`,
          chunk,
        );
        for (const r of rows) found.push(mapCandidateRow(r));
      }
      return found;
    },
    async rowsAfter(accountIds, date) {
      if (accountIds.length === 0) return [];
      // Each arm of the OR is answered by its own (account, date) index.
      const marks = marksFor(accountIds);
      const rows = await ex.all<Pick<TransactionRow, 'date' | 'amount_paise' | 'from_account_id' | 'to_account_id'>>(
        `SELECT date, amount_paise, from_account_id, to_account_id FROM transactions ` +
          `WHERE kind <> 'start' AND ((from_account_id IN (${marks}) AND date > ?) OR (to_account_id IN (${marks}) AND date > ?))`,
        [...accountIds, date, ...accountIds, date],
      );
      return rows.map((r) => ({ date: r.date, amount: paise(r.amount_paise), fromAccountId: r.from_account_id, toAccountId: r.to_account_id }));
    },
    typicalRows: (start, end, hideAccountIds) => readPeriod(ex, TYPICAL_SHAPE, mapTypicalRow, start, end, hideAccountIds),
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
    reportRows: (start, end, hideAccountIds, categoryIds) =>
      readPeriod(ex, REPORT_SHAPE, mapReportRow, start, end, hideAccountIds, categoryIds),
    figureRows: (start, end, hideAccountIds) => readPeriod(ex, FIGURE_SHAPE, mapFigureRow, start, end, hideAccountIds),
    async firstAndLastEntry(hideAccountIds = []) {
      const where = [`t.kind <> 'start'`];
      const params: SqlValue[] = [];
      hideAccounts(hideAccountIds, where, params);
      const clause = where.join(' AND ');
      // Two subqueries: each MIN or MAX then stops at the first matching row from its end of `idx_tx_date`.
      const row = await ex.get<{ first_date: string | null; last_date: string | null }>(
        `SELECT (SELECT MIN(t.date) FROM transactions t WHERE ${clause}) AS first_date, ` +
          `(SELECT MAX(t.date) FROM transactions t WHERE ${clause}) AS last_date`,
        [...params, ...params],
      );
      return { first: row?.first_date ?? null, last: row?.last_date ?? null };
    },
    async entryDates(hideAccountIds) {
      const where = [`t.kind <> 'start'`];
      const params: SqlValue[] = [];
      hideAccounts(hideAccountIds, where, params);
      // `idx_tx_date` gives the dates in order, so DISTINCT needs no sort.
      const rows = await ex.all<{ date: string }>(
        `SELECT DISTINCT t.date AS date FROM transactions t WHERE ${where.join(' AND ')} ORDER BY t.date DESC`,
        params,
      );
      return rows.map((r) => r.date);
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
