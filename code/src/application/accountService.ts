/**
 * AccountService, minimal (phase-1 Task 10; doc 26 §2, EX-08, FX-17, D-03c).
 * Exists in Phase 1 because `record()` needs an account to write into.
 */
import { accountRepository, accountSnapshot } from '../data/repositories/accountRepository';
import { balanceCheckRepository, balanceCheckSnapshot } from '../data/repositories/balanceCheckRepository';
import { commitmentRepository } from '../data/repositories/commitmentRepository';
import { transactionRepository } from '../data/repositories/transactionRepository';
import type { SqlDatabase, SqlExecutor } from '../data/sqlite/sqlDatabase';
import type { Writer } from '../data/writer';
import { balancesFromInputs } from '../domain/balance';
import { SYSTEM_IDS, type Account, type AccountId, type AccountSubtype, type Transaction } from '../domain/entities';
import { constraintViolation, notFound, referenceInUse, validationError, type DomainError } from '../domain/errors';
import { inCreditTotal, moneyAvailable, owedTotal, whatYouHave } from '../domain/metrics/accountTotals';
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

/** What `archive` reports (EX-01, doc 26 §2). Nothing is written for `requiresBalanceMove`. */
export type ArchiveOutcome =
  | { kind: 'archived' }
  /** `remaining` is the signed balance (negative for an overdrawn asset or an owed account) the user must move first. */
  | { kind: 'requiresBalanceMove'; remaining: Money };

export interface AccountWithBalance {
  account: Account;
  balance: Money;
}

/** M-02 `available`, M-03 `owed`, owed accounts in credit, and "What you have" (the listed assets, BD-23). */
export interface AccountSummary {
  available: Money;
  owed: Money;
  inCredit: Money;
  whatYouHave: Money;
}

export interface AccountService {
  create(cmd: CreateAccountCommand): Promise<Result<AccountId>>;
  update(id: AccountId, cmd: UpdateAccountCommand): Promise<Result<void>>;
  /**
   * Archives at a zero balance only (EX-01): the balance is read inside the write slot. A non-zero balance returns
   * `requiresBalanceMove` and writes nothing. An archived account is read-only (S-12). Already archived: no write.
   * An active bill that uses the account refuses it first: `account_has_active_bills` with that bill's id (P5-11).
   */
  archive(id: AccountId): Promise<Result<ArchiveOutcome>>;
  /** Makes an archived account selectable again (T-98). `name_taken` when an active account has its name now. */
  unarchive(id: AccountId): Promise<Result<void>>;
  /**
   * `ReferenceInUse` when the account has any row but `start` (T-97), `account_has_bills` when any bill uses it, on or
   * off (PL5-21). Otherwise deletes its `start` row and the account in one write. A system account is `system_account`.
   */
  delete(id: AccountId): Promise<Result<void>>;
  /** User accounts that are not archived, by display order. */
  listActive(): Promise<Account[]>;
  /**
   * User accounts (never system rows) by display order, without balances: one read of the accounts table and no
   * transaction row. For screens that need only names, subtypes and flags.
   */
  listUser(includeArchived: boolean): Promise<Account[]>;
  /** User accounts (never system rows) by display order, each with its exact balance from one lean read. */
  listWithBalances(includeArchived: boolean): Promise<AccountWithBalance[]>;
  /**
   * Home and Accounts totals. Called with no argument it reads the balances once. A caller that already holds
   * `listWithBalances(false)` passes it in: no second read, and the same totals (archived accounts are never in a total).
   */
  summary(listed?: readonly AccountWithBalance[]): Promise<AccountSummary>;
  balance(id: AccountId): Promise<Result<Money>>;
}

