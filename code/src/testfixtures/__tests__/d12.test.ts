/** @jest-environment node */
/// <reference types="node" />
/**
 * D-12 Gap then catch-up (doc 23): D-02 without 2026-06-20 to 2026-07-10, then 40 backdated entries written through a
 * new services instance (a new session). T-59 and the revised-period marker (PL4-11).
 */
import { createServices, type AppServices } from '../../application/createServices';
import { canonicalDump } from '../../data/dump';
import { accountRepository } from '../../data/repositories/accountRepository';
import { transactionRepository } from '../../data/repositories/transactionRepository';
import { runStartupChecks } from '../../data/startupChecks';
import { createWriter, type WriteOutcome, type Writer } from '../../data/writer';
import { checkLedger } from '../../domain/invariants';
import type { Result } from '../../domain/result';
import { ANCHOR_DATE, ANCHOR_TIMESTAMP, testClock } from '../clock';
import { buildD02 } from '../d02';
import { buildD12 } from '../d12';
import { buildManifest } from '../dataset';
import { sha256Hex } from '../hash';
import { seededIdGenerator } from '../ids';
import { loadDataset, type LoadedDataset } from '../load';

jest.setTimeout(120000);

const GAP_START = '2026-06-20';
const GAP_END = '2026-07-10';

/**
 * Pinned after reading the `base` dump (Phase 4 T14): accounts 6 (Bank, Cash, UPI wallet, Card, Outside, starting balance),
 * categories 16, payees 25, transactions 1147 (1061 out, 13 in, 63 move, 7 back, 3 start), no correction, preferences 1,
 * app_meta 1. The gap holds no entry. D-02 has 1216 non-start rows and `base` 1144. Spent in paise: April 5627800 and
 * May 6135600 as D-02; June 4559100 (D-02 5867400), July 1944500 (D-02 5321100). Balances in paise, equal to the
 * manifest: Bank 60567100, Card -700500, Cash 160600, UPI wallet 916200. One row differs from D-02 besides the gap: the Cash
 * spend of 29100 on 2026-08-01 is paid from Bank, because the gap's top-ups are missing and Cash could not cover it.
 * Re-pinned 2026-12-28 (phase-7 T03): default categories have fixed ids, so every later seeded id moved; ids only.
 */
const D12_BASE_DUMP_SHA256 = '7c0b53b27bb0eb3fc850e0260b58ef03c123bbb7928fce555b628a5565f11d15';

const { base, backdated } = buildD12();
const inGap = (date: string) => date >= GAP_START && date <= GAP_END;
const monthOf = (date: string) => date.slice(0, 7);
const touchedMonths = [...new Set(backdated.map((t) => monthOf(t.date)))].sort();
const after = buildManifest('D-12', base.accounts, [...base.transactions, ...backdated]);

describe('D-12 shape', () => {
  test('base is D-02 without the three-week gap (and without money back on a purchase inside it)', () => {
    expect(base.id).toBe('D-12');
    expect(base.transactions.filter((t) => inGap(t.date))).toEqual([]);
    const d02 = buildD02();
    const inGapRefs = new Set(d02.transactions.filter((t) => inGap(t.date)).map((t) => t.ref));
    const kept = d02.transactions.filter((t) => !inGap(t.date) && !inGapRefs.has(t.backOfRef ?? ''));
    expect(base.transactions.map((t) => t.ref)).toEqual(kept.map((t) => t.ref));
    // The only other change: a spend the wallet can no longer cover (and its money back) goes through Bank.
    base.transactions.forEach((t, i) => {
      const was = kept[i];
      if (t.from !== was.from) expect([t.kind, was.from, t.from]).toEqual(['out', 'Cash', 'Bank']);
      if (t.to !== was.to) expect([t.kind, was.to, t.to]).toEqual(['back', 'Cash', 'Bank']);
      expect({ ...t, from: was.from, to: was.to }).toEqual(was);
    });
    expect(base.accounts).toEqual(d02.accounts);
    expect(base.manifest).toEqual(buildManifest('D-12', base.accounts, base.transactions));
  });

  test('40 entries, in the gap (both its months) and in at least two other closed months', () => {
    expect(backdated).toHaveLength(40);
    expect(new Set([...base.transactions, ...backdated].map((t) => t.ref)).size).toBe(base.transactions.length + 40);
    expect([...new Set(backdated.filter((t) => inGap(t.date)).map((t) => monthOf(t.date)))].sort()).toEqual(['2026-06', '2026-07']);
    const earlier = backdated.filter((t) => t.date < GAP_START);
    expect(earlier.length + backdated.filter((t) => inGap(t.date)).length).toBe(40);
    expect(new Set(earlier.map((t) => monthOf(t.date))).size).toBeGreaterThanOrEqual(2);
    expect(backdated.every((t) => monthOf(t.date) < monthOf(ANCHOR_DATE))).toBe(true);
  });

  test("the catch-up holds the gap's missed Cash and wallet top-ups", () => {
    const topUps = (rows: typeof backdated) =>
      rows.filter((t) => t.kind === 'move').map((t) => [t.date, t.amount, t.from, t.to]);
    const missed = buildD02().transactions.filter((t) => inGap(t.date) && (t.to === 'Cash' || t.to === 'UPI wallet') && t.kind === 'move');
    expect(missed.length).toBeGreaterThan(0);
    expect(topUps(backdated)).toEqual(topUps(missed));
  });

  test.each([
    ['base', base.transactions],
    // A stable sort: on one day the base rows come first.
    ['base plus the catch-up', [...base.transactions, ...backdated].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))],
  ])('no asset account goes below zero at any point: %s', (_name, rows) => {
    const balances: Record<string, number> = {};
    for (const a of base.accounts) if (a.subtype !== 'card') balances[a.name] = a.opening;
    const below: string[] = [];
    for (const t of rows) {
      if (t.from !== null && t.from in balances) balances[t.from] -= t.amount;
      if (t.to !== null && t.to in balances) balances[t.to] += t.amount;
      for (const [name, value] of Object.entries(balances)) if (value < 0) below.push(`${t.date} ${name} ${value}`);
    }
    expect(below).toEqual([]);
  });

  test('two builds give the same spec, another seed differs', () => {
    expect(buildD12()).toEqual({ base, backdated });
    expect(buildD12('pf-tracker-v2').backdated).not.toEqual(backdated);
  });
});

