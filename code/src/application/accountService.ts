/**
 * AccountService, minimal (phase-1 Task 10; doc 26 §2, EX-08, FX-17, D-03c).
 * Exists in Phase 1 because `record()` needs an account to write into.
 */
import { accountRepository, accountSnapshot } from '../data/repositories/accountRepository';
import { transactionRepository } from '../data/repositories/transactionRepository';
import type { SqlDatabase, SqlExecutor } from '../data/sqlite/sqlDatabase';
import type { Writer } from '../data/writer';
import { balancesFromInputs } from '../domain/balance';
import { SYSTEM_IDS, type Account, type AccountId, type AccountSubtype, type Transaction } from '../domain/entities';
import { constraintViolation, notFound, validationError } from '../domain/errors';
import { ZERO_MONEY, isNegative, isZero, negateMoney, type Money } from '../domain/money';
import { err, ok, type Result } from '../domain/result';
import type { Clock, IdGenerator, IsoTimestamp } from '../domain/time';
import {
  buildStartTransaction,
  classForSubtype,
  openingBalanceFor,
  validateAccountUpdate,
  validateNewAccount,
} from '../domain/validation/accountRules';
import { validateTransaction } from '../domain/validation/transactionValidator';

export interface CreateAccountCommand {
  name: string;
  icon?: string;
  subtype: AccountSubtype;
  /** Asset: the balance, which may be negative for an overdrawn account. Owed: the amount owed, zero or more. */
  openingBalance: Money;
  /** Required for a card (FX-17). */
  dueDay?: number;
  /** Default true for an asset. Forced false for an owed account (T-103). */
  countsAsAvailable?: boolean;
  isPrivate?: boolean;
}

export interface UpdateAccountCommand {
  /** The `updatedAt` the editor read. A different stored value is `stale_write`. */
  expectedUpdatedAt: IsoTimestamp;
  name?: string;
  /** Same class only: a change between asset and owed is `class_change`. */
  subtype?: AccountSubtype;
  /** A card keeps a due day from 1 to 31 (FX-17). Ignored for an asset. */
  dueDay?: number | null;
  /** An owed account stays false (T-103). */
  countsAsAvailable?: boolean;
  isPrivate?: boolean;
  /**
   * Entered as at creation: an asset's signed balance, or the amount owed (zero or more). Changes the `start` row
   * only while the account has no other row (EX-08, doc 04 §6); the same value as now is no change.
   */
  openingBalance?: Money;
}

export interface AccountService {
  create(cmd: CreateAccountCommand): Promise<Result<AccountId>>;
  update(id: AccountId, cmd: UpdateAccountCommand): Promise<Result<void>>;
  /** User accounts that are not archived, by display order. */
  listActive(): Promise<Account[]>;
  balance(id: AccountId): Promise<Result<Money>>;
}

