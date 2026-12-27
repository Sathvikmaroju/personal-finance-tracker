/** @jest-environment node */
/// <reference types="node" />
import { payeeRepository } from '../../data/repositories/payeeRepository';
import { buildPageQuery, cursorOf, transactionRepository } from '../../data/repositories/transactionRepository';
import { openNodeSqliteDatabase } from '../../data/sqlite/nodeSqliteDatabase';
import type { SqlDatabase } from '../../data/sqlite/sqlDatabase';
import { SYSTEM_IDS, type AccountId, type Transaction } from '../../domain/entities';
import { isSpendRow } from '../../domain/listing';
import { paise } from '../../domain/money';
import { normalizePayeeName } from '../../domain/payees';
import type { Result } from '../../domain/result';
import { ANCHOR_TIMESTAMP, testClock } from '../../testfixtures/clock';
import { buildD02 } from '../../testfixtures/d02';
import type { GeneratedTransaction } from '../../testfixtures/dataset';
import { seededIdGenerator } from '../../testfixtures/ids';
import { loadDataset, type LoadedDataset } from '../../testfixtures/load';
import { countingExecutor } from '../../testfixtures/countingExecutor';
import { createServices, type AppServices } from '../createServices';
import { createTransactionQueryService } from '../transactionQueryService';
import type { TransactionPage } from '../transactionQueryService';

jest.setTimeout(120000);

function unwrap<T>(r: Result<T>): T {
  if (!r.ok) throw new Error(`expected ok, got error rule "${r.error.rule}"`);
  return r.value;
}

