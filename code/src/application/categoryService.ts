/**
 * CategoryService (phase-1 Task 10: the read; phase-2 Task 21: create, update, delete through the Writer).
 * Every write reads its preconditions through `tx` inside `writer.run`, and declares the category row (and any payee
 * row a foreign-key action changes) in `otherRows`, so the Writer checks the change count and reads each row back.
 */
import type { RowChange } from '../domain/changeSet';
import { categoryRepository, categorySnapshot } from '../data/repositories/categoryRepository';
import { rowSnapshotRepository } from '../data/repositories/rowSnapshotRepository';
import type { SqlDatabase, SqlExecutor } from '../data/sqlite/sqlDatabase';
import type { Writer } from '../data/writer';
import type { Category, CategoryId, CategoryKind } from '../domain/entities';
import { constraintViolation, notFound, referenceInUse } from '../domain/errors';
import { err, ok, type Result } from '../domain/result';
import type { Clock, IdGenerator, IsoTimestamp } from '../domain/time';
import { validateCategoryUpdate, validateNewCategory } from '../domain/validation/categoryRules';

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
}

export function createCategoryService(deps: {
  db: SqlDatabase;
  writer: Writer;
  clock: Clock;
  newId: IdGenerator;
}): CategoryService {
  const { db, writer, clock, newId } = deps;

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
  };
}
