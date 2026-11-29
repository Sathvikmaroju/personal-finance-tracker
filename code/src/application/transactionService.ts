/**
 * TransactionService (doc 26 §1, doc 25 §4): the service owns the transaction boundary.
 * `record` loads the validation context, builds the row, runs the domain validator, then hands
 * one plan to the Writer, which re-asserts INV-01 and the row invariants before commit.
 * Phase 1 omits `payeeName` (Phase 2) and `interestAmount` (deferred, D-03c).
 */
import { accountRepository } from '../data/repositories/accountRepository';
import { categoryRepository } from '../data/repositories/categoryRepository';
import { transactionRepository } from '../data/repositories/transactionRepository';
import type { SqlDatabase } from '../data/sqlite/sqlDatabase';
import type { Writer } from '../data/writer';
import type { AccountId, CategoryId, Transaction, TransactionId } from '../domain/entities';
import { notFound, validationError } from '../domain/errors';
import { ZERO_MONEY, type Money } from '../domain/money';
import { err, ok, type Result } from '../domain/result';
import type { Clock, HhMm, IdGenerator, IsoDate } from '../domain/time';
import { validateTransaction, type TransactionValidationContext } from '../domain/validation/transactionValidator';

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
  note?: string;
  /** Spent only. A missing value takes the category default (doc 03 §4). */
  essential?: boolean;
  /** Spent only. A missing value takes the category default (doc 03 §4). */
  repeating?: boolean;
  /** Moved to or from the Outside account only. */
  outsideLabel?: string;
}

export interface TransactionService {
  record(cmd: RecordTransactionCommand): Promise<Result<TransactionId>>;
  get(id: TransactionId): Promise<Result<Transaction>>;
}

export function createTransactionService(deps: {
  db: SqlDatabase;
  clock: Clock;
  newId: IdGenerator;
  writer: Writer;
}): TransactionService {
  const { db, clock, newId, writer } = deps;

  async function loadContext(): Promise<TransactionValidationContext> {
    const [accounts, categories, accountsWithStart] = await Promise.all([
      accountRepository(db).listAll(),
      categoryRepository(db).list({ includeSystem: true }),
      transactionRepository(db).accountIdsWithStart(),
    ]);
    return {
      today: clock.today(),
      nowTime: clock.nowTime(),
      accounts: new Map(accounts.map((a) => [a.id, a])),
      categories: new Map(categories.map((c) => [c.id, c])),
      // Spent, Received and Moved never link to a parent or a start row.
      backParent: null,
      refundedSoFar: ZERO_MONEY,
      accountsWithStart,
    };
  }

  return {
    async record(cmd) {
      const ctx = await loadContext();
      const at = clock.nowTimestamp();
      const kind = cmd.chip === 'Spent' ? 'out' : cmd.chip === 'Received' ? 'in' : 'move';

      // The chip fixes the row's shape. A command field that does not belong to the chip is dropped (T-77).
      if (kind !== 'move' && cmd.categoryId === undefined) return err(validationError('categoryId', 'category_required'));
      if (kind === 'move' && cmd.destinationAccountId === undefined) {
        return err(validationError('destinationAccountId', 'account_required'));
      }
      const category = kind === 'out' && cmd.categoryId !== undefined ? ctx.categories.get(cmd.categoryId) : undefined;

      const row: Transaction = {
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

      const valid = validateTransaction(row, ctx);
      if (!valid.ok) return valid;

      const written = await writer.write(
        {
          touchedAccountIds: [row.fromAccountId, row.toAccountId].filter((id): id is AccountId => id !== null),
          insertedTransactions: [row],
        },
        async (tx) => {
          await transactionRepository(tx).insert(row);
          return row.id;
        },
      );
      return written.ok ? ok(written.value.value) : written;
    },

    async get(id) {
      const found = await transactionRepository(db).getById(id);
      return found === null ? err(notFound('transaction', id)) : ok(found);
    },
  };
}