// ---------------------------------------------------------------------------------------------
// D-02: every expected value comes from the dataset spec and its independent manifest.
// ---------------------------------------------------------------------------------------------
describe('TransactionQueryService over D-02 (doc 23 manifest)', () => {
  const spec = buildD02();
  let loaded: LoadedDataset;
  let s: AppServices;
  const q = () => s.transactionQuery;

  beforeAll(async () => {
    loaded = await loadDataset(spec);
    s = loaded.services;
  });
  afterAll(async () => {
    await loaded.db.close();
  });

  const inMonth = (t: GeneratedTransaction, month: string) => t.date.startsWith(month);
  const isSpend = (t: GeneratedTransaction) => t.kind === 'out' || t.kind === 'back';
  const touches = (t: GeneratedTransaction, name: string) => t.from === name || t.to === name;
  const sumSpent = (rows: GeneratedTransaction[]) =>
    rows.reduce((a, t) => (t.kind === 'out' ? a + t.amount : t.kind === 'back' ? a - t.amount : a), 0);

  async function allPages(filter: Parameters<AppServices['transactionQuery']['list']>[0]): Promise<TransactionPage[]> {
    const pages: TransactionPage[] = [];
    let cursor: TransactionPage['nextCursor'] = null;
    do {
      const page: TransactionPage = await q().list(filter, cursor ?? undefined);
      pages.push(page);
      cursor = page.nextCursor;
    } while (cursor !== null);
    return pages;
  }

  test('period this, last and a chosen month: the month summary equals the manifest (BD-40)', async () => {
    const aug = { summary: await q().summary({ period: 'this' }) };
    const jul = { summary: await q().summary({ period: 'last' }) };
    const julChosen = { summary: await q().summary({ period: { month: '2026-07' } }) };
    expect(aug.summary.spent).toBe(spec.manifest.spentByMonth['2026-08']);
    expect(jul.summary.spent).toBe(spec.manifest.spentByMonth['2026-07']);
    expect(julChosen.summary.spent).toBe(spec.manifest.spentByMonth['2026-07']);
    expect(julChosen.summary.count).toBe(spec.transactions.filter((t) => inMonth(t, '2026-07')).length);
    expect(aug.summary.count).toBe(spec.transactions.filter((t) => inMonth(t, '2026-08')).length);
  });

  test('the default period is this month', async () => {
    expect((await q().summary({})).spent).toBe(spec.manifest.spentByMonth['2026-08']);
    expect((await q().list({})).rows.length).toBe(spec.transactions.filter((t) => inMonth(t, '2026-08')).length);
  });

  /** 50 rows, then only the rest of the 50th row's day (F1); the next page starts on an older day. */
  function expectWholeDayPages(pages: TransactionPage[]) {
    pages.forEach((p, i) => {
      const next = pages[i + 1];
      if (next === undefined) return;
      expect(p.rows.length).toBeGreaterThanOrEqual(50);
      expect(next.rows[0].date < p.rows[p.rows.length - 1].date).toBe(true);
    });
    for (const p of pages) expect(p.rows.slice(49).filter((r) => r.date !== p.rows[49]?.date)).toEqual([]);
  }

  test('All time pages hold 50 and the rest of the last day, with no duplicate and no gap, newest first', async () => {
    const pages = await allPages({ period: 'all' });
    const rows = pages.flatMap((p) => p.rows);
    expect(rows).toHaveLength(spec.manifest.transactionCount);
    expect(new Set(rows.map((r) => r.id)).size).toBe(rows.length);
    expect(pages.length).toBeGreaterThan(1);
    expectWholeDayPages(pages);
    expect(rows.some((r) => r.kind === 'start')).toBe(false);
    for (let i = 1; i < rows.length; i++) {
      const a = rows[i - 1];
      const b = rows[i];
      expect(`${a.date} ${a.time ?? ''}` >= `${b.date} ${b.time ?? ''}`).toBe(true);
    }
    // The summary is one call over the whole filtered set; a page carries none.
    expect(pages[0]).not.toHaveProperty('summary');
    expect((await q().summary({ period: 'all' })).count).toBe(spec.manifest.transactionCount);
  });

  test('days group each page by date with the day spent net of money that came back', async () => {
    const page = await q().list({ period: 'this' });
    expect(page.days.flatMap((d) => d.rows).map((r) => r.id).sort()).toEqual(page.rows.map((r) => r.id).sort());
    const dates = page.days.map((d) => d.date);
    expect(dates).toEqual([...dates].sort().reverse());
    // The anchor month fits one page, so each day holds all of that date's rows.
    expect(page.nextCursor).toBeNull();
    expect(page.rows).toHaveLength(spec.transactions.filter((t) => inMonth(t, '2026-08')).length);
    expect(page.days.length).toBeGreaterThan(1);
    for (const day of page.days) {
      const expected = spec.transactions.filter((t) => t.date === day.date);
      expect(day.rows).toHaveLength(expected.length);
      expect(day.spent).toBe(sumSpent(expected));
    }
  });

  test('kind out shows every spend row, Spent net of money back (prototype line 4345)', async () => {
    const page = await q().list({ period: { month: '2026-07' }, kind: 'out' });
    const summary = await q().summary({ period: { month: '2026-07' }, kind: 'out' });
    const expected = spec.transactions.filter((t) => inMonth(t, '2026-07') && isSpend(t));
    expect(summary.count).toBe(expected.length);
    expect(summary.spent).toBe(spec.manifest.spentByMonth['2026-07']);
    expect(page.rows.every((r) => r.kind === 'out' || r.kind === 'back')).toBe(true);
  });

  test.each(['in', 'move', 'back'] as const)('kind %s alone', async (kind) => {
    const expected = spec.transactions.filter((t) => t.kind === kind).length;
    expect((await q().summary({ period: 'all', kind })).count).toBe(expected);
    const pages = await allPages({ period: 'all', kind });
    expect(pages.flatMap((p) => p.rows).every((r) => r.kind === kind)).toBe(true);
    expect(pages.flatMap((p) => p.rows)).toHaveLength(expected);
  });

  test('account filter: a row that touches the account on either side', async () => {
    const cashName = spec.accounts.find((a) => a.subtype === 'cash')!.name;
    const pages = await allPages({ period: 'all', accountId: loaded.accountIds[cashName] });
    expect(pages.flatMap((p) => p.rows)).toHaveLength(spec.transactions.filter((t) => touches(t, cashName)).length);
  });

  test('category filter', async () => {
    const rent = (await s.categories.list()).find((c) => c.name === 'Home & Rent')!;
    const page = await q().list({ period: 'all', categoryId: rent.id });
    expect((await q().summary({ period: 'all', categoryId: rent.id })).count).toBe(spec.transactions.filter((t) => t.category === 'Home & Rent').length);
    expect(page.rows.every((r) => r.categoryId === rent.id)).toBe(true);
  });

  test('payee filter', async () => {
    const landlord = (await payeeRepository(loaded.db).findByNormalized(normalizePayeeName('Landlord')))!;
    const page = await q().list({ period: 'all', payeeId: landlord.id });
    expect((await q().summary({ period: 'all', payeeId: landlord.id })).count).toBe(spec.transactions.filter((t) => t.payee === 'Landlord').length);
    expect(page.rows.every((r) => r.payeeId === landlord.id)).toBe(true);
  });

  test('a page names the payee of each row that has one, keyed by transaction id (phase-2 Task 30)', async () => {
    const page = await q().list({ period: 'all' });
    expect(page.rows.some((r) => r.payeeId !== null)).toBe(true);
    expect(page.rows.some((r) => page.payeeNames[r.id] === 'Landlord')).toBe(true);
    for (const r of page.rows) expect(r.id in page.payeeNames).toBe(r.payeeId !== null);
    const searched = await q().list({ period: 'all', query: 'Landlord' });
    expect(searched.rows.length).toBeGreaterThan(0);
    for (const r of searched.rows) expect(searched.payeeNames[r.id]).toBe('Landlord');
  });

  test('filters combine with AND', async () => {
    const rent = (await s.categories.list()).find((c) => c.name === 'Home & Rent')!;
    const bankName = Object.keys(loaded.accountIds).find((k) => spec.accounts.find((a) => a.name === k)!.subtype === 'bank')!;
    const combined = {
      period: { month: '2026-07' },
      kind: 'out',
      accountId: loaded.accountIds[bankName],
      categoryId: rent.id,
    } as const;
    const page = await q().list(combined);
    const expected = spec.transactions.filter(
      (t) => inMonth(t, '2026-07') && t.kind === 'out' && t.from === bankName && t.category === 'Home & Rent',
    );
    expect(expected.length).toBeGreaterThan(0);
    expect(page.rows).toHaveLength(expected.length);
    expect((await q().summary(combined)).spent).toBe(sumSpent(expected));
    // Dropping one filter widens the set.
    const wider = await q().summary({ period: { month: '2026-07' }, kind: 'out', accountId: loaded.accountIds[bankName] });
    expect(wider.count).toBeGreaterThan(expected.length);
  });

  test('text search over payee and category name; the summary describes the matches', async () => {
    const found = await q().summary({ period: 'all', query: 'landlord' });
    const expected = spec.transactions.filter((t) => t.payee === 'Landlord');
    expect(found.count).toBe(expected.length);
    expect(found.spent).toBe(sumSpent(expected));
    const byCategory = await q().summary({ period: 'all', query: 'home' });
    const expectedHome = spec.transactions.filter((t) => `${t.payee ?? ''} ${t.category ?? ''}`.toLowerCase().includes('home'));
    expect(expectedHome.length).toBeGreaterThan(0);
    expect(byCategory.count).toBe(expectedHome.length);
  });

  test('digit search over rupees and paise text (BD-04)', async () => {
    const page = await q().summary({ period: 'all', query: '22000' });
    const expected = spec.transactions.filter(
      (t) => String(Math.trunc(t.amount / 100)).includes('22000') || String(t.amount).includes('22000'),
    );
    expect(expected.length).toBeGreaterThan(0);
    expect(page.count).toBe(expected.length);
  });

  test('a search pages like any list: whole days, no duplicate, no gap', async () => {
    const pages = await allPages({ period: 'all', query: '00' });
    const rows = pages.flatMap((p) => p.rows);
    const expected = spec.transactions.filter(
      (t) =>
        `${t.payee ?? ''} ${t.category ?? ''}`.toLowerCase().includes('00') ||
        String(Math.trunc(t.amount / 100)).includes('00') ||
        String(t.amount).includes('00'),
    );
    expect(rows).toHaveLength(expected.length);
    expect(new Set(rows.map((r) => r.id)).size).toBe(rows.length);
    expectWholeDayPages(pages);
  });

  test('quickCategories ranks the last 90 days by use (BD-47 quick grid), 7 at most', async () => {
    const ids = await q().quickCategories('out');
    expect(ids.length).toBeLessThanOrEqual(7);
    const since = '2026-05-18'; // 90 days before the anchor 2026-08-16
    const counts = new Map<string, number>();
    for (const t of spec.transactions) {
      if (t.kind === 'out' && t.category !== null && t.date >= since) counts.set(t.category, (counts.get(t.category) ?? 0) + 1);
    }
    const top = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
    expect(ids[0].name).toBe(top[0]);
  });

  test('every page of the first-page query reads through an index (doc 21)', async () => {
    const { sql, params } = buildPageQuery({ start: '2026-08-01', end: '2026-08-31' }, 51);
    const plan = (await loaded.db.all<{ detail: string }>(`EXPLAIN QUERY PLAN ${sql}`, params)).map((r) => r.detail).join('\n');
    expect(plan).toMatch(/SEARCH t USING INDEX idx_tx_date/);
    expect(plan).not.toMatch(/SCAN t\b/);
  });

  test('a page deep in the set starts its index range at the cursor and does not sort the whole set (keyset, doc 21)', async () => {
    const all = await allPages({ period: 'all' });
    const deep = all[Math.floor(all.length / 2)].rows[10];
    expect(deep).toBeDefined();
    // No period bound: only the cursor can bound the date range, so a missing `date <= cursor` would show as a SCAN.
    const { sql, params } = buildPageQuery({}, 51, cursorOf(deep));
    const plan = (await loaded.db.all<{ detail: string }>(`EXPLAIN QUERY PLAN ${sql}`, params)).map((r) => r.detail).join('\n');
    expect(plan).toMatch(/SEARCH t USING INDEX idx_tx_date \(date<\?\)/);
    expect(plan).not.toMatch(/SCAN t\b/);
    // Only the part of the order inside one date is sorted; a full-set sort would read "FOR ORDER BY".
    expect(plan).not.toMatch(/TEMP B-TREE FOR ORDER BY/);
    // And the page itself continues exactly where the cursor says.
    const next = await loaded.services.transactionQuery.list({ period: 'all' }, cursorOf(deep));
    const flat = all.flatMap((p) => p.rows).map((r) => r.id);
    expect(next.rows.length).toBeGreaterThanOrEqual(50);
    // Upper bound: past row 50 the page only finishes the 50th row's day.
    expect(next.rows.slice(49).every((r) => r.date === next.rows[49]!.date)).toBe(true);
    expect(next.rows.map((r) => r.id)).toEqual(flat.slice(flat.indexOf(deep.id) + 1, flat.indexOf(deep.id) + 1 + next.rows.length));
  });
});

