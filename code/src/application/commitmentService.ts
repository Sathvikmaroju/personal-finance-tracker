/**
 * CommitmentService (Phase 5 Task 11; F-11, G-46, P5-5, P5-9, P5-10, PL5-10, PL5-11, PL5-12, PL5-23; INV-08).
 *
 * Statuses come from `readBillState` only, and dates, freezing and price changes from `domain/commitments`. Reads
 * write nothing. Every write is one Writer write that reads its preconditions through `tx` and declares each row it
 * changes. A terms edit and a turn-off resolve every bill under the OLD terms and store what `freezeRows` returns in
 * the same write, so no paid month is lost or counted twice. A stored row is changed in place, never re-dated or
 * replaced (Task 3 rule). The Writer re-asserts INV-08 whenever a write changes a stored row; the writes that change
 * none assert it here.
 *
 * A bill write also stores the derived matches of OTHER bills that the new state could take away (BD-75). A write that
 * would change nothing is not made, so `canonical_version` does not move.
 *
 * Link and skip register an Undo; create, update and turn off or on do not (BD-53).
 */
import { accountRepository } from '../data/repositories/accountRepository';
import { categoryRepository } from '../data/repositories/categoryRepository';
import {
  amountChangeSnapshot,
  commitmentRepository,
  commitmentSnapshot,
  occurrenceSnapshot,
} from '../data/repositories/commitmentRepository';
import { payeeRepository, payeeSnapshot } from '../data/repositories/payeeRepository';
import { preferencesRepository } from '../data/repositories/preferencesRepository';
import { transactionRepository } from '../data/repositories/transactionRepository';
import type { SqlDatabase, SqlExecutor } from '../data/sqlite/sqlDatabase';
import type { PreparedWrite, Writer } from '../data/writer';
import type { RowChange } from '../domain/changeSet';
import { isPriceChange, priceChange, setAside, type PriceDirection } from '../domain/commitments/amounts';
import {
  editDefaults,
  freezeRows,
  isOpen,
  keepOtherMatches,
  linkCandidates,
  nextUnresolved,
  type FreezePlan,
} from '../domain/commitments/matching';
import { firstDateOnOrAfter } from '../domain/commitments/schedule';
import type { AccountId, CategoryId, CommitmentId, OccurrenceId, PayeeId, TransactionId } from '../domain/entities';
import { constraintViolation, notFound, type DomainError } from '../domain/errors';
import { assertOccurrenceRows } from '../domain/invariants';
import { addDays } from '../domain/listing';
import type { Money } from '../domain/money';
import { normalizePayeeName, validatePayeeName, type Payee } from '../domain/payees';
import { periodRange } from '../domain/periods';
import {
  LINK_LOOKBACK_DAYS,
  type AmountChange,
  type Cadence,
  type Commitment,
  type MatchCandidate,
  type OccurrenceView,
  type StoredOccurrence,
} from '../domain/planning';
import { err, ok, type Result } from '../domain/result';
import type { Clock, IdGenerator, IsoDate, IsoTimestamp } from '../domain/time';
import {
  isTermsChange,
  validateBillName,
  validateCommitment,
  type CommitmentContext,
  type CommitmentDraft,
} from '../domain/validation/commitmentRules';
import { BILL_DAYS_AHEAD, readBillState, type BillReadOptions, type BillState } from './billState';
import type { UndoLabel, UndoService } from './undoService';

/** The bill form. On an update, a missing `payeeName` or `accountId` keeps the stored one; `null` removes it. */
export interface CommitmentCommand {
  name: string;
  kind: 'out' | 'move';
  categoryId?: CategoryId;
  toAccountId?: AccountId;
  /** "Paid to", for a bill that is paid; a move keeps no payee. */
  payeeName?: string | null;
  accountId?: AccountId | null;
  expected: Money;
  cadence: Cadence;
  nextDue: IsoDate;
}

export interface CommitmentSummary {
  commitment: Commitment;
  /** The date of this period: the first one still open, else the last. */
  current: OccurrenceView | null;
  /** The first date from today still open. */
  next: OccurrenceView | null;
  overdue: OccurrenceView[];
  setAside: { months: number; perMonth: Money } | null;
  payeeName: string | null;
}

