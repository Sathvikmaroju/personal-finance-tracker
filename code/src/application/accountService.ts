/**
 * AccountService, minimal (phase-1 Task 10; doc 26 §2, EX-08, FX-17, D-03c).
 * Exists in Phase 1 because `record()` needs an account to write into.
 */
import { accountRepository } from '../data/repositories/accountRepository';
import { transactionRepository } from '../data/repositories/transactionRepository';
import type { SqlDatabase } from '../data/sqlite/sqlDatabase';
import type { Writer } from '../data/writer';
import { balanceOf } from '../domain/balance';
import { SYSTEM_IDS, type Account, type AccountId, type AccountSubtype } from '../domain/entities';
import { notFound, validationError } from '../domain/errors';
import { ZERO_MONEY, isNegative, type Money } from '../domain/money';
import { err, ok, type Result } from '../domain/result';
import type { Clock, IdGenerator } from '../domain/time';
import {
  buildStartTransaction,
  classForSubtype,
  openingBalanceFor,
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

export interface AccountService {
  create(cmd: CreateAccountCommand): Promise<Result<AccountId>>;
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

  return {
    async create(cmd) {
      const accounts = accountRepository(db);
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
        sortOrder: 0, // set inside the write, where it cannot race another create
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
          accountsWithStart: await transactionRepository(db).accountIdsWithStart(),
        });
        if (!checked.ok) return checked;
      }

      const written = await writer.write(
        {
          touchedAccountIds: [account.id, SYSTEM_IDS.startingBalance],
          insertedTransactions: start === null ? [] : [start],
        },
        async (tx) => {
          await accountRepository(tx).insert({ ...account, sortOrder: await accountRepository(tx).nextSortOrder() });
          if (start !== null) await transactionRepository(tx).insert(start);
          return account.id;
        },
      );
      if (written.ok) return ok(written.value.value);
      // Two creates can both pass the name check above; the unique index uq_accounts_name_active rolls the second back.
      // The Writer reports that as a generic failure, so look again: a taken name is the real cause.
      if (written.error.rule === 'write_failed') {
        const taken = (await accounts.activeNames()).some((n) => n.trim().toLowerCase() === account.name.toLowerCase());
        if (taken) return err(validationError('name', 'name_taken'));
      }
      return written;
    },

    listActive: () => accountRepository(db).listActiveUser(),

    async balance(id) {
      if ((await accountRepository(db).getById(id)) === null) return err(notFound('account', id));
      return ok(balanceOf(id, await transactionRepository(db).listTouching([id])));
    },
  };
}
