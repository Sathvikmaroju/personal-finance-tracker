/** @jest-environment node */
/// <reference types="node" />
import type { Account, Transaction } from '../../domain/entities';
import { paise } from '../../domain/money';
import type { Clock, IdGenerator } from '../../domain/time';
import { initializeDatabase } from '../bootstrap';
import { DUMP_TABLES, canonicalDump, portableDump } from '../dump';
import { accountRepository } from '../repositories/accountRepository';
import { categoryRepository } from '../repositories/categoryRepository';
import { diagnosticsRepository } from '../repositories/diagnosticsRepository';
import { metaRepository } from '../repositories/metaRepository';
import { transactionRepository } from '../repositories/transactionRepository';
import { openNodeSqliteDatabase } from '../sqlite/nodeSqliteDatabase';
import type { SqlDatabase } from '../sqlite/sqlDatabase';

const AT = '2026-08-16T12:00:00+05:30';
const clock: Clock = { today: () => '2026-08-16', nowTime: () => '12:00', nowTimestamp: () => AT };
const idFor = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
function counterIds(): IdGenerator {
  let n = 0;
  return () => idFor(++n);
}

const account = (id: string, name: string, sortOrder: number): Account => ({
  id,
  name,
  icon: 'wallet',
  class: 'asset',
  subtype: 'bank',
  countsAsAvailable: true,
  dueDay: null,
  isSystem: false,
  isArchived: false,
  isPrivate: false,
  sortOrder,
  createdAt: AT,
  updatedAt: AT,
});

const BANK = idFor(101);
const CASH = idFor(102);
const accounts = [account(BANK, 'Bank', 1), account(CASH, 'Cash', 2)];

const mkTx = (n: number, categoryId: string, amount: number): Transaction => ({
  id: idFor(200 + n),
  kind: 'out',
  amount: paise(amount),
  date: '2026-08-16',
  time: null,
  fromAccountId: BANK,
  toAccountId: null,
  categoryId,
  payeeId: null,
  note: null,
  essential: true,
  repeating: false,
  backOfId: null,
  commitmentId: null,
  groupId: null,
  outsideLabel: null,
  excludeFromTypical: false,
  createdAt: AT,
  updatedAt: AT,
});

async function freshDb(): Promise<SqlDatabase> {
  const d = openNodeSqliteDatabase(':memory:');
  expect((await initializeDatabase(d, { clock, newId: counterIds() })).ok).toBe(true);
  return d;
}

async function populate(db: SqlDatabase, reverse: boolean): Promise<void> {
  const food = (await categoryRepository(db).list()).find((c) => c.name === 'Food & Groceries')!;
  const accs = reverse ? [...accounts].reverse() : accounts;
  const txs = [mkTx(1, food.id, 100), mkTx(2, food.id, 200), mkTx(3, food.id, 300)];
  for (const a of accs) await accountRepository(db).insert(a);
  for (const t of reverse ? [...txs].reverse() : txs) await transactionRepository(db).insert(t);
}

test('DUMP_TABLES is the documented list, without the cache and the local log', () => {
  expect(DUMP_TABLES).toEqual([
    'accounts',
    'categories',
    'payees',
    'transactions',
    'commitments',
    'commitment_amount_history',
    'commitment_occurrences',
    'spending_limits',
    'balance_checks',
    'preferences',
    'app_meta',
  ]);
});

test('canonicalDump is order-independent', async () => {
  const dbA = await freshDb();
  const dbB = await freshDb();
  await populate(dbA, false);
  await populate(dbB, true);
  const a = await canonicalDump(dbA);
  expect(a).toBe(await canonicalDump(dbB));
  expect(a.startsWith('accounts\t')).toBe(true);
  expect(a.endsWith('\n')).toBe(true);
  await dbA.close();
  await dbB.close();
});

test('canonicalDump is repeatable on the same database', async () => {
  const db = await freshDb();
  await populate(db, false);
  expect(await canonicalDump(db)).toBe(await canonicalDump(db));
  await db.close();
});

