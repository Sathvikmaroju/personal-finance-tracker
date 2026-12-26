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

describe('balance_checks snapshots (Phase 3 T01)', () => {
  const CHECK = idFor(500);
  const checkRow = {
    id: CHECK,
    account_id: BANK,
    checked_at: AT,
    user_reported_paise: 190000,
    app_balance_paise: 215000,
    difference_paise: -25000,
    outcome: 'ignored',
    resulting_transaction_id: null,
    undone_at: null,
  };

  test('restore inserts a check row and get reads every column back', async () => {
    const repo = rowSnapshotRepository(db);
    await repo.restore({ table: 'balance_checks', id: CHECK, before: null, after: checkRow });
    expect(await repo.get('balance_checks', CHECK)).toEqual(checkRow);
  });

  test('restore updates and then deletes a check row', async () => {
    const repo = rowSnapshotRepository(db);
    await repo.restore({ table: 'balance_checks', id: CHECK, before: null, after: checkRow });
    const undone = { ...checkRow, undone_at: AT };
    await repo.restore({ table: 'balance_checks', id: CHECK, before: checkRow, after: undone });
    expect(await repo.get('balance_checks', CHECK)).toEqual(undone);
    await repo.restore({ table: 'balance_checks', id: CHECK, before: undone, after: null });
    expect(await repo.get('balance_checks', CHECK)).toBeNull();
  });

  test('a check row naming a missing transaction is refused by the foreign key', async () => {
    const bad = { ...checkRow, outcome: 'corrected', resulting_transaction_id: idFor(999) };
    await expect(rowSnapshotRepository(db).restore({ table: 'balance_checks', id: CHECK, before: null, after: bad })).rejects.toThrow(/FOREIGN KEY constraint failed/);
    expect(await rowSnapshotRepository(db).get('balance_checks', CHECK)).toBeNull();
  });
});
