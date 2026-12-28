/** @jest-environment node */
/// <reference types="node" />
import { canonicalDump } from '../../data/dump';
import { buildD02 } from '../d02';
import { buildD05 } from '../d05';
import { buildD06 } from '../d06';
import { buildD08 } from '../d08';
import { buildD09 } from '../d09';
import { buildD10 } from '../d10';
import { buildD12 } from '../d12';
import type { DatasetSpec } from '../dataset';
import { sha256Hex } from '../hash';
import { loadDataset } from '../load';

jest.setTimeout(120000);

/**
 * Pinned after inspecting the dump (phase-1 Task 11 step 5): 1216 generated rows, 4 accounts.
 * Re-pinned 2026-12-25 (phase-2 Task 9): the 14 default categories' icon changed from `tag` to the prototype key;
 * reverting those 14 cells reproduces the previous pin fe3758c5…7b8b exactly, so nothing else changed.
 * Re-pinned 2026-12-25 (phase-2 Task 11, BD-34, BD-45): system categories interest and not_recorded use their own
 * icons, and preferences gained onboarding_done (0); reverting those 3 cells reproduces 7efa6c04…c23a exactly.
 * Re-pinned 2026-12-25 (phase-2 Task 15): D-02 gained 25 payees; 752 rows name a payee (sum of times_used = 752).
 * Main thread rebuilt the pre-T15 dump from HEAD (= d8fe6bbc…3ea5) and compared: every other table identical;
 * all 1219 transactions identical apart from id, payee_id and back_of_id; every back still links to the same parent.
 * Re-pinned 2026-12-28 (phase-7 T03, every pin in this file): default categories have fixed ids, so bootstrap draws
 * 14 fewer ids from the seeded stream and every later id moved. With ids replaced by labels built from row content, each
 * dump equals the one before: links, names, amounts and counts are unchanged.
 */
const D02_DUMP_SHA256 = '48f3a1edb03b085e29053a46dc5db5c181e65bbb439eb258951ada51795b1617';

test('T-93: two builds give byte-identical dumps and identical balances', async () => {
  // T-93 needs two independent builds, so this file builds D-02 twice; the other D-02 files build it once.
  const a = await loadDataset(buildD02());
  const b = await loadDataset(buildD02());
  try {
    const [da, db2] = [await canonicalDump(a.db), await canonicalDump(b.db)];
    expect(da).toBe(db2);
    expect(sha256Hex(da)).toBe(D02_DUMP_SHA256);
    // D-02 payees (phase-2 Task 15): payees repeat (doc 23 requirement 4), and every payee's times_used equals the
    // rows that name it.
    const payees = await a.db.all<{ id: string; times_used: number }>('SELECT id, times_used FROM payees');
    expect(payees.length).toBeGreaterThan(0);
    expect(Math.max(...payees.map((p) => p.times_used))).toBeGreaterThan(1);
    expect(
      await a.db.all('SELECT p.id FROM payees p WHERE p.times_used <> (SELECT COUNT(*) FROM transactions t WHERE t.payee_id = p.id)'),
    ).toEqual([]);
    const spec = buildD02();
    for (const name of Object.keys(spec.manifest.balancesByAccount)) {
      expect(await a.services.accounts.balance(a.accountIds[name])).toEqual(
        await b.services.accounts.balance(b.accountIds[name]),
      );
    }
  } finally {
    await a.db.close();
    await b.db.close();
  }
});

/**
 * Pinned after reading each dump (phase-3 Task 21): row counts per table, and balances in paise (equal to the manifest).
 * All three also have 16 categories, 1 preferences row and 1 app_meta row; a table not named has no rows.
 *
 * D-06: 5 accounts (3 + 2 system), 17 payees, 393 transactions (312 out, 12 in, 30 move, 36 back, 3 start).
 *   Bank 89316800, Card A 250000 (in credit), Card B -458300.
 */
