/**
 * The erase flow (Phase 7 Task 24; BD-05, FX-10, P0-04, P1-54, S-27; brief §5.5, §6; T-70, T-72). The real app over
 * real files through the Node adapters. The sheet is opened from the Settings tab, where "Your data" will be, so an
 * erase has to bring the person to Home. The backup sheet (Task 20b) and `toastAfterReload` (Task 21) are passed in.
 * Expected values are literals or plain SQL reads.
 */
/// <reference types="node" />
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AccessibilityInfo, Pressable } from 'react-native';
import App from '../../../../../App';
import { startServices, type AppServices, type AppStartup } from '../../../../application/createServices';
import { createDeviceServices } from '../../../../application/deviceServices';
import { canonicalDump } from '../../../../data/dump';
import { createNodeDatabaseFiles } from '../../../../data/sqlite/nodeSqliteDatabase';
import type { DatabaseFiles } from '../../../../data/sqlite/sqlDatabase';
import { constraintViolation, ERROR_MESSAGES, storageError } from '../../../../domain/errors';
import { err, type Result } from '../../../../domain/result';
import { ANCHOR_TIMESTAMP, testClock } from '../../../../testfixtures/clock';
import { buildD02 } from '../../../../testfixtures/d02';
import { nodeHasher } from '../../../../testfixtures/hash';
import { seededIdGenerator } from '../../../../testfixtures/ids';
import { loadDataset } from '../../../../testfixtures/load';
import { createNodeFilePort } from '../../../../testfixtures/nodeFilePort';
import { ServicesProvider } from '../../../ServicesContext';
import { ThemeProvider } from '../../../theme/ThemeProvider';
import type { EraseBackupProps } from '../EraseSheet';

jest.setTimeout(180000);

jest.mock('../../../../application/deviceServices', () => ({ createDeviceServices: jest.fn() }));
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);

/** What the sheet gets from outside: Task 21's toast, and a note of each close. */
const mockOuter: {
  toast: jest.Mock<void, [string, { untimed?: boolean }?]>;
  closed: jest.Mock;
  opener: { current: unknown } | null;
} = {
  toast: jest.fn<void, [string, { untimed?: boolean }?]>(),
  closed: jest.fn(),
  opener: null,
};

/**
 * The real Settings screen with a button that opens the sheet, as the "Erase everything" row will. The stand-in backup
 * sheet has one press for a verified backup (which then closes itself) and one for leaving without a backup.
 */
jest.mock('../../settings/SettingsScreen', () => {
  const React = require('react');
  const { Pressable, Text, View } = require('react-native');
  const actual = jest.requireActual('../../settings/SettingsScreen');
  const press = (label: string, onPress: () => void, ref?: unknown) =>
    React.createElement(
      Pressable,
      { accessibilityRole: 'button', accessibilityLabel: label, onPress, ref },
      React.createElement(Text, null, label),
    );
  const FakeBackupSheet = ({ visible, onClose, onSaved }: { visible: boolean; onClose: () => void; onSaved: (n: string) => void }) =>
    visible
      ? React.createElement(
          View,
          null,
          React.createElement(Text, null, 'stand-in backup sheet'),
          press('finish backup', () => {
            onSaved('pf-backup-2026-08-16-1200.json');
            onClose();
          }),
          press('leave backup', onClose),
        )
      : null;
  return {
    SettingsScreen: (props: object) => {
      const { EraseSheet } = require('../EraseSheet');
      const [open, setOpen] = React.useState(false);
      const opener = React.useRef(null);
      mockOuter.opener = opener;
      return React.createElement(
        View,
        { style: { flex: 1 } },
        press('open erase', () => setOpen(true), opener),
        React.createElement(actual.SettingsScreen, props),
        React.createElement(EraseSheet, {
          visible: open,
          returnFocusTo: opener,
          onClose: () => {
            mockOuter.closed();
            setOpen(false);
          },
          BackupSheet: FakeBackupSheet,
          toastAfterReload: mockOuter.toast,
        }),
      );
    },
  };
});

const mockedCreate = jest.mocked(createDeviceServices);

const FIRST = 'Back up first';
const FIRST_BODY = 'There is no cloud copy. After erasing, only a backup file can bring your records back.';
const TITLE = 'Erase everything?';
const BODY =
  'Every transaction, account, bill and limit on this device is removed. There is no cloud copy. Export a backup first if you might want it back. There is no undo.';
const FIELD = 'Type "erase everything" to confirm';
const BACK_UP = 'Back up now';
const WITHOUT = 'Continue without a backup';
const KEEP = 'Keep it';
const ERASE = 'Erase everything';
const ERASING = 'Erasing…';
const SAVED = 'Backup saved as pf-backup-2026-08-16-1200.json';
const WORDS = 'erase everything';
const CUSTOM = 'Pottery class';

