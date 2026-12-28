import type { RowSnapshot } from '../../domain/changeSet';
import type { AccountId, CommitmentId, OccurrenceId, TransactionId } from '../../domain/entities';
import { paise } from '../../domain/money';
import type { AmountChange, Cadence, Commitment, StoredOccurrence } from '../../domain/planning';
import type { SqlExecutor, SqlValue } from '../sqlite/sqlDatabase';
import { boolFromInt } from './accountRepository';
import { RowDecodeError } from './rowDecodeError';

/** Raw `commitments` row (doc 03 §5). Never leaves `data/` (doc 25 §5). */
interface CommitmentRow {
  id: string;
  name: string;
  kind: string;
  payee_id: string | null;
  category_id: string | null;
  account_id: string | null;
  to_account_id: string | null;
  expected_amount_paise: number;
  cadence: string;
  cadence_days: number | null;
  next_due: string;
  is_active: number;
  source: string;
  created_at: string;
  updated_at: string;
}

/** Raw `commitment_amount_history` row (doc 03 §6). */
interface AmountChangeRow {
  id: string;
  commitment_id: string;
  amount_paise: number;
  effective_from: string;
  created_at: string;
}

/** Raw `commitment_occurrences` row (doc 03 §7). */
interface OccurrenceRow {
  id: string;
  commitment_id: string;
  due_date: string;
  expected_amount_paise: number;
  status: string;
  matched_transaction_id: string | null;
  matched_at: string | null;
}

function kindFromText(value: string): Commitment['kind'] {
  if (value === 'out' || value === 'move') return value;
  throw new RowDecodeError('Stored value in commitments.kind is not a known kind');
}

/** G-45: the schema allows 'custom_days', but the app never writes it. */
function cadenceFromText(value: string): Cadence {
  if (value === 'monthly' || value === 'quarterly' || value === 'annual') return value;
  throw new RowDecodeError('Stored value in commitments.cadence is not a known cadence');
}

/** 'overdue' is derived and never written (PL5-1). */
function statusFromText(value: string): StoredOccurrence['status'] {
  if (value === 'matched' || value === 'skipped' || value === 'upcoming') return value;
  throw new RowDecodeError('Stored value in commitment_occurrences.status is not a known status');
}

/** Every bill of this phase is user-added, and the snapshot writes it back as such; 'detected' is not read yet. */
function checkSource(value: string): void {
  if (value !== 'user_added') throw new RowDecodeError('Stored value in commitments.source is not a known source');
}

