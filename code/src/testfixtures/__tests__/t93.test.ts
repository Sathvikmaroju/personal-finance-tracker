/** @jest-environment node */
/// <reference types="node" />
import { canonicalDump } from '../../data/dump';
import { buildD02 } from '../d02';
import { sha256Hex } from '../hash';
import { loadDataset } from '../load';

jest.setTimeout(120000);

/**
 * Pinned after inspecting the dump (phase-1 Task 11 step 5): 1216 generated rows, 4 accounts.
 * Re-pinned 2026-12-25 (phase-2 Task 9): the 14 default categories' icon changed from `tag` to the prototype key;
 * reverting those 14 cells reproduces the previous pin fe3758c5…7b8b exactly, so nothing else changed.
 */
const D02_DUMP_SHA256 = '7efa6c04a95c50f551bfc28a2d659a323d24a7f29dbe440cc46515074f7dc23a';

test('T-93: two builds give byte-identical dumps and identical balances', async () => {
  // T-93 needs two independent builds, so this file builds D-02 twice; the other D-02 files build it once.
  const a = await loadDataset(buildD02());
  const b = await loadDataset(buildD02());
  try {
    const [da, db2] = [await canonicalDump(a.db), await canonicalDump(b.db)];
    expect(da).toBe(db2);
    expect(sha256Hex(da)).toBe(D02_DUMP_SHA256);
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