let shared = '';
let template = '';

beforeAll(async () => {
  shared = mkdtempSync(join(tmpdir(), 'pf-erase-sheet-'));
  template = join(shared, 'd02.db');
  const data = await loadDataset(buildD02());
  const created = await data.services.categories.create({ name: CUSTOM, kind: 'out', icon: 'other' });
  if (!created.ok) throw new Error(created.error.rule);
  await data.db.run('UPDATE preferences SET onboarding_done = 1');
  await data.db.exec(`VACUUM INTO '${template.replace(/\\/g, '/')}'`);
  await data.db.close();
});

afterAll(() => {
  rmSync(shared, { recursive: true, force: true });
});

let folder = '';
let launches: { startup: AppStartup; files: DatabaseFiles }[] = [];
/** Set by a test: the older copy under this name cannot be removed. */
let stuck: string | null = null;

beforeEach(() => {
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
  mockOuter.toast.mockReset();
  mockOuter.closed.mockReset();
  folder = mkdtempSync(join(tmpdir(), 'pf-erase-'));
  mkdirSync(join(folder, 'db'));
  copyFileSync(template, join(folder, 'db', 'live.db'));
  launches = [];
  stuck = null;
  mockedCreate.mockImplementation(async () => {
    const real = createNodeDatabaseFiles(join(folder, 'db'), 'live.db');
    const files: DatabaseFiles = {
      ...real,
      remove: async (name) => {
        if (name === stuck) throw new Error('busy');
        return real.remove(name);
      },
    };
    const startup = await startServices({
      files,
      liveName: 'live.db',
      filePort: createNodeFilePort({ root: folder }),
      hasher: nodeHasher,
      clock: testClock(ANCHOR_TIMESTAMP),
      newId: seededIdGenerator(`erase-sheet-${launches.length}`),
    });
    launches.push({ startup, files });
    return startup;
  });
});

afterEach(async () => {
  jest.restoreAllMocks();
  await waitFor(() => expect(launches.every((l) => !l.files.isOpen('live.db'))).toBe(true));
  rmSync(folder, { recursive: true, force: true });
});

