/**
 * Loads a generated dataset into an in-memory database through the real services and writer, so every
 * INV check runs on every row. A `back` goes through `validateTransaction` and the same writer directly,
 * because `recordMoneyBack` is Phase 3.
 */
import type { AppServices } from '../application/createServices';
import { createServices } from '../application/createServices';
import { accountRepository } from '../data/repositories/accountRepository';
import { categoryRepository } from '../data/repositories/categoryRepository';
import { transactionRepository } from '../data/repositories/transactionRepository';
import { openNodeSqliteDatabase } from '../data/sqlite/nodeSqliteDatabase';
import type { SqlDatabase } from '../data/sqlite/sqlDatabase';
import { createWriter, type WriteOutcome, type Writer } from '../data/writer';
import type { AccountId, CategoryId, Transaction, TransactionId } from '../domain/entities';
import { ZERO_MONEY, sumMoney } from '../domain/money';
import type { Result } from '../domain/result';
import { validateTransaction } from '../domain/validation/transactionValidator';
import { ANCHOR_TIMESTAMP, testClock } from './clock';
import type { DatasetSpec, GeneratedTransaction } from './dataset';
import { seededIdGenerator } from './ids';

export interface LoadedDataset {
  db: SqlDatabase;
  services: AppServices;
  outcomes: Result<WriteOutcome<unknown>>[];
  accountIds: Record<string, AccountId>;
}

function unwrap<T>(r: Result<T>, what: string): T {
  if (!r.ok) throw new Error(`${what} failed with rule "${r.error.rule}"`);
  return r.value;
}

export async function loadDataset(spec: DatasetSpec): Promise<LoadedDataset> {
  const db = openNodeSqliteDatabase(':memory:');
  const clock = testClock(ANCHOR_TIMESTAMP);
  const newId = seededIdGenerator(spec.idSeed);

  // One Writer for everything, wrapped so every write result is recorded.
  const inner = createWriter(db, { clock });
  const outcomes: Result<WriteOutcome<unknown>>[] = [];
  const writer: Writer = {
    async run(prepare) {
      const result = await inner.run(prepare);
      outcomes.push(result);
      return result;
    },
    async write(plan, fn) {
      const result = await inner.write(plan, fn);
      outcomes.push(result);
      return result;
    },
  };

  const services = unwrap(await createServices({ db, clock, newId, writer }), 'createServices');

  const accountIds: Record<string, AccountId> = {};
  for (const a of spec.accounts) {
    clock.set(`${a.openedOn}T12:00:00+05:30`);
    accountIds[a.name] = unwrap(
      await services.accounts.create({
        name: a.name,
        subtype: a.subtype,
        openingBalance: a.opening,
        ...(a.dueDay === null ? {} : { dueDay: a.dueDay }),
      }),
      'account create',
    );
  }

  const categoryIds = new Map<string, CategoryId>((await services.categories.list()).map((c) => [c.name, c.id]));
  const categoryId = (name: string | null): CategoryId => {
    const id = name === null ? undefined : categoryIds.get(name);
    if (id === undefined) throw new Error('dataset names a category that does not exist');
    return id;
  };
  const account = (name: string | null): AccountId => {
    const id = name === null ? undefined : accountIds[name];
    if (id === undefined) throw new Error('dataset names an account that does not exist');
    return id;
  };

  clock.set(ANCHOR_TIMESTAMP);
  const idsByRef = new Map<string, TransactionId>();

  async function writeBack(t: GeneratedTransaction): Promise<TransactionId> {
    const parentId = idsByRef.get(t.backOfRef ?? '');
    if (parentId === undefined) throw new Error('a back row comes before its parent');
    const txRepo = transactionRepository(db);
    const [accounts, categories, withStart, parent, siblings] = await Promise.all([
      accountRepository(db).listAll(),
      categoryRepository(db).list({ includeSystem: true }),
      txRepo.accountIdsWithStart(),
      txRepo.getById(parentId),
      txRepo.listBacksOf(parentId),
    ]);
    const at = clock.nowTimestamp();
    const row: Transaction = {
      id: newId(),
      kind: 'back',
      amount: t.amount,
      date: t.date,
      time: null,
      fromAccountId: null,
      toAccountId: account(t.to),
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
    const valid = validateTransaction(row, {
      today: clock.today(),
      nowTime: clock.nowTime(),
      accounts: new Map(accounts.map((a) => [a.id, a])),
      categories: new Map(categories.map((c) => [c.id, c])),
      backParent: parent,
      refundedSoFar: siblings.length === 0 ? ZERO_MONEY : sumMoney(siblings.map((b) => b.amount)),
      accountsWithStart: withStart,
    });
    if (!valid.ok) throw new Error(`back row rejected with rule "${valid.error.rule}"`);
    return unwrap(
      await writer.write({ touchedAccountIds: [row.toAccountId!], insertedTransactions: [row] }, async (tx) => {
        await transactionRepository(tx).insert(row);
        return row.id;
      }),
      'back write',
    ).value;
  }

  for (const t of spec.transactions) {
    let id: TransactionId;
    if (t.kind === 'back') {
      id = await writeBack(t);
    } else if (t.kind === 'out') {
      id = unwrap(
        await services.transactions.record({
          chip: 'Spent',
          amount: t.amount,
          date: t.date,
          accountId: account(t.from),
          categoryId: categoryId(t.category),
          ...(t.payee === undefined ? {} : { payeeName: t.payee }),
        }),
        'record spent',
      );
    } else if (t.kind === 'in') {
      id = unwrap(
        await services.transactions.record({
          chip: 'Received',
          amount: t.amount,
          date: t.date,
          accountId: account(t.to),
          categoryId: categoryId(t.category),
          ...(t.payee === undefined ? {} : { payeeName: t.payee }),
        }),
        'record received',
      );
    } else {
      id = unwrap(
        await services.transactions.record({
          chip: 'Moved',
          amount: t.amount,
          date: t.date,
          accountId: account(t.from),
          destinationAccountId: account(t.to),
          ...(t.payee === undefined ? {} : { payeeName: t.payee }),
        }),
        'record moved',
      );
    }
    idsByRef.set(t.ref, id);
  }

  return { db, services, outcomes, accountIds };
}