export interface CommitmentDetail extends CommitmentSummary {
  /** Newest first; `change` is against the amount before it. */
  history: { amount: Money; since: IsoDate; change: { direction: PriceDirection; perYear: Money } | null }[];
  /** Dates a payment holds, newest first. A settled date (nothing paid) is not one. */
  matched: OccurrenceView[];
  upcoming: OccurrenceView[];
}

export interface CommitmentService {
  create(cmd: CommitmentCommand): Promise<Result<CommitmentId>>;
  /** A rename writes only the name. A terms change freezes the past and re-anchors at `cmd.nextDue` (PL5-11). */
  update(id: CommitmentId, cmd: CommitmentCommand): Promise<Result<void>>;
  /** The form's "Next due": its prefill and range (PL5-11, PL5-25). Rejects with `NotFound` for an unknown bill. */
  editDefaults(id: CommitmentId): Promise<{ prefill: IsoDate; min: IsoDate; max: IsoDate; settledUntil: IsoDate | null }>;
  setActive(id: CommitmentId, active: boolean): Promise<Result<void>>;
  list(): Promise<CommitmentSummary[]>;
  detail(id: CommitmentId): Promise<CommitmentDetail | null>;
  linkCandidates(id: CommitmentId, dueDate: IsoDate): Promise<MatchCandidate[]>;
  link(id: CommitmentId, dueDate: IsoDate, transactionId: TransactionId): Promise<Result<void>>;
  skip(id: CommitmentId, dueDate: IsoDate): Promise<Result<void>>;
  billFor(transactionId: TransactionId): Promise<{ commitmentId: CommitmentId; name: string; dueDate: IsoDate; manual: boolean } | null>;
}

/**
 * The Writer bumps `canonical_version` on every write, so `prepare` returns this for a write that would change no row.
 * Compared by identity and mapped to `ok` here; it never reaches a caller.
 */
const NOTHING_TO_WRITE: DomainError = constraintViolation('stale_write');

/** One declared row change and the statement that makes it. */
interface RowWrite {
  change: RowChange;
  write: (ex: SqlExecutor) => Promise<void>;
}

const billInsert = (c: Commitment): RowWrite => ({
  change: { table: 'commitments', id: c.id, before: null, after: commitmentSnapshot(c) },
  write: (ex) => commitmentRepository(ex).insert(c),
});

const billUpdate = (before: Commitment, after: Commitment): RowWrite => ({
  change: { table: 'commitments', id: before.id, before: commitmentSnapshot(before), after: commitmentSnapshot(after) },
  write: (ex) => commitmentRepository(ex).update(before, after),
});

/** A stored occurrence: `before` null inserts, `after` null deletes, else the row is changed in place. */
function occurrenceWrite(before: StoredOccurrence | null, after: StoredOccurrence | null): RowWrite {
  const id = (after ?? before)!.id;
  return {
    change: {
      table: 'commitment_occurrences',
      id,
      before: before && occurrenceSnapshot(before),
      after: after && occurrenceSnapshot(after),
    },
    write: (ex) => {
      const repo = commitmentRepository(ex);
      if (after === null) return repo.deleteStored(id);
      return before === null ? repo.insertStored(after) : repo.updateStored(after);
    },
  };
}

function freezeWrites(plan: FreezePlan, stored: readonly StoredOccurrence[]): RowWrite[] {
  const old = new Map(stored.map((s) => [s.id, s]));
  return [
    ...plan.remove.map((r) => occurrenceWrite(r, null)),
    ...plan.update.map((r) => occurrenceWrite(old.get(r.id)!, r)),
    ...plan.insert.map((r) => occurrenceWrite(null, r)),
  ];
}

function historyInsert(h: AmountChange): RowWrite {
  return {
    change: { table: 'commitment_amount_history', id: h.id, before: null, after: amountChangeSnapshot(h) },
    write: (ex) => commitmentRepository(ex).insertHistory(h),
  };
}

const historyDelete = (h: AmountChange): RowWrite => ({
  change: { table: 'commitment_amount_history', id: h.id, before: amountChangeSnapshot(h), after: null },
  write: (ex) => commitmentRepository(ex).deleteHistory(h.id),
});

