/**
 * Transactions and reference rows <-> CSV records (doc 16 §1, PL7-7, PL7-8, PL7-11k, PL7-13, OQ7-4). Columns are
 * matched by name. A parser checks one row against itself (types and the schema's row constraints); references,
 * entry rules, bounds and dates after today belong to the import plan.
 */
import {
  SYSTEM_IDS,
  type Account,
  type AccountClass,
  type AccountId,
  type AccountSubtype,
  type Category,
  type CategoryId,
  type CategoryKind,
  type CommitmentId,
  type PayeeId,
  type Transaction,
  type TransactionKind,
} from '../entities';
import { paise, type Money } from '../money';
import { normalizePayeeName, PAYEE_NAME_MAX, type Payee } from '../payees';
import type { Cadence, Commitment } from '../planning';
import { isValidHhMm, isValidIsoDate, isValidTimestamp } from '../time';
import { ACCOUNT_NAME_MAX, charLength } from '../validation/accountRules';
import { CATEGORY_NAME_MAX } from '../validation/categoryRules';
import { BILL_NAME_MAX } from '../validation/commitmentRules';
import { escapeText, unescapeText } from './csv';
import type { CsvRecord, CsvSheet, ImportReason } from './types';

export const TRANSACTION_COLUMNS: readonly string[] = [
  'id', 'date', 'time', 'kind', 'amount_paise', 'from_account_id', 'from_account_name', 'to_account_id',
  'to_account_name', 'category_id', 'category_name', 'payee_id', 'payee_name', 'note', 'essential', 'repeating',
  'back_of_id', 'commitment_id', 'group_id', 'outside_label', 'exclude_from_typical', 'created_at', 'updated_at',
];
export const ACCOUNT_COLUMNS: readonly string[] = [
  'id', 'name', 'icon', 'class', 'subtype', 'counts_as_available', 'due_day', 'is_system', 'is_archived', 'is_private',
  'sort_order', 'created_at', 'updated_at',
];
export const CATEGORY_COLUMNS: readonly string[] = [
  'id', 'name', 'icon', 'kind', 'essential_default', 'repeating_default', 'is_system', 'sort_order', 'created_at',
  'updated_at',
];
/** No `normalized_name`: it is derived from `name`. */
export const PAYEE_COLUMNS: readonly string[] = ['id', 'name', 'usual_category_id', 'times_used', 'first_seen', 'last_seen'];
export const COMMITMENT_COLUMNS: readonly string[] = [
  'id', 'name', 'kind', 'payee_id', 'category_id', 'account_id', 'to_account_id', 'expected_amount_paise', 'cadence',
  'cadence_days', 'next_due', 'is_active', 'source', 'created_at', 'updated_at',
];

/** For people only: written on export, never read on import (doc 16 §1), so a file may lack them. */
const NAME_ONLY = ['from_account_name', 'to_account_name', 'category_name', 'payee_name'];
/** The free-text columns: the only ones escaped against spreadsheet formulas (PL7-8). */
const TEXT_COLUMNS: ReadonlySet<string> = new Set([...NAME_ONLY, 'name', 'icon', 'note', 'outside_label']);
const BOOLEAN_COLUMNS: ReadonlySet<string> = new Set([
  'essential', 'repeating', 'exclude_from_typical', 'counts_as_available', 'is_system', 'is_archived', 'is_private',
  'essential_default', 'repeating_default', 'is_active',
]);

const SHEETS: readonly (readonly [CsvSheet, readonly string[]])[] = [
  ['transactions', TRANSACTION_COLUMNS.filter((c) => !NAME_ONLY.includes(c))],
  ['accounts', ACCOUNT_COLUMNS],
  ['categories', CATEGORY_COLUMNS],
  ['payees', PAYEE_COLUMNS],
  ['commitments', COMMITMENT_COLUMNS],
];

/** The row without the blank cells a spreadsheet adds at its end when it saves a file again. */
function width(cells: readonly string[]): number {
  let n = cells.length;
  while (n > 0 && cells[n - 1]!.trim() === '') n--;
  return n;
}

