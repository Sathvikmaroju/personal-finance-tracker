import type { RowSnapshot } from '../../domain/changeSet';
import type { PayeeId } from '../../domain/entities';
import type { Payee } from '../../domain/payees';
import type { SqlExecutor } from '../sqlite/sqlDatabase';
import { rowSnapshotRepository } from './rowSnapshotRepository';

/** Raw `payees` row (doc 03 §3). Never leaves `data/` (doc 25 §5). */
interface PayeeRow {
  id: string;
  name: string;
  normalized_name: string;
  usual_category_id: string | null;
  times_used: number;
  first_seen: string;
  last_seen: string;
}

function mapPayeeRow(r: PayeeRow): Payee {
  return {
    id: r.id,
    name: r.name,
    normalizedName: r.normalized_name,
    usualCategoryId: r.usual_category_id,
    timesUsed: r.times_used,
    firstSeen: r.first_seen,
    lastSeen: r.last_seen,
  };
}

/** The `payees` row as a column-keyed snapshot: what a write declares in `otherRows`. */
export function payeeSnapshot(p: Payee): RowSnapshot {
  return {
    id: p.id,
    name: p.name,
    normalized_name: p.normalizedName,
    usual_category_id: p.usualCategoryId,
    times_used: p.timesUsed,
    first_seen: p.firstSeen,
    last_seen: p.lastSeen,
  };
}

const COLUMNS = 'id, name, normalized_name, usual_category_id, times_used, first_seen, last_seen';

export interface PayeeRepository {
  insert(p: Payee): Promise<void>;
  /** Writes every column except the id of the row with `p.id`. */
  update(p: Payee): Promise<void>;
  getById(id: PayeeId): Promise<Payee | null>;
  /** The stored payees among `ids`, one read; an id with no row is left out. */
  getByIds(ids: readonly PayeeId[]): Promise<Payee[]>;
  findByNormalized(normalizedName: string): Promise<Payee | null>;
  /** Every payee, used or not, ordered by id (CSV export and import). */
  listAll(): Promise<Payee[]>;
  /** Normalised names that start with `prefixNormalized`; `times_used` desc, then `last_seen` desc, then id. */
  suggest(prefixNormalized: string, limit: number): Promise<Payee[]>;
  /** Newest `last_seen` first; only payees still in use (`times_used > 0`). */
  recent(limit: number): Promise<Payee[]>;
  /** The stored row for a change set's `before`, or null. */
  snapshot(id: PayeeId): Promise<RowSnapshot | null>;
}

export function payeeRepository(ex: SqlExecutor): PayeeRepository {
  return {
    async insert(p) {
      await ex.run(`INSERT INTO payees (${COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?)`, [
        p.id,
        p.name,
        p.normalizedName,
        p.usualCategoryId,
        p.timesUsed,
        p.firstSeen,
        p.lastSeen,
      ]);
    },
    async update(p) {
      await ex.run(
        'UPDATE payees SET name = ?, normalized_name = ?, usual_category_id = ?, times_used = ?, first_seen = ?, last_seen = ? WHERE id = ?',
        [p.name, p.normalizedName, p.usualCategoryId, p.timesUsed, p.firstSeen, p.lastSeen, p.id],
      );
    },
    async getById(id) {
      const row = await ex.get<PayeeRow>(`SELECT ${COLUMNS} FROM payees WHERE id = ?`, [id]);
      return row === undefined ? null : mapPayeeRow(row);
    },
    async getByIds(ids) {
      if (ids.length === 0) return [];
      const rows = await ex.all<PayeeRow>(`SELECT ${COLUMNS} FROM payees WHERE id IN (${ids.map(() => '?').join(', ')})`, ids);
      return rows.map(mapPayeeRow);
    },
    async findByNormalized(normalizedName) {
      const row = await ex.get<PayeeRow>(`SELECT ${COLUMNS} FROM payees WHERE normalized_name = ?`, [normalizedName]);
      return row === undefined ? null : mapPayeeRow(row);
    },
    async listAll() {
      return (await ex.all<PayeeRow>(`SELECT ${COLUMNS} FROM payees ORDER BY id`)).map(mapPayeeRow);
    },
    async suggest(prefixNormalized, limit) {
      // substr, not LIKE: "%" and "_" in a name stay plain characters.
      const rows = await ex.all<PayeeRow>(
        `SELECT ${COLUMNS} FROM payees WHERE substr(normalized_name, 1, length(?)) = ?
         ORDER BY times_used DESC, last_seen DESC, id LIMIT ?`,
        [prefixNormalized, prefixNormalized, limit],
      );
      return rows.map(mapPayeeRow);
    },
    async recent(limit) {
      const rows = await ex.all<PayeeRow>(`SELECT ${COLUMNS} FROM payees WHERE times_used > 0 ORDER BY last_seen DESC, id LIMIT ?`, [limit]);
      return rows.map(mapPayeeRow);
    },
    snapshot: (id) => rowSnapshotRepository(ex).get('payees', id),
  };
}
