/**
 * The bills, second card and limits that the plan read gate adds to D-14 (Phase 5 Task 28; moved here in Task 28b so
 * that `perf/plan.perf.tsx` and the bill-read characterization test use one set). Everything is written through the
 * services, in this order, so the ids come from the caller's generator.
 *
 * The bills are created with the clock at the dataset's first month and anchored there, so every derived date since then
 * is resolved (M8). The back-dated writes run while later transactions exist, so BD-75 stores some matches.
 *
 * Test-only.
 */
import type { AppServices } from '../application/createServices';
import type { AccountId, CategoryId, CommitmentId, TransactionId } from '../domain/entities';
import { paise } from '../domain/money';
import type { Result } from '../domain/result';
import { ANCHOR_TIMESTAMP, type testClock } from './clock';
import type { LoadedD14 } from './d14';

/** The first day of D-14's first month. */
const DATASET_START = '2025-07-01T12:00:00+05:30';

export interface D14Bills {
  /** Rent, Broadband, Electricity, Groceries, Video streaming, Card payment, Insurance. */
  billIds: CommitmentId[];
  secondCardId: AccountId;
  /** The transaction of Rent's latest paid date. */
  billedTransaction: TransactionId;
  limitedCategory: CategoryId;
}

function unwrap<T>(r: Result<T>): T {
  if (!r.ok) throw new Error(`D-14 bills: expected ok, got error rule "${r.error.rule}"`);
  return r.value;
}

/** Seven bills, a second card with a due day and one spend on it, and three limits. `clock` ends at the anchor. */
export async function addD14Bills(
  data: LoadedD14,
  services: AppServices,
  clock: ReturnType<typeof testClock>,
): Promise<D14Bills> {
  const { accountIds, categoryIds } = data;
  const category = (name: string) => categoryIds[name]!;
  clock.set(DATASET_START);
  const secondCard = unwrap(
    await services.accounts.create({ name: 'Second card', subtype: 'card', openingBalance: paise(0), dueDay: 5 }),
  );
  const spends = (name: string, rupees: number, nextDue: string, categoryName: string, payeeName?: string) => ({
    name,
    kind: 'out' as const,
    categoryId: category(categoryName),
    expected: paise(rupees * 100),
    cadence: 'monthly' as const,
    nextDue,
    accountId: accountIds.Bank,
    ...(payeeName === undefined ? {} : { payeeName }),
  });
  const bills = [
    spends('Rent', 22000, '2025-07-03', 'Home & Rent', 'Landlord'),
    spends('Broadband', 599, '2025-07-12', 'Bills & Utilities', 'Broadband'),
    spends('Electricity', 2200, '2025-07-10', 'Bills & Utilities'),
    // No payee, on the category with the most rows of the dataset.
    spends('Groceries', 600, '2025-07-08', 'Food & Groceries'),
    { ...spends('Video streaming', 649, '2025-07-15', 'Subscriptions', 'Video Streaming'), accountId: accountIds.Card },
    {
      name: 'Card payment',
      kind: 'move' as const,
      toAccountId: accountIds.Card,
      expected: paise(1300000),
      cadence: 'monthly' as const,
      nextDue: '2025-07-20',
      accountId: accountIds.Bank,
    },
    { ...spends('Insurance', 1200, '2025-07-25', 'Health'), cadence: 'annual' as const },
  ];
  const billIds: CommitmentId[] = [];
  for (const bill of bills) billIds.push(unwrap(await services.commitments.create(bill)));
  clock.set(ANCHOR_TIMESTAMP);
  unwrap(
    await services.transactions.record({
      chip: 'Spent',
      amount: paise(150000),
      date: '2026-08-10',
      accountId: secondCard,
      categoryId: category('Shopping'),
    }),
  );
  for (const [name, rupees] of [
    ['Food & Groceries', 30000],
    ['Eating Out', 6000],
    ['Transport', 4000],
  ] as const) {
    unwrap(await services.limits.create(category(name), paise(rupees * 100)));
  }
  const rent = (await services.commitments.detail(billIds[0]!))!;
  return {
    billIds,
    secondCardId: secondCard,
    billedTransaction: rent.matched[0]!.transactionId!,
    limitedCategory: category('Food & Groceries'),
  };
}