/** By the column row, not the file name (PL7-7). Unknown columns are allowed; a missing or repeated one is not. */
export function sheetOf(columns: readonly string[]): CsvSheet | null {
  const matches = SHEETS.filter(([, required]) =>
    required.every((name) => columns.indexOf(name) !== -1 && columns.indexOf(name) === columns.lastIndexOf(name)),
  );
  return matches.length === 1 ? matches[0]![0] : null;
}

type Stored = string | number | boolean | null;

/** One stored row as a record, in column order: NULL is an empty cell and free text is escaped. */
function toRecord(columns: readonly string[], row: Readonly<Record<string, Stored | undefined>>): CsvRecord {
  return columns.map((column) => {
    const stored = row[column];
    if (stored === null || stored === undefined) return '';
    const text = String(stored);
    return TEXT_COLUMNS.has(column) ? escapeText(text) : text;
  });
}

/** INV-15: asserted before a figure is written. */
const money = (m: Money): number => paise(m);

/** The names written beside the IDs. */
export interface NameLookup {
  accounts: ReadonlyMap<AccountId, { readonly name: string }>;
  categories: ReadonlyMap<CategoryId, { readonly name: string }>;
  payees: ReadonlyMap<PayeeId, { readonly name: string }>;
}

const nameOf = (map: ReadonlyMap<string, { readonly name: string }>, id: string | null): string | null =>
  id === null ? null : (map.get(id)?.name ?? null);

export function transactionRecord(t: Transaction, names: NameLookup): CsvRecord {
  return toRecord(TRANSACTION_COLUMNS, {
    id: t.id,
    date: t.date,
    time: t.time,
    kind: t.kind,
    amount_paise: money(t.amount),
    from_account_id: t.fromAccountId,
    from_account_name: nameOf(names.accounts, t.fromAccountId),
    to_account_id: t.toAccountId,
    to_account_name: nameOf(names.accounts, t.toAccountId),
    category_id: t.categoryId,
    category_name: nameOf(names.categories, t.categoryId),
    payee_id: t.payeeId,
    payee_name: nameOf(names.payees, t.payeeId),
    note: t.note,
    essential: t.essential,
    repeating: t.repeating,
    back_of_id: t.backOfId,
    commitment_id: t.commitmentId,
    group_id: t.groupId,
    outside_label: t.outsideLabel,
    exclude_from_typical: t.excludeFromTypical,
    created_at: t.createdAt,
    updated_at: t.updatedAt,
  });
}

export function accountRecord(a: Account): CsvRecord {
  return toRecord(ACCOUNT_COLUMNS, {
    id: a.id,
    name: a.name,
    icon: a.icon,
    class: a.class,
    subtype: a.subtype,
    counts_as_available: a.countsAsAvailable,
    due_day: a.dueDay,
    is_system: a.isSystem,
    is_archived: a.isArchived,
    is_private: a.isPrivate,
    sort_order: a.sortOrder,
    created_at: a.createdAt,
    updated_at: a.updatedAt,
  });
}

export function categoryRecord(c: Category): CsvRecord {
  return toRecord(CATEGORY_COLUMNS, {
    id: c.id,
    name: c.name,
    icon: c.icon,
    kind: c.kind,
    essential_default: c.essentialDefault,
    repeating_default: c.repeatingDefault,
    is_system: c.isSystem,
    sort_order: c.sortOrder,
    created_at: c.createdAt,
    updated_at: c.updatedAt,
  });
}

export function payeeRecord(p: Payee): CsvRecord {
  return toRecord(PAYEE_COLUMNS, {
    id: p.id,
    name: p.name,
    usual_category_id: p.usualCategoryId,
    times_used: p.timesUsed,
    first_seen: p.firstSeen,
    last_seen: p.lastSeen,
  });
}

/** `cadence_days` and `source` as the repository writes them: the app has no other value yet (G-45). */
export function commitmentRecord(c: Commitment): CsvRecord {
  return toRecord(COMMITMENT_COLUMNS, {
    id: c.id,
    name: c.name,
    kind: c.kind,
    payee_id: c.payeeId,
    category_id: c.categoryId,
    account_id: c.accountId,
    to_account_id: c.toAccountId,
    expected_amount_paise: money(c.expected),
    cadence: c.cadence,
    cadence_days: null,
    next_due: c.anchor,
    is_active: c.isActive,
    source: 'user_added',
    created_at: c.createdAt,
    updated_at: c.updatedAt,
  });
}

