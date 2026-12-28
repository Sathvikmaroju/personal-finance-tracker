/**
 * TransactionService (doc 26 §1, doc 25 §4): the service owns the transaction boundary.
 * Every write hands the Writer a `prepare` that runs inside the queued write: it reads every precondition through
 * `tx` (the stored row, its backs and linked rows, the validation context, the payees), builds the rows, runs the
 * domain rules and returns one plan. The Writer then re-asserts INV-01 and the row invariants before commit
 * (P1-SR finding 1: no read outside the slot).
 *
 * Payees (phase-2 Task 15, G-33, FX-44): `record`, `edit`, `delete` and `duplicate` keep each payee's `times_used`
 * equal to the uses it gains and loses, in the same write. Every payee row a write changes is declared in
 * `otherRows`, so the Writer reads it back by ID. `interestAmount` is deferred (D-03c).
 *
 * Balance checks (Phase 3 T10, EX-05, doc 04 §5): editing a correction's amount moves its check's difference, and
 * deleting a correction reverts its check to `ignored`, both in the same write and declared in `otherRows`.
 *
 * Undo (phase-2 Task 18, D-02): each of the five writes registers its undo after commit, from the Writer's outcome.
 *
 * Bills (Phase 5 T12, PL5-24): `record` with `bill` links the row to that due date, and `edit` and `delete` keep the
 * stored occurrence rows in step, all in the same write and declared in `otherRows`, so Undo restores them. A stored row
 * is updated in place, never replaced, so a (bill, due date) key never moves to a new row (an Undo would fail).
 */
import { accountRepository } from '../data/repositories/accountRepository';
import { balanceCheckRepository, balanceCheckSnapshot } from '../data/repositories/balanceCheckRepository';
import { categoryRepository } from '../data/repositories/categoryRepository';
import { commitmentRepository, occurrenceSnapshot } from '../data/repositories/commitmentRepository';
import { payeeRepository, payeeSnapshot } from '../data/repositories/payeeRepository';
import { preferencesRepository } from '../data/repositories/preferencesRepository';
import { transactionRepository } from '../data/repositories/transactionRepository';
import type { SqlDatabase, SqlExecutor } from '../data/sqlite/sqlDatabase';
import type { PreparedWrite, Writer } from '../data/writer';
import { differenceAfterEdit } from '../domain/balanceCheck';
import type { RowChange } from '../domain/changeSet';
import { automaticHold, fitsBill, isOpen, matchedRow, releasedRow } from '../domain/commitments/matching';
import { addDays } from '../domain/listing';
import type { AccountId, BalanceCheck, CategoryId, CommitmentId, OccurrenceId, PayeeId, Transaction, TransactionId } from '../domain/entities';
import { constraintViolation, notFound, referenceInUse, validationError, type DomainError } from '../domain/errors';
import { sumMoney, ZERO_MONEY, type Money } from '../domain/money';
import { normalizePayeeName, validatePayeeName, type Payee } from '../domain/payees';
import type { Commitment, StoredOccurrence } from '../domain/planning';
import { err, ok, type Result } from '../domain/result';
import type { Clock, HhMm, IdGenerator, IsoDate, IsoTimestamp } from '../domain/time';
import {
  applyEdit,
  checkAmountAgainstBacks,
  checkDateAgainstBacks,
  duplicateToToday,
  type EditFields,
} from '../domain/validation/editRules';
import { validateTransaction, type TransactionValidationContext } from '../domain/validation/transactionValidator';
import { BILL_DAYS_AHEAD, readBillState } from './billState';
import { reachLinked } from './linkedRows';
import type { UndoLabel, UndoService } from './undoService';

