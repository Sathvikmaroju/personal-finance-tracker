/** @jest-environment node */
/// <reference types="node" />
import { canonicalDump } from '../../data/dump';
import { buildD02 } from '../d02';
import { sha256Hex } from '../hash';
import { loadDataset } from '../load';

jest.setTimeout(120000);

/** Pinned after inspecting the dump (phase-1 Task 11 step 5): 1216 generated rows, 4 accounts. */
const D02_DUMP_SHA256 = 'fe3758c5a301d3e8afc5730065d5cbd95366e9ed0ef26883e3d5e295186f7b8b';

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
