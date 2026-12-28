/** @jest-environment node */
/// <reference types="node" />
import { accountRepository } from '../../data/repositories/accountRepository';
import { transactionRepository } from '../../data/repositories/transactionRepository';
import { canonicalDump } from '../../data/dump';
import { runStartupChecks } from '../../data/startupChecks';
import { checkLedger } from '../../domain/invariants';
import { ANCHOR_DATE, ANCHOR_TIMESTAMP, testClock } from '../clock';
import { buildD02 } from '../d02';
import { buildD02Bills } from '../d02bills';
import { sha256Hex } from '../hash';
import { loadDataset, type LoadedDataset } from '../load';

jest.setTimeout(120000);

/** Unchanged by D-02B (the same pin as t93.test.ts). Re-pinned 2026-12-28 (phase-7 T03): default categories have fixed ids, so every later seeded id moved; ids only. */
const D02_DUMP_SHA256 = '48f3a1edb03b085e29053a46dc5db5c181e65bbb439eb258951ada51795b1617';
/**
 * Pinned after reading the dump (phase-5 Task 15). Against D-02 it adds 4 commitments, 4 amount history rows and
 * 2 limits and moves canonical_version by 6 (1220 to 1226); the 3 bill payees are first seen at the dataset start; no
 * occurrence row is stored, and the ledger rows are the same apart from ids.
 * Re-pinned 2026-12-28 (phase-7 T03): default categories have fixed ids, so every later seeded id moved; ids only.
 */
const D02B_DUMP_SHA256 = '1f90c12ebf82ece3743d9de406653bef7c2a896f0418142f688a5fe2e3c29147';

const spec = buildD02Bills();
const bills = spec.commitments!;
const limits = spec.limits!;
const matches = spec.manifest.billMatches!;
let loaded: LoadedDataset;

beforeAll(async () => {
  loaded = await loadDataset(spec);
});
afterAll(async () => {
  await loaded.db.close();
});

test('D-02B is D-02 plus four bills and two limits', async () => {
  const base = buildD02();
  expect(spec.accounts).toEqual(base.accounts);
  expect(spec.transactions).toEqual(base.transactions);
  expect(bills.map((b) => b.kind)).toEqual(['out', 'out', 'out', 'move']);
  expect(limits).toHaveLength(2);

  const listed = await loaded.services.commitments.list();
  expect(listed.map((s) => s.commitment.name).sort()).toEqual(bills.map((b) => b.name).sort());
  expect(listed.every((s) => s.commitment.createdAt.startsWith('2025-07-01'))).toBe(true);
  const overview = await loaded.services.limits.overview();
  expect(overview.rows).toHaveLength(2);
  // Both limits are on Flexible categories.
  const categories = await loaded.services.categories.list();
  for (const limit of limits) {
    expect(categories.find((c) => c.name === limit.category)).toEqual(expect.objectContaining({ essentialDefault: false }));
  }
});

test('doc 23 requirement 4: each bill has a date in every month, the utility misses some and most match', () => {
  const months = Object.keys(spec.manifest.spentByMonth).sort();
  expect(months).toHaveLength(14);
  expect(Object.keys(matches)).toEqual(bills.map((b) => b.name));
  for (const bill of bills) expect(Object.keys(matches[bill.name]!)).toEqual(months);
  const missed = (name: string) => Object.values(matches[name]!).filter((ref) => ref === null).length;
  expect(months.filter((m) => matches['Electricity']![m] === null)).toEqual(['2026-04', '2026-05']);
  expect(missed('Rent')).toBe(0);
  // Only August's card payment (the 20th) is still to come.
  expect(matches['Card payment']!['2026-08']).toBeNull();
  expect(missed('Card payment')).toBe(1);
});

// The oracle does not model either case (BD-76, PL5-29).
test('the data has no unpaid card-paid date and no unpaid move to the card from an earlier period', () => {
  for (const bill of bills.filter((b) => b.from === 'Card')) expect(Object.values(matches[bill.name]!)).not.toContain(null);
  const currentMonth = ANCHOR_DATE.slice(0, 7);
  for (const bill of bills.filter((b) => b.kind === 'move')) {
    const earlier = Object.entries(matches[bill.name]!).filter(([month]) => month < currentMonth);
    expect(earlier).toHaveLength(13);
    expect(earlier.filter(([, ref]) => ref === null)).toEqual([]);
  }
});

test('PL5-29: a card payment outside the move bill’s own band still matches by the card test', () => {
  const byRef = new Map(spec.transactions.map((t) => [t.ref, t]));
  const bill = bills.find((b) => b.kind === 'move')!;
  const outside = Object.values(matches[bill.name]!)
    .flatMap((ref) => (ref === null ? [] : [byRef.get(ref)!]))
    .filter((t) => Math.abs(t.amount - bill.expected) * 100 > 20 * bill.expected);
  expect(outside.length).toBeGreaterThanOrEqual(1);
});