describe('D-12 loaded, then caught up in a new session', () => {
  let loaded: LoadedDataset;
  let session: AppServices;
  let baseDump: string;
  const outcomes: Result<WriteOutcome<unknown>>[] = [];
  const revisedBefore: boolean[] = [];

  const overview = (month: string) => session.reports.overview({ month });

  beforeAll(async () => {
    loaded = await loadDataset(base);
    baseDump = await canonicalDump(loaded.db);

    const clock = testClock(ANCHOR_TIMESTAMP);
    const inner = createWriter(loaded.db, { clock });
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
    const created = await createServices({ db: loaded.db, clock, newId: seededIdGenerator(`${base.idSeed}:backdated`), writer });
    if (!created.ok) throw new Error('createServices failed');
    session = created.value;
    for (const month of touchedMonths) revisedBefore.push((await overview(month)).revised);

    const categoryIds = new Map((await session.categories.list({ includeSystem: true })).map((c) => [c.name, c.id]));
    for (const t of backdated) {
      const common = { amount: t.amount, date: t.date, accountId: loaded.accountIds[t.from!] };
      const result = await session.transactions.record(
        t.kind === 'move'
          ? { ...common, chip: 'Moved', destinationAccountId: loaded.accountIds[t.to!] }
          : { ...common, chip: 'Spent', categoryId: categoryIds.get(t.category!)! },
      );
      if (!result.ok) throw new Error(`backdated entry failed with rule "${result.error.rule}"`);
    }
  });
  afterAll(async () => {
    await loaded?.db.close();
  });

  test('two builds of base give byte-identical dumps, and the hash is pinned', async () => {
    const other = await loadDataset(buildD12().base);
    try {
      expect(await canonicalDump(other.db)).toBe(baseDump);
      expect(sha256Hex(baseDump)).toBe(D12_BASE_DUMP_SHA256);
    } finally {
      await other.db.close();
    }
  });

  test('T-59: each touched month Spent equals the manifest and is marked revised in the new session', async () => {
    expect(revisedBefore).toEqual(touchedMonths.map(() => false));
    for (const month of touchedMonths) {
      const report = await overview(month);
      expect([month, report.spent.value]).toEqual([month, after.spentByMonth[month]]);
      expect(report.spent.value).toBeGreaterThan(base.manifest.spentByMonth[month]);
      expect([month, report.revised]).toEqual([month, true]);
    }
    for (const month of Object.keys(after.spentByMonth).filter((m) => !touchedMonths.includes(m))) {
      expect([month, (await overview(month)).revised]).toEqual([month, false]);
    }
  });

  test('T-86 form: every backdated write is Ok, asserts its touched accounts and the ledger stays valid', async () => {
    expect(outcomes).toHaveLength(backdated.length);
    const before = base.accounts.length + base.manifest.transactionCount;
    outcomes.forEach((o, i) => {
      expect(o.ok).toBe(true);
      if (!o.ok) return;
      const { from, to } = backdated[i];
      const touched = [from, to].filter((n): n is string => n !== null).map((n) => loaded.accountIds[n]);
      expect([...o.value.assertedAccountIds].sort()).toEqual(touched.sort());
      expect(o.value.canonicalVersion).toBe(before + i + 1);
    });
    for (const [name, expected] of Object.entries(after.balancesByAccount)) {
      expect(await session.accounts.balance(loaded.accountIds[name])).toEqual({ ok: true, value: expected });
    }
    const txs = await transactionRepository(loaded.db).listAll();
    expect(checkLedger(await accountRepository(loaded.db).listAll(), txs)).toEqual([]);
    expect(txs.filter((t) => t.kind !== 'start')).toHaveLength(after.transactionCount);
    expect(await runStartupChecks(loaded.db, { clock: testClock(ANCHOR_TIMESTAMP) })).toEqual({ ok: true, failures: [] });
  });
});