// ---------------------------------------------------------------------------------------------
// Small databases: exact cases.
// ---------------------------------------------------------------------------------------------
describe('TransactionQueryService on a small database', () => {
  let db: SqlDatabase;
  let s: AppServices;
  let clock: ReturnType<typeof testClock>;

  beforeEach(async () => {
    db = openNodeSqliteDatabase(':memory:');
    clock = testClock(ANCHOR_TIMESTAMP);
    s = unwrap(await createServices({ db, clock, newId: seededIdGenerator('t24') }));
  });
  afterEach(async () => {
    await db.close();
  });

  const food = async () => (await s.categories.list({ kind: 'out' })).find((c) => c.name === 'Food & Groceries')!;
  const named = async (name: string) => (await s.categories.list()).find((c) => c.name === name)!;
  const account = async (name: string, subtype: 'cash' | 'bank' | 'upi_wallet', rupees: number, isPrivate = false) =>
    unwrap(await s.accounts.create({ name, subtype, openingBalance: paise(rupees * 100), isPrivate }));
  const spend = async (accountId: AccountId, rupees: number, extra: { date?: string; time?: string; payeeName?: string; note?: string } = {}) =>
    unwrap(
      await s.transactions.record({
        chip: 'Spent',
        amount: paise(rupees * 100),
        date: extra.date ?? '2026-08-16',
        accountId,
        categoryId: (await food()).id,
        ...(extra.time === undefined ? {} : { time: extra.time }),
        ...(extra.payeeName === undefined ? {} : { payeeName: extra.payeeName }),
        ...(extra.note === undefined ? {} : { note: extra.note }),
      }),
    );

  test('120 rows page as 60, 60 (whole days) with no duplicate or gap, in date, time, created_at, id order', async () => {
    const bank = await account('Bank', 'bank', 100000);
    const made: { id: string; date: string; time: string | null; createdAt: string }[] = [];
    for (let i = 0; i < 120; i++) {
      // Time ties inside a day, and later created_at within some ties.
      clock.set(`2026-08-16T12:${String(i % 3).padStart(2, '0')}:${String(i % 50).padStart(2, '0')}+05:30`);
      // Twelve a day on ten days, so the 50th row falls inside a day and the page reads on to that day's end,
      // crossing the time and created_at ties mid-day.
      const date = `2026-08-${String(1 + (i % 10)).padStart(2, '0')}`;
      const time = i % 4 === 0 ? undefined : `0${i % 3}:00`;
      const id = await spend(bank, 1 + i, { date, ...(time === undefined ? {} : { time }) });
      made.push({ id, date, time: time ?? null, createdAt: clock.nowTimestamp() });
    }
    const sizes: number[] = [];
    const seen: string[] = [];
    let cursor: TransactionPage['nextCursor'] = null;
    do {
      const page: TransactionPage = await s.transactionQuery.list({ period: 'this' }, cursor ?? undefined);
      sizes.push(page.rows.length);
      seen.push(...page.rows.map((r) => r.id));
      cursor = page.nextCursor;
    } while (cursor !== null);
    expect(sizes).toEqual([60, 60]);
    expect(new Set(seen).size).toBe(120);
    const cmp = (a: string, b: string) => (a === b ? 0 : a > b ? -1 : 1);
    const expected = [...made]
      .sort((a, b) => cmp(a.date, b.date) || cmp(a.time ?? '', b.time ?? '') || cmp(a.createdAt, b.createdAt) || cmp(a.id, b.id))
      .map((m) => m.id);
    expect(seen).toEqual(expected);
  });

  /** Every page of one filter. */
  async function walk(filter: Parameters<AppServices['transactionQuery']['list']>[0]): Promise<TransactionPage[]> {
    const pages: TransactionPage[] = [];
    let cursor: TransactionPage['nextCursor'] = null;
    do {
      const page: TransactionPage = await s.transactionQuery.list(filter, cursor ?? undefined);
      pages.push(page);
      cursor = page.nextCursor;
    } while (cursor !== null);
    return pages;
  }

  test.each([
    ['the plain list', {}],
    ['a search', { query: 'Food' }],
  ])('F1: %s never ends a page inside a day, so each day total is the whole day', async (_name, extra) => {
    const bank = await account('Bank', 'bank', 100000);
    for (let i = 0; i < 3; i++) await spend(bank, 100, { date: '2026-08-16' });
    for (let i = 0; i < 56; i++) await spend(bank, 1, { date: '2026-08-15' });
    for (let i = 0; i < 8; i++) await spend(bank, 10, { date: '2026-08-10' });
    const pages = await walk({ period: 'this', ...extra });
    // The first page holds all of the 56-row day, past its 50 rows.
    expect(pages.map((p) => p.rows.length)).toEqual([59, 8]);
    expect(pages[0].days.map((d) => [d.date, d.rows.length, d.spent])).toEqual([
      ['2026-08-16', 3, paise(30000)],
      ['2026-08-15', 56, paise(5600)],
    ]);
    expect(pages[1].days.map((d) => [d.date, d.spent])).toEqual([['2026-08-10', paise(8000)]]);
    expect(new Set(pages.flatMap((p) => p.rows.map((r) => r.id))).size).toBe(67);
  });

  test('F1: a day of many statements comes whole, and a day that ends the list leaves no next cursor', async () => {
    const bank = await account('Bank', 'bank', 100000);
    const one = unwrap(await s.transactions.get(await spend(bank, 1)));
    for (let i = 1; i < 600; i++) await transactionRepository(db).insert({ ...one, id: `bulk-${String(i).padStart(3, '0')}` });
    const page = await s.transactionQuery.list({ period: 'this' });
    expect(page.rows).toHaveLength(600);
    expect(new Set(page.rows.map((r) => r.id)).size).toBe(600);
    expect(page.days.map((d) => d.spent)).toEqual([paise(60000)]);
    expect(page.nextCursor).toBeNull();
  });

  test('a page that ends exactly at the last row has no next cursor', async () => {
    const bank = await account('Bank', 'bank', 100000);
    for (let i = 0; i < 50; i++) await spend(bank, 1 + i);
    const page = await s.transactionQuery.list({ period: 'this' });
    expect(page.rows).toHaveLength(50);
    expect(page.nextCursor).toBeNull();
  });

  test('a 1-character query is ignored; 2 characters filter', async () => {
    const bank = await account('Bank', 'bank', 100000);
    await spend(bank, 100, { payeeName: 'Dmart' });
    await spend(bank, 200, { payeeName: 'Zomato' });
    const plain = await s.transactionQuery.list({ period: 'this' });
    const one = await s.transactionQuery.list({ period: 'this', query: 'd' });
    const blank = await s.transactionQuery.list({ period: 'this', query: '   ' });
    const two = await s.transactionQuery.list({ period: 'this', query: 'dm' });
    expect(one.rows).toHaveLength(plain.rows.length);
    expect(blank.rows).toHaveLength(plain.rows.length);
    expect(two.rows).toHaveLength(1);
    expect((await s.transactionQuery.summary({ period: 'this', query: 'dm' })).spent).toBe(paise(10000));
  });

  test('a masked Received amount never matches a digit search; its text still does; totals stay exact (D-05c, D-05e)', async () => {
    const bank = await account('Bank', 'bank', 1000);
    const secret = await account('Secret', 'bank', 0, true);
    unwrap(
      await s.transactions.record({
        chip: 'Received',
        amount: paise(34050),
        date: '2026-08-16',
        accountId: secret,
        categoryId: (await named('Salary')).id,
        payeeName: 'Employer',
      }),
    );
    await spend(bank, 340);
    const digits = await s.transactionQuery.list({ period: 'this', query: '340' });
    expect(digits.rows.map((r) => r.kind)).toEqual(['out']);
    const text = await s.transactionQuery.list({ period: 'this', query: 'employer' });
    expect(text.rows.map((r) => r.kind)).toEqual(['in']);
    // The total is exact and visible even though the amount is masked.
    expect((await s.transactionQuery.summary({ period: 'this' })).received).toBe(paise(34050));
    // A search total is exact too: the masked row still counts when its text matches.
    expect((await s.transactionQuery.summary({ period: 'this', query: 'employer' })).received).toBe(paise(34050));
  });

  test('Hide all masks every Received amount in search; Spent amounts stay searchable', async () => {
    const bank = await account('Bank', 'bank', 1000);
    unwrap(
      await s.transactions.record({
        chip: 'Received',
        amount: paise(77700),
        date: '2026-08-16',
        accountId: bank,
        categoryId: (await named('Salary')).id,
      }),
    );
    await spend(bank, 777);
    expect((await s.transactionQuery.list({ period: 'this', query: '777' })).rows.map((r) => r.kind).sort()).toEqual(['in', 'out']);
    unwrap(await s.preferences.setHideAll(true));
    expect((await s.transactionQuery.list({ period: 'this', query: '777' })).rows.map((r) => r.kind)).toEqual(['out']);
  });

  test('an archived account hides the rows that touch only archived accounts; includeArchived and an account filter show them', async () => {
    const old = await account('Old', 'bank', 0);
    const bank = await account('Bank', 'bank', 5000);
    unwrap(await s.transactions.record({ chip: 'Moved', amount: paise(100000), date: '2026-08-16', accountId: bank, destinationAccountId: old }));
    await spend(old, 100, { payeeName: 'Gone' });
    unwrap(await s.transactions.record({ chip: 'Moved', amount: paise(90000), date: '2026-08-16', accountId: old, destinationAccountId: bank }));
    expect(unwrap(await s.accounts.archive(old))).toEqual({ kind: 'archived' });
    const hidden = await s.transactionQuery.list({ period: 'this' });
    // The two moves also touch Bank, so they stay; the Spent from Old goes.
    expect(hidden.rows.map((r) => r.kind).sort()).toEqual(['move', 'move']);
    const shown = await s.transactionQuery.list({ period: 'this', includeArchived: true });
    expect(shown.rows).toHaveLength(3);
    const detail = await s.transactionQuery.list({ period: 'this', accountId: old });
    expect(detail.rows).toHaveLength(3);
  });

  test('Home first-use decision (summary count over all time): empty, start rows only, one real row, archived-only rows', async () => {
    const firstUse = async () => (await s.transactionQuery.summary({ period: 'all' })).count === 0;
    expect(await firstUse()).toBe(true);
    const old = await account('Old', 'bank', 0);
    const start = await account('Seed', 'bank', 5000);
    expect(start).toBeTruthy();
    expect(await firstUse()).toBe(true); // an opening balance is a `start` row, not an entry
    unwrap(await s.transactions.record({ chip: 'Received', amount: paise(100), date: '2026-08-16', accountId: old, categoryId: (await named('Salary')).id }));
    expect(await firstUse()).toBe(false);
    await spend(old, 1); // back to a zero balance, so the account can be archived
    expect(unwrap(await s.accounts.archive(old))).toEqual({ kind: 'archived' });
    expect(await firstUse()).toBe(true); // rows that touch only archived accounts are hidden
    const bank = await account('Bank', 'bank', 1000);
    await spend(bank, 1);
    expect(await firstUse()).toBe(false);
  });

  test('hasAny matches the Home first-use decision: empty, start rows only, one real row, archived-only rows, a row that names a live account', async () => {
    const expected = async () => (await s.transactionQuery.summary({ period: 'all' })).count > 0;
    expect(await s.transactionQuery.hasAny()).toBe(false);
    const old = await account('Old', 'bank', 0);
    const bank = await account('Bank', 'bank', 1000);
    expect(await s.transactionQuery.hasAny()).toBe(false); // opening balances are `start` rows
    unwrap(await s.transactions.record({ chip: 'Received', amount: paise(100), date: '2026-08-16', accountId: old, categoryId: (await named('Salary')).id }));
    expect(await s.transactionQuery.hasAny()).toBe(true);
    expect(await s.transactionQuery.hasAny()).toBe(await expected());
    await spend(old, 1);
    expect(unwrap(await s.accounts.archive(old))).toEqual({ kind: 'archived' });
    expect(await s.transactionQuery.hasAny()).toBe(false); // both rows touch only the archived account
    expect(await s.transactionQuery.hasAny()).toBe(await expected());
    await spend(bank, 1);
    expect(await s.transactionQuery.hasAny()).toBe(true);
    expect(await s.transactionQuery.hasAny()).toBe(await expected());
  });

  test('dataVersion is stable while nothing is written and rises with every committed write (Task 30: reload only on change)', async () => {
    const bank = await account('Bank', 'bank', 100000);
    const before = await s.transactionQuery.dataVersion();
    expect(await s.transactionQuery.dataVersion()).toBe(before);
    await s.transactionQuery.list({ period: 'this' });
    await s.transactionQuery.summary({ period: 'this' });
    expect(await s.transactionQuery.dataVersion()).toBe(before);
    await spend(bank, 10);
    expect(await s.transactionQuery.dataVersion()).toBeGreaterThan(before);
  });

  test('G-61: recentForAccount skips the start row and caps at 12, newest first', async () => {
    const bank = await account('Bank', 'bank', 100000);
    const ids: string[] = [];
    for (let i = 0; i < 15; i++) ids.push(await spend(bank, 1 + i, { date: `2026-08-${String(1 + i).padStart(2, '0')}` }));
    const recent = await s.transactionQuery.recentForAccount(bank, 12);
    expect(recent).toHaveLength(12);
    expect(recent.some((r) => r.kind === 'start')).toBe(false);
    expect(recent.map((r) => r.id)).toEqual(ids.slice(3).reverse());
    // With fewer than 12 rows it returns them all, still without the start row.
    const other = await account('Other', 'cash', 500);
    await spend(other, 5);
    const few = await s.transactionQuery.recentForAccount(other, 12);
    expect(few.map((r) => r.kind)).toEqual(['out']);
  });

  test('BD-41: defaultAccount is the last used for that chip, else the first asset account', async () => {
    const bank = await account('Bank', 'bank', 100000);
    const cash = await account('Cash', 'cash', 5000);
    // No entries yet: the first asset account in display order.
    expect(await s.transactionQuery.defaultAccount('Spent')).toBe(bank);
    expect(await s.transactionQuery.defaultAccount('Received')).toBe(bank);
    expect(await s.transactionQuery.defaultAccount('Moved')).toBe(bank);
    await spend(cash, 100);
    expect(await s.transactionQuery.defaultAccount('Spent')).toBe(cash);
    // Another chip is not affected.
    expect(await s.transactionQuery.defaultAccount('Received')).toBe(bank);
    unwrap(
      await s.transactions.record({ chip: 'Received', amount: paise(1000), date: '2026-08-16', accountId: cash, categoryId: (await named('Salary')).id }),
    );
    expect(await s.transactionQuery.defaultAccount('Received')).toBe(cash);
    unwrap(await s.transactions.record({ chip: 'Moved', amount: paise(1000), date: '2026-08-16', accountId: cash, destinationAccountId: bank }));
    expect(await s.transactionQuery.defaultAccount('Moved')).toBe(cash);
  });

  test('defaultAccount falls back when the last-used account is archived, and is null with no asset account', async () => {
    expect(await s.transactionQuery.defaultAccount('Spent')).toBeNull();
    const bank = await account('Bank', 'bank', 100000);
    const old = await account('Old', 'cash', 0);
    unwrap(await s.transactions.record({ chip: 'Moved', amount: paise(100), date: '2026-08-16', accountId: bank, destinationAccountId: old }));
    await spend(old, 1);
    expect(await s.transactionQuery.defaultAccount('Spent')).toBe(old);
    expect(unwrap(await s.accounts.archive(old))).toEqual({ kind: 'archived' });
    expect(await s.transactionQuery.defaultAccount('Spent')).toBe(bank);
  });

  test('quickCategories: the most used category in the last 90 days comes first, then the prototype groups', async () => {
    const bank = await account('Bank', 'bank', 100000);
    const transport = await named('Transport');
    const eating = await named('Eating Out');
    const record = async (categoryId: string, date: string) =>
      unwrap(await s.transactions.record({ chip: 'Spent', amount: paise(100), date, accountId: bank, categoryId }));
    await record(eating.id, '2026-08-10');
    await record(transport.id, '2026-08-11');
    await record(transport.id, '2026-08-12');
    await record(transport.id, '2026-02-01'); // older than 90 days: not counted
    const ids = (await s.transactionQuery.quickCategories('out')).map((c) => c.id);
    expect(ids).toHaveLength(7);
    expect(ids.slice(0, 2)).toEqual([transport.id, eating.id]);
    expect(new Set(ids).size).toBe(7);
    // Received has its own list and never holds a spending category.
    const inIds = await s.transactionQuery.quickCategories('in');
    expect(inIds.every((c) => c.kind === 'in')).toBe(true);
  });

  test('the repository reads: recentCategoryUses(kind, since) and lastAccountForKind(kind)', async () => {
    const bank = await account('Bank', 'bank', 100000);
    const cash = await account('Cash', 'cash', 1000);
    await spend(bank, 10, { date: '2026-07-01' });
    await spend(cash, 20, { date: '2026-08-02' });
    const repo = transactionRepository(db);
    const uses = await repo.recentCategoryUses('out', '2026-07-15');
    expect(uses).toEqual([{ categoryId: (await food()).id, date: '2026-08-02' }]);
    expect(await repo.recentCategoryUses('in', '2026-01-01')).toEqual([]);
    expect(await repo.lastAccountForKind('out')).toBe(cash);
    expect(await repo.lastAccountForKind('in')).toBeNull();
  });

  test('BD-41: the last account is the most recently ENTERED row, not the latest dated, so a backdated entry counts', async () => {
    const bank = await account('Bank', 'bank', 100000);
    const cash = await account('Cash', 'cash', 5000);
    clock.set('2026-08-16T10:00:00+05:30');
    await spend(cash, 20, { date: '2026-08-15' });
    clock.set('2026-08-16T11:00:00+05:30');
    await spend(bank, 10, { date: '2026-07-01' }); // entered later, dated earlier
    expect(await transactionRepository(db).lastAccountForKind('out')).toBe(bank);
    expect(await s.transactionQuery.defaultAccount('Spent')).toBe(bank);
  });

  test("days list each day's rows in the same order as rows, for rows with one date and time (created_at, then id)", async () => {
    const bank = await account('Bank', 'bank', 100000);
    const made: { id: string }[] = [];
    for (let i = 0; i < 6; i++) {
      clock.set(`2026-08-16T12:00:0${i}+05:30`);
      made.push({ id: await spend(bank, 1 + i, { date: '2026-08-10', time: '09:00' }) });
    }
    const byCreated = [...made].reverse().map((m) => m.id); // newest entry first
    // The seeded ids must not already sort in that order, or the check proves nothing.
    expect(made.map((m) => m.id).sort().reverse()).not.toEqual(byCreated);
    const page = await s.transactionQuery.list({ period: 'this' });
    expect(page.rows.map((r) => r.id)).toEqual(byCreated);
    expect(page.days).toHaveLength(1);
    expect(page.days[0].rows.map((r) => r.id)).toEqual(byCreated);
  });

  test('kind out matches the domain rule isSpendRow on every stored kind, corrections included', async () => {
    const bank = await account('Bank', 'bank', 100000);
    const parent = await spend(bank, 100);
    const at = clock.nowTimestamp();
    const row = (over: Partial<Transaction>): Transaction => ({
      id: `fix-${Math.random().toString(16).slice(2)}`,
      kind: 'correction',
      amount: paise(500),
      date: '2026-08-16',
      time: null,
      fromAccountId: null,
      toAccountId: null,
      categoryId: null,
      payeeId: null,
      note: null,
      essential: null,
      repeating: null,
      backOfId: null,
      commitmentId: null,
      groupId: null,
      outsideLabel: null,
      excludeFromTypical: false,
      createdAt: at,
      updatedAt: at,
      ...over,
    });
    const repo = transactionRepository(db);
    await repo.insert(row({ fromAccountId: bank })); // a correction that took money out: a spend row
    await repo.insert(row({ toAccountId: bank })); // a correction into an asset: not a spend row
    await repo.insert(row({ kind: 'back', toAccountId: bank, backOfId: parent }));
    const stored = (await repo.listAll()).filter((t) => t.kind !== 'start');
    const page = await s.transactionQuery.list({ period: 'this', kind: 'out' });
    expect(page.rows.map((r) => r.id).sort()).toEqual(stored.filter(isSpendRow).map((r) => r.id).sort());
    expect(page.rows).toHaveLength(3);
  });

  test('the page query is parameterised: a hostile account id is bound, not run', async () => {
    const bank = await account('Bank', 'bank', 1000);
    await spend(bank, 10);
    const page = await s.transactionQuery.list({ period: 'all', accountId: "x'; DROP TABLE transactions; --" });
    expect(page.rows).toEqual([]);
    expect(await transactionRepository(db).listAll()).not.toHaveLength(0);
  });
  describe('getDetail (S-08)', () => {
    const backRow = (parent: Transaction, bank: AccountId, rupees: number, id: string): Transaction => ({
      ...parent,
      id,
      kind: 'back',
      amount: paise(rupees * 100),
      fromAccountId: null,
      toAccountId: bank,
      categoryId: null,
      payeeId: null,
      essential: null,
      repeating: null,
      backOfId: parent.id,
    });

    test('a missing id is null', async () => {
      expect(await s.transactionQuery.getDetail('nope')).toBeNull();
    });

    test('a row with a payee: the row, its payee name, and nothing linked', async () => {
      const bank = await account('Bank', 'bank', 100000);
      const id = await spend(bank, 340, { payeeName: 'Fresh Mart' });
      const d = (await s.transactionQuery.getDetail(id))!;
      expect(d.transaction.id).toBe(id);
      expect(d.payeeNames[id]).toBe('Fresh Mart');
      expect([d.parent, d.backs, d.group, d.cascade]).toEqual([null, [], [], []]);
    });

    test('the cascade is the set a delete removes: same ids, same order, over a group and its backs (one rule)', async () => {
      const bank = await account('Bank', 'bank', 100000);
      const parentId = await spend(bank, 1000, { payeeName: 'City Mall' });
      const repo = transactionRepository(db);
      const parent = { ...unwrap(await s.transactions.get(parentId)), groupId: 'g1' };
      await repo.update(parent);
      await repo.insert(backRow(parent, bank, 100, 'back-1'));
      await repo.insert(backRow(parent, bank, 200, 'back-2'));
      await repo.insert({ ...parent, id: 'sibling', backOfId: null });
      await repo.insert(backRow({ ...parent, id: 'sibling' }, bank, 50, 'sibling-back'));
      const detail = (await s.transactionQuery.getDetail(parentId))!;
      expect(detail.cascade.length).toBeGreaterThanOrEqual(3);
      const deleted = unwrap(await s.transactions.delete(parentId, true));
      expect(deleted.deletedIds[0]).toBe(parentId);
      expect(detail.cascade.map((t) => t.id)).toEqual(deleted.deletedIds.slice(1));
      expect(deleted.linkedDeleted).toBe(detail.cascade.length);
    });

    test('getDetail reads each row of the walk once and the payee names in one read', async () => {
      const bank = await account('Bank', 'bank', 100000);
      const parentId = await spend(bank, 1000, { payeeName: 'City Mall' });
      const parent = unwrap(await s.transactions.get(parentId));
      await transactionRepository(db).insert(backRow(parent, bank, 100, 'back-1'));
      await transactionRepository(db).insert(backRow(parent, bank, 200, 'back-2'));
      const counted = countingExecutor(db);
      const query = createTransactionQueryService({ db: counted.executor, clock });
      counted.reset();
      const d = (await query.getDetail(parentId))!;
      expect(d.backs.map((b) => b.id).sort()).toEqual(['back-1', 'back-2']);
      expect(d.payeeNames[parentId]).toBe('City Mall');
      // The root and its two backs are each asked for their backs once; nothing is read a second time.
      expect(counted.reads.filter((r) => /back_of_id = \?/.test(r.sql) && !/WHERE id = \?/.test(r.sql))).toHaveLength(3);
      expect(counted.reads.filter((r) => /FROM payees/.test(r.sql))).toHaveLength(1);
    });

    test('a parent lists its backs and the cascade a delete takes; a back lists its parent and no cascade', async () => {
      const bank = await account('Bank', 'bank', 100000);
      const parentId = await spend(bank, 1000, { payeeName: 'City Mall' });
      const parent = unwrap(await s.transactions.get(parentId));
      await transactionRepository(db).insert(backRow(parent, bank, 300, 'back-1'));
      await transactionRepository(db).insert(backRow(parent, bank, 200, 'back-2'));
      const d = (await s.transactionQuery.getDetail(parentId))!;
      expect(d.backs.map((b) => b.id).sort()).toEqual(['back-1', 'back-2']);
      expect(d.cascade.map((b) => b.id).sort()).toEqual(['back-1', 'back-2']);
      const b = (await s.transactionQuery.getDetail('back-1'))!;
      expect(b.parent?.id).toBe(parentId);
      expect(b.payeeNames[parentId]).toBe('City Mall');
      expect([b.backs, b.cascade]).toEqual([[], []]);
    });
  });

  describe('money back under its purchase (phase-3 Task 9, doc 04 §4, T-31)', () => {
    const buy = async (accountId: AccountId, categoryName: string, rupees: number, date: string, payeeName?: string) =>
      unwrap(
        await s.transactions.get(
          unwrap(
            await s.transactions.record({
              chip: 'Spent',
              amount: paise(rupees * 100),
              date,
              accountId,
              categoryId: (await named(categoryName)).id,
              ...(payeeName === undefined ? {} : { payeeName }),
            }),
          ),
        ),
      );
    const giveBack = async (parent: Transaction, accountId: AccountId, rupees: number, id: string, date = '2026-08-16') =>
      transactionRepository(db).insert({
        ...parent,
        id,
        date,
        time: null,
        kind: 'back',
        amount: paise(rupees * 100),
        fromAccountId: null,
        toAccountId: accountId,
        categoryId: null,
        payeeId: null,
        essential: null,
        repeating: null,
        backOfId: parent.id,
      });
    const seed = async () => {
      const bank = await account('Bank', 'bank', 100000);
      const meal = await buy(bank, 'Eating Out', 4000, '2026-08-10', 'Udupi Palace');
      await buy(bank, 'Food & Groceries', 700, '2026-08-11', 'Fresh Mart');
      await giveBack(meal, bank, 2000, 'back-meal');
      return { bank, meal, eatingOut: (await named('Eating Out')).id };
    };

    test('the category filter counts the money back: Eating Out nets 2,000 and nothing is Received', async () => {
      const { meal, eatingOut } = await seed();
      const summary = await s.transactionQuery.summary({ period: 'this', categoryId: eatingOut });
      expect(summary).toEqual({ count: 2, spent: 200000, cameBack: 200000, received: 0 });
      const page = await s.transactionQuery.list({ period: 'this', categoryId: eatingOut });
      expect(page.rows.map((r) => r.id)).toEqual(['back-meal', meal.id]);
      expect(page.rows[0].categoryId).toBeNull();
      expect(page.days[0].spent).toBe(-200000);
    });

    test("a back row's parentOf names the purchase's category and payee", async () => {
      const { eatingOut } = await seed();
      const page = await s.transactionQuery.list({ period: 'this' });
      expect(page.parentOf).toEqual({ 'back-meal': { categoryId: eatingOut, payeeName: 'Udupi Palace' } });
      expect(page.payeeNames['back-meal']).toBeUndefined();
    });

    test("the payee filter lists money back under its purchase's payee and nets it (prototype 4347, D-29)", async () => {
      const { meal } = await seed();
      const udupi = (await payeeRepository(db).findByNormalized('udupi palace'))!.id;
      const page = await s.transactionQuery.list({ period: 'this', payeeId: udupi });
      expect(page.rows.map((r) => r.id)).toEqual(['back-meal', meal.id]);
      expect(await s.transactionQuery.summary({ period: 'this', payeeId: udupi })).toEqual({ count: 2, spent: 200000, cameBack: 200000, received: 0 });
    });

    test("search finds a back by its purchase's payee and by its category", async () => {
      const { meal } = await seed();
      for (const query of ['Udupi', 'eating']) {
        const page = await s.transactionQuery.list({ period: 'this', query });
        expect(page.rows.map((r) => r.id)).toEqual(['back-meal', meal.id]);
        expect((await s.transactionQuery.summary({ period: 'this', query })).spent).toBe(200000);
        expect(page.parentOf['back-meal'].payeeName).toBe('Udupi Palace');
        expect(page.refunds[meal.id].cameBack).toBe(200000);
      }
    });

    test('a purchase with money back has its refund totals; one without has none', async () => {
      const { bank, meal } = await seed();
      const part = await s.transactionQuery.list({ period: 'this' });
      expect(part.refunds).toEqual({ [meal.id]: { cameBack: 200000, stillCounted: 200000, inFull: false, count: 1 } });
      await giveBack(meal, bank, 2000, 'back-rest');
      const full = await s.transactionQuery.list({ period: 'this' });
      expect(full.refunds).toEqual({ [meal.id]: { cameBack: 400000, stillCounted: 0, inFull: true, count: 2 } });
    });

    test('a purchase outside the period still resolves, and money back outside it still counts in the refund totals', async () => {
      const bank = await account('Bank', 'bank', 100000);
      const meal = await buy(bank, 'Eating Out', 4000, '2026-07-10', 'Udupi Palace');
      await giveBack(meal, bank, 2000, 'back-late');
      const eatingOut = (await named('Eating Out')).id;
      const now = await s.transactionQuery.list({ period: 'this', categoryId: eatingOut });
      expect(now.rows.map((r) => r.id)).toEqual(['back-late']);
      expect(now.parentOf).toEqual({ 'back-late': { categoryId: eatingOut, payeeName: 'Udupi Palace' } });
      expect(now.refunds).toEqual({});
      expect((await s.transactionQuery.list({ period: 'this', query: 'Udupi' })).rows.map((r) => r.id)).toEqual(['back-late']);
      const before = await s.transactionQuery.list({ period: 'last' });
      expect(before.rows.map((r) => r.id)).toEqual([meal.id]);
      expect(before.refunds[meal.id].cameBack).toBe(200000);
    });
  });
});