export interface RecordTransactionCommand {
  chip: 'Spent' | 'Received' | 'Moved';
  amount: Money;
  date: IsoDate;
  time?: HhMm;
  /** Spent: money leaves it. Received: money arrives in it. Moved: the source. */
  accountId: AccountId;
  /** Moved only: where the money arrives. */
  destinationAccountId?: AccountId;
  /** Required for Spent and Received. A Moved entry carries none. */
  categoryId?: CategoryId;
  /** As typed. Matched to a stored payee by its normalised name (FX-44); a blank name records no payee. */
  payeeName?: string;
  note?: string;
  /** Spent only. A missing value takes the category default (doc 03 §4). */
  essential?: boolean;
  /** Spent only. A missing value takes the category default (doc 03 §4). */
  repeating?: boolean;
  /** Moved to or from the Outside account only. */
  outsideLabel?: string;
  /**
   * "Record it now" (P0-11, PL5-24): the bill date this payment pays. A date already paid, skipped or settled, a
   * turned-off bill, or a row that does not fit the bill, is saved unlinked (BD-02: the sheet has warned).
   */
  bill?: { commitmentId: CommitmentId; dueDate: IsoDate };
}

/** An edit patches the stored row (D-22). A field left `undefined` keeps the stored value. */
export interface EditTransactionCommand extends Omit<EditFields, 'payeeId'> {
  /** `undefined` keeps the payee; `null` or a blank name removes it; a name picks or creates a payee. */
  payeeName?: string | null;
  /** The `updatedAt` the editor read. A different stored value is `stale_write`. */
  expectedUpdatedAt: IsoTimestamp;
}

/** Doc 26 §1. `linkedDeleted` counts the deleted rows other than the one asked for. */
export interface DeleteOutcome {
  deletedIds: TransactionId[];
  linkedDeleted: number;
}

export interface TransactionService {
  record(cmd: RecordTransactionCommand): Promise<Result<TransactionId>>;
  /**
   * Money that came back on a purchase (F-06): a `back` row linked to `parentId`, into any active account (D-23),
   * dated from the purchase date to today (BD-03). It stores no time, payee or note.
   */
  recordMoneyBack(parentId: TransactionId, amount: Money, date: IsoDate, accountId: AccountId): Promise<Result<TransactionId>>;
  edit(id: TransactionId, cmd: EditTransactionCommand): Promise<Result<void>>;
  /** Linked rows (D-22: backs and group members) go only with `cascadeConfirmed`; otherwise `ReferenceInUse` with their count. */
  delete(id: TransactionId, cascadeConfirmed: boolean, expectedUpdatedAt?: IsoTimestamp): Promise<Result<DeleteOutcome>>;
  /** FX-09: a copy dated today at the current time, with no links. */
  duplicate(id: TransactionId): Promise<Result<TransactionId>>;
  get(id: TransactionId): Promise<Result<Transaction>>;
}

/**
 * The validation context of a write, read through `ex` (inside the write slot). Spent, Received, Moved and a correction
 * never link to a parent; a write of a `back` replaces `backParent` and `refundedSoFar`. Shared with BalanceCheckService.
 */
export async function loadValidationContext(ex: SqlExecutor, clock: Clock): Promise<TransactionValidationContext> {
  const [accounts, categories, accountsWithStart] = await Promise.all([
    accountRepository(ex).listAll(),
    categoryRepository(ex).list({ includeSystem: true }),
    transactionRepository(ex).accountIdsWithStart(),
  ]);
  return {
    today: clock.today(),
    nowTime: clock.nowTime(),
    accounts: new Map(accounts.map((a) => [a.id, a])),
    categories: new Map(categories.map((c) => [c.id, c])),
    backParent: null,
    refundedSoFar: ZERO_MONEY,
    accountsWithStart,
  };
}

/** A typed payee name: none (blank), or a valid trimmed name. */
function parsePayeeName(name: string | null | undefined): Result<string | null> {
  if (name === undefined || name === null || name.trim() === '') return ok(null);
  const invalid = validatePayeeName(name);
  return invalid ? err(invalid) : ok(name.trim());
}

/** A typed name matched against the stored payees by its normalised form (FX-44): `found` is null for a new payee. */
interface ResolvedPayee {
  name: string;
  normalizedName: string;
  found: Payee | null;
}

async function resolvePayee(tx: SqlExecutor, name: string): Promise<ResolvedPayee> {
  const normalizedName = normalizePayeeName(name);
  return { name, normalizedName, found: await payeeRepository(tx).findByNormalized(normalizedName) };
}