/** BD-48: true when `cmd` asks for anything on an account besides its Private switch. */
function changesMoreThanPrivate(stored: Account, cmd: UpdateAccountCommand): boolean {
  return (
    (cmd.name !== undefined && cmd.name !== stored.name) ||
    (cmd.subtype !== undefined && cmd.subtype !== stored.subtype) ||
    (cmd.dueDay !== undefined && cmd.dueDay !== stored.dueDay) ||
    (cmd.countsAsAvailable !== undefined && cmd.countsAsAvailable !== stored.countsAsAvailable) ||
    cmd.openingBalance !== undefined
  );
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

  /**
   * The Writer bumps `canonical_version` on every committed write, so a no-op (nothing to change, or a refused
   * archive) returns this sentinel from `prepare` instead of an empty write. It is compared by identity, always
   * mapped to an outcome (`ok`, or `requiresBalanceMove`) inside this file, and never reaches a caller.
   */
  const NOTHING_TO_WRITE: DomainError = constraintViolation('stale_write');

  /** User accounts by display order, from the accounts table only. */
  async function readUserAccounts(ex: SqlExecutor): Promise<Account[]> {
    return (await accountRepository(ex).listAll())
      .filter((a) => !a.isSystem)
      .sort((a, b) => a.sortOrder - b.sortOrder || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  }

  /** User accounts by display order and the balance of each, from one lean read (BD-33). */
  async function readUserBalances(ex: SqlExecutor): Promise<{ accounts: Account[]; balances: ReadonlyMap<AccountId, Money> }> {
    const accounts = await readUserAccounts(ex);
    const ids = accounts.map((a) => a.id);
    return { accounts, balances: balancesFromInputs(ids, await transactionRepository(ex).balanceInputs(ids)) };
  }

  /** Archive and unarchive share one write: the stored row, its flag flipped, `updatedAt` moved. */
  function flagWrite(before: Account, after: Account, id: AccountId) {
    return {
      plan: {
        touchedAccountIds: [id],
        insertedTransactions: [],
        otherRows: [{ table: 'accounts' as const, id, before: accountSnapshot(before), after: accountSnapshot(after) }],
      },
      run: async (ex: SqlExecutor) => {
        await accountRepository(ex).setArchived(id, after.isArchived, after.updatedAt);
      },
    };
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
        // S-12, BD-48: an archived account is read-only except the Private switch. A field counts as a change
        // when it differs from the stored value (the editor may send the whole form).
        if (before.isArchived && changesMoreThanPrivate(before, cmd)) return err(constraintViolation('account_archived'));
        if (before.updatedAt !== cmd.expectedUpdatedAt) return err(constraintViolation('stale_write'));

        const all = await accounts.listAll();
        // An archived account is outside the unique-name index, so only an active one can take its name.
        const otherNames = before.isArchived ? [] : all.filter((a) => a.id !== id && !a.isArchived).map((a) => a.name);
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

    async archive(id) {
      // The balance is read inside the slot, so a record queued ahead of this archive is counted, and one queued
      // behind it meets `archive_account_selected`: a non-zero balance is never archived (EX-01).
      let outcome: ArchiveOutcome = { kind: 'archived' };
      const written = await writer.run(async (tx) => {
        const before = await accountRepository(tx).getById(id);
        if (before === null) return err(notFound('account', id));
        if (before.isSystem) return err(constraintViolation('system_account'));
        if (before.isArchived) return err(NOTHING_TO_WRITE);
        // Before the balance: money should not be moved out for an archive that a bill then refuses (P5-11).
        const bill = (await commitmentRepository(tx).list()).find((c) => c.isActive && (c.accountId === id || c.toAccountId === id));
        if (bill !== undefined) return err(constraintViolation('account_has_active_bills', bill.id));
        const balance = balancesFromInputs([id], await transactionRepository(tx).balanceInputs([id])).get(id)!;
        if (!isZero(balance)) {
          outcome = { kind: 'requiresBalanceMove', remaining: balance };
          return err(NOTHING_TO_WRITE);
        }
        return ok(flagWrite(before, { ...before, isArchived: true, updatedAt: clock.nowTimestamp() }, id));
      });
      if (written.ok) return ok({ kind: 'archived' });
      return written.error === NOTHING_TO_WRITE ? ok(outcome) : written;
    },

    async unarchive(id) {
      const written = await writer.run(async (tx) => {
        const accounts = accountRepository(tx);
        const before = await accounts.getById(id);
        if (before === null) return err(notFound('account', id));
        if (before.isSystem) return err(constraintViolation('system_account'));
        if (!before.isArchived) return err(NOTHING_TO_WRITE);
        // uq_accounts_name_active covers active rows only: another active account may have taken the name.
        const wanted = before.name.toLowerCase();
        if ((await accounts.listAll()).some((a) => a.id !== id && !a.isArchived && a.name.toLowerCase() === wanted)) {
          return err(validationError('name', 'name_taken'));
        }
        return ok(flagWrite(before, { ...before, isArchived: false, updatedAt: clock.nowTimestamp() }, id));
      });
      if (written.ok) return ok(undefined);
      return written.error === NOTHING_TO_WRITE ? ok(undefined) : written;
    },

    async delete(id) {
      const written = await writer.run(async (tx) => {
        const before = await accountRepository(tx).getById(id);
        if (before === null) return err(notFound('account', id));
        if (before.isSystem) return err(constraintViolation('system_account'));
        const rows = await transactionRepository(tx).listTouching([id]);
        const others = rows.filter((t) => t.kind !== 'start');
        if (others.length > 0) return err(referenceInUse('account', others.length));
        // Left to the foreign keys, a bill paid from here would be set NULL (an undeclared change, `plan_mismatch`) and a
        // bill that moves money here would refuse with a storage error. Name the reason instead.
        if ((await commitmentRepository(tx).usingAccount(id)).any > 0) return err(constraintViolation('account_has_bills'));
        // A matched or undone check needs no transaction, so it can outlive every entry. Each is deleted and
        // declared here: left to ON DELETE CASCADE it would be an undeclared change, which the Writer refuses.
        const checks = await balanceCheckRepository(tx).listForAccount(id);
        return ok({
          plan: {
            touchedAccountIds: [id, SYSTEM_IDS.startingBalance],
            insertedTransactions: [],
            deletedTransactions: rows,
            otherRows: [
              ...checks.map((c) => ({ table: 'balance_checks' as const, id: c.id, before: balanceCheckSnapshot(c), after: null })),
              { table: 'accounts' as const, id, before: accountSnapshot(before), after: null },
            ],
          },
          run: async (ex: SqlExecutor) => {
            for (const c of checks) await balanceCheckRepository(ex).deleteById(c.id); // checks go first: nothing is left to cascade
            for (const t of rows) await transactionRepository(ex).deleteById(t.id); // the start row goes before its account
            await accountRepository(ex).deleteById(id);
          },
        });
      });
      return written.ok ? ok(undefined) : written;
    },

    listActive: () => accountRepository(db).listActiveUser(),

    async listUser(includeArchived) {
      return (await readUserAccounts(db)).filter((a) => includeArchived || !a.isArchived);
    },

    async listWithBalances(includeArchived) {
      const { accounts, balances } = await readUserBalances(db);
      return accounts.filter((a) => includeArchived || !a.isArchived).map((account) => ({ account, balance: balances.get(account.id)! }));
    },

    async summary(listed) {
      const { accounts, balances } =
        listed === undefined
          ? await readUserBalances(db)
          : { accounts: listed.map((l) => l.account), balances: new Map(listed.map((l) => [l.account.id, l.balance] as const)) };
      return {
        available: moneyAvailable(accounts, balances),
        owed: owedTotal(accounts, balances),
        inCredit: inCreditTotal(accounts, balances),
        whatYouHave: whatYouHave(accounts, balances),
      };
    },

    async balance(id) {
      if ((await accountRepository(db).getById(id)) === null) return err(notFound('account', id));
      return ok(balancesFromInputs([id], await transactionRepository(db).balanceInputs([id])).get(id)!);
    },
  };
}