// ---------------------------------------------------------------------------------------------

describe('outsideLabels (phase-3 Task 11, EX-06, MT-5)', () => {
  let db: SqlDatabase;
  let s: AppServices;

  beforeEach(async () => {
    db = openNodeSqliteDatabase(':memory:');
    s = unwrap(await createServices({ db, clock: testClock(ANCHOR_TIMESTAMP), newId: seededIdGenerator('t11') }));
  });
  afterEach(async () => {
    await db.close();
  });

  const bankWith = async (rupees: number, name = 'Bank') =>
    unwrap(await s.accounts.create({ name, subtype: 'bank', openingBalance: paise(rupees * 100), isPrivate: false }));
  const move = async (from: AccountId, to: AccountId, rupees: number, outsideLabel: string, date = '2026-08-16') =>
    unwrap(
      await s.transactions.record({
        chip: 'Moved',
        amount: paise(rupees * 100),
        date,
        accountId: from,
        destinationAccountId: to,
        outsideLabel,
      }),
    );

  test('no Outside move gives no summary', async () => {
    const bank = await bankWith(100000);
    const cash = await bankWith(0, 'Second');
    unwrap(await s.transactions.record({ chip: 'Moved', amount: paise(100), date: '2026-08-16', accountId: bank, destinationAccountId: cash }));
    expect(await s.transactionQuery.outsideLabels()).toEqual([]);
  });

  test('T-28 then T-29: one "Mutual fund" summary, withdrawn, with no amount', async () => {
    const bank = await bankWith(100000);
    const out = await move(bank, SYSTEM_IDS.outside, 20000, 'Mutual fund', '2026-08-01');
    const put = await s.transactionQuery.outsideLabels();
    expect(put.map((x) => [x.label, x.putIn, x.withdrawn])).toEqual([['Mutual fund', 2000000, false]]);

    const back = await move(SYSTEM_IDS.outside, bank, 50000, 'Mutual fund', '2026-08-10');
    const after = await s.transactionQuery.outsideLabels();
    expect(after).toHaveLength(1);
    expect(after[0]).toMatchObject({ label: 'Mutual fund', putIn: null, withdrawn: true });
    expect(after[0].rows.map((r) => r.id)).toEqual([back, out]);
  });

  test('5,000 put in and 2,000 taken out leaves 3,000; each label stands alone', async () => {
    const bank = await bankWith(100000);
    await move(bank, SYSTEM_IDS.outside, 5000, 'Gold', '2026-08-01');
    await move(SYSTEM_IDS.outside, bank, 2000, 'gold', '2026-08-02');
    await move(bank, SYSTEM_IDS.outside, 700, 'Chit', '2026-08-03');
    const summaries = await s.transactionQuery.outsideLabels();
    expect(summaries.map((x) => [x.key, x.putIn])).toEqual([
      ['gold', 300000],
      ['chit', 70000],
    ]);
  });

  test('a move from an account archived since still appears', async () => {
    const old = await bankWith(5000, 'Old');
    const id = await move(old, SYSTEM_IDS.outside, 5000, 'Mutual fund');
    expect(unwrap(await s.accounts.archive(old)).kind).toBe('archived');
    const summaries = await s.transactionQuery.outsideLabels();
    expect(summaries.map((x) => x.rows.map((r) => r.id))).toEqual([[id]]);
  });

  test('listOutside is one read answered from the two account indexes', async () => {
    const counted = countingExecutor(db);
    await transactionRepository(counted.executor).listOutside();
    expect(counted.reads).toHaveLength(1);
    const { sql, params } = counted.reads[0];
    const plan = (await db.all<{ detail: string }>(`EXPLAIN QUERY PLAN ${sql}`, params)).map((r) => r.detail).join(' | ');
    expect(plan).toMatch(/SEARCH transactions USING INDEX idx_tx_account_date/);
    expect(plan).toMatch(/SEARCH transactions USING INDEX idx_tx_to_account_date/);
    expect(plan).not.toMatch(/SCAN transactions/);
  });
});
