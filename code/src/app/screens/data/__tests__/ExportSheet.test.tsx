/// <reference types="node" />
/**
 * The export sheet (Phase 7 Task 22; brief §5.3, S-28, P1-37). Real services over D-02 and the Node file port; the
 * Transactions screen beside it publishes the filter that "Current filter" reads.
 */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AccessibilityInfo } from 'react-native';
import { createCsvService } from '../../../../application/csvService';
import type { AppServices } from '../../../../application/createServices';
import { createWriter } from '../../../../data/writer';
import { ERROR_MESSAGES, storageError } from '../../../../domain/errors';
import { parseCsv } from '../../../../domain/portability/csv';
import { err, ok } from '../../../../domain/result';
import { ANCHOR_TIMESTAMP, testClock } from '../../../../testfixtures/clock';
import { buildD02 } from '../../../../testfixtures/d02';
import { seededIdGenerator } from '../../../../testfixtures/ids';
import { loadDataset, type LoadedDataset } from '../../../../testfixtures/load';
import { createNodeFilePort, type NodeFilePortOptions } from '../../../../testfixtures/nodeFilePort';
import { ServicesProvider } from '../../../ServicesContext';
import { publishTransactionFilter, clearTransactionFilter } from '../../../state/currentTransactionFilter';
import { ThemeProvider } from '../../../theme/ThemeProvider';
import { TransactionsScreen } from '../../transactions/TransactionsScreen';
import { ExportSheet } from '../ExportSheet';

jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);
jest.mock('../../add/AddSheetHost', () => ({ useAddSheet: () => ({ open: jest.fn(), fabRef: { current: null } }) }));

jest.setTimeout(120000);

const spec = buildD02();
/** Every row, the opening balances included: the manifest counts what the list shows, which leaves those out. */
const ALL_COUNT = spec.manifest.transactionCount + spec.accounts.filter((a) => a.opening !== 0).length;
const SAVED = (n: number) => `Saved five files with ${n} transaction${n === 1 ? '' : 's'}.`;
const AUGUST_COUNT = spec.transactions.filter((t) => t.date.startsWith('2026-08')).length;
const EVERYTHING_LINE =
  'Five CSV files: transactions, accounts, categories, payees and regular bills. They hold exact amounts, names and notes, private accounts included. Keep them somewhere private.';
const FILTER_LINE =
  'Transactions that match the filter on the Transactions screen. With no filter, that is all of them. The other four files are complete.';
const PERIOD_LINE =
  'Transactions from these dates only. The other four files are complete. Money that came back may not import without its purchase.';
const ALWAYS_LINE = 'Spending limits, balance checks, bill history and settings are only in a backup file.';
const FOLDER_HINT = 'Choose or create a folder. Android may not allow some folders.';
const PARTIAL_HINT = 'Some files may already be in the folder.';

let loaded: LoadedDataset;
let root = '';
beforeAll(async () => {
  loaded = await loadDataset(spec);
});
afterAll(async () => {
  await loaded.db.close();
});
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'pf-export-ui-'));
  clearTransactionFilter();
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

/** The loaded services plus the two portability pieces the sheet uses, over a Node port. */
function rig(options: Partial<NodeFilePortOptions> = {}) {
  const port = createNodeFilePort({ root, ...options });
  const clock = testClock(ANCHOR_TIMESTAMP);
  const csv = createCsvService({
    db: loaded.db,
    writer: createWriter(loaded.db, { clock }),
    undo: loaded.services.undo,
    filePort: port,
    clock,
    newId: seededIdGenerator('export-ui'),
  });
  const exportCsv = jest.spyOn(csv, 'exportCsv');
  const pickFolder = jest.fn(port.pickFolder);
  const services = { ...loaded.services, portability: { csv }, recovery: { pickFolder } } as unknown as AppServices;
  const written = () => {
    try {
      return readdirSync(join(root, 'out')).sort();
    } catch {
      return [];
    }
  };
  const transactions = () => {
    const name = written().find((f) => f.endsWith('-transactions.csv'))!;
    const parsed = parseCsv(readFileSync(join(root, 'out', name), 'utf8'));
    if (!parsed.ok) throw new Error('unreadable export');
    const { columns, records } = parsed.value;
    return records.map((record) => ({ id: record[columns.indexOf('id')]!, kind: record[columns.indexOf('kind')]! }));
  };
  const transactionRows = () => transactions().length;
  return { port, services, exportCsv, pickFolder, written, transactions, transactionRows };
}

