/**
 * CategoryService (phase-1 Task 10: the read; phase-2 Task 21: create, update, delete through the Writer).
 * Every write reads its preconditions through `tx` inside `writer.run`, and declares the category row (and any payee
 * row a foreign-key action changes) in `otherRows`, so the Writer checks the change count and reads each row back.
 */
import type { RowChange } from '../domain/changeSet';
import { keepCategoryMatches } from '../domain/commitments/matching';
import { accountRepository } from '../data/repositories/accountRepository';
import { transactionRepository } from '../data/repositories/transactionRepository';
import { categoryRepository, categorySnapshot, type CategoryRepository, type CategoryUsage } from '../data/repositories/categoryRepository';
import { limitRepository } from '../data/repositories/limitRepository';
import { preferencesRepository } from '../data/repositories/preferencesRepository';
import { rowSnapshotRepository, type RowSnapshotRepository } from '../data/repositories/rowSnapshotRepository';
import type { SqlDatabase, SqlExecutor } from '../data/sqlite/sqlDatabase';
import type { Writer } from '../data/writer';
import type { Category, CategoryId, CategoryKind, OccurrenceId, Transaction } from '../domain/entities';
import { addDays } from '../domain/listing';
import { constraintViolation, notFound, referenceInUse } from '../domain/errors';
import { paise, type Money } from '../domain/money';
import { err, ok, type Result } from '../domain/result';
import type { Clock, IdGenerator, IsoTimestamp } from '../domain/time';
import { validateCategoryUpdate, validateNewCategory } from '../domain/validation/categoryRules';
import { BILL_DAYS_AHEAD, readBillState } from './billState';
import { freezeWrites, type RowWrite } from './commitmentWrites';
import type { UndoService } from './undoService';

export interface CategoryWithUsage extends Category {
  /** How many transactions use the category (S-20 "N transactions"). */
  usageCount: number;
}

export interface CreateCategoryCommand {
  name: string;
  icon: string;
  kind: CategoryKind;
  /** Money out only (`flags_out_only`). Default false. */
  essentialDefault?: boolean;
  repeatingDefault?: boolean;
}

export interface UpdateCategoryCommand {
  /** The `updatedAt` the editor read. A different stored value is `stale_write`. */
  expectedUpdatedAt: IsoTimestamp;
  name?: string;
  icon?: string;
  essentialDefault?: boolean;
  repeatingDefault?: boolean;
}

export interface MergeOutcome {
  reassignedTransactions: number;
  /** Commitments (bills) that moved to the target. */
  reassignedBills: number;
  /** What happened to the source's spending limit (Q-14). */
  limit: LimitFate;
}

/**
 * `none`: the source has no limit. `moved`: it now belongs to the target. `dropped`: it is deleted, because the target
 * keeps its own (Q-14) or repeats and can have none (PL5-20).
 */
export type LimitFate = 'none' | 'moved' | 'dropped';

/** What a merge would do, for the confirm sheet (prototype line 2462): the transactions that move and the limit's fate. */
export interface MergePreview {
  transactions: number;
  /** The commitments (regular bills) that move. */
  bills: number;
  limit: LimitFate;
  /** The amount of the source's active limit, when it has one. */
  sourceLimit?: Money;
  /** The amount of the target's active limit, when it has one. */
  targetLimit?: Money;
}

/** The refusals shared by `merge` and `previewMerge`, in one order. */
async function checkMergePair(
  categories: CategoryRepository,
  sourceId: CategoryId,
  targetId: CategoryId,
): Promise<Result<{ source: Category; target: Category }>> {
  const source = await categories.getById(sourceId);
  if (source === null) return err(notFound('category', sourceId));
  if (source.isSystem) return err(constraintViolation('system_category'));
  const target = await categories.getById(targetId);
  if (target === null) return err(notFound('category', targetId));
  if (target.isSystem) return err(constraintViolation('merge_into_system'));
  if (target.kind !== source.kind) return err(constraintViolation('merge_kind_mismatch'));
  if (target.id === source.id) return err(constraintViolation('shape'));
  return ok({ source, target });
}

/**
 * Q-14. One active limit per category (uq_limit_active): the source's active limit moves only when the target has no
 * active one; otherwise it is deleted. An inactive limit never conflicts, so it moves. A repeating target takes no
 * limit at all, so every source limit is deleted (PL5-20, T-109).
 */