const D06_DUMP_SHA256 = '7a4485fd15790839c8489eff490dc44aa1969cc91e2af0e8e6b455e8f4af8894';
/**
 * D-08: 4 accounts (2 + 2 system), 1 payee, 1003 transactions (924 out, 12 in, 53 move, 12 correction, 2 start),
 *   16 balance_checks (12 Cash corrected, 4 Bank matched). Bank 25812900, Cash 113400.
 */
const D08_DUMP_SHA256 = 'cebba9ee97037a28595510acaf66a29d7a5e12ef0202ac638acf8bc382cfe0d0';
/**
 * D-10: 11 accounts (9 + 2 system), 477 transactions (372 out, 6 in, 92 move, 7 start).
 *   Salary bank 39881300, Joint bank 8193200, Old bank 4661500, Cash 4448900, UPI wallet A 3176600,
 *   UPI wallet B 2288700, Savings 13000000, Card A -451600, Card B -566200.
 */
const D10_DUMP_SHA256 = 'bd3bc7c2c85e938423b0c4cb7a62284a900eb84e68b691b9fea94b538e9c9a92';

/**
 * Pinned after reading each dump again (phase-4 Task 23): the cross-check of the pins in d05, d09 and d12.test.ts, row
 * counts per table and balances in paise (equal to the manifest). All three also have 16 categories, 1 preferences row
 * and 1 app_meta row; a table not named has no rows.
 *
 * D-05: 4 accounts (2 + 2 system), 6 payees, 842 transactions (774 out, 30 in, 36 move, 2 start).
 *   Bank 95826900, Cash 27900.
 */
const D05_DUMP_SHA256 = 'c888f9f2282a6791577e776fd3d37d3e236805ac078f787d8c8850cfbd865035';
/**
 * D-09: 6 accounts (4 + 2 system), 25 payees, 1188 transactions (1070 out, 14 in, 67 move, 34 back, 3 start).
 *   Bank 68690100, Card 101500 (in credit), Cash 1482100, UPI wallet 1205900.
 */
const D09_DUMP_SHA256 = '1dfe8d4f8887a26c7c16dd54ea8328eb6d3b8304d23c4ccdad599df379205ab2';
/**
 * D-12 base: 6 accounts (4 + 2 system), 25 payees, 1147 transactions (1061 out, 13 in, 63 move, 7 back, 3 start).
 *   Bank 60567100, Card -700500, Cash 160600, UPI wallet 916200.
 */
const D12_BASE_DUMP_SHA256 = '7c0b53b27bb0eb3fc850e0260b58ef03c123bbb7928fce555b628a5565f11d15';

test.each<[string, () => DatasetSpec, string]>([
  ['D-05', () => buildD05(), D05_DUMP_SHA256],
  ['D-06', buildD06, D06_DUMP_SHA256],
  ['D-08', buildD08, D08_DUMP_SHA256],
  ['D-09', () => buildD09(), D09_DUMP_SHA256],
  ['D-10', () => buildD10(), D10_DUMP_SHA256],
  ['D-12 base', () => buildD12().base, D12_BASE_DUMP_SHA256],
])('T-93: two builds of %s give byte-identical dumps, the pinned hash and identical balances', async (_id, build, pin) => {
  const spec = build();
  const a = await loadDataset(spec);
  const b = await loadDataset(build());
  try {
    const da = await canonicalDump(a.db);
    expect(await canonicalDump(b.db)).toBe(da);
    expect(sha256Hex(da)).toBe(pin);
    for (const name of Object.keys(spec.manifest.balancesByAccount)) {
      const balance = await a.services.accounts.balance(a.accountIds[name]);
      expect(balance).toEqual({ ok: true, value: spec.manifest.balancesByAccount[name] });
      expect(await b.services.accounts.balance(b.accountIds[name])).toEqual(balance);
    }
  } finally {
    await a.db.close();
    await b.db.close();
  }
});
