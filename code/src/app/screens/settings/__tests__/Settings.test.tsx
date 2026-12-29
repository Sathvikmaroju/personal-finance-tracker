/// <reference types="node" />
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { AccessibilityInfo } from 'react-native';
import { createServices, type AppServices } from '../../../../application/createServices';
import { openNodeSqliteDatabase } from '../../../../data/sqlite/nodeSqliteDatabase';
import type { Result } from '../../../../domain/result';
import { ANCHOR_TIMESTAMP, testClock } from '../../../../testfixtures/clock';
import { seededIdGenerator } from '../../../../testfixtures/ids';
import { paise } from '../../../../domain/money';
import { ToastHost } from '../../../components/ToastHost';
import { ServicesProvider } from '../../../ServicesContext';
import { ThemeProvider } from '../../../theme/ThemeProvider';
import { SettingsScreen } from '../SettingsScreen';
import { LOAD_FAILED } from '../../../components/ScreenParts';

import { SKELETON_DELAY_MS } from '../../../viewmodels/screenState';
// The documented Jest mock for safe-area-context (it has no native module under Jest).
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);

/** Settings (phase-2 Task 40; S-19, BD-36, D-14). */

function unwrap<T>(r: Result<T>): T {
  if (!r.ok) throw new Error(`expected ok, got error rule "${r.error.rule}"`);
  return r.value;
}

let services: AppServices;
const navigation = { navigate: jest.fn(), goBack: jest.fn(), addListener: jest.fn(() => () => {}), setOptions: jest.fn() };

beforeEach(async () => {
  navigation.navigate.mockReset();
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
  services = unwrap(
    await createServices({
      db: openNodeSqliteDatabase(':memory:'),
      clock: testClock(ANCHOR_TIMESTAMP),
      newId: seededIdGenerator('settings-screen'),
    }),
  );
});
afterEach(() => jest.restoreAllMocks());

const renderScreen = (s: AppServices = services) =>
  render(
    <ThemeProvider>
      <ServicesProvider services={s}>
        <ToastHost>
          <SettingsScreen navigation={navigation as never} route={{ key: 's', name: 'Settings' } as never} />
        </ToastHost>
      </ServicesProvider>
    </ThemeProvider>,
  );