/** What an edit does to the row's payee: keeps it (the same normalised payee, or none before and after), removes it, or names another. */
type PayeeIntent = { kind: 'keep' } | { kind: 'remove' } | { kind: 'change'; payee: ResolvedPayee };

/** `typed` is the parsed command value: `undefined` (not edited), null (blank or removed) or a valid name. One read at most. */
async function editPayeeIntent(tx: SqlExecutor, before: Transaction, typed: string | null | undefined): Promise<PayeeIntent> {
  if (typed === undefined) return { kind: 'keep' };
  if (typed === null) return before.payeeId === null ? { kind: 'keep' } : { kind: 'remove' };
  const payee = await resolvePayee(tx, typed);
  return payee.found !== null && payee.found.id === before.payeeId ? { kind: 'keep' } : { kind: 'change', payee };
}

/**
 * The payee rows one write changes, read through `tx`. Each payee appears once however many uses it gains or loses,
 * so the plan declares one `otherRows` entry per changed row. A row whose values end unchanged is not written.
 * A row's payee_id always names a stored payee (ON DELETE SET NULL), so a missing payee is drift: it returns
 * `NotFound` and the write is refused, rather than leaving a counter out of step.
 */
function payeeChanges(tx: SqlExecutor, at: IsoTimestamp, newId: IdGenerator) {
  const repo = payeeRepository(tx);
  const rows = new Map<PayeeId, { before: Payee | null; after: Payee }>();

  async function change(id: PayeeId, next: (p: Payee) => Payee): Promise<DomainError | null> {
    let e = rows.get(id);
    if (e === undefined) {
      const stored = await repo.getById(id);
      if (stored === null) return notFound('payee', id);
      e = { before: stored, after: stored };
      rows.set(id, e);
    }
    e.after = next(e.after);
    return null;
  }

  /** Gains one use: `last_seen = at`, and the usual category follows `categoryId` when the row has one (G-33). */
  const gain = (id: PayeeId, categoryId: CategoryId | null) =>
    change(id, (p) => ({ ...p, timesUsed: p.timesUsed + 1, lastSeen: at, usualCategoryId: categoryId ?? p.usualCategoryId }));

  return {
    gain,
    /** Gains one use of a resolved name; a new name creates the payee with its first use. */
    async gainResolved(payee: ResolvedPayee, categoryId: CategoryId | null): Promise<Result<PayeeId>> {
      const { found } = payee;
      if (found !== null) {
        if (!rows.has(found.id)) rows.set(found.id, { before: found, after: found });
        const failed = await gain(found.id, categoryId);
        return failed ? err(failed) : ok(found.id);
      }
      const created: Payee = {
        id: newId(),
        name: payee.name,
        normalizedName: payee.normalizedName,
        usualCategoryId: categoryId,
        timesUsed: 1,
        firstSeen: at,
        lastSeen: at,
      };
      rows.set(created.id, { before: null, after: created });
      return ok(created.id);
    },
    /** Loses one use, never below 0. `last_seen` and the usual category stay. */
    lose: (id: PayeeId) => change(id, (p) => ({ ...p, timesUsed: Math.max(0, p.timesUsed - 1) })),
    /** The usual category only (an edit that keeps its payee and changes its category). */
    follow: (id: PayeeId, categoryId: CategoryId) => change(id, (p) => ({ ...p, usualCategoryId: categoryId })),
    /** The declared row changes and the statements that write them. */
    plan(): { otherRows: RowChange[]; write: (ex: SqlExecutor) => Promise<void> } {
      const changed = [...rows.values()].filter(
        (r) => r.before === null || JSON.stringify(payeeSnapshot(r.before)) !== JSON.stringify(payeeSnapshot(r.after)),
      );
      return {
        otherRows: changed.map((r) => ({
          table: 'payees',
          id: r.after.id,
          before: r.before === null ? null : payeeSnapshot(r.before),
          after: payeeSnapshot(r.after),
        })),
        write: async (ex) => {
          const target = payeeRepository(ex);
          for (const r of changed) await (r.before === null ? target.insert(r.after) : target.update(r.after));
        },
      };
    },
  };
}

/** A balance check a transaction write changes: the stored row and the row it becomes. */
interface CheckUpdate {
  before: BalanceCheck;
  after: BalanceCheck;
}

