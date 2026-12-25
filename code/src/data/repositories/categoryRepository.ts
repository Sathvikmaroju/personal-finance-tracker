import type { RowSnapshot } from '../../domain/changeSet';
import type { Category, CategoryId, CategoryKind } from '../../domain/entities';
import type { SqlExecutor, SqlValue } from '../sqlite/sqlDatabase';
import { boolFromInt } from './accountRepository';

/** Raw `categories` row (doc 03 §2). Never leaves `data/` (doc 25 §5). */
export interface CategoryRow {
  id: string;
  name: string;
  icon: string;
  kind: string;
  essential_default: number;
  repeating_default: number;
  is_system: number;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

export function mapCategoryRow(r: CategoryRow): Category {
  return {
    id: r.id,
    name: r.name,
    icon: r.icon,
    kind: r.kind as CategoryKind,
    essentialDefault: boolFromInt(r.essential_default, 'categories.essential_default'),
    repeatingDefault: boolFromInt(r.repeating_default, 'categories.repeating_default'),
    isSystem: boolFromInt(r.is_system, 'categories.is_system'),
    sortOrder: r.sort_order,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export function toCategoryRow(c: Category): CategoryRow {
  return {
    id: c.id,
    name: c.name,
    icon: c.icon,
    kind: c.kind,
    essential_default: c.essentialDefault ? 1 : 0,
    repeating_default: c.repeatingDefault ? 1 : 0,
    is_system: c.isSystem ? 1 : 0,
    sort_order: c.sortOrder,
    created_at: c.createdAt,
    updated_at: c.updatedAt,
  };
}

/** The `categories` row as a column-keyed snapshot (phase-2 Task 7): what a write declares in `otherRows`. */
export function categorySnapshot(c: Category): RowSnapshot {
  return { ...toCategoryRow(c) };
}

const COLUMNS =
  'id, name, icon, kind, essential_default, repeating_default, is_system, sort_order, created_at, updated_at';

/** What `usage` counts: every table with a RESTRICT foreign key to `categories` (doc 03). */
export interface CategoryUsage {
  transactions: number;
  commitments: number;
  spendingLimits: number;
}

export interface CategoryRepository {
  insert(c: Category): Promise<void>;
  getById(id: CategoryId): Promise<Category | null>;
  /** By `sort_order`, then id. System rows are hidden unless `includeSystem` is true. */
  list(f?: { kind?: CategoryKind; includeSystem?: boolean }): Promise<Category[]>;
  /** `list`, each row with the number of transactions that use it (S-20 "N transactions"). */
  listWithUsage(f?: { kind?: CategoryKind; includeSystem?: boolean }): Promise<(Category & { usageCount: number })[]>;
  /** Every category, system rows included, by `sort_order`. */
  listAll(): Promise<Category[]>;
  /** One past the highest `sort_order` of any category. */
  nextSortOrder(): Promise<number>;
  /** Writes every column except the id of the row with `c.id`. */
  update(c: Category): Promise<void>;
  deleteById(id: CategoryId): Promise<void>;
  /** The rows that block a delete (their foreign keys are RESTRICT). */
  usage(id: CategoryId): Promise<CategoryUsage>;
  /** IDs of the payees whose `usual_category_id` is `id` (the foreign key sets them NULL on delete). */
  payeeIdsUsing(id: CategoryId): Promise<string[]>;
  /** IDs of the commitments, spending limits and transactions whose `category_id` is `id`, ordered by id (merge, Q-14). */
  commitmentIdsUsing(id: CategoryId): Promise<string[]>;
  limitIdsUsing(id: CategoryId): Promise<string[]>;
  transactionIdsUsing(id: CategoryId): Promise<string[]>;
  /** The merge statements. Each re-points every row that names `from`; `at` is the new `updated_at` where the table has one. */
  reassignTransactions(from: CategoryId, to: CategoryId, at: string): Promise<void>;
  reassignPayeeUsual(from: CategoryId, to: CategoryId): Promise<void>;
  reassignCommitments(from: CategoryId, to: CategoryId, at: string): Promise<void>;
  /** Moves one spending limit to category `to`. */
  moveLimit(limitId: string, to: CategoryId, at: string): Promise<void>;
  deleteLimit(limitId: string): Promise<void>;
}

/** Every column but `id`, then the id in the WHERE clause. */
const COLUMN_NAMES = COLUMNS.split(', ') as (keyof CategoryRow)[];
const UPDATE_SQL = `UPDATE categories SET ${COLUMN_NAMES.slice(1).map((c) => `${c} = ?`).join(', ')} WHERE id = ?`;

function listClause(f: { kind?: CategoryKind; includeSystem?: boolean }, alias = ''): { clause: string; params: SqlValue[] } {
  const where: string[] = [];
  const params: SqlValue[] = [];
  if (!f.includeSystem) where.push(`${alias}is_system = 0`);
  if (f.kind !== undefined) {
    where.push(`${alias}kind = ?`);
    params.push(f.kind);
  }
  return { clause: where.length > 0 ? ` WHERE ${where.join(' AND ')}` : '', params };
}

export function categoryRepository(ex: SqlExecutor): CategoryRepository {
  const repo: CategoryRepository = {
    async insert(c) {
      await ex.run(`INSERT INTO categories (${COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [
        c.id,
        c.name,
        c.icon,
        c.kind,
        c.essentialDefault ? 1 : 0,
        c.repeatingDefault ? 1 : 0,
        c.isSystem ? 1 : 0,
        c.sortOrder,
        c.createdAt,
        c.updatedAt,
      ]);
    },
    async getById(id) {
      const row = await ex.get<CategoryRow>(`SELECT ${COLUMNS} FROM categories WHERE id = ?`, [id]);
      return row === undefined ? null : mapCategoryRow(row);
    },
    async list(f = {}) {
      const { clause, params } = listClause(f);
      const rows = await ex.all<CategoryRow>(`SELECT ${COLUMNS} FROM categories${clause} ORDER BY sort_order, id`, params);
      return rows.map(mapCategoryRow);
    },
    async listWithUsage(f = {}) {
      const { clause, params } = listClause(f, 'c.');
      const cols = COLUMN_NAMES.map((c) => `c.${c}`).join(', ');
      const rows = await ex.all<CategoryRow & { usage_count: number }>(
        `SELECT ${cols}, (SELECT COUNT(*) FROM transactions t WHERE t.category_id = c.id) AS usage_count ` +
          `FROM categories c${clause} ORDER BY c.sort_order, c.id`,
        params,
      );
      return rows.map((r) => ({ ...mapCategoryRow(r), usageCount: r.usage_count }));
    },
    listAll: () => repo.list({ includeSystem: true }),
    async nextSortOrder() {
      const row = await ex.get<{ next: number }>('SELECT COALESCE(MAX(sort_order), 0) + 1 AS next FROM categories');
      return row!.next;
    },
    async update(c) {
      const row = toCategoryRow(c);
      await ex.run(UPDATE_SQL, [...COLUMN_NAMES.slice(1).map((k) => row[k]), row.id]);
    },
    async deleteById(id) {
      await ex.run('DELETE FROM categories WHERE id = ?', [id]);
    },
    async usage(id) {
      const count = async (table: string): Promise<number> =>
        (await ex.get<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table} WHERE category_id = ?`, [id]))!.n;
      return {
        transactions: await count('transactions'),
        commitments: await count('commitments'),
        spendingLimits: await count('spending_limits'),
      };
    },
    async payeeIdsUsing(id) {
      const rows = await ex.all<{ id: string }>('SELECT id FROM payees WHERE usual_category_id = ? ORDER BY id', [id]);
      return rows.map((r) => r.id);
    },
    async commitmentIdsUsing(id) {
      return (await ex.all<{ id: string }>('SELECT id FROM commitments WHERE category_id = ? ORDER BY id', [id])).map((r) => r.id);
    },
    async limitIdsUsing(id) {
      return (await ex.all<{ id: string }>('SELECT id FROM spending_limits WHERE category_id = ? ORDER BY id', [id])).map((r) => r.id);
    },
    async transactionIdsUsing(id) {
      return (await ex.all<{ id: string }>('SELECT id FROM transactions WHERE category_id = ? ORDER BY id', [id])).map((r) => r.id);
    },
    async reassignTransactions(from, to, at) {
      await ex.run('UPDATE transactions SET category_id = ?, updated_at = ? WHERE category_id = ?', [to, at, from]);
    },
    async reassignPayeeUsual(from, to) {
      await ex.run('UPDATE payees SET usual_category_id = ? WHERE usual_category_id = ?', [to, from]);
    },
    async reassignCommitments(from, to, at) {
      await ex.run('UPDATE commitments SET category_id = ?, updated_at = ? WHERE category_id = ?', [to, at, from]);
    },
    async moveLimit(limitId, to, at) {
      await ex.run('UPDATE spending_limits SET category_id = ?, updated_at = ? WHERE id = ?', [to, at, limitId]);
    },
    async deleteLimit(limitId) {
      await ex.run('DELETE FROM spending_limits WHERE id = ?', [limitId]);
    },
  };
  return repo;
}
