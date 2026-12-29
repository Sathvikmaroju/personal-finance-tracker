/// <reference types="node" />
/**
 * Your data and its Settings row (Phase 7 Task 20a; brief §4, §5.1, §6, S-27, T-70, T-72, D-C14). The real app over
 * real files through the Node adapters, so each row opens the built flow. The expected strings are the brief's.
 */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AccessibilityInfo } from 'react-native';
import App from '../../../../../App';
import { startServices, type AppServices, type AppStartup } from '../../../../application/createServices';
import { createDeviceServices } from '../../../../application/deviceServices';
import { createNodeDatabaseFiles } from '../../../../data/sqlite/nodeSqliteDatabase';
import type { DatabaseFiles } from '../../../../data/sqlite/sqlDatabase';
import { ok } from '../../../../domain/result';
import { ANCHOR_TIMESTAMP, testClock } from '../../../../testfixtures/clock';
import { nodeHasher } from '../../../../testfixtures/hash';
import { seededIdGenerator } from '../../../../testfixtures/ids';
import { createNodeFilePort, type NodeFilePort } from '../../../../testfixtures/nodeFilePort';
import { LOAD_FAILED } from '../../../components/ScreenParts';
import { ToastHost } from '../../../components/ToastHost';
import { ServicesProvider } from '../../../ServicesContext';
import { ThemeProvider } from '../../../theme/ThemeProvider';
import { SKELETON_DELAY_MS } from '../../../viewmodels/screenState';
import { YourDataScreen } from '../YourDataScreen';

jest.setTimeout(180000);

jest.mock('../../../../application/deviceServices', () => ({ createDeviceServices: jest.fn() }));
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);

const mockedCreate = jest.mocked(createDeviceServices);

const SETTINGS_ROW = 'Your data, Backup, export, erase';
const NEVER = 'Last one: never · everything, restorable into this app';
const NEVER_SPOKEN = 'Export a backup file. Last one: never. Everything, restorable into this app.';
const TODAY = 'Last one: 16 Aug · everything, restorable into this app';
const TODAY_SPOKEN = 'Export a backup file. Last one: 16 Aug. Everything, restorable into this app.';
const SPREADSHEET = 'Export a spreadsheet, CSV of transactions in the current filter, or everything';
const RESTORE = 'Restore from backup, Replaces everything on this device';
const IMPORT = 'Import a spreadsheet, Adds rows, skips ones you already have';
const ERASE_ROW = 'Erase everything, Cannot be undone';
const COPY_REMAINS = 'Your records were erased, but an older copy is still on this phone. Erase again to remove it.';
const HOME_EMPTY = 'Add an account to see your money.';

let folder = '';
let launches: { startup: AppStartup; files: DatabaseFiles; port: NodeFilePort }[] = [];
/** Set by a test: the older copy under this name cannot be removed. */
let stuck: string | null = null;
/** Set by a test: the stored time of the last backup. */
let storedBackup: string | null = null;

beforeEach(() => {
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
  folder = mkdtempSync(join(tmpdir(), 'pf-your-data-'));
  mkdirSync(join(folder, 'db'));
  launches = [];
  stuck = null;
  storedBackup = null;
  mockedCreate.mockImplementation(async () => {
    const real = createNodeDatabaseFiles(join(folder, 'db'), 'live.db');
    const files: DatabaseFiles = {
      ...real,
      remove: async (name) => {
        if (name === stuck) throw new Error('busy');
        return real.remove(name);
      },
    };
    const port = createNodeFilePort({ root: folder });
    const startup = await startServices({
      files,
      liveName: 'live.db',
      filePort: port,
      hasher: nodeHasher,
      clock: testClock(ANCHOR_TIMESTAMP),
      newId: seededIdGenerator(`your-data-${launches.length}`),
    });
    const db = await files.open('live.db');
    await db.run('UPDATE preferences SET onboarding_done = 1');
    if (storedBackup !== null) await db.run('UPDATE preferences SET last_backup_at = ?', [storedBackup]);
    launches.push({ startup, files, port });
    return startup;
  });
});

afterEach(async () => {
  jest.restoreAllMocks();
  await waitFor(() => expect(launches.every((l) => !l.files.isOpen('live.db'))).toBe(true));
  rmSync(folder, { recursive: true, force: true });
});

/** A read or a write of real files takes more than the default second on a loaded machine. */
const SLOW = { timeout: 30000 };
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const found = (name: string) => screen.findByRole('button', { name }, SLOW);
const press = async (name: string | RegExp) => fireEvent.press(button(name));
const header = (name: string) => screen.findByRole('header', { name }, SLOW);
const queryHeader = (name: string) => screen.queryByRole('header', { name });
const inSheet = (name: string) => within(screen.getByTestId('sheet')).getByRole('button', { name });
const pause = (ms: number) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));
const written = () => readdirSync(join(folder, 'out'));

/** The person picks the folder `out` in the system picker. */
async function chooseFolder() {
  launches[0]!.port.queuePick(['out']);
  await press('Choose a folder');
}

