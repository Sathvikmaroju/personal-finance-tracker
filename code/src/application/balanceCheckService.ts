/**
 * BalanceCheckService (Phase 3 T07; engineering doc 04 §10, doc 26 §7, INV-16, D-18a, EX-05, BD-58, BD-59).
 *
 * A check compares the figure the user counted with the app's balance. The direction comes from the account class
 * (`balanceCheckOutcome`), never from comparing raw figures here. Every write is one Writer write:
 *   - a match stores one `balance_checks` row (`ignored`, no transaction, BD-59) and offers no undo (prototype 3005);
 *   - a gap stores the correction and then the check naming it (`corrected`), and registers an action undo;
 *   - an undo (the toast, or "Undo this fix" on the account screen) clears the check's link and marks it `ignored`
 *     with `undone_at` before deleting the correction, so `ON DELETE SET NULL` never fires (T-66, plan PL-1).
 * Only the account's latest check can be undone ("until the next check", BD-58).
 */
import { accountRepository } from '../data/repositories/accountRepository';
import { balanceCheckRepository, balanceCheckSnapshot } from '../data/repositories/balanceCheckRepository';
import { metaRepository } from '../data/repositories/metaRepository';
import { transactionRepository } from '../data/repositories/transactionRepository';
import type { SqlDatabase, SqlExecutor } from '../data/sqlite/sqlDatabase';
import type { Writer } from '../data/writer';
import { withinEntryBound } from '../domain/amountBounds';
import { balancesFromInputs } from '../domain/balance';
import {
  balanceCheckOutcome,
  buildCorrection,
  lastCheckOf,
  mayPromptToday,
  type CheckDirection,
  type LastCheck,
} from '../domain/balanceCheck';
import type { Account, AccountClass, AccountId, BalanceCheck, TransactionId } from '../domain/entities';
import { constraintViolation, notFound, validationError } from '../domain/errors';
import { compareMoney, type Money } from '../domain/money';
import { err, ok, type Result } from '../domain/result';
import type { Clock, IdGenerator, IsoDate } from '../domain/time';
import { validateTransaction } from '../domain/validation/transactionValidator';
import { checkRowChange, loadValidationContext } from './transactionService';
import type { UndoService } from './undoService';

export interface BalanceCheckPrompt {
  accountId: AccountId;
  accountClass: AccountClass;
  /** The signed balance (negative for an owed account or an overdrawn asset). */
  appBalance: Money;
  last: LastCheck | null;
}

export interface BalanceCheckResult {
  checkId: string;
  difference: Money;
  direction: CheckDirection;
  createdTransactionId: TransactionId | null;
}

export interface BalanceCheckService {
  /** A read: the account's figure and its last check. Writes nothing (T-67). */
  prepare(accountId: AccountId): Promise<Result<BalanceCheckPrompt>>;
  /**
   * `reportedBalance` is signed like the app balance (an owed amount is negative). `expectedAppBalance` is the figure
   * the user saw; a different figure in the write slot is `stale_write` (plan PL-4).
   */
  submit(accountId: AccountId, reportedBalance: Money, expectedAppBalance: Money): Promise<Result<BalanceCheckResult>>;
  /** "Undo this fix" and the toast Undo (with `expectedVersion`). Registers no undo. */
  undo(checkId: string, opts?: { expectedVersion?: number }): Promise<Result<void>>;
  /** The latest check of each account that has one. */
  lastChecks(): Promise<ReadonlyMap<AccountId, LastCheck>>;
  /** T-68: whether a prompt may show today. A check the user starts never asks this. */
  mayPrompt(accountId: AccountId, lastPromptOn: IsoDate | null): Promise<boolean>;
}

/** The account a check, or its undo, may run on: stored, a user account, not archived (BD-48: archived is read-only). */
async function checkableAccount(ex: SqlExecutor, id: AccountId): Promise<Result<Account>> {
  const account = await accountRepository(ex).getById(id);
  if (account === null) return err(notFound('account', id));
  if (account.isSystem) return err(constraintViolation('system_account'));
  if (account.isArchived) return err(constraintViolation('account_archived'));
  return ok(account);
}

async function balanceOf(ex: SqlExecutor, id: AccountId): Promise<Money> {
  return balancesFromInputs([id], await transactionRepository(ex).balanceInputs([id])).get(id)!;
}

