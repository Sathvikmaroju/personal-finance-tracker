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

const COLUMNS =
  'id, name, icon, kind, essential_default, repeating_default, is_system, sort_order, created_at, updated_at';

export interface CategoryRepository {
  insert(c: Category): Promise<void>;
  getById(id: CategoryId): Promise<Category | null>;
  /** By `sort_order`, then id. System rows are hidden unless `includeSystem` is true. */
  list(f?: { kind?: CategoryKind; includeSystem?: boolean }): Promise<Category[]>;
}

export function categoryRepository(ex: SqlExecutor): CategoryRepository {
  return {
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
      const where: string[] = [];
      const params: SqlValue[] = [];
      if (!f.includeSystem) where.push('is_system = 0');
      if (f.kind !== undefined) {
        where.push('kind = ?');
        params.push(f.kind);
      }
      const clause = where.length > 0 ? ` WHERE ${where.join(' AND ')}` : '';
      const rows = await ex.all<CategoryRow>(`SELECT ${COLUMNS} FROM categories${clause} ORDER BY sort_order, id`, params);
      return rows.map(mapCategoryRow);
    },
  };
}