/** A write of `rows`, in their order; it returns `value`. */
function prepared<T>(billId: CommitmentId, value: T, rows: readonly RowWrite[]): Result<PreparedWrite<T>> {
  return ok({
    plan: { touchedAccountIds: [], insertedTransactions: [], otherRows: rows.map((r) => r.change) },
    run: async (ex: SqlExecutor) => {
      for (const row of rows) await row.write(ex);
      if (!rows.some((r) => r.change.table === 'commitment_occurrences')) {
        const stored = await commitmentRepository(ex).stored([billId]);
        const held = await transactionRepository(ex).byIds(
          stored.flatMap((s) => (s.transactionId === null ? [] : [s.transactionId])),
        );
        assertOccurrenceRows(stored, new Map(held.map((t) => [t.id, t])));
      }
      return value;
    },
  });
}

/** The typed "Paid to": blank is none; else a valid trimmed name. */
function parsePayeeName(name: string | null | undefined): Result<string | null> {
  if (name === undefined || name === null || name.trim() === '') return ok(null);
  const invalid = validatePayeeName(name);
  return invalid ? err(invalid) : ok(name.trim());
}

/** The stored payee with that normalised name (FX-44), else a new one that has no use yet, with the row that adds it. */
async function resolvePayee(
  tx: SqlExecutor,
  name: string | null,
  newId: IdGenerator,
  at: IsoTimestamp,
): Promise<{ id: PayeeId | null; rows: RowWrite[] }> {
  if (name === null) return { id: null, rows: [] };
  const normalizedName = normalizePayeeName(name);
  const found = await payeeRepository(tx).findByNormalized(normalizedName);
  if (found !== null) return { id: found.id, rows: [] };
  const payee: Payee = {
    id: newId(),
    name,
    normalizedName,
    usualCategoryId: null,
    timesUsed: 0,
    firstSeen: at,
    lastSeen: at,
  };
  const change: RowChange = { table: 'payees', id: payee.id, before: null, after: payeeSnapshot(payee) };
  return { id: payee.id, rows: [{ change, write: (ex) => payeeRepository(ex).insert(payee) }] };
}

async function validationContext(
  ex: SqlExecutor,
  range: { min: IsoDate; max: IsoDate; settledUntil: IsoDate | null },
): Promise<CommitmentContext> {
  const accounts = await accountRepository(ex).listAll();
  const categories = await categoryRepository(ex).list({ includeSystem: true });
  return {
    nextDueMin: range.min,
    nextDueMax: range.max,
    settledUntil: range.settledUntil,
    accountsById: new Map(accounts.map((a) => [a.id, a])),
    categoriesById: new Map(categories.map((c) => [c.id, c])),
  };
}

const draftOf = (
  cmd: CommitmentCommand,
  payeeId: PayeeId | null,
  accountId: AccountId | null,
): CommitmentDraft => ({
  name: cmd.name,
  kind: cmd.kind,
  categoryId: cmd.categoryId ?? null,
  toAccountId: cmd.toAccountId ?? null,
  payeeId,
  accountId,
  expected: cmd.expected,
  cadence: cmd.cadence,
  nextDue: cmd.nextDue,
});

const termsOf = ({ nextDue, ...terms }: CommitmentDraft) => ({ ...terms, anchor: nextDue });

/** Today plus 12 months (T-106). */
const yearAhead = (today: IsoDate): IsoDate => firstDateOnOrAfter({ anchor: today, cadence: 'annual' }, addDays(today, 1));

