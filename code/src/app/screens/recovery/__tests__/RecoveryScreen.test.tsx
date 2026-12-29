/**
 * The recovery screen (Phase 7 Task 25; PL7-16, D-C9, D-C12, D-C13; brief §5.6, §6; T-70, T-124 to T-126).
 *
 * Its actions can delete the person's data, so the safety rules are pinned first: "start again" never runs without the
 * typed words, every refusal shows its line and leaves the screen where it was, and nothing writes into a damaged
 * file. The first part drives the screen over a stand-in service; the second starts the real app over real files
 * through the Node adapters. Expected words are literals from the brief; expected data is bytes, plain SQL or the
 * source dataset's `portableDump`.
 */
/// <reference types="node" />
import { act, configure, fireEvent, render, resetToDefaults, screen, waitFor, within } from '@testing-library/react-native';
import { closeSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, rmSync, writeFileSync, writeSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { AccessibilityInfo, BackHandler } from 'react-native';
import App from '../../../../../App';
import { startServices, type AppStartup } from '../../../../application/createServices';
import { createDeviceServices } from '../../../../application/deviceServices';
import type { RecoveryService } from '../../../../application/recoveryService';
import { portableDump } from '../../../../data/dump';
import { readSnapshot } from '../../../../data/portability/snapshot';
import { SCHEMA_VERSION } from '../../../../data/schema/v1';
import { createNodeDatabaseFiles } from '../../../../data/sqlite/nodeSqliteDatabase';
import type { DatabaseFiles } from '../../../../data/sqlite/sqlDatabase';
import { storageError } from '../../../../domain/errors';
import { sumMoney } from '../../../../domain/money';
import { encodeBackup } from '../../../../domain/portability/backupFormat';
import { err, ok } from '../../../../domain/result';
import { ANCHOR_TIMESTAMP, testClock } from '../../../../testfixtures/clock';
import { buildD02Bills } from '../../../../testfixtures/d02bills';
import { buildD06 } from '../../../../testfixtures/d06';
import type { DatasetSpec } from '../../../../testfixtures/dataset';
import { nodeHasher } from '../../../../testfixtures/hash';
import { seededIdGenerator } from '../../../../testfixtures/ids';
import { loadDataset } from '../../../../testfixtures/load';
import { createNodeFilePort, type NodeFilePort } from '../../../../testfixtures/nodeFilePort';
import * as toastHost from '../../../components/ToastHost';
import { formatMoneyRow } from '../../../format/money';
import { RecoveryScreen } from '../RecoveryScreen';

jest.setTimeout(180000);

jest.mock('../../../../application/deviceServices', () => ({ createDeviceServices: jest.fn() }));
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);

const mockedCreate = jest.mocked(createDeviceServices);

const TITLE = 'Your data needs a check before the app can open';
const INTRO = 'Nothing has been repaired or removed. Save what you can first. Start again only as a last resort.';
const DAMAGED_FILE = 'The data file is damaged and cannot be read properly.';
const DISAGREE = 'Some saved records do not agree with each other.';
const UPDATE_UNFINISHED = 'An update to your data did not finish.';
const COPY_UNVERIFIED = 'A copy of your data could not be checked, so nothing was changed. Try again';

const SAVE_TITLE = 'Save what can be read';
const SAVE_LINE = 'Writes CSV files of your records to a folder you choose. Your data is not changed.';
const FOLDER_HINT = 'Choose or create a folder. Android may not allow some folders.';
const SAVE_BUTTON = 'Choose a folder, save what can be read';
const SAVING = 'Saving what can be read…';
const NOT_IN_FILES = 'Spending limits, balance checks, bill history and settings are not in these files.';

const RESTORE_TITLE = 'Restore from backup';
const RESTORE_LINE = 'Replaces the data on this device with a backup file. The app first tries to keep a copy of the damaged data.';
const RESTORE_BUTTON = 'Choose a file, restore from backup';
const SHEET_TITLE = 'Restore from a backup?';
const SHEET_BODY =
  'The data on this device is replaced by the contents of the backup file. There is no merge and no undo. The app first tries to keep a copy of the damaged data.';
const CHOOSE = 'Choose a file';
const CHOOSE_OTHER = 'Choose a different file';
const KEEP = 'Keep it';
const CONFIRM = 'Replace and restore';
const CHECKING = 'Checking the file…';
const RESTORING = 'Restoring…';
const NEWER_HINT = 'Update the app, then try again. Your data was not changed.';

const START = 'Erase and start again';
const START_LINE = 'Removes all data in this app, including the kept copy of the damaged data.';
const START_TITLE = 'Start again?';
const START_BODY = 'All data in this app is removed, including the copy of the damaged data. There is no cloud copy and no undo.';
const FIELD = 'Type "start again" to confirm';
const START_DISABLED = 'Erase and start again, unavailable until you type the words';
const STARTING = 'Starting again…';

/** DRAFT, owner approval pending (plan Task 18b, D-C8). */
const DRAFTS = {
  move_target_exists:
    'A saved copy of earlier damaged data is already on this phone, so the app cannot put this one aside. Start again to clear it.',
  move_partial:
    'The app could not finish putting the damaged data aside. Nothing was restored. Close the app and open it again before you choose Start again.',
  recovery_restore_unavailable: 'This version of the app cannot restore here. You can save what can be read, or start again.',
};

const DETAILS = { createdAt: '2020-11-03T21:07:00+05:30', transactions: 7, schemaVersion: 1, checksum: 'sum-1' };
const BACKUP = { uri: 'picked/backup.json', name: 'backup.json' };
const csv = (n: number) => Array.from({ length: n }, (_, i) => ({ uri: `out/${i}.csv`, name: `${i}.csv` }));

beforeEach(() => {
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
});

afterEach(() => {
  jest.restoreAllMocks();
});

/** A promise the test resolves. */
function held<T>() {
  let release!: (value: T) => void;
  const promise = new Promise<T>((resolve) => {
    release = resolve;
  });
  return { promise, release };
}

