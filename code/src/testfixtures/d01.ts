/** D-01 New user (doc 23): one bank account, 6 `out` rows over 3 days, no income. */
import { paise } from '../domain/money';
import { DATASET_SEED } from './clock';
import { buildManifest, uniformInt, type DatasetSpec, type GeneratedAccount, type GeneratedTransaction } from './dataset';
import { rngFromSeed } from './prng';

const DAYS = ['2026-08-14', '2026-08-15', '2026-08-16'];
const CATEGORIES = ['Food & Groceries', 'Eating Out', 'Transport'];

export function buildD01(seed: string = DATASET_SEED): DatasetSpec {
  const r = rngFromSeed(`${seed}:D-01`);
  const accounts: GeneratedAccount[] = [
    { name: 'Bank', subtype: 'bank', opening: paise(4500000), dueDay: null, openedOn: '2026-08-14' },
  ];
  const transactions: GeneratedTransaction[] = [];
  for (const date of DAYS) {
    for (let i = 0; i < 2; i++) {
      transactions.push({
        ref: `D-01#${transactions.length + 1}`,
        kind: 'out',
        // Rs 50 to Rs 1,500, right-skewed: the product of two uniforms.
        amount: paise((50 + Math.floor(1450 * r() * r())) * 100),
        date,
        from: 'Bank',
        to: null,
        category: CATEGORIES[uniformInt(r, 0, CATEGORIES.length - 1)],
        backOfRef: null,
      });
    }
  }
  return {
    id: 'D-01',
    idSeed: `${seed}:D-01:ids`,
    accounts,
    transactions,
    manifest: buildManifest('D-01', accounts, transactions),
  };
}