function mapCommitmentRow(r: CommitmentRow): Commitment {
  checkSource(r.source);
  return {
    id: r.id as CommitmentId,
    name: r.name,
    kind: kindFromText(r.kind),
    payeeId: r.payee_id,
    categoryId: r.category_id,
    accountId: r.account_id,
    toAccountId: r.to_account_id,
    expected: paise(r.expected_amount_paise),
    cadence: cadenceFromText(r.cadence),
    anchor: r.next_due,
    isActive: boolFromInt(r.is_active, 'commitments.is_active'),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

/** Domain to row. `cadence_days` belongs to 'custom_days' only; every bill of this phase is user-added. */
function toCommitmentRow(c: Commitment): CommitmentRow {
  return {
    id: c.id,
    name: c.name,
    kind: c.kind,
    payee_id: c.payeeId,
    category_id: c.categoryId,
    account_id: c.accountId,
    to_account_id: c.toAccountId,
    expected_amount_paise: c.expected,
    cadence: c.cadence,
    cadence_days: null,
    next_due: c.anchor,
    is_active: c.isActive ? 1 : 0,
    source: 'user_added',
    created_at: c.createdAt,
    updated_at: c.updatedAt,
  };
}

function mapAmountChangeRow(r: AmountChangeRow): AmountChange {
  return {
    id: r.id,
    commitmentId: r.commitment_id as CommitmentId,
    amount: paise(r.amount_paise),
    effectiveFrom: r.effective_from,
    createdAt: r.created_at,
  };
}

function toAmountChangeRow(h: AmountChange): AmountChangeRow {
  return {
    id: h.id,
    commitment_id: h.commitmentId,
    amount_paise: h.amount,
    effective_from: h.effectiveFrom,
    created_at: h.createdAt,
  };
}

function mapOccurrenceRow(r: OccurrenceRow): StoredOccurrence {
  return {
    id: r.id as OccurrenceId,
    commitmentId: r.commitment_id as CommitmentId,
    dueDate: r.due_date,
    expected: paise(r.expected_amount_paise),
    status: statusFromText(r.status),
    transactionId: r.matched_transaction_id,
    matchedAt: r.matched_at,
  };
}

function toOccurrenceRow(o: StoredOccurrence): OccurrenceRow {
  return {
    id: o.id,
    commitment_id: o.commitmentId,
    due_date: o.dueDate,
    expected_amount_paise: o.expected,
    status: o.status,
    matched_transaction_id: o.transactionId,
    matched_at: o.matchedAt,
  };
}

/** The stored rows as column-keyed snapshots: what a write declares in `otherRows`. */
export function commitmentSnapshot(c: Commitment): RowSnapshot {
  return { ...toCommitmentRow(c) };
}
export function amountChangeSnapshot(h: AmountChange): RowSnapshot {
  return { ...toAmountChangeRow(h) };
}
export function occurrenceSnapshot(o: StoredOccurrence): RowSnapshot {
  return { ...toOccurrenceRow(o) };
}

const COMMITMENT_COLUMNS: readonly (keyof CommitmentRow)[] = [
  'id',
  'name',
  'kind',
  'payee_id',
  'category_id',
  'account_id',
  'to_account_id',
  'expected_amount_paise',
  'cadence',
  'cadence_days',
  'next_due',
  'is_active',
  'source',
  'created_at',
  'updated_at',
];
const HISTORY_COLUMNS: readonly (keyof AmountChangeRow)[] = ['id', 'commitment_id', 'amount_paise', 'effective_from', 'created_at'];
const OCCURRENCE_COLUMNS: readonly (keyof OccurrenceRow)[] = [
  'id',
  'commitment_id',
  'due_date',
  'expected_amount_paise',
  'status',
  'matched_transaction_id',
  'matched_at',
];

const SELECT_COMMITMENTS = `SELECT ${COMMITMENT_COLUMNS.join(', ')} FROM commitments`;
const SELECT_OCCURRENCES = `SELECT ${OCCURRENCE_COLUMNS.join(', ')} FROM commitment_occurrences`;

/** `source` is set when the bill is inserted and never rewritten. */
const UPDATED_COMMITMENT_COLUMNS = COMMITMENT_COLUMNS.filter((c) => c !== 'id' && c !== 'source');

/** Rows per statement of `stored`; the next chunk starts after the last key, on `uq_occurrence`. */
const STORED_CHUNK = 2000;
/** Ids per statement. */
const ID_CHUNK = 500;

/** Only the "?" placeholders are built; every value is bound. */
const marks = (n: number): string => new Array(n).fill('?').join(', ');

export interface CommitmentRepository {
  /** Every bill: active first, then by name. */
  list(): Promise<Commitment[]>;
  get(id: CommitmentId): Promise<Commitment | null>;
  insert(c: Commitment): Promise<void>;
  /** Writes `after` over the row of `before`. */
  update(before: Commitment, after: Commitment): Promise<void>;
  /** The bill's price history, newest first. */
  history(id: CommitmentId): Promise<AmountChange[]>;
  insertHistory(h: AmountChange): Promise<void>;
  deleteHistory(id: string): Promise<void>;
  /** The stored occurrence rows of the bills (all bills when omitted), by bill, then due date. */
  stored(commitmentIds?: readonly CommitmentId[]): Promise<StoredOccurrence[]>;
  /** The rows that hold any of `ids`, in no set order; 500 ids per statement, none for no ids. */
  storedByTransactions(ids: readonly TransactionId[]): Promise<StoredOccurrence[]>;
  insertStored(o: StoredOccurrence): Promise<void>;
  updateStored(o: StoredOccurrence): Promise<void>;
  deleteStored(id: OccurrenceId): Promise<void>;
  /** The bills that pay from or into the account: those that are on, and all of them. */
  usingAccount(accountId: AccountId): Promise<{ active: number; any: number }>;
}

export function commitmentRepository(ex: SqlExecutor): CommitmentRepository {
  async function insertRow<R>(table: string, columns: readonly (keyof R & string)[], row: R): Promise<void> {
    await ex.run(
      `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${marks(columns.length)})`,
      columns.map((name) => row[name] as SqlValue),
    );
  }

  /** `ids` null reads every bill's rows. */
  async function storedOf(ids: readonly CommitmentId[] | null): Promise<StoredOccurrence[]> {
    const found: StoredOccurrence[] = [];
    const filter = ids === null ? '' : `commitment_id IN (${marks(ids.length)}) AND `;
    let after: [string, string] = ['', ''];
    for (;;) {
      const rows = await ex.all<OccurrenceRow>(
        `${SELECT_OCCURRENCES} WHERE ${filter}(commitment_id, due_date) > (?, ?) ORDER BY commitment_id, due_date LIMIT ${STORED_CHUNK}`,
        [...(ids ?? []), ...after],
      );
      found.push(...rows.map(mapOccurrenceRow));
      if (rows.length < STORED_CHUNK) return found;
      const last = rows[rows.length - 1];
      after = [last.commitment_id, last.due_date];
    }
  }

  return {
    async list() {
      const rows = await ex.all<CommitmentRow>(`${SELECT_COMMITMENTS} ORDER BY is_active DESC, name COLLATE NOCASE, id`);
      return rows.map(mapCommitmentRow);
    },
    async get(id) {
      const row = await ex.get<CommitmentRow>(`${SELECT_COMMITMENTS} WHERE id = ?`, [id]);
      return row === undefined ? null : mapCommitmentRow(row);
    },
    insert: (c) => insertRow('commitments', COMMITMENT_COLUMNS, toCommitmentRow(c)),
    async update(before, after) {
      const row = toCommitmentRow(after);
      await ex.run(`UPDATE commitments SET ${UPDATED_COMMITMENT_COLUMNS.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`, [
        ...UPDATED_COMMITMENT_COLUMNS.map((name) => row[name]),
        before.id,
      ]);
    },
    async history(id) {
      const rows = await ex.all<AmountChangeRow>(
        `SELECT ${HISTORY_COLUMNS.join(', ')} FROM commitment_amount_history WHERE commitment_id = ?
         ORDER BY effective_from DESC, created_at DESC, rowid DESC`,
        [id],
      );
      return rows.map(mapAmountChangeRow);
    },
    insertHistory: (h) => insertRow('commitment_amount_history', HISTORY_COLUMNS, toAmountChangeRow(h)),
    async deleteHistory(id) {
      await ex.run('DELETE FROM commitment_amount_history WHERE id = ?', [id]);
    },
    async stored(commitmentIds) {
      if (commitmentIds === undefined) return storedOf(null);
      // Sorted, so the chunks come back in bill order.
      const ids = [...commitmentIds].sort();
      const found: StoredOccurrence[] = [];
      for (let from = 0; from < ids.length; from += ID_CHUNK) found.push(...(await storedOf(ids.slice(from, from + ID_CHUNK))));
      return found;
    },
    async storedByTransactions(ids) {
      const found: StoredOccurrence[] = [];
      for (let from = 0; from < ids.length; from += ID_CHUNK) {
        const chunk = ids.slice(from, from + ID_CHUNK);
        const rows = await ex.all<OccurrenceRow>(`${SELECT_OCCURRENCES} WHERE matched_transaction_id IN (${marks(chunk.length)})`, chunk);
        found.push(...rows.map(mapOccurrenceRow));
      }
      return found;
    },
    insertStored: (o) => insertRow('commitment_occurrences', OCCURRENCE_COLUMNS, toOccurrenceRow(o)),
    async updateStored(o) {
      const row = toOccurrenceRow(o);
      const columns = OCCURRENCE_COLUMNS.filter((c) => c !== 'id');
      await ex.run(`UPDATE commitment_occurrences SET ${columns.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`, [
        ...columns.map((name) => row[name]),
        o.id,
      ]);
    },
    async deleteStored(id) {
      await ex.run('DELETE FROM commitment_occurrences WHERE id = ?', [id]);
    },
    async usingAccount(accountId) {
      const row = await ex.get<{ active: number; total: number }>(
        `SELECT COUNT(CASE WHEN is_active = 1 THEN 1 END) AS active, COUNT(*) AS total
         FROM commitments WHERE account_id = ? OR to_account_id = ?`,
        [accountId, accountId],
      );
      return { active: row!.active, any: row!.total };
    },
  };
}