function fakeService(): jest.Mocked<RecoveryService> {
  return {
    pickFolder: jest.fn<ReturnType<RecoveryService['pickFolder']>, []>(async () => ok({ uri: 'out' })),
    pickBackup: jest.fn<ReturnType<RecoveryService['pickBackup']>, []>(async () => ok(BACKUP)),
    inspect: jest.fn(async () => ok(DETAILS)),
    salvageCsv: jest.fn(async () => ok({ files: csv(5), unreadTables: [], skippedRows: 0 })),
    canRestore: jest.fn(async () => true),
    restoreFromBackup: jest.fn(async () => ok(undefined)),
    reset: jest.fn(async () => ok(undefined)),
  } as unknown as jest.Mocked<RecoveryService>;
}

async function show(
  service = fakeService(),
  checks: readonly string[] = ['integrity_check'],
  clock = testClock(ANCHOR_TIMESTAMP),
) {
  const onReload = jest.fn();
  await render(<RecoveryScreen recovery={service} checks={checks} clock={clock} onReload={onReload} />);
  return { service, onReload };
}

const button = (name: string) => screen.getByRole('button', { name });
const queryButton = (name: string) => screen.queryByRole('button', { name });
const press = async (name: string) => fireEvent.press(button(name));
const sheet = () => within(screen.getByTestId('sheet'));
const inSheet = (name: string) => sheet().getByRole('button', { name });
const pressInSheet = async (name: string) => fireEvent.press(inSheet(name));
const sheetClose = async () => fireEvent.press(inSheet('Close'));
const androidBack = async () => fireEvent(screen.getByTestId('sheet-modal'), 'requestClose');
const headers = () => screen.getAllByRole('header').map((h) => h.props.children);

async function openRestore() {
  await fireEvent.press(await screen.findByRole('button', { name: RESTORE_BUTTON }));
  expect(await screen.findByRole('header', { name: SHEET_TITLE })).toBeOnTheScreen();
}

/** Opens the restore sheet and picks a file, up to the confirm button. */
async function toConfirm() {
  await openRestore();
  await pressInSheet(CHOOSE);
  expect(await screen.findByRole('button', { name: CONFIRM })).toBeOnTheScreen();
  await armed();
}

/** The confirm button takes a press only a moment after it appears (ND7-11). */
const armed = () => waitFor(() => expect(inSheet(CONFIRM)).toBeEnabled(), { timeout: 10000 });

async function openStart() {
  await fireEvent.press(await screen.findByRole('button', { name: START }));
  expect(await screen.findByRole('header', { name: START_TITLE })).toBeOnTheScreen();
}

const type = async (text: string) => fireEvent.changeText(screen.getByLabelText(FIELD), text);
const startButton = () => sheet().getByRole('button', { name: /^Erase and start again/ });

