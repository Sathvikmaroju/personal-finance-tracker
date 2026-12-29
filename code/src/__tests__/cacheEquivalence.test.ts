/** @jest-environment node */
/**
 * T-128: the rollup table is a discardable cache (doc 15). Every report output is the same with it as it ships, emptied,
 * and filled with wrong rows, on every dataset of the registry.
 */
import { createServices } from '../application/createServices';
import type { SqlDatabase } from '../data/sqlite/sqlDatabase';
import { ANCHOR_DATE, ANCHOR_TIMESTAMP, DATASET_SEED, testClock } from '../testfixtures/clock';
import { seededIdGenerator } from '../testfixtures/ids';
import { DATASETS } from '../testfixtures/registry';
import { reportSnapshot } from '../testfixtures/reportSnapshot';

/** Days before the first entry and after the anchor that get wrong rows too. */
const MARGIN_DAYS = 400;
/** One dataset: it loads through the real services, then takes three snapshots. */
const DATASET_TIMEOUT_MS = 120_000;

/**
 * A wrong row for every `period_start` a report could ask for (every day, so any month start day and any one-day range),
 * for all, each category and each account, at the current `canonical_version`.
 */
async function poisonRollups(db: SqlDatabase): Promise<void> {
  await db.run(
    `WITH RECURSIVE d(day) AS (
       SELECT date(MIN(date), ?) FROM transactions
       UNION ALL SELECT date(day, '+1 day') FROM d WHERE day < date(?, ?)
     ),
     s(scope, scope_id) AS (
       SELECT 'all', ''
       UNION ALL SELECT 'category', id FROM categories
       UNION ALL SELECT 'account', id FROM accounts
     )
     INSERT INTO monthly_rollups (canonical_version, period_start, scope, scope_id, spend_paise, income_paise, tx_count)
     SELECT app_meta.canonical_version, d.day, s.scope, s.scope_id, 999999999, 999999999, 999999
     FROM d, s, app_meta`,
    [`-${MARGIN_DAYS} days`, ANCHOR_DATE, `+${MARGIN_DAYS} days`],
  );
}

const rollupRows = async (db: SqlDatabase): Promise<number> =>
  (await db.get<{ n: number }>('SELECT COUNT(*) AS n FROM monthly_rollups'))!.n;

/** The calls whose output differs, so that a failure names them and not two large records. */
const changedCalls = (before: Record<string, string>, after: Record<string, string>): string[] =>
  [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((call) => before[call] !== after[call]);

describe('T-128: reports do not depend on the rollup table', () => {
  test.each(DATASETS)('$id', async ({ load }) => {
    const { db } = await load();
    try {
      // One service tree for all three, built first: a new start could tidy the table before a report read it.
      const services = await createServices({
        db,
        clock: testClock(ANCHOR_TIMESTAMP),
        newId: seededIdGenerator(`${DATASET_SEED}:T-128`),
      });
      if (!services.ok) throw new Error(`createServices failed with rule "${services.error.rule}"`);
      const asShipped = await reportSnapshot(services.value);

      await db.run('DELETE FROM monthly_rollups');
      expect(changedCalls(asShipped, await reportSnapshot(services.value))).toEqual([]);

      await poisonRollups(db);
      const poisoned = await rollupRows(db);
      expect(poisoned).toBeGreaterThan(2 * MARGIN_DAYS);
      expect(changedCalls(asShipped, await reportSnapshot(services.value))).toEqual([]);
      // Still there, so the last snapshot did read a poisoned database.
      expect(await rollupRows(db)).toBe(poisoned);
    } finally {
      await db.close();
    }
  }, DATASET_TIMEOUT_MS);
});
