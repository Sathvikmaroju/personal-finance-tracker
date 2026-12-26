/** @jest-environment node */
/// <reference types="node" />
import { transactionRepository } from '../../data/repositories/transactionRepository';
import { SYSTEM_IDS } from '../../domain/entities';
import { paise } from '../../domain/money';
import { ANCHOR_TIMESTAMP } from '../clock';
import { buildD01 } from '../d01';
import { buildD02 } from '../d02';
import { buildManifest, OUTSIDE, type DatasetSpec, type GeneratedAccount, type GeneratedTransaction } from '../dataset';
import { sha256Hex } from '../hash';
import { loadDataset, type LoadedDataset } from '../load';

jest.setTimeout(120000);

const accounts: GeneratedAccount[] = [
  { name: 'Bank', subtype: 'bank', opening: paise(10000000), dueDay: null, openedOn: '2026-08-01' },
  { name: 'Cash', subtype: 'cash', opening: paise(200000), dueDay: null, openedOn: '2026-08-01' },
  { name: 'Card', subtype: 'card', opening: paise(500000), dueDay: 20, openedOn: '2026-08-01' },
];

function row(ref: string, kind: GeneratedTransaction['kind'], date: string, over: Partial<GeneratedTransaction>): GeneratedTransaction {
  return { ref, kind, date, amount: paise(0), from: null, to: null, category: null, backOfRef: null, ...over };
}

function specOf(transactions: GeneratedTransaction[]): DatasetSpec {
  return { id: 'D-08', idSeed: 'load-test:ids', accounts, transactions, manifest: buildManifest('D-08', accounts, transactions) };
}

/** Cash 200000 - 50000 = 150000; the first check reports 300 less, the second reports that same figure. */
const spec = specOf([
  row('1', 'out', '2026-08-05', { amount: paise(50000), from: 'Cash', category: 'Transport' }),
  row('2', 'check', '2026-08-10', { from: 'Cash', reported: paise(120000) }),
  row('3', 'check', '2026-08-11', { from: 'Cash', reported: paise(120000) }),
  row('4', 'move', '2026-08-14', { amount: paise(70000), from: 'Cash', to: OUTSIDE, outsideLabel: 'Landlord' }),
  row('5', 'out', '2026-08-14', { amount: paise(25000), from: 'Bank', category: 'Interest & charges' }),
  row('6', 'check', '2026-08-15', { from: 'Card', reported: paise(-450000) }),
]);

async function expectServiceBalances(loaded: LoadedDataset, s: DatasetSpec): Promise<void> {
  for (const [name, expected] of Object.entries(s.manifest.balancesByAccount)) {
    expect(await loaded.services.accounts.balance(loaded.accountIds[name])).toEqual({ ok: true, value: expected });
  }
}