/** Salvage (PL7-16): a stored row with no domain decode. Only the stored 1 and 0 of a boolean are renamed. */
export function rawRecord(columns: readonly string[], row: Readonly<Record<string, string | number | null>>): CsvRecord {
  const stored = (column: string) => {
    const value = row[column];
    return BOOLEAN_COLUMNS.has(column) && (value === 1 || value === 0) ? value === 1 : value;
  };
  return toRecord(columns, Object.fromEntries(columns.map((column) => [column, stored(column)])));
}

/** `formulaText`: a text cell arrived unescaped and would run in a spreadsheet; the plan warns (PL7-8). */
export type ParsedRow<T> = { row: number; value: T; formulaText?: true } | { row: number; issue: ImportReason };

/** A parsed row that no rule has checked yet. */
export type TransactionDraftWithId = Transaction;

class Refusal {
  constructor(readonly reason: ImportReason) {}
}

function refuse(reason: ImportReason): never {
  throw new Refusal(reason);
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const INTEGER_RE = /^[0-9]{1,16}$/;
/** A NUL, or the mark a decoder leaves for bytes that are not UTF-8 (PL7-11f). */
const BAD_TEXT_RE = /[\u0000\uFFFD]/;
const SYSTEM_ID_SET: ReadonlySet<string> = new Set(Object.values(SYSTEM_IDS));

function integer(text: string, reason: ImportReason): number {
  const n = INTEGER_RE.test(text) ? Number(text) : Number.NaN;
  return Number.isSafeInteger(n) ? n : refuse(reason);
}

/** An ID as it may be reported or logged (PL7-10, PL7-24): a system ID, or a UUID in lower case; else null. */
export function readableIdOf(raw: string): string | null {
  if (SYSTEM_ID_SET.has(raw)) return raw;
  return UUID_RE.test(raw) ? raw.toLowerCase() : null;
}

/**
 * The ID a refused row is reported with (PL7-10): a UUID or a system ID, else null. No other file text. Also reads the
 * `group_id` of a row that does not parse, so that its group is known to be short.
 */
export function readableId(rec: CsvRecord, columns: readonly string[], column: 'id' | 'group_id' = 'id'): string | null {
  return readableIdOf(rec[columns.indexOf(column)] ?? '');
}

/** Typed readers over one record. Each refuses the row with its reason. */
function cellsOf(rec: CsvRecord, columns: readonly string[]) {
  let formula = false;
  const raw = (name: string): string => rec[columns.indexOf(name)] ?? '';
  const oneOf = <T extends string>(name: string, values: readonly T[], reason: ImportReason = 'invalid_shape'): T =>
    values.find((v) => v === raw(name)) ?? refuse(reason);
  const text = (name: string): string => {
    const read = unescapeText(raw(name));
    formula ||= read.formula;
    return read.text;
  };
  /** Lower case, as the app generates it, so that `ABC…` finds the row `abc…`. */
  const uuid = (name: string): string => (UUID_RE.test(raw(name)) ? raw(name).toLowerCase() : refuse('invalid_id'));
  /** A reference: a UUID or one of the four system IDs (doc 16 §2). */
  const reference = (name: string): string => (SYSTEM_ID_SET.has(raw(name)) ? raw(name) : uuid(name));
  /** Any case: a spreadsheet saves `TRUE` and `FALSE`. */
  const bool = (name: string): boolean => {
    const value = raw(name).toLowerCase();
    return value === 'true' || (value === 'false' ? false : refuse('invalid_shape'));
  };
  return {
    raw,
    oneOf,
    text,
    reference,
    bool,
    hasFormula: () => formula,
    /** Also the ID of a row that the app always generates. */
    uuid,
    optionalReference: (name: string): string | null => (raw(name) === '' ? null : reference(name)),
    optionalText: (name: string): string | null => (raw(name) === '' ? null : text(name)),
    optionalBool: (name: string): boolean | null => (raw(name) === '' ? null : bool(name)),
    /** 1 to `max` characters, as the schema counts them. */
    name: (max: number): string => {
      const value = text('name');
      const length = charLength(value);
      return length >= 1 && length <= max ? value : refuse('invalid_shape');
    },
    amount: (name: string): Money => {
      const n = integer(raw(name), 'invalid_amount');
      return n > 0 ? paise(n) : refuse('invalid_amount');
    },
    count: (name: string): number => integer(raw(name), 'invalid_shape'),
    date: (name: string): string => (isValidIsoDate(raw(name)) ? raw(name) : refuse('invalid_date')),
    time: (name: string): string | null => {
      if (raw(name) === '') return null;
      return isValidHhMm(raw(name)) ? raw(name) : refuse('invalid_time');
    },
    timestamp: (name: string): string => (isValidTimestamp(raw(name)) ? raw(name) : refuse('invalid_date')),
  };
}

type Cells = ReturnType<typeof cellsOf>;

function parseRow<T>(rec: CsvRecord, columns: readonly string[], row: number, build: (c: Cells) => T): ParsedRow<T> {
  const used = width(columns);
  try {
    if (rec.some((cell) => BAD_TEXT_RE.test(cell))) refuse('invalid_text');
    // A blank line, a cut line, or cells past the last column (an unquoted comma).
    if (width(rec) === 0 || rec.length < used || width(rec) > used) refuse('invalid_shape');
    const cells = cellsOf(rec, columns);
    const value = build(cells);
    return cells.hasFormula() ? { row, value, formulaText: true } : { row, value };
  } catch (e) {
    if (e instanceof Refusal) return { row, issue: e.reason };
    throw e;
  }
}

const KINDS: readonly TransactionKind[] = ['out', 'in', 'move', 'back', 'correction', 'start'];

export function parseTransactionRecord(
  rec: CsvRecord,
  columns: readonly string[],
  row: number,
): ParsedRow<TransactionDraftWithId> {
  return parseRow(rec, columns, row, (c): Transaction => ({
    id: c.uuid('id'),
    kind: c.oneOf('kind', KINDS, 'invalid_kind'),
    amount: c.amount('amount_paise'),
    date: c.date('date'),
    time: c.time('time'),
    fromAccountId: c.optionalReference('from_account_id'),
    toAccountId: c.optionalReference('to_account_id'),
    categoryId: c.optionalReference('category_id'),
    payeeId: c.optionalReference('payee_id'),
    note: c.optionalText('note'),
    essential: c.optionalBool('essential'),
    repeating: c.optionalBool('repeating'),
    backOfId: c.optionalReference('back_of_id'),
    commitmentId: c.optionalReference('commitment_id'),
    groupId: c.optionalReference('group_id'),
    outsideLabel: c.optionalText('outside_label'),
    excludeFromTypical: c.bool('exclude_from_typical'),
    createdAt: c.timestamp('created_at'),
    updatedAt: c.timestamp('updated_at'),
  }));
}

/** SQLite's `trim()` removes spaces only. */
const untrimmed = (name: string): boolean => name.startsWith(' ') || name.endsWith(' ');

/** Loan accounts and cards with no due day parse: the plan refuses them with their own reasons (PL7-11a, b). */
export function parseAccountRecord(rec: CsvRecord, columns: readonly string[], row: number): ParsedRow<Account> {
  return parseRow(rec, columns, row, (c): Account => {
    const account: Account = {
      id: c.reference('id'),
      name: c.name(ACCOUNT_NAME_MAX),
      icon: c.text('icon') || refuse('invalid_shape'),
      class: c.oneOf<AccountClass>('class', ['asset', 'owed', 'system']),
      subtype: c.oneOf<AccountSubtype>('subtype', ['cash', 'bank', 'upi_wallet', 'savings', 'card', 'loan', 'system']),
      countsAsAvailable: c.bool('counts_as_available'),
      dueDay: c.raw('due_day') === '' ? null : c.count('due_day'),
      isSystem: c.bool('is_system'),
      isArchived: c.bool('is_archived'),
      isPrivate: c.bool('is_private'),
      sortOrder: c.count('sort_order'),
      createdAt: c.timestamp('created_at'),
      updatedAt: c.timestamp('updated_at'),
    };
    const owed = account.subtype === 'card' || account.subtype === 'loan';
    const expected: AccountClass = account.subtype === 'system' ? 'system' : owed ? 'owed' : 'asset';
    const consistent =
      !untrimmed(account.name) &&
      account.class === expected &&
      account.isSystem === (account.class === 'system') &&
      (!account.isSystem || (SYSTEM_ID_SET.has(account.id) && !account.isArchived)) &&
      (!account.countsAsAvailable || account.class === 'asset') &&
      (account.dueDay === null || (account.class === 'owed' && account.dueDay >= 1 && account.dueDay <= 31));
    return consistent ? account : refuse('invalid_shape');
  });
}

export function parseCategoryRecord(rec: CsvRecord, columns: readonly string[], row: number): ParsedRow<Category> {
  return parseRow(rec, columns, row, (c): Category => {
    const category: Category = {
      id: c.reference('id'),
      name: c.name(CATEGORY_NAME_MAX),
      icon: c.text('icon') || refuse('invalid_shape'),
      kind: c.oneOf<CategoryKind>('kind', ['in', 'out'], 'invalid_kind'),
      essentialDefault: c.bool('essential_default'),
      repeatingDefault: c.bool('repeating_default'),
      isSystem: c.bool('is_system'),
      sortOrder: c.count('sort_order'),
      createdAt: c.timestamp('created_at'),
      updatedAt: c.timestamp('updated_at'),
    };
    const consistent =
      !untrimmed(category.name) &&
      (!category.isSystem || SYSTEM_ID_SET.has(category.id)) &&
      (category.kind === 'out' || (!category.essentialDefault && !category.repeatingDefault));
    return consistent ? category : refuse('invalid_shape');
  });
}

export function parsePayeeRecord(rec: CsvRecord, columns: readonly string[], row: number): ParsedRow<Payee> {
  return parseRow(rec, columns, row, (c): Payee => {
    const id = c.uuid('id');
    const name = c.name(PAYEE_NAME_MAX);
    return {
      id,
      name,
      normalizedName: normalizePayeeName(name) || refuse('invalid_shape'),
      usualCategoryId: c.optionalReference('usual_category_id'),
      timesUsed: c.count('times_used'),
      firstSeen: c.timestamp('first_seen'),
      lastSeen: c.timestamp('last_seen'),
    };
  });
}

export function parseCommitmentRecord(rec: CsvRecord, columns: readonly string[], row: number): ParsedRow<Commitment> {
  return parseRow(rec, columns, row, (c): Commitment => {
    // What the repository cannot read back is refused (G-45).
    c.oneOf('cadence_days', ['']);
    c.oneOf('source', ['user_added']);
    const bill: Commitment = {
      id: c.uuid('id') as CommitmentId,
      name: c.name(BILL_NAME_MAX),
      kind: c.oneOf<Commitment['kind']>('kind', ['out', 'move'], 'invalid_kind'),
      payeeId: c.optionalReference('payee_id'),
      categoryId: c.optionalReference('category_id'),
      accountId: c.optionalReference('account_id'),
      toAccountId: c.optionalReference('to_account_id'),
      expected: c.amount('expected_amount_paise'),
      cadence: c.oneOf<Cadence>('cadence', ['monthly', 'quarterly', 'annual']),
      anchor: c.date('next_due'),
      isActive: c.bool('is_active'),
      createdAt: c.timestamp('created_at'),
      updatedAt: c.timestamp('updated_at'),
    };
    const consistent =
      (bill.kind === 'out') === (bill.categoryId !== null) &&
      (bill.kind === 'move') === (bill.toAccountId !== null) &&
      (bill.accountId === null || bill.accountId !== bill.toAccountId);
    return consistent ? bill : refuse('invalid_shape');
  });
}

const order = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** Date, then time (none first), then `created_at`, then `id` (PL7-13). Returns a new array. */
export function sortForExport(txs: readonly Transaction[]): Transaction[] {
  return [...txs].sort(
    (a, b) =>
      order(a.date, b.date) || order(a.time ?? '', b.time ?? '') || order(a.createdAt, b.createdAt) || order(a.id, b.id),
  );
}