test('lines are `<table>\\t<JSON values>` in table order, rows sorted by id, columns in table_info order', async () => {
  const db = await freshDb();
  await populate(db, true);
  const dump = await canonicalDump(db);
  expect(dump.endsWith('\n') && !dump.endsWith('\n\n')).toBe(true);
  const lines = dump.slice(0, -1).split('\n');

  // Table order: first appearance of each table follows DUMP_TABLES.
  const seen: string[] = [];
  for (const line of lines) {
    const t = line.slice(0, line.indexOf('\t'));
    if (seen[seen.length - 1] !== t) seen.push(t);
  }
  expect(seen).toEqual(['accounts', 'categories', 'transactions', 'preferences', 'app_meta']);
  expect(dump).not.toContain('monthly_rollups');
  expect(dump).not.toContain('diagnostics_log');

  // Row order inside a table: by id.
  const accountLines = lines.filter((l) => l.startsWith('accounts\t'));
  const accountIds = accountLines.map((l) => JSON.parse(l.slice('accounts\t'.length))[0] as string);
  expect(accountIds).toEqual([...accountIds].sort());
  expect(accountIds).toEqual(['outside', 'starting_balance', BANK, CASH].sort());

  // Column order as declared; booleans stay raw 0/1, NULL stays null.
  const bankLine = accountLines.find((l) => l.includes(BANK))!;
  expect(JSON.parse(bankLine.slice('accounts\t'.length))).toEqual([
    BANK,
    'Bank',
    'wallet',
    'asset',
    'bank',
    1,
    null,
    0,
    0,
    0,
    1,
    AT,
    AT,
  ]);
  const txLine = lines.find((l) => l.startsWith('transactions\t') && l.includes(idFor(201)))!;
  expect(JSON.parse(txLine.slice('transactions\t'.length)).slice(0, 4)).toEqual([idFor(201), 'out', 100, '2026-08-16']);
  await db.close();
});

test('the dump changes when a stored value changes, and ignores the diagnostics log', async () => {
  const db = await freshDb();
  await populate(db, false);
  const before = await canonicalDump(db);
  await diagnosticsRepository(db).log({
    loggedAt: AT,
    event: 'timing',
    rule: 'x',
    tableName: null,
    recordId: null,
    durationMs: 1,
  });
  expect(await canonicalDump(db)).toBe(before);
  await metaRepository(db).bumpCanonicalVersion();
  expect(await canonicalDump(db)).not.toBe(before);
  await db.close();
});

test('the dump never rounds: a stored REAL differs from clean data, so corruption cannot hash like it', async () => {
  const db = await freshDb();
  await populate(db, false);
  const clean = await canonicalDump(db);
  await db.exec('PRAGMA ignore_check_constraints = ON');
  await db.run('UPDATE transactions SET amount_paise = 100.5 WHERE id = ?', [idFor(201)]);
  expect(await canonicalDump(db)).not.toBe(clean);
  await db.close();
});

describe('portableDump (PL7-18)', () => {
  const LATER = '2026-12-28T09:30:00+05:30';

  /** An install with no default categories, so two of them differ only in what belongs to the device. */
  async function install(at: string, installId: string): Promise<SqlDatabase> {
    const d = openNodeSqliteDatabase(':memory:');
    const made = await initializeDatabase(d, {
      clock: { ...clock, nowTimestamp: () => at },
      newId: () => installId,
      seedDefaults: false,
    });
    expect(made.ok).toBe(true);
    return d;
  }

  test('leaves out app_meta, the backup time and the system rows\' first-launch times', async () => {
    const a = await install(AT, idFor(1));
    const b = await install(LATER, idFor(2));
    await b.run('UPDATE preferences SET last_backup_at = ?', [LATER]);
    await b.run('UPDATE app_meta SET canonical_version = 9');

    expect(await canonicalDump(a)).not.toBe(await canonicalDump(b));
    const dump = await portableDump(a);
    expect(dump).toBe(await portableDump(b));
    expect(dump).not.toContain('app_meta');
    expect(dump).not.toContain(AT);
    expect(dump).toContain('rowid\taccounts\t["starting_balance","outside"]\n');
    expect(dump).toContain('rowid\tcategories\t["interest","not_recorded"]\n');
    await a.close();
    await b.close();
  });

  test('keeps a preference and the times of a row the person made', async () => {
    const a = await install(AT, idFor(1));
    const b = await install(AT, idFor(1));
    await accountRepository(a).insert(accounts[0]);
    await accountRepository(b).insert({ ...accounts[0], createdAt: LATER });
    expect(await portableDump(a)).not.toBe(await portableDump(b));

    await b.run('UPDATE accounts SET created_at = ? WHERE id = ?', [AT, BANK]);
    expect(await portableDump(a)).toBe(await portableDump(b));
    await b.run('UPDATE preferences SET month_start_day = 5');
    expect(await portableDump(a)).not.toBe(await portableDump(b));
    await a.close();
    await b.close();
  });

  test('sees a different rowid order that canonicalDump does not (PL7-17)', async () => {
    const a = await freshDb();
    const b = await freshDb();
    await populate(a, false);
    await populate(b, true);
    expect(await canonicalDump(a)).toBe(await canonicalDump(b));
    expect(await portableDump(a)).not.toBe(await portableDump(b));
    await a.close();
    await b.close();
  });
});