const liveDb = async (launch = 0) => launches[launch]!.files.open('live.db');
const liveDump = async () => canonicalDump(await liveDb());
const count = async (table: string, launch = 0) =>
  (await (await liveDb(launch)).get<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`))!.n;
const eraseServiceOf = () => launches[0]!.startup.services!.portability!.erase;

const button = (name: string) => screen.getByRole('button', { name });
const queryButton = (name: string) => screen.queryByRole('button', { name });
const press = async (name: string) => fireEvent.press(button(name));
const field = () => screen.getByLabelText(FIELD);
const type = async (text: string) => fireEvent.changeText(field(), text);
const sheetClose = async () => fireEvent.press(within(screen.getByTestId('sheet')).getByRole('button', { name: 'Close' }));
const backdrop = async () => fireEvent.press(screen.getAllByRole('button', { name: 'Close' })[0]!);
const androidBack = async () => fireEvent(screen.getByTestId('sheet-modal'), 'requestClose');
const title = (name: string) => screen.queryByRole('header', { name });

async function openSheet() {
  await render(<App />);
  await fireEvent.press(await screen.findByRole('tab', { name: 'Settings' }));
  await press('open erase');
  expect(await screen.findByRole('header', { name: FIRST })).toBeOnTheScreen();
}

async function openConfirm() {
  await openSheet();
  await press(WITHOUT);
  expect(title(TITLE)).toBeOnTheScreen();
}

/** A promise the test resolves. */
function held<T>() {
  let release!: (value: T) => void;
  const promise = new Promise<T>((resolve) => {
    release = resolve;
  });
  return { promise, release };
}

describe('sheet 1: the backup prompt (BD-05, P1-54)', () => {
  it('asks to back up first, with no typed field and nothing destructive (T-70)', async () => {
    await openSheet();
    expect(screen.getByText(FIRST_BODY)).toBeOnTheScreen();
    expect(button(BACK_UP)).toBeEnabled();
    expect(button(WITHOUT)).toBeEnabled();
    expect(button(KEEP)).toBeEnabled();
    expect(queryButton(ERASE)).toBeNull();
    expect(screen.queryByLabelText(FIELD)).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByText('stand-in backup sheet')).toBeNull();
  });

  it.each([
    ['"Keep it"', () => press(KEEP)],
    ['the close button', sheetClose],
    ['the backdrop', backdrop],
    ['Android back', androidBack],
  ])('%s closes the flow and erases nothing (T-72)', async (_, leave) => {
    await openSheet();
    const before = await liveDump();
    const erase = jest.spyOn(eraseServiceOf(), 'erase');
    await leave();
    expect(mockOuter.closed).toHaveBeenCalledTimes(1);
    expect(title(FIRST)).toBeNull();
    expect(erase).not.toHaveBeenCalled();
    expect(await liveDump()).toBe(before);
    expect(mockOuter.toast).not.toHaveBeenCalled();
  });

  it('"Back up now" opens the backup sheet in place of the prompt', async () => {
    await openSheet();
    await press(BACK_UP);
    expect(screen.getByText('stand-in backup sheet')).toBeOnTheScreen();
    expect(title(FIRST)).toBeNull();
    expect(title(TITLE)).toBeNull();
    expect(mockOuter.closed).not.toHaveBeenCalled();
  });

  it('leaving the backup sheet without a backup returns to the prompt', async () => {
    await openSheet();
    await press(BACK_UP);
    await press('leave backup');
    expect(title(FIRST)).toBeOnTheScreen();
    expect(title(TITLE)).toBeNull();
    expect(screen.queryByText(SAVED)).toBeNull();
    expect(screen.queryByText('stand-in backup sheet')).toBeNull();
  });

  it('focus goes back to the opener when the flow closes, not when the backup sheet takes over (doc 19 §6)', async () => {
    const focus = jest.spyOn(AccessibilityInfo, 'sendAccessibilityEvent').mockImplementation(() => {});
    const toOpener = () => focus.mock.calls.filter((c) => c[0] === mockOuter.opener!.current).length;
    /** The sheet moves focus on the next tick. */
    const tick = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 10)));
    await openSheet();
    await press(BACK_UP);
    await tick();
    expect(toOpener()).toBe(0);
    await press('leave backup');
    await press(KEEP);
    await tick();
    expect(toOpener()).toBe(1);
  });

  it('after a verified backup: sheet 2, with the file name as a status line, and nothing erased yet', async () => {
    await openSheet();
    const before = await liveDump();
    const erase = jest.spyOn(eraseServiceOf(), 'erase');
    await press(BACK_UP);
    await press('finish backup');
    expect(title(TITLE)).toBeOnTheScreen();
    expect(await screen.findByText(SAVED)).toBeOnTheScreen();
    expect(screen.queryByText('stand-in backup sheet')).toBeNull();
    expect(button(ERASE)).toBeDisabled();
    expect(erase).not.toHaveBeenCalled();
    expect(await liveDump()).toBe(before);
  });
});

describe('what a screen reader is told of the backup', () => {
  const politeRegions = () => screen.container.queryAll((n) => n.props.accessibilityLiveRegion === 'polite');

  it('fills a live region that is already there with the name of the backup', async () => {
    // Required here, not imported: the Settings stand-in above requires the same module inside the app.
    const { EraseSheet } = require('../EraseSheet') as typeof import('../EraseSheet');
    const Backup = ({ visible, onSaved }: EraseBackupProps) =>
      visible ? <Pressable accessibilityRole="button" accessibilityLabel="saved" onPress={() => onSaved('b.json')} /> : null;
    await render(
      <ThemeProvider>
        <ServicesProvider services={{} as AppServices} reload={() => {}}>
          <EraseSheet visible onClose={() => {}} BackupSheet={Backup} toastAfterReload={() => {}} />
        </ServicesProvider>
      </ThemeProvider>,
    );
    jest.useFakeTimers();
    try {
      await fireEvent.press(screen.getByRole('button', { name: BACK_UP }));
      await fireEvent.press(screen.getByRole('button', { name: 'saved' }));
      const before = politeRegions();
      expect(screen.queryByText('Backup saved as b.json')).toBeNull();

      await act(() => jest.runOnlyPendingTimers());

      let region: ReturnType<typeof screen.getByText> | null = screen.getByText('Backup saved as b.json');
      while (region !== null && region.props.accessibilityLiveRegion !== 'polite') region = region.parent;
      expect(before.includes(region!)).toBe(true);
    } finally {
      jest.useRealTimers();
    }
  });
});

describe('sheet 2: the typed words (BD-05)', () => {
  it('shows what goes, that there is no undo, and the field, with "Erase everything" disabled', async () => {
    await openConfirm();
    expect(screen.getByText(BODY)).toBeOnTheScreen();
    expect(screen.getByText(FIELD, { includeHiddenElements: true })).toBeTruthy();
    expect(field()).toHaveDisplayValue('');
    expect(field().props.autoCapitalize).toBe('none');
    expect(field().props.autoCorrect).toBe(false);
    expect(button(ERASE)).toBeDisabled();
    expect(button(KEEP)).toBeEnabled();
    expect(queryButton(BACK_UP)).toBeNull();
    expect(queryButton(WITHOUT)).toBeNull();
    expect(screen.queryByText(/^Backup saved as/)).toBeNull();
  });

  it.each(['', 'erase', 'erase everythin', 'erase everything!', 'eraseeverything'])(
    'stays disabled for "%s", and a press does nothing',
    async (words) => {
      await openConfirm();
      const erase = jest.spyOn(eraseServiceOf(), 'erase');
      await type(words);
      expect(button(ERASE)).toBeDisabled();
      await press(ERASE);
      expect(erase).not.toHaveBeenCalled();
    },
  );

  it.each([WORDS, 'Erase Everything', ' erase everything '])('is enabled for "%s", the service rule', async (words) => {
    await openConfirm();
    await type(words);
    expect(button(ERASE)).toBeEnabled();
  });

  it('typing the words, or submitting the keyboard, erases nothing by itself', async () => {
    await openConfirm();
    const erase = jest.spyOn(eraseServiceOf(), 'erase');
    await type(WORDS);
    await fireEvent(field(), 'submitEditing');
    expect(erase).not.toHaveBeenCalled();
  });

  it.each([
    ['"Keep it"', () => press(KEEP)],
    ['the close button', sheetClose],
    ['the backdrop', backdrop],
    ['Android back', androidBack],
  ])('%s with the words typed erases nothing, and the next opening starts clean', async (_, leave) => {
    await openConfirm();
    const before = await liveDump();
    const erase = jest.spyOn(eraseServiceOf(), 'erase');
    await type(WORDS);
    await leave();
    expect(title(TITLE)).toBeNull();
    expect(erase).not.toHaveBeenCalled();
    expect(await liveDump()).toBe(before);

    await press('open erase');
    expect(title(FIRST)).toBeOnTheScreen();
    expect(queryButton(ERASE)).toBeNull();
    await press(WITHOUT);
    expect(field()).toHaveDisplayValue('');
    expect(button(ERASE)).toBeDisabled();
  });

  it('a saved backup is not remembered by the next opening', async () => {
    await openSheet();
    await press(BACK_UP);
    await press('finish backup');
    await press(KEEP);
    await press('open erase');
    await press(WITHOUT);
    expect(screen.queryByText(SAVED)).toBeNull();
  });
});

describe('the erase (FX-10, P0-04)', () => {
  it('erases once, starts again on Home in its first-run state, says so, and keeps the custom category', async () => {
    await openConfirm();
    expect(await count('transactions')).toBeGreaterThan(0);
    expect(await count('accounts WHERE is_system = 0')).toBeGreaterThan(0);
    const categories = await count('categories');
    const erase = jest.spyOn(eraseServiceOf(), 'erase');
    await type('Erase Everything ');
    await press(ERASE);

    expect(await screen.findByText('Add an account to see your money.')).toBeOnTheScreen();
    expect(screen.getByRole('tab', { name: 'Home' })).toBeSelected();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByText(/[−-]\s?₹/)).toBeNull();
    expect(screen.queryByLabelText(/[−-]\s?₹/)).toBeNull();
    expect(title(TITLE)).toBeNull();
    // The service gets what was typed, so its own check of the words is a real one.
    expect(erase.mock.calls).toEqual([['Erase Everything ']]);
    expect(mockOuter.toast.mock.calls).toEqual([['Everything erased']]);
    expect(launches).toHaveLength(2);
    expect(await count('transactions', 1)).toBe(0);
    expect(await count('accounts WHERE is_system = 0', 1)).toBe(0);
    expect(await count('categories', 1)).toBe(categories);

    await fireEvent.press(screen.getByRole('tab', { name: 'Settings' }));
    await fireEvent.press(await screen.findByRole('button', { name: /^Categories/ }));
    expect(await screen.findByText(CUSTOM)).toBeOnTheScreen();
  });

  it('while it erases: the progress line, everything disabled, close and back ignored, one erase (ND7-1)', async () => {
    await openConfirm();
    const gate = held<Result<void>>();
    const erase = jest.spyOn(eraseServiceOf(), 'erase').mockReturnValue(gate.promise);
    await type(WORDS);
    await press(ERASE);
    await press(ERASE);
    expect(screen.getByText(ERASING)).toBeOnTheScreen();
    expect(button(ERASE)).toBeDisabled();
    expect(button(KEEP)).toBeDisabled();
    expect(field().props.editable).toBe(false);
    await press(KEEP);
    await sheetClose();
    await backdrop();
    await androidBack();
    expect(title(TITLE)).toBeOnTheScreen();
    expect(mockOuter.closed).not.toHaveBeenCalled();
    expect(erase).toHaveBeenCalledTimes(1);
    expect(mockOuter.toast).not.toHaveBeenCalled();
    await act(async () => gate.release(err(storageError('write_failed'))));
    expect(screen.queryByText(ERASING)).toBeNull();
    expect(button(KEEP)).toBeEnabled();
  });

  it('two presses before the screen updates start one erase', async () => {
    await openConfirm();
    const erase = jest.spyOn(eraseServiceOf(), 'erase').mockReturnValue(new Promise(() => {}));
    await type(WORDS);
    const confirm = button(ERASE);
    await act(async () => {
      await fireEvent.press(confirm);
      await fireEvent.press(confirm);
    });
    expect(erase).toHaveBeenCalledTimes(1);
  });
});

/** The refusal in the sheet, nothing claimed, the app not restarted and the data as it was. */
async function expectRefused(rule: string, before: string) {
  expect(await screen.findByRole('alert')).toHaveTextContent(ERROR_MESSAGES[rule]!);
  expect(title(TITLE)).toBeOnTheScreen();
  expect(screen.queryByText(ERASING)).toBeNull();
  expect(button(KEEP)).toBeEnabled();
  expect(button(ERASE)).toBeEnabled();
  expect(field()).toHaveDisplayValue(WORDS);
  expect(mockOuter.toast).not.toHaveBeenCalled();
  expect(mockOuter.closed).not.toHaveBeenCalled();
  expect(launches).toHaveLength(1);
  expect(await liveDump()).toBe(before);
}

describe('a refused erase', () => {
  it.each([
    ['confirm_mismatch', constraintViolation('confirm_mismatch')],
    ['write_failed', storageError('write_failed')],
    ['invariant_failure', storageError('invariant_failure')],
  ])('%s shows its message and changes nothing', async (rule, error) => {
    await openConfirm();
    const before = await liveDump();
    jest.spyOn(eraseServiceOf(), 'erase').mockResolvedValue(err(error));
    await type(WORDS);
    await press(ERASE);
    await expectRefused(rule, before);
  });

  it('an erase that throws shows plain words, never the cause', async () => {
    await openConfirm();
    const before = await liveDump();
    jest.spyOn(eraseServiceOf(), 'erase').mockRejectedValue(new Error('native'));
    await type(WORDS);
    await press(ERASE);
    await expectRefused('write_failed', before);
    expect(screen.queryByText('native')).toBeNull();
  });

  it('a delete the database blocks keeps every record, and a second try can work', async () => {
    await openConfirm();
    await (await liveDb()).exec("CREATE TRIGGER block BEFORE DELETE ON transactions BEGIN SELECT RAISE(ABORT, 'no'); END");
    const before = await liveDump();
    await type(WORDS);
    await press(ERASE);
    await expectRefused('write_failed', before);

    await (await liveDb()).exec('DROP TRIGGER block');
    await press(ERASE);
    expect(await screen.findByText('Add an account to see your money.')).toBeOnTheScreen();
    expect(mockOuter.toast.mock.calls).toEqual([['Everything erased']]);
  });

  it('a retry clears the last message while it runs', async () => {
    await openConfirm();
    const erase = jest.spyOn(eraseServiceOf(), 'erase').mockResolvedValueOnce(err(storageError('write_failed')));
    await type(WORDS);
    await press(ERASE);
    await screen.findByRole('alert');
    erase.mockReturnValueOnce(new Promise(() => {}));
    await press(ERASE);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByText(ERASING)).toBeOnTheScreen();
  });

  it('erase_copy_remains: the records are erased, so the app starts again and says a copy is left, never success', async () => {
    stuck = 'recovery-damaged.db';
    await openConfirm();
    await type(WORDS);
    await press(ERASE);

    expect(await screen.findByText('Add an account to see your money.')).toBeOnTheScreen();
    expect(screen.getByRole('tab', { name: 'Home' })).toBeSelected();
    // It asks the person to act, so it is not timed (D-C14). The success toast above stays a timed one.
    expect(mockOuter.toast.mock.calls).toEqual([
      ['Your records were erased, but an older copy is still on this phone. Erase again to remove it.', { untimed: true }],
    ]);
    expect(launches).toHaveLength(2);
    expect(await count('transactions', 1)).toBe(0);
    expect(await count('accounts WHERE is_system = 0', 1)).toBe(0);
  });
});
