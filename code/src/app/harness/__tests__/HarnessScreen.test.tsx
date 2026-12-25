/// <reference types="node" />
import { fireEvent, render, screen } from '@testing-library/react-native';
import { createServices, type AppServices } from '../../../application/createServices';
import { openNodeSqliteDatabase } from '../../../data/sqlite/nodeSqliteDatabase';
import type { Result } from '../../../domain/result';
import { ANCHOR_TIMESTAMP, testClock } from '../../../testfixtures/clock';
import { seededIdGenerator } from '../../../testfixtures/ids';
import { HarnessScreen } from '../HarnessScreen';

function unwrap<T>(r: Result<T>): T {
  if (!r.ok) throw new Error(`expected ok, got error rule "${r.error.rule}"`);
  return r.value;
}

async function realServices(): Promise<AppServices> {
  return unwrap(
    await createServices({
      db: openNodeSqliteDatabase(':memory:'),
      clock: testClock(ANCHOR_TIMESTAMP),
      newId: seededIdGenerator('harness'),
    }),
  );
}

describe('HarnessScreen', () => {
  it('records one transaction through the service and shows it read back', async () => {
    const services = await realServices();
    await render(<HarnessScreen services={services} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Record a test expense' }));
    expect(await screen.findByText('Read back: out ₹340.00 on 2026-08-16')).toBeOnTheScreen();
    expect(screen.getByText('Harness bank balance: ₹660.00')).toBeOnTheScreen();
  });

  it('reuses the Harness bank account on a second tap', async () => {
    const services = await realServices();
    await render(<HarnessScreen services={services} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Record a test expense' }));
    expect(await screen.findByText('Harness bank balance: ₹660.00')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Record a test expense' }));
    expect(await screen.findByText('Harness bank balance: ₹320.00')).toBeOnTheScreen();
    expect((await services.accounts.listActive()).filter((a) => a.name === 'Harness bank')).toHaveLength(1);
  });

  it('shows an error message and no read-back when a service call fails', async () => {
    const services = await realServices();
    // Keep every other category method; only list() returns nothing, so the harness finds no category.
    const failing: AppServices = { ...services, categories: { ...services.categories, list: async () => [] } };
    await render(<HarnessScreen services={failing} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Record a test expense' }));
    expect(await screen.findByRole('alert')).toBeOnTheScreen();
    expect(screen.queryByText(/Read back/)).toBeNull();
  });

  it('shows a plain message, not a crash, when a service call rejects', async () => {
    const services = await realServices();
    const rejecting: AppServices = { ...services, accounts: { ...services.accounts, listActive: () => Promise.reject(new Error('disk gone')) } };
    await render(<HarnessScreen services={rejecting} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Record a test expense' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('This could not be saved. Nothing was changed');
    expect(screen.queryByText(/disk gone/)).toBeNull();
    expect(screen.queryByText(/Read back/)).toBeNull();
    // the button works again after the failure
    expect(screen.getByRole('button', { name: 'Record a test expense' })).toBeEnabled();
  });
});