describe('a spec with balance checks and Outside steps', () => {
  let loaded: LoadedDataset;
  beforeAll(async () => {
    loaded = await loadDataset(spec);
  });
  afterAll(async () => {
    await loaded.db.close();
  });

  const corrections = async () => (await transactionRepository(loaded.db).listAll()).filter((t) => t.kind === 'correction');

  test('every write is Ok', () => {
    expect(loaded.outcomes).toHaveLength(accounts.length + spec.transactions.length);
    expect(loaded.outcomes.filter((o) => !o.ok)).toEqual([]);
  });

  test('a check with drift writes one correction dated the check date, and the balances agree', async () => {
    const cash = (await corrections()).filter((t) => t.fromAccountId === loaded.accountIds.Cash);
    expect(cash).toEqual([expect.objectContaining({ amount: 30000, date: '2026-08-10', time: '21:00', toAccountId: null })]);
    expect(spec.manifest.balancesByAccount).toEqual({ Bank: 9975000, Card: -450000, Cash: 50000 });
    await expectServiceBalances(loaded, spec);
  });

  test('a matched check writes a check row and no correction', async () => {
    expect((await corrections()).filter((t) => t.date === '2026-08-11')).toEqual([]);
    expect(
      await loaded.db.all('SELECT difference_paise AS difference, resulting_transaction_id FROM balance_checks WHERE checked_at = ?', [
        '2026-08-11T21:00:00+05:30',
      ]),
    ).toEqual([{ difference: 0, resulting_transaction_id: null }]);
  });

  test('a labelled Outside move stores the label, and Outside is not in the manifest balances', async () => {
    const moves = (await transactionRepository(loaded.db).listAll()).filter((t) => t.kind === 'move');
    expect(moves).toEqual([expect.objectContaining({ toAccountId: SYSTEM_IDS.outside, outsideLabel: 'Landlord' })]);
    expect(Object.keys(spec.manifest.balancesByAccount)).not.toContain(OUTSIDE);
  });

  test('an out in Interest & charges loads', async () => {
    const rows = (await transactionRepository(loaded.db).listAll()).filter((t) => t.categoryId === SYSTEM_IDS.interest);
    expect(rows).toEqual([expect.objectContaining({ kind: 'out', amount: 25000 })]);
  });

  test('the clock is back at the anchor after a check', async () => {
    const later = (await transactionRepository(loaded.db).listAll()).filter((t) => t.date === '2026-08-14');
    expect(later.map((t) => t.createdAt)).toEqual([ANCHOR_TIMESTAMP, ANCHOR_TIMESTAMP]);
  });

  test('the manifest counts the corrections and leaves the owed-less one out of both totals', async () => {
    expect(spec.manifest.kindCounts.correction).toBe(2);
    expect(spec.manifest.transactionCount).toBe(5); // 3 entered rows and 2 corrections; the matched check writes none
    const rows = (await transactionRepository(loaded.db).listAll()).filter((t) => t.kind !== 'start');
    expect(rows).toHaveLength(spec.manifest.transactionCount);
    expect(spec.manifest.spentByMonth).toEqual({ '2026-08': 105000 }); // 50000 + 30000 + 25000
    expect(spec.manifest.receivedByMonth).toEqual({});
    expect(spec.manifest.notRecordedByMonth).toEqual({ '2026-08': 30000 });
  });
});

test('an upward check on an asset is Received; a gap on a card is Spent and Not recorded', async () => {
  const s = specOf([
    row('1', 'in', '2026-08-02', { amount: paise(100000), to: 'Bank', category: 'Salary' }),
    row('2', 'check', '2026-08-03', { from: 'Bank', reported: paise(10140000) }),
    row('3', 'check', '2026-08-04', { from: 'Card', reported: paise(-520000) }),
  ]);
  expect(s.manifest.receivedByMonth).toEqual({ '2026-08': 140000 }); // 100000 + 40000
  expect(s.manifest.spentByMonth).toEqual({ '2026-08': 20000 });
  expect(s.manifest.notRecordedByMonth).toEqual({ '2026-08': 20000 });
  const loaded = await loadDataset(s);
  try {
    await expectServiceBalances(loaded, s);
  } finally {
    await loaded.db.close();
  }
});

/** Hashes of the manifests as they were before checks existed (Phase 3 T13). */
test.each([
  [buildD01(), 'c339e250b62a74012fb5847aeb6df8942c44dae33cc3036713a0f9f1553cc5ee'],
  [buildD02(), 'bd49b5c3b0545e6c483b060f18079b6cbe6393cc88e10fb5b88558eb540a8f11'],
])('the earlier manifest fields are unchanged (%#)', (s, pin) => {
  const { datasetId, transactionCount, kindCounts, balancesByAccount, spentByMonth } = s.manifest;
  expect(sha256Hex(JSON.stringify({ datasetId, transactionCount, kindCounts, balancesByAccount, spentByMonth }))).toBe(pin);
  expect(s.manifest.notRecordedByMonth).toEqual({});
});