async function planLimits(
  categories: CategoryRepository,
  snapshots: RowSnapshotRepository,
  sourceId: CategoryId,
  target: Category,
  at: string,
): Promise<{
  fate: LimitFate;
  moves: string[];
  deletes: string[];
  changes: RowChange[];
  sourceLimit?: Money;
  targetLimit?: Money;
}> {
  const targetId = target.id;
  let targetHasActive = false;
  let targetLimit: Money | undefined;
  for (const id of await categories.limitIdsUsing(targetId)) {
    const row = await snapshots.get('spending_limits', id);
    if (row?.is_active === 1) {
      targetHasActive = true;
      targetLimit = paise(Number(row.amount_paise));
    }
  }
  let sourceLimit: Money | undefined;
  const moves: string[] = [];
  const deletes: string[] = [];
  const changes: RowChange[] = [];
  for (const id of await categories.limitIdsUsing(sourceId)) {
    const before = await snapshots.get('spending_limits', id);
    if (before === null) continue;
    if (before.is_active === 1) sourceLimit = paise(Number(before.amount_paise));
    if (target.repeatingDefault || (before.is_active === 1 && targetHasActive)) {
      deletes.push(id);
      changes.push({ table: 'spending_limits', id, before, after: null });
    } else {
      moves.push(id);
      changes.push({ table: 'spending_limits', id, before, after: { ...before, category_id: targetId, updated_at: at } });
    }
  }
  const fate: LimitFate = deletes.length > 0 ? 'dropped' : moves.length > 0 ? 'moved' : 'none';
  return { fate, moves, deletes, changes, sourceLimit, targetLimit };
}

/**
 * BD-79: the rows that keep the paid months of the category bills of both categories, and of the card move bills. Read
 * BEFORE the move, through the write slot.
 */
async function keepBillMatches(
  tx: SqlExecutor,
  deps: { clock: Clock; newId: IdGenerator },
  categoryIds: readonly CategoryId[],
): Promise<RowWrite[]> {
  const { monthStartDay } = await preferencesRepository(tx).get();
  const state = await readBillState(tx, { clock: deps.clock, monthStartDay }, { to: addDays(deps.clock.today(), BILL_DAYS_AHEAD) });
  const accountsById = new Map((await accountRepository(tx).listAll()).map((a) => [a.id, a]));
  const plan = keepCategoryMatches({ ...state, categoryIds, accountsById, newId: () => deps.newId() as OccurrenceId });
  return freezeWrites(plan, state.stored);
}

export interface CategoryService {
  /** By display order, each with its transaction count. System categories are hidden unless `includeSystem` is true. */
  list(f?: { kind?: CategoryKind; includeSystem?: boolean }): Promise<CategoryWithUsage[]>;
  /**
   * Names are unique over every category, in any case, system rows included. The new row sorts last. No Undo
   * (BD-53).
   */
  create(cmd: CreateCategoryCommand): Promise<Result<CategoryId>>;
  /**
   * A rename keeps the ID, so every transaction and link stays (S-47). A change of a default flag touches no stored
   * transaction (T-102). The kind never changes. A system category is `system_category` (T-101).
   */
  update(id: CategoryId, cmd: UpdateCategoryCommand): Promise<Result<void>>;
  /**
   * `ReferenceInUse` when a transaction, a commitment or a spending limit uses the category (T-100: the user merges
   * it instead). A payee's usual category does not block: the foreign key sets it NULL. A system category is
   * `system_category` (T-101).
   */
  delete(id: CategoryId): Promise<Result<void>>;
  /** Every other non-system category of the same kind as `sourceId` (BD-10), by display order. A system or unknown source has none. */
  mergeTargets(sourceId: CategoryId): Promise<Category[]>;
  /**
   * One write (T-99): every transaction, payee usual category and commitment of the source moves to the target, the
   * limit follows Q-14 (the target keeps its limit; the source's moves when the target has none; with two, the
   * source's is deleted; a repeating target drops it, PL5-20), then the source is deleted. Offers Undo (BD-53; Q-14
   * overrides doc 26 "not undoable"). The derived matches of the category bills of both categories are stored first
   * (BD-79), so no paid month moves to another bill.
   * A system source is `system_category`; a system target `merge_into_system`; a target of the other kind
   * `merge_kind_mismatch`; the same ID twice `shape`.
   */
  merge(sourceId: CategoryId, targetId: CategoryId): Promise<Result<MergeOutcome>>;
  /** Read only: the transactions that would move and the limit's fate, or the error `merge` would give. */
  previewMerge(sourceId: CategoryId, targetId: CategoryId): Promise<Result<MergePreview>>;
  /** What uses the category: transactions, commitments and limits (the delete rule counts all three). */
  usage(id: CategoryId): Promise<CategoryUsage>;
}

