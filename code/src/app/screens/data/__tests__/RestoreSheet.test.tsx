/**
 * The restore sheet (Phase 7 Task 21; F-22, P1-37, S-27; brief §5.2, §6; T-70, T-72, T-75, T-118, T-120, T-121).
 * The real app over real files through the Node adapters. The sheet is opened from the Settings tab, where "Your data"
 * will be, so a restore has to bring the person to Home. Expected values are literals, the dataset manifests or plain
 * SQL reads of the source dataset.
 */
/// <reference types="node" />
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AccessibilityInfo } from 'react-native';
import App from '../../../../../App';
import { startServices, type AppStartup } from '../../../../application/createServices';
import { createDeviceServices } from '../../../../application/deviceServices';
import { canonicalDump, portableDump } from '../../../../data/dump';
import { readSnapshot } from '../../../../data/portability/snapshot';
import { SCHEMA_VERSION } from '../../../../data/schema/v1';
import { createNodeDatabaseFiles } from '../../../../data/sqlite/nodeSqliteDatabase';
import type { DatabaseFiles } from '../../../../data/sqlite/sqlDatabase';
import { ERROR_MESSAGES, storageError } from '../../../../domain/errors';
import { sumMoney } from '../../../../domain/money';
import { encodeBackup } from '../../../../domain/portability/backupFormat';
import type { Snapshot } from '../../../../domain/portability/types';
import { err, ok } from '../../../../domain/result';
import { ANCHOR_TIMESTAMP, testClock } from '../../../../testfixtures/clock';
import { buildD02 } from '../../../../testfixtures/d02';
import { buildD06 } from '../../../../testfixtures/d06';
import type { DatasetSpec } from '../../../../testfixtures/dataset';
import { nodeHasher } from '../../../../testfixtures/hash';
import { seededIdGenerator } from '../../../../testfixtures/ids';
import { loadDataset } from '../../../../testfixtures/load';
import { createNodeFilePort, type NodeFilePort } from '../../../../testfixtures/nodeFilePort';
import { formatMoneyRow } from '../../../format/money';

jest.setTimeout(180000);

jest.mock('../../../../application/deviceServices', () => ({ createDeviceServices: jest.fn() }));
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);

/** The Settings screen with a button that opens the sheet, as the "Restore from backup" row will. */
jest.mock('../../settings/SettingsScreen', () => {
  const React = require('react');
  const { Pressable, Text, View } = require('react-native');
  return {
    SettingsScreen: () => {
      const { RestoreSheet } = require('../RestoreSheet');
      const [open, setOpen] = React.useState(false);
      return React.createElement(
        View,
        null,
        React.createElement(
          Pressable,
          { accessibilityRole: 'button', accessibilityLabel: 'open restore', onPress: () => setOpen(true) },
          React.createElement(Text, null, 'open restore'),
        ),
        React.createElement(RestoreSheet, { visible: open, onClose: () => setOpen(false) }),
      );
    },
  };
});

const mockedCreate = jest.mocked(createDeviceServices);

const TITLE = 'Restore from a backup?';
const BODY =
  'Everything currently on this device is replaced by the contents of the backup file. There is no merge and no undo. Export a backup of what is here first if you are unsure.';
const CHOOSE = 'Choose a file';
const CHOOSE_OTHER = 'Choose a different file';
const KEEP = 'Keep it';
const CONFIRM = 'Replace and restore';
const CHECKING = 'Checking the file…';
const RESTORING = 'Restoring…';
const NEWER_HINT = 'Update the app, then try again. Your data was not changed.';
/** Not this year for the app's clock, so the year shows. */
const CREATED_AT = '2025-11-03T21:07:00+05:30';

const header = {
  format: 'personal-finance-tracker-backup' as const,
  formatVersion: 1 as const,
  schemaVersion: SCHEMA_VERSION,
  appVersion: '1.0.0',
  createdAt: CREATED_AT,
};

let shared = '';
let template = '';
let backupText = '';
let snapshot: Snapshot;
let d02: DatasetSpec;
let d06: DatasetSpec;
let d06Dump = '';
let d06Transactions = 0;

