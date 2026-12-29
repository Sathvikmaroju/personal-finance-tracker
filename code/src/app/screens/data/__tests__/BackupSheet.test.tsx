/// <reference types="node" />
/**
 * The backup sheet (Phase 7 Task 20b; brief §5.1, ND7-1 to ND7-3, F-21, T-70). The real session of `startServices`
 * over files and the Node file port, so the verified write and the backup time are the app's own.
 */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AccessibilityInfo } from 'react-native';
import { startServices, type AppServices } from '../../../../application/createServices';
import type { FolderRef } from '../../../../application/files/filePort';
import { createNodeDatabaseFiles } from '../../../../data/sqlite/nodeSqliteDatabase';
import { storageError } from '../../../../domain/errors';
import { err, ok, type Result } from '../../../../domain/result';
import { ANCHOR_TIMESTAMP, testClock } from '../../../../testfixtures/clock';
import { nodeHasher } from '../../../../testfixtures/hash';
import { seededIdGenerator } from '../../../../testfixtures/ids';
import { createNodeFilePort, type NodeFilePort, type NodeFilePortOptions } from '../../../../testfixtures/nodeFilePort';
import { ToastHost } from '../../../components/ToastHost';
import { ServicesProvider } from '../../../ServicesContext';
import { ThemeProvider } from '../../../theme/ThemeProvider';
import { BackupSheet } from '../BackupSheet';

jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);

jest.setTimeout(120000);

const TITLE = 'Export a backup file';
const DISCLOSURE = 'This file contains all your financial data in readable form. Keep it somewhere private.';
const FOLDER_HINT = 'Choose or create a folder. Android may not allow some folders.';
const PICK = 'Choose a folder';
const PROGRESS = 'Saving the backup…';

let root = '';
let port: NodeFilePort;
let services: AppServices;
let close: () => Promise<void>;

beforeEach(async () => {
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
  root = mkdtempSync(join(tmpdir(), 'pf-backup-ui-'));
  await start();
});
afterEach(async () => {
  await close();
  rmSync(root, { recursive: true, force: true });
  jest.restoreAllMocks();
});

async function start(options: Partial<NodeFilePortOptions> = {}): Promise<void> {
  mkdirSync(join(root, 'db'), { recursive: true });
  port = createNodeFilePort({ root, ...options });
  const startup = await startServices({
    files: createNodeDatabaseFiles(join(root, 'db'), 'live.db'),
    liveName: 'live.db',
    filePort: port,
    hasher: nodeHasher,
    clock: testClock(ANCHOR_TIMESTAMP),
    newId: seededIdGenerator('backup-ui'),
  });
  if (startup.services === null) throw new Error('the app did not start');
  services = startup.services;
  close = startup.close;
}

async function renderSheet(props: { onSaved?: (name: string) => void; noOnSaved?: boolean } = {}) {
  const onClose = jest.fn();
  const onSaved = jest.fn(props.onSaved);
  const tree = (visible: boolean) => (
    <ThemeProvider>
      <ServicesProvider services={services}>
        <ToastHost>
          <BackupSheet visible={visible} onClose={onClose} onSaved={props.noOnSaved ? undefined : onSaved} />
        </ToastHost>
      </ServicesProvider>
    </ThemeProvider>
  );
  const view = await render(tree(true));
  return { ...view, onClose, onSaved, show: (visible: boolean) => view.rerender(tree(visible)) };
}

const pickButton = () => screen.getByRole('button', { name: PICK });
const press = () => fireEvent.press(pickButton());
const written = () => (existsSync(join(root, 'out')) ? readdirSync(join(root, 'out')).sort() : []);
const lastBackupAt = async () => (await services.preferences.get()).lastBackupAt;
/** A real backup reads and writes files: under a loaded test run that takes more than the default second. */
const found = (text: string | RegExp) => screen.findByText(text, {}, { timeout: 30000 });
const toastShown = () => screen.queryByTestId('toast');

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

/** Holds the next write until `release`, then lets the real port do it. */
function holdWrite(real: NodeFilePort['writeTextVerified'] = port.writeTextVerified) {
  const gate = deferred<void>();
  const spy = jest.spyOn(port, 'writeTextVerified').mockImplementation(async (...args) => {
    await gate.promise;
    return real(...args);
  });
  return { spy, release: () => act(async () => gate.resolve()) };
}

describe('BackupSheet before the picker', () => {
  it('shows the title, what the file holds and the folder hint, and opens no picker by itself', async () => {
    const pick = jest.spyOn(port, 'pickFolder');
    await renderSheet();
    expect(screen.getByRole('header', { name: TITLE })).toBeTruthy();
    expect(screen.getByText(DISCLOSURE)).toBeTruthy();
    expect(screen.getByText(FOLDER_HINT)).toBeTruthy();
    expect(pickButton()).toBeEnabled();
    expect(screen.queryByText(PROGRESS)).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(pick).not.toHaveBeenCalled();
  });

  it('closes from its Close button', async () => {
    const view = await renderSheet();
    await fireEvent.press(screen.getAllByRole('button', { name: 'Close' })[0]!);
    expect(view.onClose).toHaveBeenCalled();
    expect(view.onSaved).not.toHaveBeenCalled();
  });
});

