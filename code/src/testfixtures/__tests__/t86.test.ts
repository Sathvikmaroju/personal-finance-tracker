/** @jest-environment node */
/// <reference types="node" />
import { accountRepository } from '../../data/repositories/accountRepository';
import { transactionRepository } from '../../data/repositories/transactionRepository';
import { runStartupChecks } from '../../data/startupChecks';
import { checkLedger } from '../../domain/invariants';
import { ANCHOR_TIMESTAMP, testClock } from '../clock';
import { buildD02 } from '../d02';
import type { DatasetSpec } from '../dataset';
import { loadDataset, type LoadedDataset } from '../load';

jest.setTimeout(120000);

const spec: DatasetSpec = buildD02();
let loaded: LoadedDataset;

beforeAll(async () => {
  loaded = await loadDataset(spec); // D-02 is built and replayed once for this file
});
afterAll(async () => {
  await loaded.db.close();
});

/**
 * The accounts one write must assert for INV-01. An account write touches the account and
 * StartingBalance. A transaction write touches the non-null from and to accounts of its row.
 */
function expectedTouched(i: number): string[] {
  const ids = loaded.accountIds;
  if (i < spec.accounts.length) return [ids[spec.accounts[i].name], 'starting_balance'].sort();
  const t = spec.transactions[i - spec.accounts.length];
  return [t.from, t.to]
    .filter((n): n is string => n !== null)
    .map((n) => ids[n])
    .sort();
}

test('T-86 (Phase 1 form): every D-02 write asserted INV-01 for exactly its touched accounts', () => {
  const { outcomes } = loaded;
  expect(outcomes).toHaveLength(spec.accounts.length + spec.manifest.transactionCount);
  outcomes.forEach((o, i) => {
    expect(o.ok).toBe(true);
    if (o.ok) expect([...o.value.assertedAccountIds].sort()).toEqual(expectedTouched(i));
  });
});

test('T-86: canonical_version counts every write, in order', async () => {
  const versions = loaded.outcomes.map((o) => (o.ok ? o.value.canonicalVersion : -1));
  expect(versions).toEqual(loaded.outcomes.map((_, i) => i + 1));
  expect(await loaded.db.get('SELECT canonical_version AS v FROM app_meta')).toEqual({ v: loaded.outcomes.length });
});

test('T-86: final balances equal the independent manifest and the whole ledger is valid', async () => {
  for (const [name, expected] of Object.entries(spec.manifest.balancesByAccount)) {
    expect(await loaded.services.accounts.balance(loaded.accountIds[name])).toEqual({ ok: true, value: expected });
  }
  const accounts = await accountRepository(loaded.db).listAll();
  const txs = await transactionRepository(loaded.db).listAll();
  expect(checkLedger(accounts, txs)).toEqual([]);
  expect(await loaded.db.get("SELECT COUNT(*) AS n FROM diagnostics_log WHERE event = 'invariant_failure'")).toEqual({
    n: 0,
  });
});

test('T-86: the replayed database passes the startup checks', async () => {
  expect(await runStartupChecks(loaded.db, { clock: testClock(ANCHOR_TIMESTAMP) })).toEqual({ ok: true, failures: [] });
});