describe('SettingsScreen', () => {
  it('shows exactly the eight working rows with count subtitles, no rupee amount, and the closing note', async () => {
    const view = await renderScreen();
    const accountCount = (await services.accounts.listActive()).length;
    const categoryCount = (await services.categories.list()).length;
    await screen.findByText(`${accountCount} accounts`);
    expect(screen.getByRole('button', { name: `Account set-up, ${accountCount} accounts` })).toBeTruthy();
    expect(screen.getByRole('button', { name: `Categories, ${categoryCount} categories` })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Getting started, Replay the first-run setup' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Balance check, Compare an account with what is really there' })).toBeTruthy();
    expect(screen.getAllByRole('button')).toHaveLength(8);
    expect(screen.getByRole('button', { name: 'Your data, Backup, export, erase' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Regular bills, 0 bills' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Spending limits, 0 limits' })).toBeTruthy();
    expect(screen.getByText('Your money')).toBeTruthy();
    expect(screen.getByText('App')).toBeTruthy();
    expect(
      screen.getByText('Everything lives on this device. There is no account, no sync, and no bank connection.'),
    ).toBeTruthy();
    expect(JSON.stringify(view.toJSON())).not.toContain('₹');
  });

  it('leaves out the undecided rows (G-60 theme and paise, G-41 month start) and the later-phase rows', async () => {
    await renderScreen();
    await screen.findByText(/accounts$/);
    for (const text of [/paise/i, /theme/i, /month start/i, /Preferences/, /Hide all/]) {
      expect(screen.queryByText(text)).toBeNull();
    }
  });

  it('opens Account set-up and Categories by route name', async () => {
    await renderScreen();
    await screen.findByText(/accounts$/);
    await fireEvent.press(screen.getByRole('button', { name: /^Account set-up/ }));
    expect(navigation.navigate).toHaveBeenLastCalledWith('AccountSetup');
    await fireEvent.press(screen.getByRole('button', { name: /^Categories/ }));
    expect(navigation.navigate).toHaveBeenLastCalledWith('Categories');
  });

  it('counts bills and limits, "1 bill" and "1 limit" in the singular, and opens their lists (BD-07)', async () => {
    const account = unwrap(await services.accounts.create({ name: 'HDFC Bank', subtype: 'bank', openingBalance: paise(4250000) }));
    const [category] = await services.categories.list({ kind: 'out' });
    unwrap(
      await services.commitments.create({
        name: 'Rent',
        kind: 'out',
        categoryId: category!.id,
        accountId: account,
        expected: paise(1500000),
        cadence: 'monthly',
        nextDue: '2026-09-05',
      }),
    );
    unwrap(await services.limits.set(category!.id, paise(500000)));
    await renderScreen();
    await fireEvent.press(await screen.findByRole('button', { name: 'Regular bills, 1 bill' }));
    expect(navigation.navigate).toHaveBeenLastCalledWith('Commitments');
    await fireEvent.press(screen.getByRole('button', { name: 'Spending limits, 1 limit' }));
    expect(navigation.navigate).toHaveBeenLastCalledWith('Limits');
  });

  it('puts "Your data" first in "App" and opens it on the YourData route (Phase 7 brief §5.1)', async () => {
    await renderScreen();
    await screen.findByText(/accounts$/);
    const names = screen.getAllByRole('button').map((b) => b.props.accessibilityLabel as string);
    expect(names.slice(-3)).toEqual([
      'Your data, Backup, export, erase',
      'Getting started, Replay the first-run setup',
      'About, Version 1.0 · offline only',
    ]);
    await fireEvent.press(screen.getByRole('button', { name: /^Your data/ }));
    expect(navigation.navigate).toHaveBeenLastCalledWith('YourData');
  });

  it('opens Getting started on the Onboarding route (BD-36, S-31)', async () => {
    await renderScreen();
    await screen.findByText(/accounts$/);
    await fireEvent.press(screen.getByRole('button', { name: /^Getting started/ }));
    expect(navigation.navigate).toHaveBeenLastCalledWith('Onboarding');
  });

  const openChooser = async () => {
    await renderScreen();
    await fireEvent.press(await screen.findByRole('button', { name: /^Balance check/ }));
    expect(await screen.findByRole('header', { name: 'Check which account?' })).toBeTruthy();
  };

  it('opens a chooser of the active user accounts, with their type and no balance (BD-36, P2-02)', async () => {
    unwrap(await services.accounts.create({ name: 'HDFC Bank', subtype: 'bank', openingBalance: paise(4250000) }));
    unwrap(await services.accounts.create({ name: 'Secret', subtype: 'cash', openingBalance: paise(100), isPrivate: true }));
    const old = unwrap(await services.accounts.create({ name: 'Old bank', subtype: 'bank', openingBalance: paise(0) }));
    unwrap(await services.accounts.archive(old));
    await openChooser();

    expect(await screen.findByRole('button', { name: 'HDFC Bank, Bank account' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Secret, Cash' })).toBeTruthy();
    expect(screen.queryByText('Old bank')).toBeNull();
    expect(screen.queryByText(/Somewhere else/)).toBeNull();
    expect(screen.queryByText(/₹/)).toBeNull();
  });

  it('opens the balance-check sheet for the picked account, and again for another one', async () => {
    unwrap(await services.accounts.create({ name: 'HDFC Bank', subtype: 'bank', openingBalance: paise(4250000) }));
    unwrap(await services.accounts.create({ name: 'Cash', subtype: 'cash', openingBalance: paise(100) }));
    await openChooser();
    await fireEvent.press(await screen.findByRole('button', { name: /^HDFC Bank/ }));
    expect(await screen.findByRole('header', { name: 'Check HDFC Bank' })).toBeTruthy();
    expect(screen.queryByRole('header', { name: 'Check which account?' })).toBeNull();
    await fireEvent.changeText(await screen.findByLabelText('Actual amount counted'), '12');
    await fireEvent.press(screen.getAllByRole('button', { name: 'Close' })[0]!);
    await waitFor(() => expect(screen.queryByRole('header', { name: 'Check HDFC Bank' })).toBeNull());

    await fireEvent.press(screen.getByRole('button', { name: /^Balance check/ }));
    await fireEvent.press(await screen.findByRole('button', { name: /^Cash/ }));
    expect(await screen.findByRole('header', { name: 'Check Cash' })).toBeTruthy();
    expect((await screen.findByLabelText('Actual amount counted')).props.value).toBe('');
  });

  it('offers to add an account when the chooser has none', async () => {
    await openChooser();
    await fireEvent.press(await screen.findByRole('button', { name: 'Add an account' }));
    expect(navigation.navigate).toHaveBeenLastCalledWith('AccountEditor');
    expect(screen.queryByRole('header', { name: 'Check which account?' })).toBeNull();
  });

  it('shows Retry in the chooser when the account read rejects', async () => {
    const listUser = jest.fn().mockRejectedValueOnce(new Error('boom')).mockImplementation(services.accounts.listUser);
    await renderScreen({ ...services, accounts: { ...services.accounts, listUser } });
    listUser.mockReset().mockRejectedValueOnce(new Error('boom')).mockImplementation(services.accounts.listUser);
    await fireEvent.press(await screen.findByRole('button', { name: /^Balance check/ }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('button', { name: 'Add an account' })).toBeTruthy();
    expect(screen.queryByText(/boom/)).toBeNull();
  });

  it('shows a plain message with Retry when a read rejects, then recovers', async () => {
    const listActive = jest.fn().mockRejectedValueOnce(new Error('boom')).mockImplementation(services.accounts.listActive);
    await renderScreen({ ...services, accounts: { ...services.accounts, listActive } });
    await screen.findByText(LOAD_FAILED);
    expect(screen.queryByText(/boom/)).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(screen.queryByText(LOAD_FAILED)).toBeNull());
    await screen.findByText(/accounts$/);
  });
});

describe('SettingsScreen while loading', () => {
  afterEach(() => jest.useRealTimers());

  it('shows nothing for 300 ms, then a skeleton labelled "Loading"', async () => {
    jest.useFakeTimers();
    await renderScreen({ ...services, accounts: { ...services.accounts, listActive: () => new Promise<never>(() => {}) } });
    await act(() => jest.advanceTimersByTime(SKELETON_DELAY_MS - 1));
    expect(screen.queryByRole('progressbar')).toBeNull();
    await act(() => jest.advanceTimersByTime(1));
    expect(screen.getByRole('progressbar', { name: 'Loading' })).toBeOnTheScreen();
  });
});