export function createBalanceCheckService(deps: {
  db: SqlDatabase;
  writer: Writer;
  clock: Clock;
  newId: IdGenerator;
  undo: UndoService;
}): BalanceCheckService {
  const { db, writer, clock, newId, undo } = deps;

  const service: BalanceCheckService = {
    async prepare(accountId) {
      const account = await checkableAccount(db, accountId);
      if (!account.ok) return account;
      const [appBalance, latest] = await Promise.all([balanceOf(db, accountId), balanceCheckRepository(db).latestForAccount(accountId)]);
      return ok({ accountId, accountClass: account.value.class, appBalance, last: lastCheckOf(latest) });
    },

    async submit(accountId, reportedBalance, expectedAppBalance) {
      const written = await writer.run(async (tx) => {
        const account = await checkableAccount(tx, accountId);
        if (!account.ok) return account;
        const appBalance = await balanceOf(tx, accountId);
        if (compareMoney(appBalance, expectedAppBalance) !== 0) return err(constraintViolation('stale_write'));

        if (!withinEntryBound(reportedBalance, 'balance')) return err(validationError('reportedBalance', 'amount_too_large'));

        const outcome = balanceCheckOutcome(account.value.class, appBalance, reportedBalance);
        const at = clock.nowTimestamp();
        const correction =
          outcome.correction === null
            ? null
            : buildCorrection({ id: newId(), accountId, side: outcome.correction.side, amount: outcome.correction.amount, date: clock.today(), time: clock.nowTime(), at });
        if (correction !== null) {
          const valid = validateTransaction(correction, await loadValidationContext(tx, clock));
          if (!valid.ok) return valid;
        }
        const check: BalanceCheck = {
          id: newId(),
          accountId,
          checkedAt: at,
          userReported: reportedBalance,
          appBalance,
          difference: outcome.difference,
          outcome: correction === null ? 'ignored' : 'corrected',
          resultingTransactionId: correction === null ? null : correction.id,
          undoneAt: null,
        };
        const result: BalanceCheckResult = {
          checkId: check.id,
          difference: outcome.difference,
          direction: outcome.direction,
          createdTransactionId: correction === null ? null : correction.id,
        };
        return ok({
          plan: {
            touchedAccountIds: [accountId],
            insertedTransactions: correction === null ? [] : [correction],
            otherRows: [{ table: 'balance_checks' as const, id: check.id, before: null, after: balanceCheckSnapshot(check) }],
          },
          run: async (ex: SqlExecutor) => {
            if (correction !== null) await transactionRepository(ex).insert(correction); // the correction first: the check names it
            await balanceCheckRepository(ex).insert(check);
            return result;
          },
        });
      });
      if (!written.ok) return written;
      const result = written.value.value;
      // A match offers no Undo (prototype 3005). A fix registers the same write as "Undo this fix" (BD-58, PL-1).
      if (result.createdTransactionId !== null) {
        undo.registerAction('balanceCheck', written.value.canonicalVersion, (expectedVersion) => service.undo(result.checkId, { expectedVersion }));
      }
      return ok(result);
    },

    async undo(checkId, opts) {
      const written = await writer.run(async (tx) => {
        const checks = balanceCheckRepository(tx);
        const check = await checks.getById(checkId);
        if (check === null) return err(notFound('balance check', checkId));
        // Plan order: superseded and empty before stale, so the toast names the real reason.
        const latest = await checks.latestForAccount(check.accountId);
        if (latest !== null && latest.id !== check.id) return err(constraintViolation('check_superseded'));
        if (check.outcome !== 'corrected' || check.resultingTransactionId === null) return err(constraintViolation('undo_empty'));
        if (opts?.expectedVersion !== undefined && (await metaRepository(tx).canonicalVersion()) !== opts.expectedVersion) {
          return err(constraintViolation('stale_write'));
        }
        const account = await checkableAccount(tx, check.accountId);
        if (!account.ok) return account;
        const correction = await transactionRepository(tx).getById(check.resultingTransactionId);
        if (correction === null) return err(notFound('transaction', check.resultingTransactionId));

        const after: BalanceCheck = { ...check, outcome: 'ignored', resultingTransactionId: null, undoneAt: clock.nowTimestamp() };
        return ok({
          plan: {
            touchedAccountIds: [check.accountId],
            insertedTransactions: [],
            deletedTransactions: [correction],
            otherRows: [checkRowChange({ before: check, after })],
          },
          run: async (ex: SqlExecutor) => {
            await balanceCheckRepository(ex).update(after); // stop naming the correction first: no SET NULL action
            await transactionRepository(ex).deleteById(correction.id);
          },
        });
      });
      return written.ok ? ok(undefined) : written;
    },

    async lastChecks() {
      const latest = await balanceCheckRepository(db).latestPerAccount();
      return new Map(latest.map((c) => [c.accountId, lastCheckOf(c)!]));
    },

    async mayPrompt(accountId, lastPromptOn) {
      const latest = await balanceCheckRepository(db).latestForAccount(accountId);
      return mayPromptToday(latest === null ? null : latest.checkedAt.slice(0, 10), lastPromptOn, clock.today());
    },
  };
  return service;
}