describe('BackupSheet backup', () => {
  it('writes one file, shows the name the system gave, records the time, tells onSaved once and then closes', async () => {
    const view = await renderSheet();
    expect(await lastBackupAt()).toBeNull();
    port.queuePick(['out']);
    await press();
    const toast = await found(/^Backup saved as /);
    const files = written();
    expect(files).toHaveLength(1);
    expect(files[0]).toMatch(/^pf-backup-\d{4}-\d{2}-\d{2}-\d{4}\.json$/);
    expect(toast).toHaveTextContent(`Backup saved as ${files[0]}`);
    expect(await lastBackupAt()).toBe(ANCHOR_TIMESTAMP);
    expect(view.onSaved).toHaveBeenCalledTimes(1);
    expect(view.onSaved).toHaveBeenCalledWith(files[0]);
    expect(view.onClose).toHaveBeenCalledTimes(1);
    // The erase flow moves on in `onSaved`, and reads a `onClose` before it as "left without a backup".
    expect(view.onSaved.mock.invocationCallOrder[0]).toBeLessThan(view.onClose.mock.invocationCallOrder[0]!);
  });

  it('names the file the system made when the wanted name is taken', async () => {
    const view = await renderSheet();
    port.queuePick(['out'], ['out']);
    await press();
    await waitFor(() => expect(view.onSaved).toHaveBeenCalledTimes(1), { timeout: 30000 });
    const first = view.onSaved.mock.calls[0]![0] as string;
    await press();
    await waitFor(() => expect(view.onSaved).toHaveBeenCalledTimes(2), { timeout: 30000 });
    const second = first.replace('.json', ' (1).json');
    expect(view.onSaved).toHaveBeenLastCalledWith(second);
    expect(screen.getByText(`Backup saved as ${second}`)).toBeTruthy();
    expect(written()).toEqual([second, first].sort());
  });

  it('works with no onSaved', async () => {
    const view = await renderSheet({ noOnSaved: true });
    port.queuePick(['out']);
    await press();
    await found(/^Backup saved as /);
    expect(view.onClose).toHaveBeenCalledTimes(1);
    expect(written()).toHaveLength(1);
  });

  it('is ready again when it opens after a save', async () => {
    const view = await renderSheet();
    port.queuePick(['out'], ['out']);
    await press();
    await found(/^Backup saved as /);
    await view.show(false);
    await view.show(true);
    expect(pickButton()).toBeEnabled();
    expect(screen.queryByText(PROGRESS)).toBeNull();
    await press();
    await waitFor(() => expect(written()).toHaveLength(2), { timeout: 30000 });
  });

  it('stays while the folder picker is open: Close and Back do nothing, and no progress line shows yet', async () => {
    const view = await renderSheet();
    jest.spyOn(port, 'pickFolder').mockReturnValue(new Promise(() => {}));
    await press();
    for (const button of screen.getAllByRole('button', { name: 'Close' })) await fireEvent.press(button);
    await fireEvent(screen.getByTestId('sheet-modal'), 'requestClose');
    expect(view.onClose).not.toHaveBeenCalled();
    expect(screen.queryByText(PROGRESS)).toBeNull();
  });

  it('does not report a written backup as failed when the listener throws', async () => {
    const view = await renderSheet({
      onSaved: () => {
        throw new Error('listener fault');
      },
    });
    port.queuePick(['out']);
    await press();
    await found(/^Backup saved as /);
    expect(view.onSaved).toHaveBeenCalledTimes(1);
    // The toast is the only alert: no refusal is on the sheet.
    expect(screen.queryByText(storageError('write_failed').message)).toBeNull();
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(view.onClose).toHaveBeenCalledTimes(1);
    expect(written()).toHaveLength(1);
  });

  it('writes nothing and says nothing when the picker is cancelled', async () => {
    const view = await renderSheet();
    const write = jest.spyOn(port, 'writeTextVerified');
    port.queuePick(null);
    await press();
    expect(write).not.toHaveBeenCalled();
    expect(written()).toEqual([]);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(toastShown()).toBeNull();
    expect(screen.queryByText(PROGRESS)).toBeNull();
    expect(view.onSaved).not.toHaveBeenCalled();
    expect(view.onClose).not.toHaveBeenCalled();
    expect(await lastBackupAt()).toBeNull();
    // The sheet is as it was: the next press opens the picker again.
    port.queuePick(['out']);
    await press();
    await found(/^Backup saved as /);
    expect(view.onSaved).toHaveBeenCalledTimes(1);
  });

  it('starts one backup for a double tap', async () => {
    const view = await renderSheet();
    const gate = deferred<Result<FolderRef | null>>();
    const pick = jest.spyOn(port, 'pickFolder').mockReturnValue(gate.promise);
    const write = jest.spyOn(port, 'writeTextVerified');
    mkdirSync(join(root, 'out'));
    await press();
    await press();
    expect(pick).toHaveBeenCalledTimes(1);
    await act(async () => gate.resolve(ok({ uri: join(root, 'out') })));
    await found(/^Backup saved as /);
    expect(write).toHaveBeenCalledTimes(1);
    expect(written()).toHaveLength(1);
    expect(view.onSaved).toHaveBeenCalledTimes(1);
  });

  it('shows progress and ignores presses and close requests while it writes', async () => {
    const view = await renderSheet();
    const write = holdWrite();
    port.queuePick(['out']);
    await press();
    const line = await found(PROGRESS);
    let region: typeof line | null = line;
    while (region !== null && region.props.accessibilityLiveRegion === undefined) region = region.parent;
    expect(region?.props.accessibilityLiveRegion).toBe('polite');
    expect(pickButton()).toBeDisabled();
    await press();
    for (const button of screen.getAllByRole('button', { name: 'Close' })) await fireEvent.press(button);
    await fireEvent(screen.getByTestId('sheet-modal'), 'requestClose');
    expect(view.onClose).not.toHaveBeenCalled();
    expect(view.onSaved).not.toHaveBeenCalled();
    await write.release();
    await found(/^Backup saved as /);
    expect(write.spy).toHaveBeenCalledTimes(1);
    expect(view.onClose).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(PROGRESS)).toBeNull();
  });
});