async function openSettings() {
  await render(<App />);
  await fireEvent.press(await screen.findByRole('tab', { name: 'Settings' }, SLOW));
  await found(SETTINGS_ROW);
}

async function openYourData() {
  await openSettings();
  await press(SETTINGS_ROW);
  await header('Your data');
  await found(RESTORE);
}

describe('the Settings row', () => {
  it('is the first row under "App" and opens Your data; Back returns to Settings (T-72)', async () => {
    await openSettings();
    const names = screen.getAllByRole('button').map((b) => b.props.accessibilityLabel as string);
    expect(names.indexOf(SETTINGS_ROW)).toBe(names.indexOf('Getting started, Replay the first-run setup') - 1);

    await press(SETTINGS_ROW);
    expect(await header('Your data')).toBeOnTheScreen();
    await press('Back');
    expect(await header('Settings')).toBeOnTheScreen();
    expect(queryHeader('Your data')).toBeNull();
  });
});

describe('the screen', () => {
  it('shows the two sections and the five rows, with no PDF row (BD-06)', async () => {
    await openYourData();
    expect(screen.getByRole('header', { name: 'Backup' })).toBeOnTheScreen();
    expect(screen.getByRole('header', { name: 'Danger' })).toBeOnTheScreen();
    expect(screen.getByText('Export a backup file')).toBeOnTheScreen();
    expect(screen.getByText(NEVER)).toBeOnTheScreen();
    for (const row of [NEVER_SPOKEN, SPREADSHEET, RESTORE, IMPORT, ERASE_ROW]) expect(button(row)).toBeOnTheScreen();
    expect(screen.queryByText(/PDF/)).toBeNull();
    // No sheet opens by itself.
    expect(screen.queryByTestId('sheet')).toBeNull();
  });

  it('shows the date of a stored backup, with the year when it is not this one', async () => {
    storedBackup = '2025-03-05T23:30:00+05:30';
    await openYourData();
    expect(screen.getByText('Last one: 5 Mar 2025 · everything, restorable into this app')).toBeOnTheScreen();
    expect(
      button('Export a backup file. Last one: 5 Mar 2025. Everything, restorable into this app.'),
    ).toBeOnTheScreen();
    expect(screen.queryByText(NEVER)).toBeNull();
  });

  it('shows the new date after a backup through the backup sheet', async () => {
    await openYourData();
    await press(NEVER_SPOKEN);
    await header('Export a backup file');
    await chooseFolder();
    expect(await screen.findByText(TODAY, {}, SLOW)).toBeOnTheScreen();
    expect(button(TODAY_SPOKEN)).toBeOnTheScreen();
    expect(screen.queryByText(NEVER)).toBeNull();
    expect(written()).toHaveLength(1);
    expect(screen.getByText(`Backup saved as ${written()[0]}`)).toBeOnTheScreen();
  });

  it.each([
    [NEVER_SPOKEN, 'Export a backup file', 'Choose a folder'],
    [SPREADSHEET, 'Export a spreadsheet', 'Export'],
    [RESTORE, 'Restore from a backup?', 'Choose a file'],
    [ERASE_ROW, 'Back up first', 'Back up now'],
  ])('"%s" opens its sheet; closing it stays on Your data, with focus back on the row', async (row, title, action) => {
    const send = jest.spyOn(AccessibilityInfo, 'sendAccessibilityEvent').mockImplementation(() => {});
    const focused = () =>
      send.mock.calls.map(([node]) => (node as unknown as { props: { accessibilityLabel?: string } }).props.accessibilityLabel);
    await openYourData();
    await press(row);
    expect(await header(title)).toBeOnTheScreen();
    expect(inSheet(action)).toBeOnTheScreen();
    send.mockClear();
    await fireEvent.press(inSheet('Close'));
    await waitFor(() => expect(screen.queryByTestId('sheet')).toBeNull());
    expect(screen.getByRole('header', { name: 'Your data' })).toBeOnTheScreen();
    await waitFor(() => expect(focused()).toContain(row));

    await press(row);
    expect(await header(title)).toBeOnTheScreen();
  });

  it('"Import a spreadsheet" opens the import screen; Back returns to Your data (T-72)', async () => {
    await openYourData();
    await press(IMPORT);
    expect(await header('Import a spreadsheet')).toBeOnTheScreen();
    expect(
      screen.getByText('Choose up to five CSV files from an export. Nothing is added until you confirm.'),
    ).toBeOnTheScreen();
    await press('Back');
    expect(await header('Your data')).toBeOnTheScreen();
    expect(queryHeader('Import a spreadsheet')).toBeNull();
  });
});