export function createCommitmentService(deps: {
  db: SqlDatabase;
  clock: Clock;
  newId: IdGenerator;
  writer: Writer;
  undo: UndoService;
}): CommitmentService {
  const { db, clock, newId, writer, undo } = deps;
  const newOccurrenceId = () => newId() as OccurrenceId;

  async function calendar(ex: SqlExecutor) {
    const { monthStartDay } = await preferencesRepository(ex).get();
    const today = clock.today();
    return { today, monthStartDay, period: periodRange('this', today, monthStartDay) };
  }

  /** Every bill resolved. It reads a month past the horizon, so a yearly bill paid early still has its next date. */
  async function billState(ex: SqlExecutor, opts: Pick<BillReadOptions, 'withoutCardTest'> = {}) {
    const cal = await calendar(ex);
    const to = addDays(cal.today, BILL_DAYS_AHEAD);
    const state = await readBillState(ex, { clock, monthStartDay: cal.monthStartDay }, { to, ...opts });
    return { ...cal, state };
  }

  function summaryOf(
    commitment: Commitment,
    { state, today, monthStartDay, period }: Awaited<ReturnType<typeof billState>>,
    payeeName: string | null,
  ): CommitmentSummary {
    const own = state.occurrences.filter((o) => o.commitmentId === commitment.id);
    const inPeriod = own.filter((o) => o.dueDate >= period.start && o.dueDate <= period.end);
    const next = nextUnresolved(own, commitment.id, today);
    return {
      commitment,
      current: inPeriod.find(isOpen) ?? inPeriod[inPeriod.length - 1] ?? null,
      next,
      overdue: own.filter((o) => o.status === 'overdue'),
      setAside: next === null ? null : setAside(commitment, next.dueDate, today, monthStartDay),
      payeeName,
    };
  }

  /** BD-75: the rows that keep the paid months of the other bills, when the write leaves a bill as `after`. */
  function keepWrites(state: BillState, accounts: CommitmentContext['accountsById'], after: Commitment) {
    const plan = keepOtherMatches({ ...state, after, accountsById: accounts, newId: newOccurrenceId });
    return freezeWrites(plan, state.stored);
  }

  async function payeeNames(commitments: readonly Commitment[]): Promise<ReadonlyMap<PayeeId, string>> {
    const ids = [...new Set(commitments.flatMap((c) => (c.payeeId === null ? [] : [c.payeeId])))];
    return new Map((await payeeRepository(db).getByIds(ids)).map((p) => [p.id, p.name]));
  }

  /** PL5-23, M7: its own read from 31 days before the date; no payment that any date holds. */
  async function candidatesFor(
    ex: SqlExecutor,
    bill: Commitment,
    dueDate: IsoDate,
    state: BillState,
  ): Promise<MatchCandidate[]> {
    const today = clock.today();
    const spends = bill.kind === 'out';
    const found = await transactionRepository(ex).billCandidates({
      start: addDays(dueDate, -LINK_LOOKBACK_DAYS),
      end: today,
      payeeIds: spends && bill.payeeId !== null ? [bill.payeeId] : [],
      categoryIds: spends && bill.payeeId === null ? [bill.categoryId!] : [],
      toAccountIds: spends ? [] : [bill.toAccountId!],
    });
    const held = new Set<TransactionId>(
      [...state.occurrences, ...state.stored].flatMap((o) => (o.transactionId === null ? [] : [o.transactionId])),
    );
    return linkCandidates(bill, dueDate, found, held, today);
  }

  /** Link and skip: store the outcome of one open date, over its stored row when it has one, and register the Undo. */
  async function resolveDate(
    label: Extract<UndoLabel, 'link' | 'skip'>,
    id: CommitmentId,
    dueDate: IsoDate,
    transactionId: TransactionId | null,
  ): Promise<Result<void>> {
    const written = await writer.run(async (tx) => {
      const bill = await commitmentRepository(tx).get(id);
      if (bill === null) return err(notFound('commitment', id));
      const { state, today, period } = await billState(tx);
      const date = state.occurrences.find((o) => o.commitmentId === id && o.dueDate === dueDate);
      if (date === undefined) return err(constraintViolation('occurrence_not_found'));
      if (!isOpen(date)) return err(constraintViolation('occurrence_resolved'));
      // Past and this period's dates can be skipped, and after them only the next open one.
      if (transactionId === null && dueDate > period.end && dueDate !== nextUnresolved(state.occurrences, id, today)?.dueDate) {
        return err(constraintViolation('skip_not_due'));
      }
      if (transactionId !== null && !(await candidatesFor(tx, bill, dueDate, state)).some((t) => t.id === transactionId)) {
        return err(constraintViolation('link_not_candidate'));
      }
      const open = state.stored.find((s) => s.commitmentId === id && s.dueDate === dueDate) ?? null;
      const row: StoredOccurrence = {
        id: open?.id ?? newOccurrenceId(),
        commitmentId: id,
        dueDate,
        expected: date.expected,
        status: transactionId === null ? 'skipped' : 'matched',
        transactionId,
        matchedAt: transactionId === null ? null : clock.nowTimestamp(),
      };
      // A card-paid date that is no longer open lowers what its card owes (BD-75).
      const keep = date.cardPaid
        ? keepWrites(state, new Map((await accountRepository(tx).listAll()).map((a) => [a.id, a])), bill)
        : [];
      return prepared(id, undefined, [occurrenceWrite(open, row), ...keep]);
    });
    if (!written.ok) return written;
    undo.register(label, written.value.changeSet, written.value.canonicalVersion);
    return ok(undefined);
  }

  const done = <T>(written: Result<{ value: T }>): Result<T> => (written.ok ? ok(written.value.value) : written);
  const changed = (written: Result<{ value: void }>): Result<void> =>
    !written.ok && written.error === NOTHING_TO_WRITE ? ok(undefined) : done(written);

  return {
    async create(cmd) {
      const payeeName = parsePayeeName(cmd.kind === 'out' ? cmd.payeeName : null);
      if (!payeeName.ok) return payeeName;
      return done(
        await writer.run(async (tx) => {
          const { today, period } = await calendar(tx);
          const at = clock.nowTimestamp();
          const payee = await resolvePayee(tx, payeeName.value, newId, at);
          const context = await validationContext(tx, { min: period.start, max: yearAhead(today), settledUntil: null });
          const draft = validateCommitment(draftOf(cmd, payee.id, cmd.accountId ?? null), context);
          if (!draft.ok) return draft;
          const bill: Commitment = {
            id: newId() as CommitmentId,
            ...termsOf(draft.value),
            isActive: true,
            createdAt: at,
            updatedAt: at,
          };
          const first = { id: newId(), commitmentId: bill.id, amount: bill.expected, effectiveFrom: today, createdAt: at };
          const { state } = await billState(tx);
          return prepared(bill.id, bill.id, [
            ...keepWrites(state, context.accountsById, bill),
            ...payee.rows,
            billInsert(bill),
            historyInsert(first),
          ]);
        }),
      );
    },

    async update(id, cmd) {
      const typed = cmd.kind === 'out' ? cmd.payeeName : null;
      const payeeName = parsePayeeName(typed);
      if (!payeeName.ok) return payeeName;
      return changed(
        await writer.run(async (tx) => {
          const repo = commitmentRepository(tx);
          const bill = await repo.get(id);
          if (bill === null) return err(notFound('commitment', id));
          const { state, today, period } = await billState(tx);
          const defaults = editDefaults(bill, state.occurrences, state.stored, today, period);
          const at = clock.nowTimestamp();
          const payee =
            typed === undefined ? { id: bill.payeeId, rows: [] } : await resolvePayee(tx, payeeName.value, newId, at);
          const accountId = cmd.accountId === undefined ? bill.accountId : cmd.accountId;
          const form = draftOf(cmd, payee.id, accountId);

          // A rename checks the name only: nothing about the terms can refuse it.
          if (!isTermsChange(bill, form, defaults.prefill)) {
            const name = validateBillName(cmd.name);
            if (!name.ok) return name;
            if (name.value === bill.name) return err(NOTHING_TO_WRITE);
            return prepared(id, undefined, [billUpdate(bill, { ...bill, name: name.value, updatedAt: at })]);
          }

          const context = await validationContext(tx, defaults);
          const draft = validateCommitment(form, context);
          if (!draft.ok) return draft;
          const after: Commitment = { ...bill, ...termsOf(draft.value), updatedAt: at };
          const freeze = freezeRows({
            commitment: bill,
            occurrences: state.occurrences,
            stored: state.stored,
            next: { anchor: after.anchor, cadence: after.cadence, expected: after.expected },
            period,
            newId: newOccurrenceId,
          });
          const rows = [
            ...payee.rows,
            billUpdate(bill, after),
            ...freezeWrites(freeze, state.stored),
            ...keepWrites(state, context.accountsById, after),
          ];

          // PL5-10, BD-75: amounts of two cadences cannot be compared, so a change of cadence starts the history again
          // from the new amount. Else a row is added only for a price change from the last amount recorded.
          const recorded = () => ({ id: newId(), commitmentId: id, amount: after.expected, effectiveFrom: today, createdAt: at });
          if (after.cadence !== bill.cadence) {
            rows.push(...(await repo.history(id)).map(historyDelete), historyInsert(recorded()));
          } else if (after.expected !== bill.expected) {
            const [last] = await repo.history(id);
            if (isPriceChange(last?.amount ?? bill.expected, after.expected)) rows.push(historyInsert(recorded()));
          }
          return prepared(id, undefined, rows);
        }),
      );
    },

    async editDefaults(id) {
      const read = await billState(db);
      const bill = read.state.commitments.find((c) => c.id === id);
      if (bill === undefined) throw notFound('commitment', id);
      return editDefaults(bill, read.state.occurrences, read.state.stored, read.today, read.period);
    },

    async setActive(id, active) {
      return changed(
        await writer.run(async (tx) => {
          const bill = await commitmentRepository(tx).get(id);
          if (bill === null) return err(notFound('commitment', id));
          if (bill.isActive === active) return err(NOTHING_TO_WRITE);
          const { state, today, period } = await billState(tx);
          const at = clock.nowTimestamp();
          // PL5-12: on again, from the first date of the schedule from today that is after every stored row.
          const defaults = editDefaults(bill, state.occurrences, state.stored, today, period);
          const after: Commitment = { ...bill, isActive: active, anchor: active ? defaults.prefill : bill.anchor, updatedAt: at };
          // The account or category may have changed while the bill was off, so turning on validates it again.
          const context = await validationContext(tx, { ...defaults, settledUntil: null });
          const keep = keepWrites(state, context.accountsById, after);
          if (!active) {
            const freeze = freezeRows({
              commitment: bill,
              occurrences: state.occurrences,
              stored: state.stored,
              next: null,
              period,
              newId: newOccurrenceId,
            });
            return prepared(id, undefined, [billUpdate(bill, after), ...freezeWrites(freeze, state.stored), ...keep]);
          }
          const { anchor, ...terms } = after;
          const valid = validateCommitment({ ...terms, nextDue: anchor }, context);
          if (!valid.ok) return valid;
          // An off bill owes nothing, so an open row left on one does not come back.
          const stale = state.stored.filter((s) => s.commitmentId === id && s.status === 'upcoming');
          return prepared(id, undefined, [billUpdate(bill, after), ...stale.map((s) => occurrenceWrite(s, null)), ...keep]);
        }),
      );
    },

    async list() {
      const read = await billState(db);
      const names = await payeeNames(read.state.commitments);
      // The reader keeps the repository order: bills that are on first, then by name.
      return read.state.commitments.map((c) => summaryOf(c, read, c.payeeId === null ? null : (names.get(c.payeeId) ?? null)));
    },

    async detail(id) {
      const read = await billState(db);
      const bill = read.state.commitments.find((c) => c.id === id);
      if (bill === undefined) return null;
      const name = bill.payeeId === null ? null : ((await payeeNames([bill])).get(bill.payeeId) ?? null);
      const changes = await commitmentRepository(db).history(id);
      const own = read.state.occurrences.filter((o) => o.commitmentId === id);
      return {
        ...summaryOf(bill, read, name),
        history: changes.map((h, i) => {
          const before = changes[i + 1];
          return {
            amount: h.amount,
            since: h.effectiveFrom,
            change: before === undefined ? null : priceChange(before.amount, h.amount, bill.cadence),
          };
        }),
        matched: own.filter((o) => o.status === 'matched' && o.transactionId !== null).reverse(),
        upcoming: own.filter((o) => o.status === 'upcoming'),
      };
    },

    async linkCandidates(id, dueDate) {
      const { state } = await billState(db);
      const bill = state.commitments.find((c) => c.id === id);
      return bill === undefined ? [] : candidatesFor(db, bill, dueDate, state);
    },

    link: (id, dueDate, transactionId) => resolveDate('link', id, dueDate, transactionId),

    skip: (id, dueDate) => resolveDate('skip', id, dueDate, null),

    async billFor(transactionId) {
      // Only a move can be the answer of the card test, so for any other row nothing of a card is read (Task 28b).
      const row = await transactionRepository(db).getById(transactionId);
      const { state } = await billState(db, { withoutCardTest: row?.kind !== 'move' });
      const date = state.occurrences.find((o) => o.transactionId === transactionId);
      if (date === undefined) return null;
      const bill = state.commitments.find((c) => c.id === date.commitmentId)!;
      return { commitmentId: bill.id, name: bill.name, dueDate: date.dueDate, manual: date.manual };
    },
  };
}