const navigation = { navigate: jest.fn(), isFocused: () => true, addListener: () => () => {} };

async function renderSheet(services: AppServices, options: { withList?: boolean; onClose?: () => void } = {}) {
  const onClose = options.onClose ?? jest.fn();
  const tree = (visible: boolean) => (
    <ThemeProvider>
      <ServicesProvider services={services}>
        {options.withList ? <TransactionsScreen navigation={navigation} /> : null}
        <ExportSheet visible={visible} onClose={onClose} />
      </ServicesProvider>
    </ThemeProvider>
  );
  const view = await render(tree(!options.withList));
  return { ...view, onClose, open: () => view.rerender(tree(true)), close: () => view.rerender(tree(false)) };
}

/** A real export writes and reads back five files: under a loaded test run that takes more than the default second. */
const result = (text: string | RegExp) => screen.findByText(text, {}, { timeout: 30000 });
const button = (name: string) => screen.getByRole('button', { name });
const press = (name: string) => fireEvent.press(button(name));
const choose = (name: string) => fireEvent.press(screen.getByRole('radio', { name }));
/** Picks a day of August 2026 (the anchor month) in the date sheet of one field. */
async function pickDate(field: 'From' | 'To', day: number) {
  await fireEvent.press(screen.getByRole('button', { name: new RegExp(`^${field}, `) }));
  await press(`${day} August 2026`);
}

/** The host nodes that are polite live regions now, and the one that holds a line. TalkBack announces a change only in a region that was there before it. */
const politeRegions = () => screen.container.queryAll((n) => n.props.accessibilityLiveRegion === 'polite');
const regionOf = (text: string) => {
  let node: ReturnType<typeof screen.getByText> | null = screen.getByText(text);
  while (node !== null && node.props.accessibilityLiveRegion !== 'polite') node = node.parent;
  return node;
};