describe('the screen (T-70, doc 14 §9)', () => {
  it('shows the title, the intro, the reason and the three actions in order', async () => {
    await show();
    await screen.findByRole('button', { name: RESTORE_BUTTON });
    expect(screen.getByText(INTRO)).toBeOnTheScreen();
    expect(screen.getByText(DAMAGED_FILE)).toBeOnTheScreen();
    expect(headers()).toEqual([TITLE, SAVE_TITLE, RESTORE_TITLE, START]);
    expect(screen.getAllByRole('button').map((b) => b.props.accessibilityLabel)).toEqual([SAVE_BUTTON, RESTORE_BUTTON, START]);
    for (const line of [SAVE_LINE, FOLDER_HINT, RESTORE_LINE, START_LINE]) expect(screen.getByText(line)).toBeOnTheScreen();
    expect(queryButton('Retry')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it.each<[string, string[], string]>([
    ['a failed structure check', ['integrity_check'], DAMAGED_FILE],
    ['a file that did not open', ['open_failed'], DAMAGED_FILE],
    ['a schema that cannot be read', ['schema_unreadable'], DAMAGED_FILE],
    ['a read fault at the start', ['ERR_SQLITE_ERROR'], DAMAGED_FILE],
    ['a move left half done', ['aside_complete'], DAMAGED_FILE],
    ['a layout that is not known', ['unknown'], DAMAGED_FILE],
    ['records and structure both', ['integrity_check', 'INV-06'], DAMAGED_FILE],
    ['a preflight that found the structure broken', ['preflight:integrity_check'], DAMAGED_FILE],
    ['a foreign-key violation', ['foreign_key_check'], DISAGREE],
    ['a broken invariant', ['INV-06'], DISAGREE],
    ['a preflight that found an invariant broken', ['preflight:INV-01'], DISAGREE],
    ['a missing system row', ['app_meta_row_missing'], DISAGREE],
    ['an update that failed', ['migration_failed_v2:Error'], UPDATE_UNFINISHED],
  ])('gives the reason for %s, with no code on screen', async (_name, checks, reason) => {
    await show(fakeService(), checks);
    expect(screen.getByText(reason)).toBeOnTheScreen();
    for (const other of [DAMAGED_FILE, DISAGREE, UPDATE_UNFINISHED]) {
      if (other !== reason) expect(screen.queryByText(other)).toBeNull();
    }
    for (const code of checks) expect(screen.queryByText(code, { exact: false })).toBeNull();
  });

  it('offers Retry for a copy that could not be checked, and Retry starts again once', async () => {
    const { service, onReload } = await show(fakeService(), ['database_copy_unverified', 'ENOSPC']);
    expect(screen.getByText(COPY_UNVERIFIED)).toBeOnTheScreen();
    expect(screen.queryByText('ENOSPC', { exact: false })).toBeNull();
    const retry = button('Retry');
    await act(async () => {
      await fireEvent.press(retry);
      await fireEvent.press(retry);
    });
    expect(onReload).toHaveBeenCalledTimes(1);
    expect(service.reset).not.toHaveBeenCalled();
    expect(service.restoreFromBackup).not.toHaveBeenCalled();
  });

  it('does not offer the restore when it cannot run here', async () => {
    const service = fakeService();
    service.canRestore.mockResolvedValue(false);
    await show(service);
    await screen.findByRole('button', { name: START });
    expect(headers()).toEqual([TITLE, SAVE_TITLE, START]);
    expect(queryButton(RESTORE_BUTTON)).toBeNull();
    expect(screen.queryByText(RESTORE_LINE)).toBeNull();
    expect(button(SAVE_BUTTON)).toBeOnTheScreen();
  });

  it('treats a restore question that fails as "no"', async () => {
    const service = fakeService();
    service.canRestore.mockRejectedValue(new Error('native'));
    await show(service);
    expect(await screen.findByRole('button', { name: START })).toBeOnTheScreen();
    expect(queryButton(RESTORE_BUTTON)).toBeNull();
  });

  it('offers save and start again while the restore question has no answer, and restore only on a yes', async () => {
    const gate = held<boolean>();
    const service = fakeService();
    service.canRestore.mockReturnValue(gate.promise);
    await show(service);
    expect(button(SAVE_BUTTON)).toBeEnabled();
    expect(button(START)).toBeEnabled();
    expect(queryButton(RESTORE_BUTTON)).toBeNull();
    await act(async () => gate.release(true));
    expect(headers()).toEqual([TITLE, SAVE_TITLE, RESTORE_TITLE, START]);
  });

  it('a restore question that is never answered does not hide or block start again', async () => {
    const service = fakeService();
    service.canRestore.mockReturnValue(new Promise(() => {}));
    const { onReload } = await show(service);
    await openStart();
    await type('start again');
    await fireEvent.press(startButton());
    expect(service.reset).toHaveBeenCalledTimes(1);
    expect(onReload).toHaveBeenCalledTimes(1);
  });

  it('runs no action by itself', async () => {
    const { service, onReload } = await show();
    await screen.findByRole('button', { name: START });
    for (const action of [service.pickFolder, service.pickBackup, service.salvageCsv, service.restoreFromBackup, service.reset]) {
      expect(action).not.toHaveBeenCalled();
    }
    expect(onReload).not.toHaveBeenCalled();
  });
});

describe('save what can be read', () => {
  it('writes to the chosen folder and says how many files', async () => {
    const { service, onReload } = await show();
    await press(SAVE_BUTTON);
    expect(await screen.findByText('Saved 5 CSV files. Keep them somewhere private.')).toBeOnTheScreen();
    expect(service.salvageCsv).toHaveBeenCalledWith({ uri: 'out' });
    expect(screen.getByText(NOT_IN_FILES)).toBeOnTheScreen();
    expect(screen.queryByText(/Could not read/)).toBeNull();
    expect(screen.queryByText(/Rows left out/)).toBeNull();
    expect(onReload).not.toHaveBeenCalled();
  });

  it('names the sheets it could not read and counts the rows left out (partial)', async () => {
    const service = fakeService();
    service.salvageCsv.mockResolvedValue(ok({ files: csv(1), unreadTables: ['payees', 'commitments'], skippedRows: 3 }));
    await show(service);
    await press(SAVE_BUTTON);
    expect(await screen.findByText('Saved 1 CSV file. Keep it somewhere private.')).toBeOnTheScreen();
    expect(screen.getByText('Could not read: Payees, Regular bills.')).toBeOnTheScreen();
    expect(screen.getByText('Rows left out because they could not be read: 3')).toBeOnTheScreen();
    expect(screen.getByText(NOT_IN_FILES)).toBeOnTheScreen();
  });

  it('claims no file when none could be written', async () => {
    const service = fakeService();
    service.salvageCsv.mockResolvedValue(
      ok({ files: [], unreadTables: ['accounts', 'categories', 'payees', 'commitments', 'transactions'], skippedRows: 0 }),
    );
    await show(service);
    await press(SAVE_BUTTON);
    expect(await screen.findByText('Could not read: Accounts, Categories, Payees, Regular bills, Transactions.')).toBeOnTheScreen();
    expect(screen.queryByText(/Saved/)).toBeNull();
    expect(screen.queryByText(NOT_IN_FILES)).toBeNull();
  });

  it('a cancelled folder picker changes nothing and says nothing (ND7-2)', async () => {
    const service = fakeService();
    service.pickFolder.mockResolvedValue(ok(null));
    await show(service);
    await press(SAVE_BUTTON);
    await waitFor(() => expect(service.pickFolder).toHaveBeenCalled());
    expect(service.salvageCsv).not.toHaveBeenCalled();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByText(SAVING)).toBeNull();
    expect(button(SAVE_BUTTON)).toBeEnabled();
  });

  it('while it writes: the progress line, every button disabled, back ignored, one save (ND7-1)', async () => {
    const back = jest.spyOn(BackHandler, 'addEventListener');
    const gate = held<Awaited<ReturnType<RecoveryService['salvageCsv']>>>();
    const service = fakeService();
    service.salvageCsv.mockReturnValue(gate.promise);
    await show(service);
    await screen.findByRole('button', { name: RESTORE_BUTTON });
    expect(back).not.toHaveBeenCalled();
    await press(SAVE_BUTTON);
    expect(await screen.findByText(SAVING)).toBeOnTheScreen();
    for (const name of [SAVE_BUTTON, RESTORE_BUTTON, START]) expect(button(name)).toBeDisabled();
    await press(START);
    await press(RESTORE_BUTTON);
    expect(screen.queryByTestId('sheet')).toBeNull();
    expect(back).toHaveBeenCalledWith('hardwareBackPress', expect.any(Function));
    expect(back.mock.calls[back.mock.calls.length - 1]![1]({} as never)).toBe(true);
    const remove = jest.spyOn(back.mock.results[back.mock.results.length - 1]!.value as { remove(): void }, 'remove');
    await act(async () => gate.release(ok({ files: csv(5), unreadTables: [], skippedRows: 0 })));
    expect(screen.queryByText(SAVING)).toBeNull();
    expect(remove).toHaveBeenCalled();
    expect(button(START)).toBeEnabled();
    expect(service.salvageCsv).toHaveBeenCalledTimes(1);
  });

  it('Retry waits for the save, so the app does not start again under it', async () => {
    const service = fakeService();
    service.salvageCsv.mockReturnValue(new Promise(() => {}));
    const { onReload } = await show(service, ['database_copy_unverified']);
    await press(SAVE_BUTTON);
    expect(button('Retry')).toBeDisabled();
    await press('Retry');
    expect(onReload).not.toHaveBeenCalled();
  });

  it('two presses before the screen updates open one picker', async () => {
    const service = fakeService();
    service.pickFolder.mockReturnValue(new Promise(() => {}));
    await show(service);
    const save = button(SAVE_BUTTON);
    await act(async () => {
      await fireEvent.press(save);
      await fireEvent.press(save);
    });
    expect(service.pickFolder).toHaveBeenCalledTimes(1);
  });

  it.each(['file_write_failed', 'storage_full', 'folder_refused', 'newer_schema'])(
    'shows %s under the block, stays on recovery, and can be tried again',
    async (rule) => {
      const service = fakeService();
      service.salvageCsv.mockResolvedValueOnce(err(storageError(rule)));
      const { onReload } = await show(service);
      await press(SAVE_BUTTON);
      expect(await screen.findByRole('alert')).toHaveTextContent(storageError(rule).message);
      expect(screen.getByRole('header', { name: TITLE })).toBeOnTheScreen();
      expect(screen.queryByText(/Saved/)).toBeNull();
      expect(onReload).not.toHaveBeenCalled();
      await press(SAVE_BUTTON);
      expect(await screen.findByText('Saved 5 CSV files. Keep them somewhere private.')).toBeOnTheScreen();
      expect(screen.queryByRole('alert')).toBeNull();
    },
  );

  it('shows a plain line when the picker refuses or the save throws', async () => {
    const service = fakeService();
    service.pickFolder.mockResolvedValueOnce(err(storageError('folder_refused')));
    await show(service);
    await press(SAVE_BUTTON);
    expect(await screen.findByRole('alert')).toHaveTextContent(storageError('folder_refused').message);
    service.salvageCsv.mockRejectedValueOnce(new Error('native'));
    await press(SAVE_BUTTON);
    expect(await screen.findByText(storageError('file_write_failed').message)).toBeOnTheScreen();
    expect(screen.queryByText('native')).toBeNull();
    expect(button(SAVE_BUTTON)).toBeEnabled();
  });
});

describe('restore from backup', () => {
  it('opens at the warning, with no destructive button and no picker yet', async () => {
    const { service } = await show();
    await openRestore();
    expect(screen.getByText(SHEET_BODY)).toBeOnTheScreen();
    expect(inSheet(CHOOSE)).toBeEnabled();
    expect(inSheet(KEEP)).toBeEnabled();
    expect(queryButton(CONFIRM)).toBeNull();
    expect(service.pickBackup).not.toHaveBeenCalled();
  });

  it('shows the date, the count and the data format of the file before the confirm (S-27)', async () => {
    const { service } = await show();
    await toConfirm();
    expect(service.inspect).toHaveBeenCalledWith(BACKUP);
    expect(screen.getByLabelText('Made on, 3 Nov 2020, 9:07 pm')).toBeOnTheScreen();
    expect(screen.getByLabelText('Transactions, 7')).toBeOnTheScreen();
    expect(screen.getByLabelText('Data format, 1')).toBeOnTheScreen();
    expect(service.restoreFromBackup).not.toHaveBeenCalled();
  });

  it('the confirm appears disabled where "Choose a file" was, and takes no press for 600 ms (ND7-11)', async () => {
    const gate = held<Awaited<ReturnType<RecoveryService['inspect']>>>();
    const service = fakeService();
    service.inspect.mockReturnValueOnce(gate.promise);
    await show(service);
    await openRestore();
    await pressInSheet(CHOOSE);
    jest.useFakeTimers();
    try {
      await act(async () => gate.release(ok(DETAILS)));
      expect(inSheet(CONFIRM)).toBeDisabled();
      await pressInSheet(CONFIRM);
      expect(service.restoreFromBackup).not.toHaveBeenCalled();
      await act(() => jest.advanceTimersByTime(599));
      expect(inSheet(CONFIRM)).toBeDisabled();
      await act(() => jest.advanceTimersByTime(1));
      expect(inSheet(CONFIRM)).toBeEnabled();
      await pressInSheet(CONFIRM);
      expect(service.restoreFromBackup).toHaveBeenCalledTimes(1);
    } finally {
      jest.useRealTimers();
    }
  });

  it('confirm restores the inspected file with its checksum, then starts again', async () => {
    const { service, onReload } = await show();
    await toConfirm();
    await pressInSheet(CONFIRM);
    await waitFor(() => expect(onReload).toHaveBeenCalledTimes(1));
    expect(service.restoreFromBackup).toHaveBeenCalledWith(BACKUP, { checksum: 'sum-1' });
    expect(service.restoreFromBackup).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['"Keep it"', async () => pressInSheet(KEEP)],
    ['the close button', sheetClose],
    ['Android back', androidBack],
  ])('%s closes it with nothing restored, and the next opening starts at the warning', async (_name, leave) => {
    const { service, onReload } = await show();
    await toConfirm();
    await leave();
    expect(screen.queryByRole('header', { name: SHEET_TITLE })).toBeNull();
    expect(service.restoreFromBackup).not.toHaveBeenCalled();
    expect(onReload).not.toHaveBeenCalled();
    await openRestore();
    expect(inSheet(CHOOSE)).toBeEnabled();
    expect(queryButton(CONFIRM)).toBeNull();
    expect(screen.queryByLabelText(/^Made on/)).toBeNull();
  });

  it('a cancelled picker changes nothing and says nothing', async () => {
    const service = fakeService();
    service.pickBackup.mockResolvedValue(ok(null));
    await show(service);
    await openRestore();
    await pressInSheet(CHOOSE);
    await waitFor(() => expect(service.pickBackup).toHaveBeenCalled());
    expect(service.inspect).not.toHaveBeenCalled();
    expect(inSheet(CHOOSE)).toBeEnabled();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('shows the checking line, and drops an answer that comes after the sheet closed', async () => {
    const gate = held<Awaited<ReturnType<RecoveryService['inspect']>>>();
    const service = fakeService();
    service.inspect.mockReturnValueOnce(gate.promise);
    await show(service);
    await openRestore();
    await pressInSheet(CHOOSE);
    expect(await screen.findByText(CHECKING)).toBeOnTheScreen();
    expect(inSheet(CHOOSE)).toBeDisabled();
    await sheetClose();
    await act(async () => gate.release(ok(DETAILS)));
    await openRestore();
    expect(queryButton(CONFIRM)).toBeNull();
    expect(screen.queryByText(CHECKING)).toBeNull();
    expect(inSheet(CHOOSE)).toBeEnabled();
  });

  it('two presses before the screen updates open one picker', async () => {
    const service = fakeService();
    service.pickBackup.mockReturnValue(new Promise(() => {}));
    await show(service);
    await openRestore();
    const choose = inSheet(CHOOSE);
    await act(async () => {
      await fireEvent.press(choose);
      await fireEvent.press(choose);
    });
    expect(service.pickBackup).toHaveBeenCalledTimes(1);
  });

  it('while it restores: the progress line, both buttons disabled, close and back ignored, one restore', async () => {
    const gate = held<Awaited<ReturnType<RecoveryService['restoreFromBackup']>>>();
    const service = fakeService();
    service.restoreFromBackup.mockReturnValue(gate.promise);
    await show(service);
    await toConfirm();
    const confirm = inSheet(CONFIRM);
    await act(async () => {
      await fireEvent.press(confirm);
      await fireEvent.press(confirm);
    });
    expect(screen.getByText(RESTORING)).toBeOnTheScreen();
    expect(inSheet(CONFIRM)).toBeDisabled();
    expect(inSheet(KEEP)).toBeDisabled();
    await pressInSheet(KEEP);
    await sheetClose();
    await androidBack();
    expect(screen.getByRole('header', { name: SHEET_TITLE })).toBeOnTheScreen();
    expect(service.restoreFromBackup).toHaveBeenCalledTimes(1);
    await act(async () => gate.release(err(storageError('recovery_copy_failed'))));
    expect(screen.queryByText(RESTORING)).toBeNull();
    expect(inSheet(KEEP)).toBeEnabled();
  });

  it.each(['backup_not_ours', 'backup_corrupt', 'backup_newer', 'file_read_failed', 'file_too_large'])(
    'a file refused with %s shows the reason and never offers the restore',
    async (rule) => {
      const service = fakeService();
      service.inspect.mockResolvedValue(err(storageError(rule)));
      const { onReload } = await show(service);
      await openRestore();
      await pressInSheet(CHOOSE);
      expect(await screen.findByRole('alert')).toHaveTextContent(storageError(rule).message);
      expect(inSheet(CHOOSE_OTHER)).toBeEnabled();
      expect(queryButton(CONFIRM)).toBeNull();
      expect(screen.queryByText(NEWER_HINT) !== null).toBe(rule === 'backup_newer');
      expect(service.restoreFromBackup).not.toHaveBeenCalled();
      expect(onReload).not.toHaveBeenCalled();
    },
  );

  it('a restore that replaced the data but could not check it starts the app again, with no other file and no claim', async () => {
    const toast = jest.spyOn(toastHost, 'toastAfterReload');
    const service = fakeService();
    service.restoreFromBackup.mockResolvedValue(ok('unchecked'));
    const { onReload } = await show(service);
    await toConfirm();

    await pressInSheet(CONFIRM);

    await waitFor(() => expect(onReload).toHaveBeenCalledTimes(1));
    expect(queryButton(CHOOSE_OTHER)).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(inSheet(KEEP)).toBeDisabled();
    expect(toast).not.toHaveBeenCalled();
    toast.mockRestore();
  });

  /** The service's refusals carry the `recovery_copy_failed` message; the screen picks the words by `rule`. */
  const refusal = (rule: string, cause = rule) => err({ ...storageError('recovery_copy_failed', cause), rule });

  async function refusedAtConfirm(result: ReturnType<typeof refusal>, line: string) {
    const service = fakeService();
    service.restoreFromBackup.mockResolvedValue(result);
    const { onReload } = await show(service);
    await toConfirm();
    await pressInSheet(CONFIRM);
    expect(await screen.findByRole('alert')).toHaveTextContent(line, { exact: true });
    expect(screen.getByRole('header', { name: TITLE })).toBeOnTheScreen();
    expect(queryButton(CONFIRM)).toBeNull();
    expect(screen.queryByText(RESTORING)).toBeNull();
    expect(inSheet(KEEP)).toBeEnabled();
    expect(onReload).not.toHaveBeenCalled();
    expect(service.reset).not.toHaveBeenCalled();
  }

  it.each<[string, ReturnType<typeof refusal>, string]>([
    ['move_target_exists', refusal('move_target_exists'), DRAFTS.move_target_exists],
    ['move_partial', refusal('move_partial', 'move_partial:main,-wal'), DRAFTS.move_partial],
    ['recovery_restore_unavailable', refusal('recovery_restore_unavailable'), DRAFTS.recovery_restore_unavailable],
    ['a mover that cannot see the file', refusal('recovery_restore_unavailable', 'mover_unseen'), DRAFTS.recovery_restore_unavailable],
  ])('%s shows its own line, and no other file is offered', async (_name, result, line) => {
    await refusedAtConfirm(result, line);
    // No file can change what this refusal is about.
    expect(queryButton(CHOOSE_OTHER)).toBeNull();
  });

  it.each(['move_failed', 'move_size_mismatch', 'move_database_open'])(
    '%s shows the service line, and no other file is offered',
    async (rule) => {
      await refusedAtConfirm(refusal(rule), storageError('recovery_copy_failed').message);
      expect(queryButton(CHOOSE_OTHER)).toBeNull();
    },
  );

  it.each<[string, ReturnType<typeof refusal>, string]>([
    ['recovery_copy_failed', refusal('recovery_copy_failed'), storageError('recovery_copy_failed').message],
    ['restore_stale', refusal('restore_stale'), storageError('recovery_copy_failed').message],
    ['restore_check_failed', err(storageError('restore_check_failed')), storageError('restore_check_failed').message],
    ['newer_schema', err(storageError('newer_schema')), storageError('newer_schema').message],
  ])('%s shows its message and offers another file', async (_name, result, line) => {
    await refusedAtConfirm(result, line);
    expect(inSheet(CHOOSE_OTHER)).toBeEnabled();
  });

  it('drops the old details and the old confirm while another file is checked', async () => {
    const service = fakeService();
    service.restoreFromBackup.mockResolvedValue(refusal('restore_stale'));
    await show(service);
    await toConfirm();
    await pressInSheet(CONFIRM);
    await screen.findByRole('alert');
    expect(screen.getByLabelText('Transactions, 7')).toBeOnTheScreen();

    service.inspect.mockReturnValue(new Promise(() => {}));
    await pressInSheet(CHOOSE_OTHER);

    expect(screen.getByText(CHECKING)).toBeOnTheScreen();
    expect(queryButton(CONFIRM)).toBeNull();
    expect(screen.queryByLabelText(/^Made on/)).toBeNull();
    expect(screen.queryByLabelText('Transactions, 7')).toBeNull();
    expect(inSheet(CHOOSE)).toBeDisabled();
  });

  it('a restore, a picker or a check that throws shows a plain line', async () => {
    const service = fakeService();
    service.pickBackup.mockRejectedValueOnce(new Error('native'));
    service.restoreFromBackup.mockRejectedValue(new Error('native'));
    const { onReload } = await show(service);
    await openRestore();
    await pressInSheet(CHOOSE);
    expect(await screen.findByRole('alert')).toHaveTextContent(storageError('file_read_failed').message);
    await pressInSheet(CHOOSE_OTHER);
    await armed();
    await pressInSheet(CONFIRM);
    expect(await screen.findByText(storageError('recovery_copy_failed').message)).toBeOnTheScreen();
    expect(screen.queryByText('native')).toBeNull();
    expect(onReload).not.toHaveBeenCalled();
  });
});

it('leaves the year out of "Made on" by the clock the app passes in, not one of its own', async () => {
  await show(fakeService(), ['integrity_check'], testClock('2020-12-01T10:00:00+05:30'));
  await toConfirm();
  expect(screen.getByLabelText('Made on, 3 Nov, 9:07 pm')).toBeOnTheScreen();
});

describe('erase and start again: only with the typed words', () => {
  it('opens with an empty field and a disabled button that says why', async () => {
    const { service } = await show();
    await openStart();
    expect(screen.getByText(START_BODY)).toBeOnTheScreen();
    expect(screen.getByLabelText(FIELD).props.value).toBe('');
    expect(screen.getByLabelText(FIELD).props.autoCapitalize).toBe('none');
    expect(screen.getByLabelText(FIELD).props.autoCorrect).toBe(false);
    expect(startButton()).toBeDisabled();
    expect(startButton().props.accessibilityLabel).toBe(START_DISABLED);
    await fireEvent.press(startButton());
    expect(service.reset).not.toHaveBeenCalled();
  });

  it.each(['start', 'startagain', 'start again!', 'erase everything', 'start  again'])('"%s" does not enable it', async (text) => {
    const { service, onReload } = await show();
    await openStart();
    await type(text);
    expect(startButton()).toBeDisabled();
    await fireEvent.press(startButton());
    await fireEvent(screen.getByLabelText(FIELD), 'submitEditing');
    expect(service.reset).not.toHaveBeenCalled();
    expect(onReload).not.toHaveBeenCalled();
  });

  it('the words enable it, and only the button runs it, once, then the app starts again', async () => {
    const { service, onReload } = await show();
    await openStart();
    await type('  Start Again ');
    expect(startButton().props.accessibilityLabel).toBe(START);
    expect(startButton()).toBeEnabled();
    await fireEvent(screen.getByLabelText(FIELD), 'submitEditing');
    expect(service.reset).not.toHaveBeenCalled();
    const confirm = startButton();
    await act(async () => {
      await fireEvent.press(confirm);
      await fireEvent.press(confirm);
    });
    expect(service.reset).toHaveBeenCalledTimes(1);
    expect(service.reset).toHaveBeenCalledWith('  Start Again ');
    expect(onReload).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['"Keep it"', async () => pressInSheet(KEEP)],
    ['the close button', sheetClose],
    ['Android back', androidBack],
  ])('%s with the words typed erases nothing, and the next opening is empty', async (_name, leave) => {
    const { service, onReload } = await show();
    await openStart();
    await type('start again');
    await leave();
    expect(screen.queryByRole('header', { name: START_TITLE })).toBeNull();
    expect(service.reset).not.toHaveBeenCalled();
    expect(onReload).not.toHaveBeenCalled();
    await openStart();
    expect(screen.getByLabelText(FIELD).props.value).toBe('');
    expect(startButton()).toBeDisabled();
  });

  it('a double tap on the block button only opens the sheet', async () => {
    const { service } = await show();
    const open = await screen.findByRole('button', { name: START });
    await fireEvent.press(open);
    await fireEvent.press(open);
    expect(startButton()).toBeDisabled();
    expect(service.reset).not.toHaveBeenCalled();
  });

  it('while it erases: the progress line, buttons disabled, close and back ignored', async () => {
    const gate = held<Awaited<ReturnType<RecoveryService['reset']>>>();
    const service = fakeService();
    service.reset.mockReturnValue(gate.promise);
    await show(service);
    await openStart();
    await type('start again');
    await fireEvent.press(startButton());
    expect(screen.getByText(STARTING)).toBeOnTheScreen();
    expect(startButton()).toBeDisabled();
    expect(inSheet(KEEP)).toBeDisabled();
    expect(screen.getByLabelText(FIELD).props.editable).toBe(false);
    await pressInSheet(KEEP);
    await sheetClose();
    await androidBack();
    expect(screen.getByRole('header', { name: START_TITLE })).toBeOnTheScreen();
    expect(service.reset).toHaveBeenCalledTimes(1);
  });

  it.each(['reset_failed', 'confirm_mismatch', 'recovery_copy_failed', 'newer_schema'])(
    '%s shows its message and the screen stays on recovery',
    async (rule) => {
      const service = fakeService();
      service.reset.mockResolvedValue(err(storageError(rule)));
      const { onReload } = await show(service);
      await openStart();
      await type('start again');
      await fireEvent.press(startButton());
      expect(await screen.findByRole('alert')).toHaveTextContent(storageError(rule).message);
      expect(screen.getByRole('header', { name: TITLE })).toBeOnTheScreen();
      expect(screen.queryByText(STARTING)).toBeNull();
      expect(inSheet(KEEP)).toBeEnabled();
      expect(onReload).not.toHaveBeenCalled();
      await pressInSheet(KEEP);
      await openStart();
      expect(screen.queryByRole('alert')).toBeNull();
    },
  );

  it('a reset that throws shows the reset line', async () => {
    const service = fakeService();
    service.reset.mockRejectedValue(new Error('native'));
    const { onReload } = await show(service);
    await openStart();
    await type('start again');
    await fireEvent.press(startButton());
    expect(await screen.findByRole('alert')).toHaveTextContent(storageError('reset_failed').message);
    expect(screen.queryByText('native')).toBeNull();
    expect(onReload).not.toHaveBeenCalled();
  });
});

/* The real app over real files. */

const header = {
  format: 'personal-finance-tracker-backup' as const,
  formatVersion: 1 as const,
  schemaVersion: SCHEMA_VERSION,
  appVersion: '1.0.0',
  createdAt: ANCHOR_TIMESTAMP,
};

describe('the app on a damaged database', () => {
  // A real restore, reset or start over real files takes longer than the default 1 s wait on a loaded machine.
  beforeAll(() => configure({ asyncUtilTimeout: 15000 }));
  afterAll(() => resetToDefaults());

  let shared = '';
  /** D-02B with real rows, in WAL mode, so an open alone changes no byte of it. */
  let seeded: Buffer;
  let backupText = '';
  let d06: DatasetSpec;
  let d06Dump = '';

  beforeAll(async () => {
    shared = mkdtempSync(join(tmpdir(), 'pf-recovery-screen-'));
    const image = join(shared, 'image.db');
    const source = await loadDataset(buildD02Bills());
    await source.db.run('UPDATE preferences SET onboarding_done = 1');
    await source.db.exec(`VACUUM INTO '${image.replace(/\\/g, '/')}'`);
    await source.db.close();
    const wal = new DatabaseSync(image);
    wal.exec('PRAGMA journal_mode = WAL');
    wal.close();
    seeded = readFileSync(image);

    d06 = buildD06();
    const after = await loadDataset(d06);
    await after.db.run('UPDATE preferences SET onboarding_done = 1');
    const read = await readSnapshot(after.db);
    if (!read.ok) throw new Error(read.error.rule);
    backupText = await encodeBackup(header, read.value, nodeHasher);
    d06Dump = await portableDump(after.db);
    await after.db.close();
  });

  afterAll(() => {
    rmSync(shared, { recursive: true, force: true });
  });

  let folder = '';
  let port: NodeFilePort;
  let launches: { startup: AppStartup; files: DatabaseFiles }[] = [];

  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'pf-recovery-app-'));
    mkdirSync(join(folder, 'db'));
    port = createNodeFilePort({ root: folder });
    launches = [];
    mockedCreate.mockReset();
    mockedCreate.mockImplementation(async () => {
      const files = createNodeDatabaseFiles(join(folder, 'db'), 'live.db');
      const startup = await startServices({
        files,
        liveName: 'live.db',
        filePort: port,
        hasher: nodeHasher,
        clock: testClock(ANCHOR_TIMESTAMP),
        newId: seededIdGenerator(`recovery-screen-${launches.length}`),
      });
      launches.push({ startup, files });
      return startup;
    });
  });

  afterEach(async () => {
    await screen.unmount();
    await waitFor(() => expect(launches.every((l) => !l.files.isOpen('live.db'))).toBe(true));
    rmSync(folder, { recursive: true, force: true });
  });

  const livePath = () => join(folder, 'db', 'live.db');
  const liveBytes = () => readFileSync(livePath());
  const dbListing = () => readdirSync(join(folder, 'db')).filter((n) => !n.endsWith('-shm') && !n.endsWith('-wal')).sort();

  function damage(...statements: string[]) {
    writeFileSync(livePath(), seeded);
    const db = new DatabaseSync(livePath());
    db.exec('PRAGMA foreign_keys = OFF');
    for (const s of statements) db.exec(s);
    db.close();
  }

  const DELETED_CATEGORY = `DELETE FROM categories WHERE id = (SELECT category_id FROM transactions WHERE kind = 'out' LIMIT 1)`;
  const OVER_REFUND = `UPDATE transactions SET amount_paise = 100000000000 WHERE kind = 'back'`;
  const randomBytes = () => writeFileSync(livePath(), Buffer.from('not a database|'.repeat(600)));

  /** Overwrites the root page of one table, so that only reads of that table fail. */
  function damagePage(table: string) {
    damage();
    const db = new DatabaseSync(livePath());
    const { page_size } = db.prepare('PRAGMA page_size').get() as { page_size: number };
    const { rootpage } = db.prepare(`SELECT rootpage FROM sqlite_master WHERE name = '${table}'`).get() as { rootpage: number };
    db.close();
    const handle = openSync(livePath(), 'r+');
    writeSync(handle, Buffer.alloc(page_size, 0xab), 0, page_size, (rootpage - 1) * page_size);
    closeSync(handle);
  }

  async function start() {
    await render(<App />);
    expect(await screen.findByRole('header', { name: TITLE })).toBeOnTheScreen();
    expect(await screen.findByRole('button', { name: START })).toBeOnTheScreen();
  }

  /** Home's hero line for a dataset: the manifest balances of the accounts that are not cards. */
  function heroLabel(spec: DatasetSpec): string {
    const assets = spec.accounts.filter((a) => a.subtype !== 'card').map((a) => spec.manifest.balancesByAccount[a.name]!);
    return `Money available, ${formatMoneyRow(sumMoney(assets), 'none')}. Opens your accounts.`;
  }

  it.each<[string, () => void, string]>([
    ['a file of random bytes (T-124)', randomBytes, DAMAGED_FILE],
    ['a truncated database (T-124)', () => writeFileSync(livePath(), seeded.subarray(0, 6000)), DAMAGED_FILE],
    ['a foreign-key violation (T-125)', () => damage(DELETED_CATEGORY), DISAGREE],
    ['a balance broken from outside (T-126)', () => damage(OVER_REFUND), DISAGREE],
  ])('%s opens the recovery screen, and looking around writes nothing', async (_name, make, reason) => {
    make();
    const before = liveBytes();
    await start();
    expect(screen.getByText(reason)).toBeOnTheScreen();
    expect(screen.queryByLabelText('Sections')).toBeNull();

    await openStart();
    await type('start again');
    await pressInSheet(KEEP);
    await openRestore();
    port.queuePick(null);
    await pressInSheet(CHOOSE);
    await pressInSheet(KEEP);
    port.queuePick(null);
    await press(SAVE_BUTTON);

    expect(liveBytes().equals(before)).toBe(true);
    expect(dbListing()).toEqual(['live.db']);
    expect(launches).toHaveLength(1);
  });

  it('saves the readable sheets to the folder and names the unread one, without touching the file', async () => {
    damagePage('payees');
    const before = liveBytes();
    await start();
    expect(screen.getByText(DAMAGED_FILE)).toBeOnTheScreen();
    port.queuePick(['out']);
    await press(SAVE_BUTTON);
    expect(await screen.findByText('Saved 4 CSV files. Keep them somewhere private.')).toBeOnTheScreen();
    expect(screen.getByText('Could not read: Payees.')).toBeOnTheScreen();
    expect(readdirSync(join(folder, 'out')).map((n) => n.replace(/^pf-export-\d{4}-\d\d-\d\d-\d{4}-/, '')).sort()).toEqual([
      'accounts.csv',
      'categories.csv',
      'commitments.csv',
      'transactions.csv',
    ]);
    expect(liveBytes().equals(before)).toBe(true);
    expect(dbListing()).toEqual(['live.db']);
  });

  it('a bad backup keeps the screen and every byte of the data', async () => {
    damage(OVER_REFUND);
    writeFileSync(join(folder, 'bad.json'), backupText.slice(0, Math.floor(backupText.length / 2)));
    const before = liveBytes();
    await start();
    await openRestore();
    port.queuePick(['bad.json']);
    await pressInSheet(CHOOSE);
    expect(await screen.findByRole('alert')).toHaveTextContent(storageError('backup_corrupt').message);
    expect(queryButton(CONFIRM)).toBeNull();
    expect(screen.getByRole('header', { name: TITLE })).toBeOnTheScreen();
    expect(liveBytes().equals(before)).toBe(true);
    expect(dbListing()).toEqual(['live.db']);
  });

  it('a valid backup is restored, the damaged data is kept aside, and Home opens', async () => {
    randomBytes();
    const damaged = liveBytes();
    writeFileSync(join(folder, 'backup.json'), backupText);
    await start();
    await openRestore();
    port.queuePick(['backup.json']);
    await pressInSheet(CHOOSE);
    expect(await screen.findByRole('button', { name: CONFIRM })).toBeOnTheScreen();
    await armed();
    await pressInSheet(CONFIRM);

    expect(await screen.findByLabelText(heroLabel(d06))).toBeOnTheScreen();
    expect(screen.getByRole('tab', { name: 'Home' })).toBeSelected();
    expect(screen.getByText('Backup restored')).toBeOnTheScreen();
    expect(screen.queryByRole('header', { name: TITLE })).toBeNull();
    expect(launches).toHaveLength(2);
    expect(await portableDump(await launches[1]!.files.open('live.db'))).toBe(d06Dump);
    expect(readFileSync(join(folder, 'db', 'recovery-damaged.db')).equals(damaged)).toBe(true);
  });

  it('a saved copy from before leaves only save and start again, and both files as they are', async () => {
    randomBytes();
    writeFileSync(join(folder, 'db', 'recovery-damaged.db'), 'an earlier copy');
    const before = liveBytes();
    await start();
    // The service answers one question at a time, so the screen's own has been answered when this one is.
    await act(async () => expect(await launches[0]!.startup.recovery!.canRestore()).toBe(false));
    expect(queryButton(RESTORE_BUTTON)).toBeNull();
    expect(liveBytes().equals(before)).toBe(true);
    expect(readFileSync(join(folder, 'db', 'recovery-damaged.db'), 'utf8')).toBe('an earlier copy');
  });

  it('start again, with the words, removes every copy and opens a new, empty app', async () => {
    damage(OVER_REFUND);
    writeFileSync(join(folder, 'db', 'recovery-damaged.db'), 'an earlier copy');
    await start();
    await openStart();
    await type('start again');
    await fireEvent.press(startButton());

    expect(await screen.findByRole('button', { name: 'Skip this' })).toBeOnTheScreen();
    expect(screen.queryByRole('header', { name: TITLE })).toBeNull();
    expect(launches).toHaveLength(2);
    expect(dbListing()).toEqual(['live.db']);
    const db = await launches[1]!.files.open('live.db');
    expect(await db.get('SELECT COUNT(*) AS n FROM transactions')).toEqual({ n: 0 });
  });
});