export const checkRowChange = ({ before, after }: CheckUpdate): RowChange => ({
  table: 'balance_checks',
  id: before.id,
  before: balanceCheckSnapshot(before),
  after: balanceCheckSnapshot(after),
});

/** The accounts the rows name, each once: a write plan's `touchedAccountIds` (also the undo's, Task 18). */
export const sidesOf = (...rows: Transaction[]): AccountId[] =>
  [...new Set(rows.flatMap((t) => [t.fromAccountId, t.toAccountId]).filter((id): id is AccountId => id !== null))];

/** The stored occurrence rows one write changes: what it declares and the statements that carry it out. */
interface BillPlan {
  otherRows: RowChange[];
  write: (ex: SqlExecutor) => Promise<void>;
}

const NO_BILL_ROWS: BillPlan = { otherRows: [], write: async () => {} };

const occurrenceChange = (before: StoredOccurrence | null, after: StoredOccurrence | null): RowChange => ({
  table: 'commitment_occurrences',
  id: (before ?? after)!.id,
  before: before === null ? null : occurrenceSnapshot(before),
  after: after === null ? null : occurrenceSnapshot(after),
});

/** Stores `next`: in place of `open`, or as a new row. */
const storeRow = (open: StoredOccurrence | null, next: StoredOccurrence): BillPlan => ({
  otherRows: [occurrenceChange(open, next)],
  write: async (ex) => {
    const repo = commitmentRepository(ex);
    await (open === null ? repo.insertStored(next) : repo.updateStored(next));
  },
});

/**
 * PL5-24: the link a new row makes to the bill date `bill` names. The bills are resolved before the row is stored, so an
 * occurrence that another payment already matches is not open, and the row stays unlinked.
 */
async function planBillLink(
  tx: SqlExecutor,
  deps: { clock: Clock; newId: IdGenerator },
  bill: NonNullable<RecordTransactionCommand['bill']>,
  row: Transaction,
): Promise<Result<BillPlan>> {
  const { monthStartDay } = await preferencesRepository(tx).get();
  const today = deps.clock.today();
  const state = await readBillState(
    tx,
    { clock: deps.clock, monthStartDay },
    { to: bill.dueDate > today ? bill.dueDate : today, only: [bill.commitmentId] },
  );
  const commitment = state.commitments.find((c) => c.id === bill.commitmentId);
  if (commitment === undefined) return err(notFound('commitment', bill.commitmentId));
  const occurrence = state.occurrences.find((o) => o.dueDate === bill.dueDate);
  // A turned-off bill owes nothing, so a date it does not show is no error: the payment is saved unlinked.
  if (occurrence === undefined && commitment.isActive) return err(constraintViolation('occurrence_not_found'));
  if (occurrence === undefined || !isOpen(occurrence) || !fitsBill(commitment, row)) return ok(NO_BILL_ROWS);

  const open = state.stored.find((s) => s.commitmentId === commitment.id && s.dueDate === bill.dueDate) ?? null;
  const link = { status: 'matched' as const, transactionId: row.id, matchedAt: row.createdAt };
  const linked: StoredOccurrence =
    open === null
      ? {
          id: deps.newId() as OccurrenceId,
          commitmentId: commitment.id,
          dueDate: bill.dueDate,
          expected: occurrence.expected,
          ...link,
        }
      : { ...open, ...link };
  return ok(storeRow(open, linked));
}

/**
 * Prototype 2124 (D-29): an edited amount or date keeps the bill, while the bill may still hold the new row `after`
 * (its key, and H3).
 * A match the app derived has no stored row and would be lost
 * past the tolerance or the date window, so it is stored as it stands, `matched` with no `matchedAt`: still not
 * "linked by you". Call it before the row is updated.
 */