describe('the export sheet', () => {
  it('opens on Everything, with its lines, the folder hint and the Export button', async () => {
    await renderSheet(rig().services);

    expect(screen.getByRole('header', { name: 'Export a spreadsheet' })).toBeOnTheScreen();
    expect(screen.getByRole('radio', { name: 'Everything' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Current filter' })).not.toBeChecked();
    expect(screen.getByRole('radio', { name: 'A period' })).not.toBeChecked();
    expect(screen.getByText(EVERYTHING_LINE)).toBeOnTheScreen();
    expect(screen.getByText(ALWAYS_LINE)).toBeOnTheScreen();
    expect(screen.getByText(FOLDER_HINT)).toBeOnTheScreen();
    expect(button('Export')).toBeEnabled();
    expect(screen.queryByRole('button', { name: /^From/ })).toBeNull();
  });

  it('writes five files with every transaction and shows the count, then Done closes', async () => {
    const r = rig();
    r.port.queuePick(['out']);
    const { onClose } = await renderSheet(r.services);

    await press('Export');

    expect(await result(SAVED(ALL_COUNT))).toBeOnTheScreen();
    expect(r.written()).toHaveLength(5);
    expect(r.transactionRows()).toBe(ALL_COUNT);
    expect(r.exportCsv).toHaveBeenCalledWith({ kind: 'all' }, expect.anything());
    expect(screen.queryByRole('button', { name: 'Export' })).toBeNull();
    await press('Done');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('starts afresh when it is opened again', async () => {
    const r = rig();
    r.port.queuePick(['out']);
    const sheet = await renderSheet(r.services);
    await choose('Current filter');
    await press('Export');
    await result(SAVED(AUGUST_COUNT));
    await press('Done');
    await sheet.close();
    await sheet.open();

    expect(screen.getByRole('radio', { name: 'Everything' })).toBeChecked();
    expect(screen.queryByText(SAVED(AUGUST_COUNT))).toBeNull();
    expect(button('Export')).toBeEnabled();
  });

  it('a cancelled picker writes nothing and leaves the sheet as it was', async () => {
    const r = rig();
    r.port.queuePick(null);
    const { onClose } = await renderSheet(r.services);

    await press('Export');

    await waitFor(() => expect(r.pickFolder).toHaveBeenCalledTimes(1));
    expect(r.exportCsv).not.toHaveBeenCalled();
    expect(r.written()).toEqual([]);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByText('Exporting…')).toBeNull();
    expect(screen.getByRole('radio', { name: 'Everything' })).toBeChecked();
    expect(button('Export')).toBeEnabled();
    expect(onClose).not.toHaveBeenCalled();

    // The next press asks again.
    r.port.queuePick(['out']);
    await press('Export');
    expect(await result(SAVED(ALL_COUNT))).toBeOnTheScreen();
  });

  it('a second press while the folder picker is open asks only once', async () => {
    const r = rig();
    let choose: (value: Awaited<ReturnType<typeof r.port.pickFolder>>) => void = () => {};
    r.pickFolder.mockImplementation(
      () =>
        new Promise((resolve) => {
          choose = resolve;
        }),
    );
    await renderSheet(r.services);

    await press('Export');
    await press('Export');
    expect(r.pickFolder).toHaveBeenCalledTimes(1);

    await act(async () => choose(ok(null)));
    await press('Export');
    expect(r.pickFolder).toHaveBeenCalledTimes(2);
    await act(async () => choose(ok(null)));
  });

  it('while it writes, shows the progress line and ignores presses, Close and a second Export', async () => {
    let release = () => {};
    let held = false;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const r = rig({
      pause: async () => {
        held = true;
        await gate;
      },
    });
    r.port.queuePick(['out']);
    const { onClose } = await renderSheet(r.services);

    await press('Export');
    await waitFor(() => expect(held).toBe(true), { timeout: 30000 });

    expect(screen.getByText('Exporting…')).toBeOnTheScreen();
    expect(button('Export')).toBeDisabled();
    await press('Export');
    await choose('A period');
    await fireEvent.press(screen.getAllByRole('button', { name: 'Close' })[0]!);
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('radio', { name: 'Everything' })).toBeChecked();

    await act(async () => release());
    expect(await result(SAVED(ALL_COUNT))).toBeOnTheScreen();
    expect(screen.queryByText('Exporting…')).toBeNull();
    expect(r.pickFolder).toHaveBeenCalledTimes(1);
  });

  it('says "Exporting…" and the result in one live region that is there before the press, with the spinner hidden', async () => {
    let release = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const r = rig({ pause: () => gate });
    r.port.queuePick(['out']);
    await renderSheet(r.services);
    const before = politeRegions();

    await press('Export');
    await result('Exporting…');
    const region = regionOf('Exporting…');
    expect(before.includes(region!)).toBe(true);
    const [spinner] = screen.container.queryAll((n) => n.type === 'ActivityIndicator');
    expect(spinner!.props.accessibilityElementsHidden).toBe(true);
    expect(spinner!.props.importantForAccessibility).toBe('no-hide-descendants');

    await act(async () => release());
    await result(SAVED(ALL_COUNT));
    expect(regionOf(SAVED(ALL_COUNT)) === region).toBe(true);
  });

  it('stays while the folder picker is open: Close and Back do nothing, and no progress line shows yet', async () => {
    const r = rig();
    r.pickFolder.mockImplementation(() => new Promise(() => {}));
    const { onClose } = await renderSheet(r.services);

    await press('Export');
    for (const close of screen.getAllByRole('button', { name: 'Close' })) await fireEvent.press(close);
    await fireEvent(screen.getByTestId('sheet-modal'), 'requestClose');

    expect(onClose).not.toHaveBeenCalled();
    expect(screen.queryByText('Exporting…')).toBeNull();
  });

  it('does not open again with the result of the last export, however it was hidden', async () => {
    const r = rig();
    r.port.queuePick(['out']);
    const sheet = await renderSheet(r.services);
    await press('Export');
    await result(SAVED(ALL_COUNT));

    await sheet.close();
    await sheet.open();

    expect(screen.queryByText(SAVED(ALL_COUNT))).toBeNull();
    expect(button('Export')).toBeEnabled();
  });

  it('shows a write refusal with the partial-files hint, keeps the sheet open and can be tried again', async () => {
    const r = rig();
    r.exportCsv.mockImplementationOnce(async () => err(storageError('file_write_failed')));
    r.port.queuePick(['out'], ['out']);
    const { onClose } = await renderSheet(r.services);

    await press('Export');

    expect(await screen.findByRole('alert')).toHaveTextContent(ERROR_MESSAGES.file_write_failed!);
    expect(screen.getByText(PARTIAL_HINT)).toBeOnTheScreen();
    expect(screen.queryByText(/^Saved five files/)).toBeNull();
    expect(onClose).not.toHaveBeenCalled();

    await press('Export');
    expect(await result(SAVED(ALL_COUNT))).toBeOnTheScreen();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByText(PARTIAL_HINT)).toBeNull();
  });

  it.each(['storage_full', 'folder_refused'])('shows %s with the partial-files hint', async (rule) => {
    const r = rig();
    r.exportCsv.mockImplementationOnce(async () => err(storageError(rule)));
    r.port.queuePick(['out']);
    await renderSheet(r.services);

    await press('Export');

    expect(await screen.findByRole('alert')).toHaveTextContent(ERROR_MESSAGES[rule]!);
    expect(screen.getByText(PARTIAL_HINT)).toBeOnTheScreen();
  });

  it('shows a read failure without the hint: nothing was written', async () => {
    const r = rig();
    r.exportCsv.mockImplementationOnce(async () => err(storageError('snapshot_invalid')));
    r.port.queuePick(['out']);
    await renderSheet(r.services);

    await press('Export');

    expect(await screen.findByRole('alert')).toHaveTextContent(ERROR_MESSAGES.snapshot_invalid!);
    expect(screen.queryByText(PARTIAL_HINT)).toBeNull();
  });

  it('shows a picker refusal and writes nothing', async () => {
    const r = rig();
    r.pickFolder.mockImplementationOnce(async () => err(storageError('folder_refused')));
    await renderSheet(r.services);

    await press('Export');

    expect(await screen.findByRole('alert')).toHaveTextContent(ERROR_MESSAGES.folder_refused!);
    expect(screen.queryByText(PARTIAL_HINT)).toBeNull();
    expect(r.exportCsv).not.toHaveBeenCalled();
  });

  it('turns a thrown export into the write message, never the exception', async () => {
    const r = rig();
    r.exportCsv.mockImplementationOnce(async () => {
      throw new Error('boom at /secret/path');
    });
    r.port.queuePick(['out']);
    await renderSheet(r.services);

    await press('Export');

    expect(await screen.findByRole('alert')).toHaveTextContent(ERROR_MESSAGES.write_failed!);
    expect(screen.queryByText(/boom/)).toBeNull();
    expect(button('Export')).toBeEnabled();
  });
});

describe('a period', () => {
  it('asks for both dates, and refuses From after To', async () => {
    const r = rig();
    await renderSheet(r.services);
    await choose('A period');

    expect(screen.getByText(PERIOD_LINE)).toBeOnTheScreen();
    expect(screen.queryByText(EVERYTHING_LINE)).toBeNull();
    expect(screen.getByText(ALWAYS_LINE)).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'From, not chosen' })).toHaveTextContent(/Choose/);
    expect(screen.getByRole('button', { name: 'To, not chosen' })).toBeOnTheScreen();
    expect(button('Choose both dates')).toBeDisabled();

    await pickDate('From', 10);
    expect(screen.getByRole('button', { name: 'From, 10 Aug' })).toBeOnTheScreen();
    expect(button('Choose both dates')).toBeDisabled();

    await pickDate('To', 9);
    expect(button('The first date must be on or before the last date')).toBeDisabled();
    await press('The first date must be on or before the last date');
    expect(r.pickFolder).not.toHaveBeenCalled();

    await pickDate('To', 10);
    expect(button('Export')).toBeEnabled();
  });

  it('cannot choose a day after today, and can choose days 29 to 31 of a past month', async () => {
    await renderSheet(rig().services);
    await choose('A period');
    await fireEvent.press(screen.getByRole('button', { name: 'To, not chosen' }));

    expect(screen.getByRole('header', { name: 'To' })).toBeOnTheScreen();
    expect(button('17 Aug, not available')).toBeDisabled();
    expect(button('Next month')).toBeDisabled();
    await press('17 Aug, not available');
    expect(screen.getByRole('header', { name: 'To' })).toBeOnTheScreen();
    await press('Previous month');
    await press('31 July 2026');
    expect(screen.getByRole('button', { name: 'To, 31 Jul' })).toBeOnTheScreen();
    expect(screen.queryByText(/Days 29 to 31/)).toBeNull();
  });

  it.each(['From', 'To'] as const)('gives focus back to the %s field when its date sheet closes', async (field) => {
    const send = jest.spyOn(AccessibilityInfo, 'sendAccessibilityEvent').mockImplementation(() => {});
    const focused = () => send.mock.calls.map(([node]) => (node as unknown as { props: { accessibilityLabel?: string } }).props.accessibilityLabel);
    await renderSheet(rig().services);
    await choose('A period');

    send.mockClear();
    await pickDate(field, 10);
    await waitFor(() => expect(focused().at(-1)).toBe(`${field}, 10 Aug`));

    // Closed without a pick, too.
    await fireEvent.press(screen.getByRole('button', { name: `${field}, 10 Aug` }));
    send.mockClear();
    await fireEvent.press(screen.getAllByRole('button', { name: 'Close' })[0]!);
    await waitFor(() => expect(focused().at(-1)).toBe(`${field}, 10 Aug`));
    send.mockRestore();
  });

  it('writes the transactions of those days, both included', async () => {
    const r = rig();
    r.port.queuePick(['out']);
    await renderSheet(r.services);
    await choose('A period');
    await pickDate('From', 1);
    await pickDate('To', 10);
    const expected = spec.transactions.filter((t) => t.date >= '2026-08-01' && t.date <= '2026-08-10').length;
    expect(expected).toBeGreaterThan(0);

    await press('Export');

    expect(await result(SAVED(expected))).toBeOnTheScreen();
    expect(r.transactionRows()).toBe(expected);
    expect(r.exportCsv).toHaveBeenCalledWith({ kind: 'period', from: '2026-08-01', to: '2026-08-10' }, expect.anything());
  });
});

