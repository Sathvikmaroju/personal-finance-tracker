import { act, render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';
import { createServices, type AppServices } from '../../application/createServices';
import { openNodeSqliteDatabase } from '../../data/sqlite/nodeSqliteDatabase';
import { paise } from '../../domain/money';
import type { Result } from '../../domain/result';
import { ANCHOR_TIMESTAMP, testClock } from '../../testfixtures/clock';
import { seededIdGenerator } from '../../testfixtures/ids';
import { ServicesProvider, useServices, useWriteTick } from '../ServicesContext';

function unwrap<T>(r: Result<T>): T {
  if (!r.ok) throw new Error(`expected ok, got error rule "${r.error.rule}"`);
  return r.value;
}

describe('the write tick for bills, limits and the buffer (Phase 5)', () => {
  it('every bill, limit and buffer write bumps the tick; reads and refused writes do not', async () => {
    const db = openNodeSqliteDatabase(':memory:');
    const s = unwrap(await createServices({ db, clock: testClock(ANCHOR_TIMESTAMP), newId: seededIdGenerator('pf-tracker-v1:p5-tick') }));
    const bank = unwrap(await s.accounts.create({ name: 'Bank', subtype: 'bank', openingBalance: paise(10_000_000) }));
    const categories = await s.categories.list();
    const rent = categories.find((c) => c.name === 'Home & Rent')!.id;
    const eating = categories.find((c) => c.name === 'Eating Out')!.id;
    const shopping = categories.find((c) => c.name === 'Shopping')!.id;
    const today = s.clock.today();
    let observed: AppServices | null = null;
    function Probe() {
      observed = useServices();
      return <Text>{`tick ${useWriteTick()}`}</Text>;
    }
    await render(
      <ServicesProvider services={s}>
        <Probe />
      </ServicesProvider>,
    );
    let tick = 0;
    const bumped = async () => {
      tick += 1;
      expect(await screen.findByText(`tick ${tick}`)).toBeOnTheScreen();
    };
    expect(screen.getByText('tick 0')).toBeOnTheScreen();
    const rentBill = { name: 'Rent', kind: 'out' as const, categoryId: rent, expected: paise(1_500_000), cadence: 'monthly' as const, nextDue: today };
    const id = unwrap(await observed!.commitments.create(rentBill));
    await bumped();
    unwrap(await observed!.commitments.update(id, { ...rentBill, name: 'House rent' }));
    await bumped();
    const paid = unwrap(
      await observed!.transactions.record({ chip: 'Spent', amount: paise(500_000), date: today, accountId: bank, categoryId: rent }),
    );
    await bumped();
    expect((await s.commitments.linkCandidates(id, today)).map((c) => c.id)).toContain(paid);
    unwrap(await observed!.commitments.link(id, today, paid));
    await bumped();
    const internet = unwrap(
      await observed!.commitments.create({ name: 'Internet', kind: 'out', categoryId: shopping, expected: paise(70_000), cadence: 'monthly', nextDue: today }),
    );
    await bumped();
    unwrap(await observed!.commitments.skip(internet, today));
    await bumped();
    unwrap(await observed!.commitments.setActive(id, false));
    await bumped();
    unwrap(await observed!.limits.create(eating, paise(500_000)));
    await bumped();
    unwrap(await observed!.limits.set(eating, paise(600_000)));
    await bumped();
    unwrap(await observed!.limits.remove(eating));
    await bumped();
    unwrap(await observed!.preferences.setBuffer(paise(200_000)));
    await bumped();
    await observed!.commitments.list();
    await observed!.limits.overview();
    expect((await observed!.limits.create(rent, paise(0))).ok).toBe(false);
    await act(async () => {});
    expect(screen.getByText(`tick ${tick}`)).toBeOnTheScreen();
    await db.close();
  });
});
