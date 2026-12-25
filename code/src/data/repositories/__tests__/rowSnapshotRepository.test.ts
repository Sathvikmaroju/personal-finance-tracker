/** @jest-environment node */
/// <reference types="node" />
import type { SnapshotTable } from '../../../domain/changeSet';
import type { Clock, IdGenerator } from '../../../domain/time';
import { initializeDatabase } from '../../bootstrap';
import { openNodeSqliteDatabase } from '../../sqlite/nodeSqliteDatabase';
import type { SqlDatabase } from '../../sqlite/sqlDatabase';
import { accountRepository, accountSnapshot } from '../accountRepository';
import { rowSnapshotRepository } from '../rowSnapshotRepository';

const AT = '2026-08-16T12:00:00+05:30';
const clock: Clock = { today: () => '2026-08-16', nowTime: () => '12:00', nowTimestamp: () => AT };
const idFor = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
function counterIds(): IdGenerator {
  let n = 0;
  return () => idFor(++n);
}

const BANK = idFor(101);
const bank = {
  id: BANK,
  name: 'Bank',
  icon: 'wallet',
  class: 'asset' as const,
  subtype: 'bank' as const,
  countsAsAvailable: true,
  dueDay: null,
  isSystem: false,
  isArchived: false,
  isPrivate: false,
  sortOrder: 2,
  createdAt: AT,
  updatedAt: AT,
};

let db: SqlDatabase;

beforeEach(async () => {
  db = openNodeSqliteDatabase(':memory:');
  expect((await initializeDatabase(db, { clock, newId: counterIds() })).ok).toBe(true);
  await accountRepository(db).insert(bank);
});

afterEach(async () => {
  await db.close();
});

describe('rowSnapshotRepository (phase-2 Task 7 review item 1)', () => {
  test('reads a stored row as a plain column snapshot', async () => {
    const snap = await rowSnapshotRepository(db).get('accounts', BANK);
    expect(snap).toEqual(accountSnapshot(bank));
    expect(Object.getPrototypeOf(snap)).toBe(Object.prototype);
  });

  test('a missing row is null', async () => {
    expect(await rowSnapshotRepository(db).get('accounts', idFor(999))).toBeNull();
  });

  test('reads the preferences row by its integer id', async () => {
    expect(await rowSnapshotRepository(db).get('preferences', '1')).toMatchObject({ id: 1 });
  });

  test('a table outside the snapshot allowlist is refused before any SQL is built', async () => {
    await expect(rowSnapshotRepository(db).get('transactions' as SnapshotTable, BANK)).rejects.toThrow(/not a snapshot table/);
    await expect(rowSnapshotRepository(db).get('accounts; DROP TABLE accounts' as SnapshotTable, BANK)).rejects.toThrow(
      /not a snapshot table/,
    );
  });
});
