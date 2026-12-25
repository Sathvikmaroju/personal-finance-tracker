/// <reference types="node" />
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { createServices, type AppServices } from '../../../../application/createServices';
import { openNodeSqliteDatabase } from '../../../../data/sqlite/nodeSqliteDatabase';
import type { Result } from '../../../../domain/result';
import { ANCHOR_TIMESTAMP, testClock } from '../../../../testfixtures/clock';
import { seededIdGenerator } from '../../../../testfixtures/ids';
import { ServicesProvider } from '../../../ServicesContext';
import { ThemeProvider } from '../../../theme/ThemeProvider';
import { SettingsScreen } from '../SettingsScreen';
import { LOAD_FAILED } from '../../../components/ScreenParts';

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
        <SettingsScreen navigation={navigation as never} route={{ key: 's', name: 'Settings' } as never} />
      </ServicesProvider>
    </ThemeProvider>,
  );

describe('SettingsScreen', () => {
  it('shows exactly the three working rows with count subtitles, no rupee amount, and the closing note', async () => {
    const view = await renderScreen();
    const accountCount = (await services.accounts.listActive()).length;
    const categoryCount = (await services.categories.list()).length;
    await screen.findByText(`${accountCount} accounts`);
    expect(screen.getByRole('button', { name: `Account set-up, ${accountCount} accounts` })).toBeTruthy();
    expect(screen.getByRole('button', { name: `Categories, ${categoryCount} categories` })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Getting started, Replay the first-run setup' })).toBeTruthy();
    expect(screen.getAllByRole('button')).toHaveLength(3);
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
    for (const text of [/paise/i, /theme/i, /month start/i, /Preferences/, /Hide all/, /About/]) {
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

  it('opens Getting started on the Onboarding route (BD-36, S-31)', async () => {
    await renderScreen();
    await screen.findByText(/accounts$/);
    await fireEvent.press(screen.getByRole('button', { name: /^Getting started/ }));
    expect(navigation.navigate).toHaveBeenLastCalledWith('Onboarding');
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