test('every bill and month: commitments.detail() matches the manifest exactly', async () => {
  for (const bill of bills) {
    const detail = (await loaded.services.commitments.detail(loaded.commitmentIds[bill.name]!))!;
    const day = bill.nextDue.slice(8);
    const matched: Record<string, string> = {};
    const open: string[] = [];
    for (const [month, ref] of Object.entries(matches[bill.name]!)) {
      if (ref === null) open.push(`${month}-${day}`);
      else matched[`${month}-${day}`] = loaded.transactionIds[ref]!;
    }
    expect(Object.fromEntries(detail.matched.map((o) => [o.dueDate, o.transactionId]))).toEqual(matched);
    expect(detail.overdue.map((o) => o.dueDate)).toEqual(open.filter((due) => due < ANCHOR_DATE));
    const toCome = detail.upcoming.map((o) => o.dueDate).filter((due) => due <= '2026-08-31');
    expect(toCome).toEqual(open.filter((due) => due >= ANCHOR_DATE));
  }
});

test('plan().promised at the anchor equals the manifest', async () => {
  const report = await loaded.services.plan.plan();
  const expected = spec.manifest.promised!;
  expect(expected.total).toBe(1720000);
  expect(report.promised.value).toBe(1720000);
  const items = report.promisedItems.map((i) =>
    i.kind === 'card'
      ? { kind: i.kind, name: report.names.get(i.accountId), dueDate: i.dueDate, amount: i.amount }
      : { kind: i.kind, name: report.names.get(i.commitmentId), dueDate: i.dueDate, status: i.status, amount: i.amount },
  );
  expect(items).toEqual(expected.items);
});

test('limits.sheet() shows the manifest typical and the limit set', async () => {
  expect(spec.manifest.typicalByCategory).toEqual({ 'Eating Out': 541300, Shopping: 732700 });
  const categories = await loaded.services.categories.list();
  for (const limit of limits) {
    const id = categories.find((c) => c.name === limit.category)!.id;
    const sheet = await loaded.services.limits.sheet(id);
    expect(sheet.typical).toBe(spec.manifest.typicalByCategory![limit.category]);
    expect(sheet.current).toBe(limit.amount);
  }
});

test('T-86 form: every write is Ok and asserts INV-01 for its touched accounts; the ledger is valid', async () => {
  const ids = loaded.accountIds;
  const before = spec.accounts.length + bills.length + limits.length;
  const { outcomes } = loaded;
  expect(outcomes).toHaveLength(before + spec.manifest.transactionCount);
  outcomes.forEach((o, i) => {
    expect(o.ok).toBe(true);
    if (!o.ok) return;
    let touched: string[] = [];
    if (i < spec.accounts.length) touched = [ids[spec.accounts[i]!.name]!, 'starting_balance'];
    else if (i >= before) {
      const t = spec.transactions[i - before]!;
      touched = [t.from, t.to].flatMap((n) => (n === null ? [] : [ids[n]!]));
    }
    expect([...o.value.assertedAccountIds].sort()).toEqual(touched.sort());
    expect(o.value.canonicalVersion).toBe(i + 1);
  });
  for (const [name, expected] of Object.entries(spec.manifest.balancesByAccount)) {
    expect(await loaded.services.accounts.balance(ids[name]!)).toEqual({ ok: true, value: expected });
  }
  const accounts = await accountRepository(loaded.db).listAll();
  expect(checkLedger(accounts, await transactionRepository(loaded.db).listAll())).toEqual([]);
  expect(await runStartupChecks(loaded.db, { clock: testClock(ANCHOR_TIMESTAMP) })).toEqual({ ok: true, failures: [] });
  // PL5-1: matching is derived, so loading stores no occurrence.
  expect(await loaded.db.get('SELECT COUNT(*) AS n FROM commitment_occurrences')).toEqual({ n: 0 });
});

test('two builds give identical D-02B dumps at the pinned hash, and D-02 is unchanged', async () => {
  const again = await loadDataset(buildD02Bills());
  const base = await loadDataset(buildD02());
  try {
    const dump = await canonicalDump(loaded.db);
    expect(await canonicalDump(again.db)).toBe(dump);
    expect(sha256Hex(dump)).toBe(D02B_DUMP_SHA256);
    expect(sha256Hex(await canonicalDump(base.db))).toBe(D02_DUMP_SHA256);
  } finally {
    await again.db.close();
    await base.db.close();
  }
});
