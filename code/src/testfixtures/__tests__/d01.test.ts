/** @jest-environment node */
/// <reference types="node" />
import { accountRepository } from '../../data/repositories/accountRepository';
import { transactionRepository } from '../../data/repositories/transactionRepository';
import { canonicalDump } from '../../data/dump';
import { checkLedger } from '../../domain/invariants';
import { buildD01 } from '../d01';
import { sha256Hex } from '../hash';
import { loadDataset } from '../load';

jest.setTimeout(120000);

test('D-01 shape', () => {
  const d = buildD01();
  expect(d.accounts).toHaveLength(1);
  expect(d.manifest.transactionCount).toBe(6);
  expect(d.manifest.kindCounts.in).toBe(0);
  expect(d.manifest.kindCounts.out).toBe(6);
  expect(d.manifest.kindCounts.start).toBe(1); // the opening balance, written by AccountService.create
  expect(d.transactions.map((t) => t.date)).toEqual([
    '2026-08-14',
    '2026-08-14',
    '2026-08-15',
    '2026-08-15',
    '2026-08-16',
    '2026-08-16',
  ]);
  for (const t of d.transactions) {
    expect(t.amount).toBeGreaterThanOrEqual(5000);
    expect(t.amount).toBeLessThanOrEqual(150000);
    expect(['Food & Groceries', 'Eating Out', 'Transport']).toContain(t.category);
  }
});

test('D-01 loads with every write Ok, balances equal the manifest and the ledger is valid', async () => {
  const spec = buildD01();
  const { db, services, outcomes, accountIds } = await loadDataset(spec);
  try {
    expect(outcomes.length).toBeGreaterThanOrEqual(spec.transactions.length + spec.accounts.length);
    expect(outcomes.filter((o) => !o.ok)).toEqual([]);
    for (const [name, expected] of Object.entries(spec.manifest.balancesByAccount)) {
      expect(await services.accounts.balance(accountIds[name])).toEqual({ ok: true, value: expected });
    }
    const accounts = await accountRepository(db).listAll();
    const txs = await transactionRepository(db).listAll();
    expect(checkLedger(accounts, txs)).toEqual([]);
    expect(txs.filter((t) => t.kind !== 'start')).toHaveLength(spec.manifest.transactionCount);
    expect(txs.filter((t) => t.kind === 'start')).toHaveLength(spec.manifest.kindCounts.start);
  } finally {
    await db.close();
  }
});

test('D-01 dump is stable, and another seed changes the hash', async () => {
  const one = await loadDataset(buildD01());
  const two = await loadDataset(buildD01());
  const other = await loadDataset(buildD01('pf-tracker-v2'));
  try {
    const h1 = sha256Hex(await canonicalDump(one.db));
    expect(sha256Hex(await canonicalDump(two.db))).toBe(h1);
    expect(sha256Hex(await canonicalDump(other.db))).not.toBe(h1);
  } finally {
    await one.db.close();
    await two.db.close();
    await other.db.close();
  }
});
