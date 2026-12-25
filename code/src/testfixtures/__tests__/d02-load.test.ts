/** @jest-environment node */
/// <reference types="node" />
import { accountRepository } from '../../data/repositories/accountRepository';
import { transactionRepository } from '../../data/repositories/transactionRepository';
import { checkLedger } from '../../domain/invariants';
import { buildD02 } from '../d02';
import { loadDataset } from '../load';

jest.setTimeout(120000);

test('D-02 loads with every write Ok, balances equal the manifest and the ledger is valid', async () => {
  const spec = buildD02();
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