async function planBillFreeze(
  tx: SqlExecutor,
  deps: { clock: Clock; newId: IdGenerator },
  after: Transaction,
): Promise<BillPlan> {
  const { id } = after;
  const repo = commitmentRepository(tx);
  if ((await repo.storedByTransactions([id])).length > 0) return NO_BILL_ROWS;
  const { monthStartDay } = await preferencesRepository(tx).get();
  const state = await readBillState(
    tx,
    { clock: deps.clock, monthStartDay },
    // The card test can only take a move, so no other row's match needs it (nor a read of a card).
    { to: addDays(deps.clock.today(), BILL_DAYS_AHEAD), withoutCardTest: after.kind !== 'move' },
  );
  const match = state.occurrences.find((o) => o.transactionId === id);
  if (match === undefined) return NO_BILL_ROWS;
  const bill = state.commitments.find((c) => c.id === match.commitmentId)!;
  if (!automaticHold(state.commitments)(bill, after)) return NO_BILL_ROWS;
  const open = state.stored.find((s) => s.commitmentId === match.commitmentId && s.dueDate === match.dueDate) ?? null;
  return storeRow(open, matchedRow(match, open, () => deps.newId() as OccurrenceId));
}

/**
 * PL5-24, M3: the links removed from the stored rows that hold any of `ids`, for those whose bill `drops` names. A
 * deleted row's link is always removed: left to ON DELETE SET NULL it would be an undeclared change the Writer refuses.
 */
async function planBillRelease(
  tx: SqlExecutor,
  ids: readonly TransactionId[],
  drops: (c: Commitment, row: StoredOccurrence) => boolean = () => true,
): Promise<BillPlan> {
  const repo = commitmentRepository(tx);
  const released: { before: StoredOccurrence; after: StoredOccurrence | null }[] = [];
  for (const row of await repo.storedByTransactions(ids)) {
    const commitment = (await repo.get(row.commitmentId))!; // the row's foreign key names a stored bill
    if (drops(commitment, row)) released.push({ before: row, after: releasedRow(commitment, row) });
  }
  return {
    otherRows: released.map((r) => occurrenceChange(r.before, r.after)),
    write: async (ex) => {
      const target = commitmentRepository(ex);
      for (const r of released) await (r.after === null ? target.deleteStored(r.before.id) : target.updateStored(r.after));
    },
  };
}

/** What one edit does to the stored bill dates. Call it before the row is updated. */
async function planEditBills(
  tx: SqlExecutor,
  deps: { clock: Clock; newId: IdGenerator },
  before: Transaction,
  after: Transaction,
): Promise<BillPlan> {
  // PL5-24: a new kind or destination releases every link the bill cannot hold, a link the user made too.
  if (after.kind !== before.kind || after.toAccountId !== before.toAccountId) {
    return planBillRelease(tx, [after.id], (c) => !fitsBill(c, after));
  }
  // A new payee or category releases a stored automatic match the bill may no longer hold; a link the user made stays.
  if (after.payeeId !== before.payeeId || after.categoryId !== before.categoryId) {
    const mayHold = automaticHold(await commitmentRepository(tx).list());
    const released = await planBillRelease(tx, [after.id], (c, row) => row.matchedAt === null && !mayHold(c, after));
    if (released.otherRows.length > 0) return released;
  }
  // A new amount or date could lose a derived match, so it is stored (`planBillFreeze`).
  const amountOrDateChanged = after.amount !== before.amount || after.date !== before.date;
  if (amountOrDateChanged && (after.kind === 'out' || after.kind === 'move')) return planBillFreeze(tx, deps, after);
  return NO_BILL_ROWS;
}