describe('erase from Your data', () => {
  async function openConfirm() {
    await openYourData();
    await press(ERASE_ROW);
    await header('Back up first');
    await press('Continue without a backup');
    await fireEvent.changeText(screen.getByLabelText('Type "erase everything" to confirm'), 'erase everything');
  }

  it('"Back up now" saves a backup, goes on to the confirm step and moves the date on the row behind', async () => {
    await openYourData();
    await press(ERASE_ROW);
    await header('Back up first');
    await press('Back up now');
    await header('Export a backup file');
    await chooseFolder();
    expect(await header('Erase everything?')).toBeOnTheScreen();
    expect(await within(screen.getByTestId('sheet')).findByText(`Backup saved as ${written()[0]}`)).toBeTruthy();
    await fireEvent.press(inSheet('Keep it'));
    expect(await screen.findByText(TODAY, {}, SLOW)).toBeOnTheScreen();
  });

  it('erases, starts again on Home, and the "Everything erased" toast is a timed one', async () => {
    await openConfirm();
    await press('Erase everything');
    expect(await screen.findByText(HOME_EMPTY, {}, SLOW)).toBeOnTheScreen();
    expect(screen.getByRole('tab', { name: 'Home' })).toBeSelected();
    expect(within(screen.getByTestId('toast')).getByText('Everything erased')).toBeOnTheScreen();
    await pause(5500);
    expect(screen.queryByText('Everything erased')).toBeNull();
  });

  it('erase_copy_remains: the notice is still there after 5 seconds, and goes when it is dismissed (D-C14)', async () => {
    stuck = 'recovery-damaged.db';
    await openConfirm();
    await press('Erase everything');
    expect(await screen.findByText(HOME_EMPTY, {}, SLOW)).toBeOnTheScreen();
    const toast = () => within(screen.getByTestId('toast'));
    expect(toast().getByRole('alert')).toHaveTextContent(COPY_REMAINS);
    await pause(5500);
    expect(toast().getByRole('alert')).toHaveTextContent(COPY_REMAINS);
    await fireEvent.press(toast().getByRole('button', { name: 'Close' }));
    expect(screen.queryByText(COPY_REMAINS)).toBeNull();
    expect(screen.queryByTestId('toast')).toBeNull();
  });
});

describe('the loading and error states (T-70)', () => {
  const navigation = { navigate: jest.fn(), isFocused: () => true };
  const renderWith = (get: () => Promise<{ lastBackupAt: string | null }>) =>
    render(
      <ThemeProvider>
        <ServicesProvider
          services={{ clock: testClock(ANCHOR_TIMESTAMP), preferences: { get } } as unknown as AppServices}
          reload={() => {}}
        >
          <ToastHost>
            <YourDataScreen navigation={navigation as never} route={{ key: 'y', name: 'YourData' } as never} />
          </ToastHost>
        </ServicesProvider>
      </ThemeProvider>,
    );

  it('shows nothing for 300 ms, then a skeleton, and no row', async () => {
    jest.useFakeTimers();
    try {
      await renderWith(() => new Promise<never>(() => {}));
      await act(() => jest.advanceTimersByTime(SKELETON_DELAY_MS - 1));
      expect(screen.queryByRole('progressbar')).toBeNull();
      await act(() => jest.advanceTimersByTime(1));
      expect(screen.getByRole('progressbar', { name: 'Loading' })).toBeOnTheScreen();
      expect(screen.queryAllByRole('button')).toHaveLength(0);
    } finally {
      jest.useRealTimers();
    }
  });

  it('a later read that fails keeps the screen and the sheet that is open', async () => {
    const get = jest
      .fn<Promise<{ lastBackupAt: string | null }>, []>()
      .mockResolvedValueOnce({ lastBackupAt: null })
      .mockRejectedValue(new Error('boom'));
    await render(
      <ThemeProvider>
        <ServicesProvider
          services={
            {
              clock: testClock(ANCHOR_TIMESTAMP),
              preferences: { get },
              portability: { backup: { backup: async () => ok({ file: { uri: 'out/b', name: 'backup.json' } }) } },
              recovery: { pickFolder: async () => ok({ uri: 'out' }) },
            } as unknown as AppServices
          }
          reload={() => {}}
        >
          <ToastHost>
            <YourDataScreen navigation={navigation as never} route={{ key: 'y', name: 'YourData' } as never} />
          </ToastHost>
        </ServicesProvider>
      </ThemeProvider>,
    );
    await found(ERASE_ROW);
    await press(ERASE_ROW);
    await press('Back up now');
    // The backup is a write: the screen reads again behind the sheet, and that read fails.
    await press('Choose a folder');

    await waitFor(() => expect(get).toHaveBeenCalledTimes(2));
    await pause(0);
    expect(screen.getByRole('header', { name: 'Erase everything?' })).toBeOnTheScreen();
    expect(screen.queryByText(LOAD_FAILED)).toBeNull();
    expect(screen.getByText(NEVER)).toBeOnTheScreen();
  });

  it('a read that fails shows a plain message with Retry, never the cause, and Retry reads again', async () => {
    const get = jest
      .fn<Promise<{ lastBackupAt: string | null }>, []>()
      .mockRejectedValueOnce(new Error('boom'))
      .mockResolvedValue({ lastBackupAt: null });
    await renderWith(get);
    expect(await screen.findByText(LOAD_FAILED)).toBeOnTheScreen();
    expect(screen.queryByText(/boom/)).toBeNull();
    expect(screen.queryByText(NEVER)).toBeNull();
    await press('Retry');
    expect(await screen.findByText(NEVER)).toBeOnTheScreen();
    expect(screen.queryByText(LOAD_FAILED)).toBeNull();
  });
});
