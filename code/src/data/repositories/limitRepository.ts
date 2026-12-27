import type { RowSnapshot } from '../../domain/changeSet';
import type { CategoryId, LimitId } from '../../domain/entities';
import { paise } from '../../domain/money';
import type { SpendingLimit } from '../../domain/planning';
import type { SqlExecutor } from '../sqlite/sqlDatabase';
import { boolFromInt } from './accountRepository';

/** Raw `spending_limits` row (doc 03 §8). Never leaves `data/` (doc 25 §5). */
interface LimitRow {
  id: string;
  category_id: string;
  amount_paise: number;
  is_active: number;
  created_at: string;
  updated_at: string;
}

function mapLimitRow(r: LimitRow): SpendingLimit {
  return {
    id: r.id as LimitId,
    categoryId: r.category_id,
    amount: paise(r.amount_paise),
    isActive: boolFromInt(r.is_active, 'spending_limits.is_active'),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

function toLimitRow(l: SpendingLimit): LimitRow {
  return {
    id: l.id,
    category_id: l.categoryId,
    amount_paise: l.amount,
    is_active: l.isActive ? 1 : 0,
    created_at: l.createdAt,
    updated_at: l.updatedAt,
  };
}

/** The `spending_limits` row as a column-keyed snapshot: what a write declares in `otherRows`. */
export function limitSnapshot(l: SpendingLimit): RowSnapshot {
  return { ...toLimitRow(l) };
}

const COLUMN_NAMES: readonly (keyof LimitRow)[] = ['id', 'category_id', 'amount_paise', 'is_active', 'created_at', 'updated_at'];
const SELECT = `SELECT ${COLUMN_NAMES.join(', ')} FROM spending_limits`;
/** Every column but `id`, then the id in the WHERE clause. */
const UPDATE_SQL = `UPDATE spending_limits SET ${COLUMN_NAMES.slice(1).map((c) => `${c} = ?`).join(', ')} WHERE id = ?`;

export interface LimitRepository {
  /** The limits that are on, oldest first. */
  listActive(): Promise<SpendingLimit[]>;
  /** The category's limit that is on (at most one: `uq_limit_active`), or null. */
  activeFor(categoryId: CategoryId): Promise<SpendingLimit | null>;
  /** A second limit that is on for one category rejects with the SQLite error. */
  insert(l: SpendingLimit): Promise<void>;
  update(l: SpendingLimit): Promise<void>;
  delete(id: LimitId): Promise<void>;
}

export function limitRepository(ex: SqlExecutor): LimitRepository {
  return {
    async listActive() {
      return (await ex.all<LimitRow>(`${SELECT} WHERE is_active = 1 ORDER BY created_at, id`)).map(mapLimitRow);
    },
    async activeFor(categoryId) {
      const row = await ex.get<LimitRow>(`${SELECT} WHERE category_id = ? AND is_active = 1`, [categoryId]);
      return row === undefined ? null : mapLimitRow(row);
    },
    async insert(l) {
      const row = toLimitRow(l);
      await ex.run(
        `INSERT INTO spending_limits (${COLUMN_NAMES.join(', ')}) VALUES (${COLUMN_NAMES.map(() => '?').join(', ')})`,
        COLUMN_NAMES.map((name) => row[name]),
      );
    },
    async update(l) {
      const row = toLimitRow(l);
      await ex.run(UPDATE_SQL, [...COLUMN_NAMES.slice(1).map((name) => row[name]), l.id]);
    },
    async delete(id) {
      await ex.run('DELETE FROM spending_limits WHERE id = ?', [id]);
    },
  };
}
