import type { RowSnapshot } from '../../domain/changeSet';
import type { Account, AccountId } from '../../domain/entities';
import type { SqlExecutor } from '../sqlite/sqlDatabase';
import { RowDecodeError } from './rowDecodeError';

/** Raw `accounts` row, columns as stored (doc 03 §1). Never leaves `data/` (doc 25 §5). */
export interface AccountRow {
  id: string;
  name: string;
  icon: string;
  class: string;
  subtype: string;
  counts_as_available: number;
  due_day: number | null;
  is_system: number;
  is_archived: number;
  is_private: number;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

/** SQLite 0/1 to boolean. Anything else is corruption: fail loudly, naming the column and never the value. */
export function boolFromInt(value: unknown, column: string): boolean {
  if (value === 0) return false;
  if (value === 1) return true;
  throw new RowDecodeError(`Stored value in ${column} is not 0 or 1`);
}

export function mapAccountRow(r: AccountRow): Account {
  return {
    id: r.id,
    name: r.name,
    icon: r.icon,
    class: r.class as Account['class'],
    subtype: r.subtype as Account['subtype'],
    countsAsAvailable: boolFromInt(r.counts_as_available, 'accounts.counts_as_available'),
    dueDay: r.due_day,
    isSystem: boolFromInt(r.is_system, 'accounts.is_system'),
    isArchived: boolFromInt(r.is_archived, 'accounts.is_archived'),
    isPrivate: boolFromInt(r.is_private, 'accounts.is_private'),
    sortOrder: r.sort_order,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

/** Domain to row: every column of `accounts`, in COLUMNS order. */
function toAccountRow(a: Account): AccountRow {
  return {
    id: a.id,
    name: a.name,
    icon: a.icon,
    class: a.class,
    subtype: a.subtype,
    counts_as_available: a.countsAsAvailable ? 1 : 0,
    due_day: a.dueDay,
    is_system: a.isSystem ? 1 : 0,
    is_archived: a.isArchived ? 1 : 0,
    is_private: a.isPrivate ? 1 : 0,
    sort_order: a.sortOrder,
    created_at: a.createdAt,
    updated_at: a.updatedAt,
  };
}

/** The `accounts` row as a column-keyed snapshot (phase-2 Task 7): what a write declares in `otherRows`. */
export function accountSnapshot(a: Account): RowSnapshot {
  return { ...toAccountRow(a) };
}

const COLUMN_NAMES: readonly (keyof AccountRow)[] = [
  'id',
  'name',
  'icon',
  'class',
  'subtype',
  'counts_as_available',
  'due_day',
  'is_system',
  'is_archived',
  'is_private',
  'sort_order',
  'created_at',
  'updated_at',
];
const COLUMNS = COLUMN_NAMES.join(', ');

/** Every column but `id`, then the id in the WHERE clause. */
const UPDATE_SQL = `UPDATE accounts SET ${COLUMN_NAMES.slice(1).map((c) => `${c} = ?`).join(', ')} WHERE id = ?`;

export interface AccountRepository {
  insert(a: Account): Promise<void>;
  /** Rewrites every column of the row with `a.id` except `id` (one statement, at most one row changed). */
  update(a: Account): Promise<void>;
  getById(id: AccountId): Promise<Account | null>;
  /** Every account, system rows included, ordered by id. */
  listAll(): Promise<Account[]>;
  /** Not system, not archived, by `sort_order` (then id, so ties are deterministic). */
  listActiveUser(): Promise<Account[]>;
  /** Sets `is_archived` and `updated_at` of the row with `id` (one statement, at most one row changed). */
  setArchived(id: AccountId, isArchived: boolean, updatedAt: string): Promise<void>;
  /** Deletes the row with `id` (one statement). A row that still references it fails its RESTRICT foreign key. */
  deleteById(id: AccountId): Promise<void>;
  /** Names of every non-archived account, system rows included: the set `uq_accounts_name_active` covers. */
  activeNames(): Promise<string[]>;
  /** One past the highest user-account `sort_order`; 1 when there are none. */
  nextSortOrder(): Promise<number>;
}

export function accountRepository(ex: SqlExecutor): AccountRepository {
  return {
    async insert(a) {
      const row = toAccountRow(a);
      await ex.run(
        `INSERT INTO accounts (${COLUMNS}) VALUES (${COLUMN_NAMES.map(() => '?').join(', ')})`,
        COLUMN_NAMES.map((c) => row[c]),
      );
    },
    async update(a) {
      const row = toAccountRow(a);
      await ex.run(UPDATE_SQL, [...COLUMN_NAMES.slice(1).map((c) => row[c]), a.id]);
    },
    async getById(id) {
      const row = await ex.get<AccountRow>(`SELECT ${COLUMNS} FROM accounts WHERE id = ?`, [id]);
      return row === undefined ? null : mapAccountRow(row);
    },
    async listAll() {
      return (await ex.all<AccountRow>(`SELECT ${COLUMNS} FROM accounts ORDER BY id`)).map(mapAccountRow);
    },
    async listActiveUser() {
      const rows = await ex.all<AccountRow>(
        `SELECT ${COLUMNS} FROM accounts WHERE is_system = 0 AND is_archived = 0 ORDER BY sort_order, id`,
      );
      return rows.map(mapAccountRow);
    },
    async setArchived(id, isArchived, updatedAt) {
      await ex.run('UPDATE accounts SET is_archived = ?, updated_at = ? WHERE id = ?', [isArchived ? 1 : 0, updatedAt, id]);
    },
    async deleteById(id) {
      await ex.run('DELETE FROM accounts WHERE id = ?', [id]);
    },
    async activeNames() {
      const rows = await ex.all<{ name: string }>('SELECT name FROM accounts WHERE is_archived = 0 ORDER BY id');
      return rows.map((r) => r.name);
    },
    async nextSortOrder() {
      const row = await ex.get<{ next: number }>(
        'SELECT COALESCE(MAX(sort_order), 0) + 1 AS next FROM accounts WHERE is_system = 0',
      );
      return row?.next ?? 1;
    },
  };
}
