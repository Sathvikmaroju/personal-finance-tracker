/**
 * AccountService, minimal (phase-1 Task 10; doc 26 §2, EX-08, FX-17, D-03c).
 * Exists in Phase 1 because `record()` needs an account to write into.
 */
import { accountRepository, accountSnapshot } from '../data/repositories/accountRepository';
import { transactionRepository } from '../data/repositories/transactionRepository';
import type { SqlDatabase, SqlExecutor } from '../data/sqlite/sqlDatabase';
import type { Writer } from '../data/writer';
import { balancesFromInputs } from '../domain/balance';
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

    listActive: () => accountRepository(db).listActiveUser(),

    async balance(id) {
      if ((await accountRepository(db).getById(id)) === null) return err(notFound('account', id));
      return ok(balancesFromInputs([id], await transactionRepository(db).balanceInputs([id])).get(id)!);
    },
  };
}