beforeAll(async () => {
  shared = mkdtempSync(join(tmpdir(), 'pf-restore-sheet-'));
  template = join(shared, 'd02.db');
  d02 = buildD02();
  const before = await loadDataset(d02);
  await before.db.run('UPDATE preferences SET onboarding_done = 1');
  await before.db.exec(`VACUUM INTO '${template.replace(/\\/g, '/')}'`);
  await before.db.close();

  d06 = buildD06();
  const after = await loadDataset(d06);
  await after.db.run('UPDATE preferences SET onboarding_done = 1');
  const read = await readSnapshot(after.db);
  if (!read.ok) throw new Error(read.error.rule);
  snapshot = read.value;
  backupText = await encodeBackup(header, snapshot, nodeHasher);
  d06Dump = await portableDump(after.db);
  d06Transactions = (await after.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM transactions'))!.n;
  await after.db.close();
});

afterAll(() => {
  rmSync(shared, { recursive: true, force: true });
});

/** Home's hero line for a dataset: the manifest balances of the accounts that are not cards. */
function heroLabel(spec: DatasetSpec): string {
  const assets = spec.accounts.filter((a) => a.subtype !== 'card').map((a) => spec.manifest.balancesByAccount[a.name]!);
  return `Money available, ${formatMoneyRow(sumMoney(assets), 'none')}. Opens your accounts.`;
}

let folder = '';
let port: NodeFilePort;
let launches: { startup: AppStartup; files: DatabaseFiles }[] = [];

beforeEach(() => {
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
  folder = mkdtempSync(join(tmpdir(), 'pf-restore-'));
  mkdirSync(join(folder, 'db'));
  copyFileSync(template, join(folder, 'db', 'live.db'));
  port = createNodeFilePort({ root: folder });
  launches = [];
  mockedCreate.mockImplementation(async () => {
    const files = createNodeDatabaseFiles(join(folder, 'db'), 'live.db');
    const startup = await startServices({
      files,
      liveName: 'live.db',
      filePort: port,
      hasher: nodeHasher,
      clock: testClock(ANCHOR_TIMESTAMP),
      newId: seededIdGenerator(`restore-sheet-${launches.length}`),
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

/** Writes a file the picker can give, and returns its name. */
function file(name: string, text: string | Buffer): string {
  writeFileSync(join(folder, name), text);
  return name;
}

const backupServiceOf = () => launches[0]!.startup.services!.portability!.backup;
const liveDb = async (launch = 0) => launches[launch]!.files.open('live.db');
const liveDump = async () => canonicalDump(await liveDb());

const button = (name: string) => screen.getByRole('button', { name });
const queryButton = (name: string) => screen.queryByRole('button', { name });
const press = async (name: string) => fireEvent.press(button(name));
const sheetClose = async () => fireEvent.press(within(screen.getByTestId('sheet')).getByRole('button', { name: 'Close' }));
const androidBack = async () => fireEvent(screen.getByTestId('sheet-modal'), 'requestClose');

async function openSheet() {
  await render(<App />);
  await fireEvent.press(await screen.findByRole('tab', { name: 'Settings' }));
  await press('open restore');
  expect(await screen.findByRole('header', { name: TITLE })).toBeOnTheScreen();
}

/** Picks `name` and waits for the file's details. */
async function choose(name: string, via = CHOOSE) {
  port.queuePick([name]);
  await press(via);
  expect(await screen.findByRole('button', { name: CONFIRM })).toBeOnTheScreen();
  await armed();
}

/** The confirm button takes a press only a moment after it appears (ND7-11). */
const armed = () => waitFor(() => expect(button(CONFIRM)).toBeEnabled(), { timeout: 10000 });

/** A promise the test resolves. */
function held<T>() {
  let release!: (value: T) => void;
  const promise = new Promise<T>((resolve) => {
    release = resolve;
  });
  return { promise, release };
}

describe('step 1: the warning and the file, before anything destructive', () => {
  it('shows the warning, "Choose a file" and "Keep it", and no destructive button or details (T-70)', async () => {
    await openSheet();
    expect(screen.getByText(BODY)).toBeOnTheScreen();
    expect(button(CHOOSE)).toBeEnabled();
    expect(button(KEEP)).toBeEnabled();
    expect(queryButton(CONFIRM)).toBeNull();
    expect(screen.queryByLabelText(/^Made on/)).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('"Keep it" closes the sheet, opens no picker and writes nothing', async () => {
    await openSheet();
    const before = await liveDump();
    const pick = jest.spyOn(port, 'pickFiles');
    await press(KEEP);
    expect(screen.queryByRole('header', { name: TITLE })).toBeNull();
    expect(pick).not.toHaveBeenCalled();
    expect(await liveDump()).toBe(before);
  });

  it('a cancelled picker changes nothing and says nothing (ND7-2)', async () => {
    await openSheet();
    const before = await liveDump();
    const pick = jest.spyOn(port, 'pickFiles');
    port.queuePick(null);
    await press(CHOOSE);
    await waitFor(() => expect(pick).toHaveBeenCalledWith('backup', false));
    expect(screen.getByRole('header', { name: TITLE })).toBeOnTheScreen();
    expect(button(CHOOSE)).toBeEnabled();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByText(CHECKING)).toBeNull();
    expect(queryButton(CONFIRM)).toBeNull();
    expect(await liveDump()).toBe(before);
  });

  it('a second press while the picker is open opens no second picker', async () => {
    await openSheet();
    const gate = held<ReturnType<typeof ok<readonly never[]>>>();
    const pick = jest.spyOn(port, 'pickFiles').mockReturnValue(gate.promise);
    await press(CHOOSE);
    await press(CHOOSE);
    expect(pick).toHaveBeenCalledTimes(1);
    await act(async () => gate.release(ok([])));
    await press(CHOOSE);
    expect(pick).toHaveBeenCalledTimes(2);
  });

  it('closed while the picker is open: the late file is dropped, and the next opening can pick again', async () => {
    await openSheet();
    const gate = held<Awaited<ReturnType<NodeFilePort['pickFiles']>>>();
    const pick = jest.spyOn(port, 'pickFiles').mockReturnValueOnce(gate.promise);
    const inspect = jest.spyOn(backupServiceOf(), 'inspect');
    await press(CHOOSE);
    await sheetClose();
    await press('open restore');
    await act(async () => gate.release(ok([{ uri: join(folder, 'late.json'), name: 'late.json' }])));
    expect(inspect).not.toHaveBeenCalled();
    expect(screen.queryByRole('alert')).toBeNull();
    pick.mockRestore();
    await choose(file('backup.json', backupText));
  });

  it('shows the progress line while the file is checked, with no destructive button', async () => {
    await openSheet();
    const gate = held<Awaited<ReturnType<ReturnType<typeof backupServiceOf>['inspect']>>>();
    jest.spyOn(backupServiceOf(), 'inspect').mockReturnValue(gate.promise);
    port.queuePick([file('backup.json', backupText)]);
    await press(CHOOSE);
    expect(await screen.findByText(CHECKING)).toBeOnTheScreen();
    expect(button(CHOOSE)).toBeDisabled();
    expect(queryButton(CONFIRM)).toBeNull();
    await act(async () => gate.release(ok({ createdAt: CREATED_AT, transactions: 7, schemaVersion: 1, checksum: 'x' })));
    expect(screen.queryByText(CHECKING)).toBeNull();
    await armed();
  });

  it('closed while checking: the late answer does not show on the next opening', async () => {
    await openSheet();
    const gate = held<Awaited<ReturnType<ReturnType<typeof backupServiceOf>['inspect']>>>();
    jest.spyOn(backupServiceOf(), 'inspect').mockReturnValue(gate.promise);
    port.queuePick([file('backup.json', backupText)]);
    await press(CHOOSE);
    expect(await screen.findByText(CHECKING)).toBeOnTheScreen();
    await sheetClose();
    expect(screen.queryByRole('header', { name: TITLE })).toBeNull();
    await act(async () => gate.release(ok({ createdAt: CREATED_AT, transactions: 7, schemaVersion: 1, checksum: 'x' })));
    await press('open restore');
    expect(button(CHOOSE)).toBeEnabled();
    expect(screen.queryByText(CHECKING)).toBeNull();
    expect(queryButton(CONFIRM)).toBeNull();
  });
});

describe('step 2: the file details, then the confirm', () => {
  it('shows the date and time, the transaction count and the data format of the file (S-27)', async () => {
    await openSheet();
    await choose(file('backup.json', backupText));
    expect(screen.getByLabelText('Made on, 3 Nov 2025, 9:07 pm')).toBeOnTheScreen();
    expect(screen.getByLabelText(`Transactions, ${d06Transactions}`)).toBeOnTheScreen();
    expect(screen.getByLabelText('Data format, 1')).toBeOnTheScreen();
    expect(screen.getByText(BODY)).toBeOnTheScreen();
    expect(button(CONFIRM)).toBeEnabled();
    expect(button(KEEP)).toBeEnabled();
    expect(queryButton(CHOOSE)).toBeNull();
  });

  it('the confirm appears disabled where "Choose a file" was, and takes no press for 600 ms (ND7-11)', async () => {
    await openSheet();
    const gate = held<Awaited<ReturnType<ReturnType<typeof backupServiceOf>['inspect']>>>();
    jest.spyOn(backupServiceOf(), 'inspect').mockReturnValue(gate.promise);
    const restore = jest.spyOn(backupServiceOf(), 'restore').mockReturnValue(new Promise(() => {}));
    port.queuePick([file('backup.json', backupText)]);
    await press(CHOOSE);
    jest.useFakeTimers();
    try {
      await act(async () => gate.release(ok({ createdAt: CREATED_AT, transactions: 7, schemaVersion: 1, checksum: 'x' })));
      expect(button(CONFIRM)).toBeDisabled();
      await press(CONFIRM);
      expect(restore).not.toHaveBeenCalled();
      await act(() => jest.advanceTimersByTime(599));
      expect(button(CONFIRM)).toBeDisabled();
      await act(() => jest.advanceTimersByTime(1));
      expect(button(CONFIRM)).toBeEnabled();
      await press(CONFIRM);
      expect(restore).toHaveBeenCalledTimes(1);
    } finally {
      jest.useRealTimers();
    }
  });

  it('"Keep it" writes nothing, and the next opening starts again at step 1', async () => {
    await openSheet();
    const before = await liveDump();
    const restore = jest.spyOn(backupServiceOf(), 'restore');
    await choose(file('backup.json', backupText));
    await press(KEEP);
    expect(screen.queryByRole('header', { name: TITLE })).toBeNull();
    expect(restore).not.toHaveBeenCalled();
    expect(await liveDump()).toBe(before);
    expect(launches).toHaveLength(1);

    await press('open restore');
    expect(button(CHOOSE)).toBeEnabled();
    expect(queryButton(CONFIRM)).toBeNull();
    expect(screen.queryByLabelText(/^Made on/)).toBeNull();
  });

  it('the close button and Android back close the sheet, at both steps, with nothing written', async () => {
    await openSheet();
    const before = await liveDump();
    await androidBack();
    expect(screen.queryByRole('header', { name: TITLE })).toBeNull();
    await press('open restore');
    await choose(file('backup.json', backupText));
    await sheetClose();
    expect(screen.queryByRole('header', { name: TITLE })).toBeNull();
    expect(await liveDump()).toBe(before);
  });

  it('confirm restores the file, opens Home with the restored figure and says so (T-75)', async () => {
    expect(heroLabel(d06)).not.toBe(heroLabel(d02));
    await openSheet();
    await choose(file('backup.json', backupText));
    await press(CONFIRM);

    // A real restore and a reload of the whole app run before Home shows; under a full parallel check this takes seconds.
    expect(await screen.findByLabelText(heroLabel(d06), {}, { timeout: 30000 })).toBeOnTheScreen();
    expect(screen.getByRole('tab', { name: 'Home' })).toBeSelected();
    expect(screen.getByText('Backup restored')).toBeOnTheScreen();
    expect(screen.queryByRole('header', { name: TITLE })).toBeNull();
    expect(launches).toHaveLength(2);
    expect(await portableDump(await liveDb(1))).toBe(d06Dump);

    // The toast is for the one start after the restore.
    await screen.unmount();
    await render(<App />);
    expect(await screen.findByRole('tab', { name: 'Home' }, { timeout: 30000 })).toBeSelected();
    expect(screen.queryByText('Backup restored')).toBeNull();
  });

  it('while it restores: the progress line, both buttons disabled, close and back ignored, one restore (ND7-1)', async () => {
    await openSheet();
    await choose(file('backup.json', backupText));
    const gate = held<Awaited<ReturnType<ReturnType<typeof backupServiceOf>['restore']>>>();
    const restore = jest.spyOn(backupServiceOf(), 'restore').mockReturnValue(gate.promise);
    await press(CONFIRM);
    await press(CONFIRM);
    expect(screen.getByText(RESTORING)).toBeOnTheScreen();
    expect(button(CONFIRM)).toBeDisabled();
    expect(button(KEEP)).toBeDisabled();
    await press(KEEP);
    await sheetClose();
    await androidBack();
    expect(screen.getByRole('header', { name: TITLE })).toBeOnTheScreen();
    expect(restore).toHaveBeenCalledTimes(1);
    await act(async () => gate.release(err(storageError('write_failed'))));
    expect(screen.queryByText(RESTORING)).toBeNull();
    expect(button(KEEP)).toBeEnabled();
  });

  it('two presses before the screen updates start one restore', async () => {
    await openSheet();
    await choose(file('backup.json', backupText));
    const restore = jest.spyOn(backupServiceOf(), 'restore').mockReturnValue(new Promise(() => {}));
    const confirm = button(CONFIRM);
    await act(async () => {
      await fireEvent.press(confirm);
      await fireEvent.press(confirm);
    });
    expect(restore).toHaveBeenCalledTimes(1);
  });

  it('confirms with the checksum of the inspected file', async () => {
    await openSheet();
    await choose(file('backup.json', backupText));
    const restore = jest.spyOn(backupServiceOf(), 'restore').mockResolvedValue(err(storageError('write_failed')));
    await press(CONFIRM);
    await screen.findByRole('alert');
    const checksum = JSON.parse(backupText.slice(0, backupText.indexOf('\n'))).checksum as string;
    expect(restore).toHaveBeenCalledWith({ uri: join(folder, 'backup.json'), name: 'backup.json' }, { checksum });
  });
});

/** The D-06 backup with its payload changed; the checksum is computed again, so only the content is wrong. */
async function changed(change: (tables: Record<string, { columns: string[]; rows: (string | number | null)[][] }>) => void) {
  const tables = JSON.parse(JSON.stringify(snapshot));
  change(tables);
  return encodeBackup(header, tables, nodeHasher);
}

/** The D-06 backup with its header line changed. */
function withHeader(change: (line: Record<string, unknown>) => void): string {
  const end = backupText.indexOf('\n');
  const line = JSON.parse(backupText.slice(0, end));
  change(line);
  return `${JSON.stringify(line)}${backupText.slice(end)}`;
}

/** The refusal, one way on ("Choose a different file"), nothing destructive, and the live data as it was. */
async function expectRefused(rule: string, before: string) {
  expect(await screen.findByRole('alert')).toHaveTextContent(ERROR_MESSAGES[rule]!);
  expect(button(CHOOSE_OTHER)).toBeEnabled();
  expect(button(KEEP)).toBeEnabled();
  expect(queryButton(CHOOSE)).toBeNull();
  expect(queryButton(CONFIRM)).toBeNull();
  expect(screen.queryByText(NEWER_HINT) !== null).toBe(rule === 'backup_newer');
  expect(screen.queryByText(CHECKING)).toBeNull();
  expect(await liveDump()).toBe(before);
  expect(launches).toHaveLength(1);
}

describe('a file that is refused when it is checked (T-118, T-121)', () => {
  const cases: [string, string, () => Promise<string | Buffer> | string | Buffer][] = [
    ['not a backup of this app', 'backup_not_ours', () => 'date,amount\n2026-01-01,5\n'],
    ['from a newer schema', 'backup_newer', () => encodeBackup({ ...header, schemaVersion: SCHEMA_VERSION + 1 }, snapshot, nodeHasher)],
    ['of a newer file format', 'backup_newer', () => withHeader((line) => (line.format_version = 2))],
    ['cut short', 'backup_corrupt', () => backupText.slice(0, Math.floor(backupText.length * 0.6))],
    ['holding an unknown table', 'backup_unknown_table', () => changed((t) => (t.extra = { columns: ['id'], rows: [] }))],
    [
      'with a count that does not match',
      'backup_counts',
      () => withHeader((line) => ((line.counts as Record<string, number>).accounts += 1)),
    ],
    [
      'holding a loan account',
      'backup_has_loans',
      () => changed((t) => (t.accounts!.rows[t.accounts!.rows.length - 1]![t.accounts!.columns.indexOf('subtype')] = 'loan')),
    ],
    ['larger than the app reads', 'file_too_large', () => Buffer.alloc(32 * 1024 * 1024 + 1, 'a')],
  ];

  it.each(cases)('a file %s shows the reason and changes nothing', async (_, rule, make) => {
    await openSheet();
    const before = await liveDump();
    port.queuePick([file('bad.json', await make())]);
    await press(CHOOSE);
    await expectRefused(rule, before);
    expect(screen.queryByLabelText(/^Made on/)).toBeNull();
  });

  it('a file that cannot be read shows the reason', async () => {
    await openSheet();
    const before = await liveDump();
    port.queuePick(['missing.json']);
    await press(CHOOSE);
    await expectRefused('file_read_failed', before);
  });

  it('a picker that fails, and a picker or a check that throws, show "could not be read"', async () => {
    await openSheet();
    const before = await liveDump();
    const pick = jest.spyOn(port, 'pickFiles').mockResolvedValueOnce(err(storageError('file_read_failed')));
    await press(CHOOSE);
    await expectRefused('file_read_failed', before);
    pick.mockRejectedValueOnce(new Error('native'));
    await press(CHOOSE_OTHER);
    await expectRefused('file_read_failed', before);
    expect(screen.queryByText('native')).toBeNull();
    pick.mockRestore();
    jest.spyOn(backupServiceOf(), 'inspect').mockRejectedValue(new Error('native'));
    port.queuePick([file('backup.json', backupText)]);
    await press(CHOOSE_OTHER);
    await expectRefused('file_read_failed', before);
  });

  it('closing drops the reason: the next opening starts clean', async () => {
    await openSheet();
    port.queuePick([file('bad.json', 'no')]);
    await press(CHOOSE);
    await screen.findByRole('button', { name: CHOOSE_OTHER });
    await press(KEEP);
    await press('open restore');
    expect(button(CHOOSE)).toBeEnabled();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('"Choose a different file": a cancel keeps the reason, a good file replaces it with the details', async () => {
    await openSheet();
    port.queuePick([file('bad.json', 'no')]);
    await press(CHOOSE);
    await screen.findByRole('button', { name: CHOOSE_OTHER });
    const pick = jest.spyOn(port, 'pickFiles');
    port.queuePick(null);
    await press(CHOOSE_OTHER);
    await waitFor(() => expect(pick).toHaveBeenCalled());
    expect(screen.getByRole('alert')).toHaveTextContent(ERROR_MESSAGES.backup_not_ours!);
    expect(button(CHOOSE_OTHER)).toBeEnabled();

    await choose(file('backup.json', backupText), CHOOSE_OTHER);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByRole('button', { name: CHOOSE_OTHER })).toBeNull();
  });
});

describe('a restore that is refused at the confirm (T-120)', () => {
  /** The reason at step 2: the details stay, the destructive button is gone. */
  async function expectRefusedAtConfirm(rule: string, before: string) {
    await expectRefused(rule, before);
    expect(screen.getByLabelText('Made on, 3 Nov 2025, 9:07 pm')).toBeOnTheScreen();
    expect(screen.queryByText(RESTORING)).toBeNull();
  }

  it('a file that changed after it was chosen', async () => {
    await openSheet();
    const before = await liveDump();
    await choose(file('backup.json', backupText));
    file('backup.json', await changed((t) => (t.payees!.rows.length = 0)));
    await press(CONFIRM);
    await expectRefusedAtConfirm('restore_stale', before);
  });

  it('after a refusal, a bad second file leaves no details of the first one', async () => {
    await openSheet();
    await choose(file('backup.json', backupText));
    jest.spyOn(backupServiceOf(), 'restore').mockResolvedValue(err(storageError('write_failed')));
    await press(CONFIRM);
    await screen.findByRole('button', { name: CHOOSE_OTHER });
    port.queuePick([file('bad.json', 'no')]);
    await press(CHOOSE_OTHER);
    expect(await screen.findByText(ERROR_MESSAGES.backup_not_ours!)).toBeOnTheScreen();
    expect(screen.queryByLabelText(/^Made on/)).toBeNull();
    expect(queryButton(CONFIRM)).toBeNull();
  });

  it('records that do not add up', async () => {
    await openSheet();
    const before = await liveDump();
    await choose(
      file('backup.json', await changed((t) => (t.transactions!.rows[0]![t.transactions!.columns.indexOf('amount_paise')] = -5))),
    );
    await press(CONFIRM);
    await expectRefusedAtConfirm('restore_check_failed', before);
  });

  it('a write that fails, and a restore that throws', async () => {
    await openSheet();
    const before = await liveDump();
    await choose(file('backup.json', backupText));
    const restore = jest.spyOn(backupServiceOf(), 'restore').mockResolvedValueOnce(err(storageError('write_failed')));
    await press(CONFIRM);
    await expectRefusedAtConfirm('write_failed', before);

    restore.mockRejectedValueOnce(new Error('native'));
    await choose('backup.json', CHOOSE_OTHER);
    await press(CONFIRM);
    await expectRefusedAtConfirm('write_failed', before);
    expect(screen.queryByText('native')).toBeNull();
    expect(screen.queryByText('Backup restored')).toBeNull();
  });
});