export function createTransactionService(deps: {
  db: SqlDatabase;
  clock: Clock;
  newId: IdGenerator;
  writer: Writer;
  undo: UndoService;
}): TransactionService {
  const { db, clock, newId, writer, undo } = deps;

  /** Reads through `ex`, the write slot's transaction, so nothing can change between this read and the write. */
  const loadContext = (ex: SqlExecutor) => loadValidationContext(ex, clock);

  /**
   * Every write goes through here and returns the value of its `run`. Only a committed write registers its undo,
   * from the Writer's outcome (`changeSet`, `canonicalVersion`); a refused or failed write leaves the slot as it was.
   */
  async function commit<T>(label: UndoLabel, prepare: (tx: SqlExecutor) => Promise<Result<PreparedWrite<T>>>): Promise<Result<T>> {
    const written = await writer.run(prepare);
    if (!written.ok) return written;
    undo.register(label, written.value.changeSet, written.value.canonicalVersion);
    return ok(written.value.value);
  }

  return {
    async record(cmd) {
      const kind = cmd.chip === 'Spent' ? 'out' : cmd.chip === 'Received' ? 'in' : 'move';

      // The chip fixes the row's shape. A command field that does not belong to the chip is dropped (T-77).
      if (kind !== 'move' && cmd.categoryId === undefined) return err(validationError('categoryId', 'category_required'));
      if (kind === 'move' && cmd.destinationAccountId === undefined) {
        return err(validationError('destinationAccountId', 'account_required'));
      }
      const payeeName = parsePayeeName(cmd.payeeName);
      if (!payeeName.ok) return payeeName;

      return commit('record', async (tx) => {
        const ctx = await loadContext(tx);
        const at = clock.nowTimestamp();
        const category = kind === 'out' && cmd.categoryId !== undefined ? ctx.categories.get(cmd.categoryId) : undefined;

        const draft: Transaction = {
          id: newId(),
          kind,
          amount: cmd.amount,
          date: cmd.date,
          time: cmd.time ?? null,
          fromAccountId: kind === 'in' ? null : cmd.accountId,
          toAccountId: kind === 'out' ? null : kind === 'in' ? cmd.accountId : cmd.destinationAccountId!,
          categoryId: kind === 'move' ? null : cmd.categoryId!,
          payeeId: null,
          note: cmd.note ?? null,
          essential: kind === 'out' ? (cmd.essential ?? category?.essentialDefault ?? false) : null,
          repeating: kind === 'out' ? (cmd.repeating ?? category?.repeatingDefault ?? false) : null,
          backOfId: null,
          commitmentId: null,
          groupId: null,
          outsideLabel: cmd.outsideLabel ?? null,
          excludeFromTypical: false,
          createdAt: at,
          updatedAt: at,
        };

        const valid = validateTransaction(draft, ctx);
        if (!valid.ok) return valid;

        const payees = payeeChanges(tx, at, newId);
        let payeeId: PayeeId | null = null;
        if (payeeName.value !== null) {
          const gained = await payees.gainResolved(await resolvePayee(tx, payeeName.value), draft.categoryId);
          if (!gained.ok) return gained;
          payeeId = gained.value;
        }
        const row: Transaction = { ...draft, payeeId };
        const payeePlan = payees.plan();
        // Without `bill` nothing more is read: the add flow's save cost does not change.
        const link = cmd.bill === undefined ? ok(NO_BILL_ROWS) : await planBillLink(tx, { clock, newId }, cmd.bill, row);
        if (!link.ok) return link;

        return ok({
          plan: {
            touchedAccountIds: sidesOf(row),
            insertedTransactions: [row],
            otherRows: [...payeePlan.otherRows, ...link.value.otherRows],
          },
          run: async (ex: SqlExecutor) => {
            // The payee first: the row's payee_id references it. The bill row last: it names the new row.
            await payeePlan.write(ex);
            await transactionRepository(ex).insert(row);
            await link.value.write(ex);
            return row.id;
          },
        });
      });
    },

    async recordMoneyBack(parentId, amount, date, accountId) {
      return commit('moneyBack', async (tx) => {
        const txRepo = transactionRepository(tx);
        const parent = await txRepo.getById(parentId);
        if (parent === null) return err(notFound('transaction', parentId));
        // Read inside the slot: a back queued before this one is already counted (INV-06).
        const backs = await txRepo.listBacksOf(parentId);
        const ctx = await loadContext(tx);
        const at = clock.nowTimestamp();

        const row: Transaction = {
          id: newId(),
          kind: 'back',
          amount,
          date,
          time: null,
          fromAccountId: null,
          toAccountId: accountId,
          categoryId: null,
          payeeId: null,
          note: null,
          essential: null,
          repeating: null,
          backOfId: parentId,
          commitmentId: null,
          groupId: null,
          outsideLabel: null,
          excludeFromTypical: false,
          createdAt: at,
          updatedAt: at,
        };
        const valid = validateTransaction(row, { ...ctx, backParent: parent, refundedSoFar: sumMoney(backs.map((b) => b.amount)) });
        if (!valid.ok) return valid;

        return ok({
          plan: { touchedAccountIds: sidesOf(row), insertedTransactions: [row] },
          run: async (ex: SqlExecutor) => {
            await transactionRepository(ex).insert(row);
            return row.id;
          },
        });
      });
    },

    async edit(id, cmd) {
      const payeeName = parsePayeeName(cmd.payeeName);
      if (!payeeName.ok) return payeeName;

      return commit('edit', async (tx) => {
        const txRepo = transactionRepository(tx);
        const before = await txRepo.getById(id);
        if (before === null) return err(notFound('transaction', id));
        if (before.updatedAt !== cmd.expectedUpdatedAt) return err(constraintViolation('stale_write'));
        // Doc 04 §6, EX-08: a starting balance changes only through its account (AccountService.update).
        if (before.kind === 'start') return err(constraintViolation('start_row'));

        const ctx = await loadContext(tx);
        const backs = await txRepo.listBacksOf(id);
        const at = clock.nowTimestamp();
        const intent = await editPayeeIntent(tx, before, cmd.payeeName === undefined ? undefined : payeeName.value);

        const { payeeName: _name, expectedUpdatedAt: _expected, ...fields } = cmd;
        const nextCategoryId = cmd.categoryId === undefined ? before.categoryId : cmd.categoryId;
        const edited = applyEdit(
          before,
          { ...fields, ...(intent.kind === 'remove' ? { payeeId: null } : {}) },
          { category: nextCategoryId === null ? undefined : ctx.categories.get(nextCategoryId), backs, at },
        );
        if (!edited.ok) return edited;
        const below = checkAmountAgainstBacks(edited.value.amount, backs);
        if (below) return err(below);
        // BD-03: a purchase cannot be moved past money that already came back.
        const late = edited.value.date === before.date ? null : checkDateAgainstBacks(edited.value.date, backs);
        if (late) return err(late);

        // A `back` is checked against its parent and the parent's other backs (INV-06).
        let backParent: Transaction | null = null;
        let refundedSoFar = ZERO_MONEY;
        if (edited.value.kind === 'back' && edited.value.backOfId !== null) {
          backParent = await txRepo.getById(edited.value.backOfId);
          const siblings = (await txRepo.listBacksOf(edited.value.backOfId)).filter((b) => b.id !== id);
          refundedSoFar = sumMoney(siblings.map((b) => b.amount));
        }
        const valid = validateTransaction(edited.value, { ...ctx, backParent, refundedSoFar, original: before });
        if (!valid.ok) return valid;

        const payees = payeeChanges(tx, at, newId);
        let after = edited.value;
        if (intent.kind === 'keep') {
          if (before.payeeId !== null && after.categoryId !== null && after.categoryId !== before.categoryId) {
            const failed = await payees.follow(before.payeeId, after.categoryId);
            if (failed) return err(failed);
          }
        } else {
          if (before.payeeId !== null) {
            const failed = await payees.lose(before.payeeId);
            if (failed) return err(failed);
          }
          if (intent.kind === 'change') {
            const gained = await payees.gainResolved(intent.payee, after.categoryId);
            if (!gained.ok) return gained;
            after = { ...after, payeeId: gained.value };
          }
        }
        const payeePlan = payees.plan();

        // EX-05 (T-84): a correction's new amount moves its check's difference in the same write.
        const check =
          before.kind === 'correction' && after.amount !== before.amount
            ? await balanceCheckRepository(tx).findByResultingTransaction(id)
            : null;
        const checkUpdate =
          check === null ? null : { before: check, after: { ...check, difference: differenceAfterEdit(check.difference, after.amount) } };

        const bills = await planEditBills(tx, { clock, newId }, before, after);

        return ok({
          plan: {
            touchedAccountIds: sidesOf(before, after),
            insertedTransactions: [],
            updatedTransactions: [{ before, after }],
            otherRows: [...payeePlan.otherRows, ...(checkUpdate === null ? [] : [checkRowChange(checkUpdate)]), ...bills.otherRows],
          },
          run: async (ex: SqlExecutor) => {
            await payeePlan.write(ex);
            await bills.write(ex);
            await transactionRepository(ex).update(after);
            if (checkUpdate !== null) await balanceCheckRepository(ex).update(checkUpdate.after);
          },
        });
      });
    },

    async delete(id, cascadeConfirmed, expectedUpdatedAt) {
      return commit('delete', async (tx) => {
        const txRepo = transactionRepository(tx);
        const root = await txRepo.getById(id);
        if (root === null) return err(notFound('transaction', id));
        if (expectedUpdatedAt !== undefined && root.updatedAt !== expectedUpdatedAt) return err(constraintViolation('stale_write'));

        // The rows a delete takes (D-22): one rule, shared with the detail screen's list of them.
        const { linked: rows } = await reachLinked(txRepo, root);

        if (rows.some((t) => t.kind === 'start')) return err(constraintViolation('start_row'));
        const linkedDeleted = rows.length - 1;
        if (linkedDeleted > 0 && !cascadeConfirmed) return err(referenceInUse('transaction', linkedDeleted));

        const payees = payeeChanges(tx, clock.nowTimestamp(), newId);
        for (const t of rows) {
          const failed = t.payeeId === null ? null : await payees.lose(t.payeeId);
          if (failed) return err(failed);
        }
        const payeePlan = payees.plan();
        // Doc 04 §5: a deleted correction's check stays, as `ignored` with no transaction.
        const checkUpdates: CheckUpdate[] = [];
        for (const t of rows) {
          const check = t.kind === 'correction' ? await balanceCheckRepository(tx).findByResultingTransaction(t.id) : null;
          if (check !== null) checkUpdates.push({ before: check, after: { ...check, outcome: 'ignored', resultingTransactionId: null } });
        }
        const bills = await planBillRelease(tx, rows.map((t) => t.id));
        // Backs before their parent: the RESTRICT foreign key on back_of_id refuses the parent first.
        const ordered = [...rows.filter((t) => t.backOfId !== null), ...rows.filter((t) => t.backOfId === null)];

        return ok({
          plan: {
            touchedAccountIds: sidesOf(...rows),
            insertedTransactions: [],
            deletedTransactions: ordered,
            otherRows: [...payeePlan.otherRows, ...checkUpdates.map(checkRowChange), ...bills.otherRows],
          },
          run: async (ex: SqlExecutor): Promise<DeleteOutcome> => {
            await payeePlan.write(ex);
            // Stop naming a correction or a payment before deleting it: ON DELETE SET NULL would be an undeclared change.
            await bills.write(ex);
            for (const c of checkUpdates) await balanceCheckRepository(ex).update(c.after);
            for (const t of ordered) await transactionRepository(ex).deleteById(t.id);
            return { deletedIds: [root.id, ...rows.filter((t) => t.id !== root.id).map((t) => t.id)], linkedDeleted };
          },
        });
      });
    },

    async duplicate(id) {
      return commit('duplicate', async (tx) => {
        const original = await transactionRepository(tx).getById(id);
        if (original === null) return err(notFound('transaction', id));
        const at = clock.nowTimestamp();
        const copied = duplicateToToday(original, { id: newId(), today: clock.today(), nowTime: clock.nowTime(), at });
        if (!copied.ok) return copied;

        // A copy is a new entry: an archived account on it is refused (T-79).
        const valid = validateTransaction(copied.value, await loadContext(tx));
        if (!valid.ok) return valid;

        const row = copied.value;
        const payees = payeeChanges(tx, at, newId);
        const failed = row.payeeId === null ? null : await payees.gain(row.payeeId, row.categoryId);
        if (failed) return err(failed);
        const payeePlan = payees.plan();

        return ok({
          plan: { touchedAccountIds: sidesOf(row), insertedTransactions: [row], otherRows: payeePlan.otherRows },
          run: async (ex: SqlExecutor) => {
            await payeePlan.write(ex);
            await transactionRepository(ex).insert(row);
            return row.id;
          },
        });
      });
    },

    async get(id) {
      const found = await transactionRepository(db).getById(id);
      return found === null ? err(notFound('transaction', id)) : ok(found);
    },
  };
}