describe('BackupSheet refusals', () => {
  const REFUSALS = [
    ['file_write_failed', 'The file could not be saved. Choose another folder and try again'],
    ['storage_full', 'There is not enough space. Free some space or choose another folder'],
    ['folder_refused', 'The app cannot use that folder. Choose or create another one'],
    ['backup_verify_failed', 'The backup did not read back correctly, so it was not saved. Try again'],
  ] as const;

  async function expectRefused(view: Awaited<ReturnType<typeof renderSheet>>, message: string) {
    expect(await found(message)).toBeTruthy();
    expect(screen.getByRole('alert')).toHaveTextContent(message);
    expect(screen.getByRole('header', { name: TITLE })).toBeTruthy();
    expect(pickButton()).toBeEnabled();
    expect(screen.queryByText(PROGRESS)).toBeNull();
    expect(toastShown()).toBeNull();
    expect(view.onSaved).not.toHaveBeenCalled();
    expect(view.onClose).not.toHaveBeenCalled();
    expect(await lastBackupAt()).toBeNull();
  }

  it.each(REFUSALS)('keeps the sheet open with the message of %s', async (rule, message) => {
    const view = await renderSheet();
    jest.spyOn(port, 'writeTextVerified').mockResolvedValue(err(storageError(rule)));
    port.queuePick(['out']);
    await press();
    await expectRefused(view, message);
  });

  it('shows the refusal of a real failed write, and leaves no partial file', async () => {
    await close();
    await start({ failAt: 'write' });
    const view = await renderSheet();
    port.queuePick(['out']);
    await press();
    await expectRefused(view, 'The file could not be saved. Choose another folder and try again');
    expect(written()).toEqual([]);
  });

  it('shows the refusal of the picker itself and writes nothing', async () => {
    const view = await renderSheet();
    jest.spyOn(port, 'pickFolder').mockResolvedValue(err(storageError('folder_refused')));
    const write = jest.spyOn(port, 'writeTextVerified');
    await press();
    await expectRefused(view, 'The app cannot use that folder. Choose or create another one');
    expect(write).not.toHaveBeenCalled();
  });

  it.each(['pickFolder', 'writeTextVerified'] as const)('shows plain words when %s throws', async (method) => {
    const view = await renderSheet();
    jest.spyOn(port, method).mockRejectedValue(new Error('EIO /secret/path'));
    port.queuePick(['out']);
    await press();
    await expectRefused(view, 'This could not be saved. Nothing was changed');
    expect(screen.queryByText(/EIO|secret/)).toBeNull();
  });

  it('keeps the message through a cancelled pick, and drops it when the next backup runs', async () => {
    const view = await renderSheet();
    const message = 'There is not enough space. Free some space or choose another folder';
    // Read before the spy: the held write below must call the port itself, not the spy.
    const real = port.writeTextVerified;
    jest.spyOn(port, 'writeTextVerified').mockResolvedValueOnce(err(storageError('storage_full')));
    port.queuePick(['out'], null, ['out']);
    await press();
    await found(message);
    await press();
    expect(screen.getByText(message)).toBeTruthy();
    const write = holdWrite(real);
    await press();
    await found(PROGRESS);
    expect(screen.queryByText(message)).toBeNull();
    await write.release();
    await found(/^Backup saved as /);
    expect(view.onSaved).toHaveBeenCalledTimes(1);
  });

  it('forgets a refusal when the sheet closes', async () => {
    const view = await renderSheet();
    jest.spyOn(port, 'writeTextVerified').mockResolvedValue(err(storageError('storage_full')));
    port.queuePick(['out']);
    await press();
    await found(/not enough space/);
    await view.show(false);
    await view.show(true);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByText(DISCLOSURE)).toBeTruthy();
  });
});