export function createCategoryService(deps: {
  db: SqlDatabase;
  writer: Writer;
  clock: Clock;
  newId: IdGenerator;
  /** The undo slot a merge registers into after commit (BD-53: every merge offers Undo). */
  undo: UndoService;
}): CategoryService {
  const { db, writer, clock, newId, undo } = deps;

  return {
    list: (f) => categoryRepository(db).listWithUsage(f),

    async create(cmd) {
      // The names, the sort order and the insert share one write slot, so two creates with one name cannot both pass.
      const written = await writer.run(async (tx) => {
        const categories = categoryRepository(tx);
        const draft = validateNewCategory(
          {
            name: cmd.name,
            icon: cmd.icon,
            kind: cmd.kind,
            essentialDefault: cmd.essentialDefault ?? false,
            repeatingDefault: cmd.repeatingDefault ?? false,
          },
          (await categories.listAll()).map((c) => c.name),
        );
        if (!draft.ok) return draft;

        const at = clock.nowTimestamp();
        const category: Category = {
          id: newId(),
          ...draft.value,
          isSystem: false,
          sortOrder: await categories.nextSortOrder(),
          createdAt: at,
          updatedAt: at,
        };
        return ok({
          plan: {
            touchedAccountIds: [],
            insertedTransactions: [],
            otherRows: [{ table: 'categories' as const, id: category.id, before: null, after: categorySnapshot(category) }],
          },
          run: async (ex: SqlExecutor) => {
            await categoryRepository(ex).insert(category);
            return category.id;
          },
        });
      });
      return written.ok ? ok(written.value.value) : written;
    },

    async update(id, cmd) {
      const written = await writer.run(async (tx) => {
        const categories = categoryRepository(tx);
        const before = await categories.getById(id);
        if (before === null) return err(notFound('category', id));
        if (before.isSystem) return err(constraintViolation('system_category'));
        if (before.updatedAt !== cmd.expectedUpdatedAt) return err(constraintViolation('stale_write'));

        const otherNames = (await categories.listAll()).filter((c) => c.id !== id).map((c) => c.name);
        const edited = validateCategoryUpdate(before, cmd, otherNames);
        if (!edited.ok) return edited;

        const after: Category = { ...before, ...edited.value, updatedAt: clock.nowTimestamp() };
        // PL5-20, T-109: a repeating category has no limit, so the flip waits until the limit is removed.
        if (after.repeatingDefault && !before.repeatingDefault && (await limitRepository(tx).activeFor(id)) !== null) {
          return err(constraintViolation('category_has_limit'));
        }
        return ok({
          plan: {
            touchedAccountIds: [],
            insertedTransactions: [],
            otherRows: [{ table: 'categories' as const, id, before: categorySnapshot(before), after: categorySnapshot(after) }],
          },
          run: async (ex: SqlExecutor) => {
            await categoryRepository(ex).update(after);
          },
        });
      });
      return written.ok ? ok(undefined) : written;
    },

    async delete(id) {
      const written = await writer.run(async (tx) => {
        const categories = categoryRepository(tx);
        const before = await categories.getById(id);
        if (before === null) return err(notFound('category', id));
        if (before.isSystem) return err(constraintViolation('system_category'));

        const usage = await categories.usage(id);
        const blocking = usage.transactions + usage.commitments + usage.spendingLimits;
        // The count shown is the transactions (S-21 "N transactions use this category"); other users only when none do.
        if (blocking > 0) return err(referenceInUse('category', usage.transactions > 0 ? usage.transactions : blocking));

        // ON DELETE SET NULL changes each payee row whose usual category this is, and the Writer counts those rows
        // (phase-2 Task 7): declare them, with the row as it is now and as the foreign key leaves it.
        const snapshots = rowSnapshotRepository(tx);
        const payeeChanges: RowChange[] = [];
        for (const payeeId of await categories.payeeIdsUsing(id)) {
          const stored = await snapshots.get('payees', payeeId);
          if (stored === null) continue;
          payeeChanges.push({ table: 'payees', id: payeeId, before: stored, after: { ...stored, usual_category_id: null } });
        }
        return ok({
          plan: {
            touchedAccountIds: [],
            insertedTransactions: [],
            otherRows: [...payeeChanges, { table: 'categories' as const, id, before: categorySnapshot(before), after: null }],
          },
          run: async (ex: SqlExecutor) => {
            await categoryRepository(ex).deleteById(id);
          },
        });
      });
      return written.ok ? ok(undefined) : written;
    },

    usage: (id) => categoryRepository(db).usage(id),

    async mergeTargets(sourceId) {
      const categories = categoryRepository(db);
      const source = await categories.getById(sourceId);
      if (source === null || source.isSystem) return [];
      return (await categories.list({ kind: source.kind })).filter((c) => c.id !== sourceId);
    },

    async previewMerge(sourceId, targetId) {
      const categories = categoryRepository(db);
      const pair = await checkMergePair(categories, sourceId, targetId);
      if (!pair.ok) return pair;
      const limits = await planLimits(categories, rowSnapshotRepository(db), sourceId, pair.value.target, clock.nowTimestamp());
      const preview: MergePreview = {
        transactions: (await categories.usage(sourceId)).transactions,
        bills: (await categories.commitmentIdsUsing(sourceId)).length,
        limit: limits.fate,
      };
      if (limits.sourceLimit !== undefined) preview.sourceLimit = limits.sourceLimit;
      if (limits.targetLimit !== undefined) preview.targetLimit = limits.targetLimit;
      return ok(preview);
    },

    async merge(sourceId, targetId) {
      const written = await writer.run(async (tx) => {
        const categories = categoryRepository(tx);
        const pair = await checkMergePair(categories, sourceId, targetId);
        if (!pair.ok) return pair;
        const { source, target } = pair.value;

        const at = clock.nowTimestamp();
        const txRepo = transactionRepository(tx);
        const snapshots = rowSnapshotRepository(tx);

        const transactions: { before: Transaction; after: Transaction }[] = [];
        for (const id of await categories.transactionIdsUsing(sourceId)) {
          const before = await txRepo.getById(id);
          if (before !== null) transactions.push({ before, after: { ...before, categoryId: targetId, updatedAt: at } });
        }

        // First, while every bill and payment still has its old category.
        const billMatches = await keepBillMatches(tx, { clock, newId }, [sourceId, targetId]);
        const rowChanges: RowChange[] = billMatches.map((r) => r.change);
        for (const id of await categories.payeeIdsUsing(sourceId)) {
          const before = await snapshots.get('payees', id);
          if (before !== null) rowChanges.push({ table: 'payees', id, before, after: { ...before, usual_category_id: targetId } });
        }
        const commitmentIds = await categories.commitmentIdsUsing(sourceId);
        for (const id of commitmentIds) {
          const before = await snapshots.get('commitments', id);
          if (before !== null) rowChanges.push({ table: 'commitments', id, before, after: { ...before, category_id: targetId, updated_at: at } });
        }

        const limits = await planLimits(categories, snapshots, sourceId, target, at);
        rowChanges.push(...limits.changes);
        rowChanges.push({ table: 'categories', id: sourceId, before: categorySnapshot(source), after: null });

        return ok({
          plan: {
            touchedAccountIds: [],
            insertedTransactions: [],
            updatedTransactions: transactions,
            otherRows: rowChanges,
          },
          run: async (ex: SqlExecutor): Promise<MergeOutcome> => {
            const repo = categoryRepository(ex);
            await repo.reassignTransactions(sourceId, targetId, at);
            await repo.reassignPayeeUsual(sourceId, targetId);
            await repo.reassignCommitments(sourceId, targetId, at);
            for (const id of limits.moves) await repo.moveLimit(id, targetId, at);
            for (const id of limits.deletes) await repo.deleteLimit(id);
            for (const row of billMatches) await row.write(ex);
            await repo.deleteById(sourceId);
            return { reassignedTransactions: transactions.length, reassignedBills: commitmentIds.length, limit: limits.fate };
          },
        });
      });
      if (!written.ok) return written;
      undo.register('merge', written.value.changeSet, written.value.canonicalVersion);
      return ok(written.value.value);
    },
  };
}