describe('the current filter', () => {
  it('shows its line', async () => {
    await renderSheet(rig().services);
    await choose('Current filter');

    expect(screen.getByText(FILTER_LINE)).toBeOnTheScreen();
    expect(screen.queryByText(EVERYTHING_LINE)).toBeNull();
    expect(screen.getByText(ALWAYS_LINE)).toBeOnTheScreen();
  });

  async function exportCurrent(r: ReturnType<typeof rig>, sheet: Awaited<ReturnType<typeof renderSheet>>) {
    await sheet.open();
    await choose('Current filter');
    await press('Export');
    await result(/^Saved five files/);
    return r.transactionRows();
  }

  it('with a category filter on the Transactions screen, writes the count the list shows', async () => {
    const category = spec.transactions.find((t) => t.date.startsWith('2026-08') && t.kind === 'out')!.category!;
    const r = rig();
    r.port.queuePick(['out']);
    const sheet = await renderSheet(r.services, { withList: true });
    await screen.findByText(/transactions? · /);
    await press('Category filter, all categories');
    await fireEvent.press(await screen.findByRole('radio', { name: new RegExp(`^${category}(,|$)`) }));
    const shown = spec.transactions.filter((t) => t.date.startsWith('2026-08') && t.category === category).length;
    expect(shown).toBeGreaterThan(0);
    await screen.findByText(new RegExp(`^${shown} transactions? · `));

    expect(await exportCurrent(r, sheet)).toBe(shown);
    expect(screen.getByText(SAVED(shown))).toBeOnTheScreen();
  });

  const listItems = (): { type: string; key: string }[] => screen.getByTestId('transaction-list').props.data;
  const listedIds = () => listItems().filter((i) => i.type === 'row').map((i) => i.key.replace('tx:', ''));

  /** The IDs of every row the list shows for its filter, each page asked for as a scroll would. */
  async function allListedIds(count: number) {
    await screen.findByText(new RegExp(`^${count} transactions? · `));
    while (listedIds().length < count) {
      const before = listedIds().length;
      await fireEvent(screen.getByTestId('transaction-list'), 'endReached');
      await waitFor(() => expect(listedIds().length).toBeGreaterThan(before), { timeout: 30000 });
    }
    return listedIds().sort();
  }

  const inMonth = (month: string) => spec.transactions.filter((t) => t.date.startsWith(month)).length;
  const spentThisMonth = spec.transactions.filter((t) => t.date.startsWith('2026-08') && (t.kind === 'out' || t.kind === 'back')).length;

  // PL7-13, doc 17 §2: Period is part of the filter, "This month" by default.
  it.each([
    ['the default', [], inMonth('2026-08'), 0],
    ['This month chosen again', ['Last month', 'This month'], inMonth('2026-08'), 0],
    ['Last month', ['Last month'], inMonth('2026-07'), 0],
    // All time with nothing else is "no filter": everything, so also the opening balances the list never shows.
    ['All time', ['All time'], spec.manifest.transactionCount, ALL_COUNT - spec.manifest.transactionCount],
    ['a narrowed filter', ['Spent'], spentThisMonth, 0],
  ])('writes the rows the list shows: %s', async (_name, presses, count, openings) => {
    expect(count).toBeGreaterThan(0);
    const r = rig();
    r.port.queuePick(['out']);
    const sheet = await renderSheet(r.services, { withList: true });
    await screen.findByText(/transactions? · /);
    for (const name of presses) await press(name);
    const listed = await allListedIds(count);

    await exportCurrent(r, sheet);

    const rows = r.transactions();
    expect(rows.filter((t) => t.kind !== 'start').map((t) => t.id).sort()).toEqual(listed);
    expect(rows.filter((t) => t.kind === 'start')).toHaveLength(openings);
  });

  it('before the Transactions screen was ever opened, writes this month', async () => {
    const r = rig();
    r.port.queuePick(['out']);
    const sheet = await renderSheet(r.services);
    await choose('Current filter');
    await press('Export');

    expect(await result(SAVED(AUGUST_COUNT))).toBeOnTheScreen();
    expect(r.exportCsv).toHaveBeenCalledWith({ kind: 'filter', filter: { period: 'this' } }, expect.anything());
  });

  it('is read at the moment of export', async () => {
    const r = rig();
    r.port.queuePick(['out']);
    await renderSheet(r.services);
    await choose('Current filter');
    publishTransactionFilter({ period: { month: '2026-07' } });

    await press('Export');

    await result(/^Saved five files/);
    expect(r.exportCsv).toHaveBeenCalledWith({ kind: 'filter', filter: { period: { month: '2026-07' } } }, expect.anything());
  });
});
