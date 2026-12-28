/**
 * Loads a generated dataset into an in-memory database through the real services and writer, so every
 * INV check runs on every row. Bills and limits, when the spec has them, are written first, dated at the dataset start.
 */
import type { AppServices } from '../application/createServices';
import { createServices } from '../application/createServices';
import { openNodeSqliteDatabase } from '../data/sqlite/nodeSqliteDatabase';
import type { SqlDatabase } from '../data/sqlite/sqlDatabase';
import { createWriter, type WriteOutcome, type Writer } from '../data/writer';
import { SYSTEM_IDS, type AccountId, type CategoryId, type CommitmentId, type TransactionId } from '../domain/entities';
import type { Result } from '../domain/result';
import { ANCHOR_TIMESTAMP, testClock } from './clock';
import { OUTSIDE, type DatasetSpec } from './dataset';
import { seededIdGenerator } from './ids';

export interface LoadedDataset {
  db: SqlDatabase;
  services: AppServices;
  outcomes: Result<WriteOutcome<unknown>>[];
  accountIds: Record<string, AccountId>;
  /** By bill name. */
  commitmentIds: Record<string, CommitmentId>;
  /** By row `ref`; a balance check has none. */
  transactionIds: Record<string, TransactionId>;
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
    ...inner,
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

  // System categories too: a dataset may name "Interest & charges".
  const categoryIds = new Map<string, CategoryId>(
    (await services.categories.list({ includeSystem: true })).map((c) => [c.name, c.id]),
  );
  const categoryId = (name: string | null): CategoryId => {
    const id = name === null ? undefined : categoryIds.get(name);
    if (id === undefined) throw new Error('dataset names a category that does not exist');
    return id;
  };
  const account = (name: string | null): AccountId => {
    if (name === OUTSIDE) return SYSTEM_IDS.outside;
    const id = name === null ? undefined : accountIds[name];
    if (id === undefined) throw new Error('dataset names an account that does not exist');
    return id;
  };

  const commitmentIds: Record<string, CommitmentId> = {};
  const bills = spec.commitments ?? [];
  const limits = spec.limits ?? [];
  if (bills.length > 0 || limits.length > 0) {
    // The dataset start: the day the first account opens.
    clock.set(`${spec.accounts.map((a) => a.openedOn).sort()[0]}T12:00:00+05:30`);
    for (const b of bills) {
      commitmentIds[b.name] = unwrap(
        await services.commitments.create({
          name: b.name,
          kind: b.kind,
          expected: b.expected,
          cadence: b.cadence,
          nextDue: b.nextDue,
          accountId: b.from === null ? null : account(b.from),
          ...(b.kind === 'move' ? { toAccountId: account(b.to) } : { categoryId: categoryId(b.category) }),
          ...(b.payee === undefined ? {} : { payeeName: b.payee }),
        }),
        'create bill',
      );
    }
    for (const l of limits) unwrap(await services.limits.create(categoryId(l.category), l.amount), 'create limit');
  }

  clock.set(ANCHOR_TIMESTAMP);
  const idsByRef = new Map<string, TransactionId>();

  for (const t of spec.transactions) {
    let id: TransactionId;
    if (t.kind === 'check') {
      if (t.reported === undefined) throw new Error('a check row has no reported balance');
      const accountId = account(t.from);
      clock.set(`${t.date}T21:00:00+05:30`);
      const prompt = unwrap(await services.balanceChecks.prepare(accountId), 'prepare balance check');
      unwrap(await services.balanceChecks.submit(accountId, t.reported, prompt.appBalance), 'submit balance check');
      clock.set(ANCHOR_TIMESTAMP);
      continue;
    } else if (t.kind === 'back') {
      const parentId = idsByRef.get(t.backOfRef ?? '');
      if (parentId === undefined) throw new Error('a back row comes before its parent');
      id = unwrap(await services.transactions.recordMoneyBack(parentId, t.amount, t.date, account(t.to)), 'record money back');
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
          ...(t.outsideLabel === undefined ? {} : { outsideLabel: t.outsideLabel }),
          ...(t.payee === undefined ? {} : { payeeName: t.payee }),
        }),
        'record moved',
      );
    }
    idsByRef.set(t.ref, id);
  }

  return { db, services, outcomes, accountIds, commitmentIds, transactionIds: Object.fromEntries(idsByRef) };
}