export function createAccountService(deps: {
  db: SqlDatabase;
  clock: Clock;
  newId: IdGenerator;
  writer: Writer;
}): AccountService {
  const { db, clock, newId, writer } = deps;

  /**
   * The start-row change for a new opening balance (EX-08, doc 04 §6): none when it is omitted or unchanged;
   * `start_locked` when another row exists; otherwise insert (from 0), delete (to 0) or update (the amount or the
   * direction). The update keeps the row's ID, date and `createdAt`. Reads go through `tx`.
   */
  async function planStartEdit(
    tx: SqlExecutor,
    account: Account,
    entered: Money | undefined,
    known: readonly Account[],
    at: IsoTimestamp,
  ): Promise<Result<{ inserted: Transaction[]; updated: { before: Transaction; after: Transaction }[]; deleted: Transaction[] }>> {
    const none = ok({ inserted: [], updated: [], deleted: [] });
    if (entered === undefined) return none;
    if (account.class === 'owed' && isNegative(entered)) return err(validationError('openingBalance', 'start_shape'));

    const rows = await transactionRepository(tx).listTouching([account.id]);
    const start = rows.find((t) => t.kind === 'start') ?? null;
    const wanted = openingBalanceFor(account.class, entered);
    // The stored opening balance: the start amount, negative when the row runs account to StartingBalance.
    const current = start === null ? ZERO_MONEY : start.fromAccountId === account.id ? negateMoney(start.amount) : start.amount;
    if (wanted === current) return none;
    if (rows.some((t) => t.kind !== 'start')) return err(constraintViolation('start_locked'));

    if (isZero(wanted)) return ok({ inserted: [], updated: [], deleted: [start!] });
    const built = buildStartTransaction({ account, opening: wanted, date: clock.today(), id: newId(), at })!;
    const accountsWithStart = await transactionRepository(tx).accountIdsWithStart();
    accountsWithStart.delete(account.id); // the row being edited or replaced is not a duplicate
    const next = start === null ? built : { ...built, id: start.id, date: start.date, createdAt: start.createdAt };
    const checked = validateTransaction(next, {
      today: clock.today(),
      nowTime: clock.nowTime(),
      accounts: new Map([...known, account].map((a) => [a.id, a])),
      categories: new Map(),
      backParent: null,
      refundedSoFar: ZERO_MONEY,
      accountsWithStart,
    });
    if (!checked.ok) return checked;
    return start === null ? ok({ inserted: [next], updated: [], deleted: [] }) : ok({ inserted: [], updated: [{ before: start, after: next }], deleted: [] });
  }

  return {
    async create(cmd) {
      // Every read the create depends on (active names, accounts, start rows, sort order) happens inside
      // the write slot, so two creates with one name cannot both pass the name check (P1-SR finding 1).
      const written = await writer.run(async (tx) => {
        const accounts = accountRepository(tx);
        const draft = validateNewAccount(
          {
            name: cmd.name,
            icon: cmd.icon ?? 'wallet',
            subtype: cmd.subtype,
            // Savings default off (BD-23, design doc 30 P1-35); other assets default on (doc 03).
            countsAsAvailable: cmd.countsAsAvailable ?? cmd.subtype !== 'savings',
            dueDay: cmd.dueDay ?? null,
            isPrivate: cmd.isPrivate ?? false,
          },
          await accounts.activeNames(),
        );
        if (!draft.ok) return draft;

        const cls = classForSubtype(cmd.subtype);
        // An owed account opens with an amount owed of zero or more; the domain would throw on less.
        if (cls === 'owed' && isNegative(cmd.openingBalance)) return err(validationError('openingBalance', 'start_shape'));

        const at = clock.nowTimestamp();
        const account: Account = {
          id: newId(),
          name: draft.value.name,
          icon: draft.value.icon,
          class: cls,
          subtype: draft.value.subtype,
          countsAsAvailable: draft.value.countsAsAvailable,
          dueDay: draft.value.dueDay,
          isSystem: false,
          isArchived: false,
          isPrivate: draft.value.isPrivate,
          sortOrder: await accounts.nextSortOrder(),
          createdAt: at,
          updatedAt: at,
        };
        const start = buildStartTransaction({
          account,
          opening: openingBalanceFor(cls, cmd.openingBalance),
          date: clock.today(),
          id: newId(),
          at,
        });

        if (start !== null) {
          const known = await accounts.listAll();
          const checked = validateTransaction(start, {
            today: clock.today(),
            nowTime: clock.nowTime(),
            accounts: new Map([...known, account].map((a) => [a.id, a])),
            categories: new Map(),
            backParent: null,
            refundedSoFar: ZERO_MONEY,
            accountsWithStart: await transactionRepository(tx).accountIdsWithStart(),
          });
          if (!checked.ok) return checked;
        }

        return ok({
          plan: {
            touchedAccountIds: [account.id, SYSTEM_IDS.startingBalance],
            insertedTransactions: start === null ? [] : [start],
            otherRows: [{ table: 'accounts', id: account.id, before: null, after: accountSnapshot(account) }],
          },
          run: async (ex: SqlExecutor) => {
            await accountRepository(ex).insert(account);
            if (start !== null) await transactionRepository(ex).insert(start);
            return account.id;
          },
        });
      });
      return written.ok ? ok(written.value.value) : written;
    },

    async update(id, cmd) {
      // Every precondition (the stored row, active names, the account's rows) is read inside the write slot.
      const written = await writer.run(async (tx) => {
        const accounts = accountRepository(tx);
        const before = await accounts.getById(id);
        if (before === null) return err(notFound('account', id));
        if (before.isSystem) return err(constraintViolation('system_account'));
        if (before.updatedAt !== cmd.expectedUpdatedAt) return err(constraintViolation('stale_write'));

        const all = await accounts.listAll();
        const otherNames = all.filter((a) => a.id !== id && !a.isArchived).map((a) => a.name);
        const edited = validateAccountUpdate(before, cmd, otherNames);
        if (!edited.ok) return edited;

        const at = clock.nowTimestamp();
        const after: Account = { ...before, ...edited.value, updatedAt: at };
        const plan = await planStartEdit(tx, after, cmd.openingBalance, all, at);
        if (!plan.ok) return plan;

        return ok({
          plan: {
            touchedAccountIds: [id, SYSTEM_IDS.startingBalance],
            insertedTransactions: plan.value.inserted,
            updatedTransactions: plan.value.updated,
            deletedTransactions: plan.value.deleted,
            otherRows: [{ table: 'accounts', id, before: accountSnapshot(before), after: accountSnapshot(after) }],
          },
          run: async (ex: SqlExecutor) => {
            await accountRepository(ex).update(after);
            const txRepo = transactionRepository(ex);
            for (const t of plan.value.inserted) await txRepo.insert(t);
            for (const u of plan.value.updated) await txRepo.update(u.after);
            for (const t of plan.value.deleted) await txRepo.deleteById(t.id);
          },
        });
      });
      return written.ok ? ok(undefined) : written;
    },

    listActive: () => accountRepository(db).listActiveUser(),

    async balance(id) {
      if ((await accountRepository(db).getById(id)) === null) return err(notFound('account', id));
      return ok(balancesFromInputs([id], await transactionRepository(db).balanceInputs([id])).get(id)!);
    },
  };
}
