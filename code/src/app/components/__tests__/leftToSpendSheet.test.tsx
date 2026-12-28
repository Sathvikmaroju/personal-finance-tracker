/// <reference types="node" />
import { fireEvent, render, screen } from '@testing-library/react-native';
import { createServices } from '../../../application/createServices';
import { openNodeSqliteDatabase } from '../../../data/sqlite/nodeSqliteDatabase';
import { paise } from '../../../domain/money';
import type { Result } from '../../../domain/result';
import { ANCHOR_TIMESTAMP, testClock } from '../../../testfixtures/clock';
import { seededIdGenerator } from '../../../testfixtures/ids';
import { ServicesProvider } from '../../ServicesContext';
import { ThemeProvider } from '../../theme/ThemeProvider';
import { LeftToSpendSheet } from '../LeftToSpendSheet';

// The real sheet unmounts nothing we could see once closed: this one always shows what it is given.
jest.mock('../BottomSheet', () => ({
  BottomSheet: ({ title, children }: { title: string; children: unknown }) => {
    const { createElement } = require('react');
    const { Text, View } = require('react-native');
    return createElement(View, null, createElement(Text, { accessibilityRole: 'header' }, title), children);
  },
}));

jest.setTimeout(60000);

function unwrap<T>(r: Result<T>): T {
  if (!r.ok) throw new Error(`expected ok, got "${r.error.rule}"`);
  return r.value;
}

it('holds no figure and is back on the maths once it closes, so a reopening never shows older ones', async () => {
  const s = unwrap(
    await createServices({ db: openNodeSqliteDatabase(':memory:'), clock: testClock(ANCHOR_TIMESTAMP), newId: seededIdGenerator('sheet') }),
  );
  const bank = unwrap(await s.accounts.create({ name: 'Bank', subtype: 'bank', openingBalance: paise(4250000) }));
  const category = (await s.categories.list({ kind: 'out' }))[0]!;
  unwrap(
    await s.commitments.create({
      name: 'Rent',
      kind: 'out',
      categoryId: category.id,
      accountId: bank,
      expected: paise(1000000),
      cadence: 'monthly',
      nextDue: '2026-08-25',
    }),
  );
  const sheet = (visible: boolean) => (
    <ThemeProvider>
      <ServicesProvider services={s}>
        <LeftToSpendSheet visible={visible} onClose={() => {}} />
      </ServicesProvider>
    </ThemeProvider>
  );
  const view = await render(sheet(true));
  await fireEvent.press(await screen.findByRole('button', { name: /^Bills still to come/ }));
  expect(await screen.findByLabelText('Rent \u00B7 due 25 Aug, ₹10,000')).toBeOnTheScreen();

  await view.rerender(sheet(false));

  expect(screen.queryByLabelText(/Rent/)).toBeNull();
  expect(screen.queryByText(/₹/)).toBeNull();
  expect(screen.getByRole('header', { name: 'Left to spend' })).toBeOnTheScreen();
});
