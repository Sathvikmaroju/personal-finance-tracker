/// <reference types="node" />
/**
 * The import review screen (Phase 7 Task 23; brief §5.4 and §8, S-29, doc 16 §2). Real services over real databases
 * and the Node file port, inside a small stack so that Back, "Done" and leaving are real. The files are the D-16
 * defect files and their clean sheets (doc 23); the expected strings are the brief's, typed here.
 */
import { createNavigationContainerRef, NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { AccessibilityInfo, Text } from 'react-native';
import { createCsvService, type CsvPauseStep, type CsvService } from '../../../../application/csvService';
import { createServices, type AppServices } from '../../../../application/createServices';
import { initializeDatabase } from '../../../../data/bootstrap';
import { canonicalDump } from '../../../../data/dump';
import { openNodeSqliteDatabase } from '../../../../data/sqlite/nodeSqliteDatabase';
import type { SqlDatabase } from '../../../../data/sqlite/sqlDatabase';
import { createWriter } from '../../../../data/writer';
import { storageError } from '../../../../domain/errors';
import type { ImportIssue, ImportNote, ImportPreview } from '../../../../domain/portability/types';
import { err, ok } from '../../../../domain/result';
import { ANCHOR_TIMESTAMP, testClock } from '../../../../testfixtures/clock';
import { seededIdGenerator } from '../../../../testfixtures/ids';
import { createNodeFilePort, type NodeFilePortOptions } from '../../../../testfixtures/nodeFilePort';
import { ToastHost } from '../../../components/ToastHost';
import { ServicesProvider } from '../../../ServicesContext';
import { ThemeProvider } from '../../../theme/ThemeProvider';
import { ImportScreen } from '../ImportScreen';

jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);

jest.setTimeout(120000);

const D16 = resolve(__dirname, '../../../../testfixtures/d16');
const clean = (name: string) => join(D16, 'clean', `${name}.csv`);
const REFERENCES = ['accounts', 'categories', 'payees', 'commitments'].map(clean);
const CLEAN = [clean('transactions'), ...REFERENCES];
/** The defect file as the transaction sheet, with the four clean sheets (manifest `howToImport`). */
const defect = (name: string) => [join(D16, name), ...REFERENCES];

/** 90 rows of transactions and 43 reference rows (manifest `cleanRows` and `counts`). */
const CLEAN_ROWS = 133;

const FIRST_USE = 'Choose up to five CSV files from an export. Nothing is added until you confirm.';
const NOTE = 'Rows are matched on their own id, so importing the same file twice never doubles anything.';
const LEFT_OUT = 'Rows with problems are left out. Correct them in your file, then import it again.';
const CAP_HINT = 'The most is ₹99,99,99,999.99, or ₹9,99,99,99,99,999.99 for a move or a balance.';
const FOLDER_HINT = 'Choose or create a folder. Android may not allow some folders.';

let root = '';
const opened: SqlDatabase[] = [];
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'pf-import-ui-'));
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
});
afterEach(async () => {
  jest.restoreAllMocks();
  for (const db of opened.splice(0)) await db.close();
  rmSync(root, { recursive: true, force: true });
});

interface RigOptions {
  port?: Partial<NodeFilePortOptions>;
  pause?: (step: CsvPauseStep) => Promise<void>;
  db?: SqlDatabase;
}

/** An empty install (no default rows), the real CSV service over it, and a scripted folder picker. */
async function rig(options: RigOptions = {}) {
  const db = options.db ?? openNodeSqliteDatabase(':memory:');
  if (options.db === undefined) opened.push(db);
  const clock = testClock(ANCHOR_TIMESTAMP);
  const newId = seededIdGenerator('import-ui');
  const booted = await initializeDatabase(db, { clock, newId, seedDefaults: false });
  if (!booted.ok) throw new Error(booted.error.rule);
  const built = await createServices({ db, clock, newId });
  if (!built.ok) throw new Error(built.error.rule);
  const port = createNodeFilePort({ root, ...options.port });
  const csv: CsvService = createCsvService({
    db,
    writer: createWriter(db, { clock }),
    undo: built.value.undo,
    filePort: port,
    clock,
    newId: seededIdGenerator(`import-ui-csv-${opened.length}`),
    pause: options.pause,
  });
  /** The service's own read, for a test that holds the spy back. */
  const realValidate = csv.validate;
  const spies = {
    validate: jest.spyOn(csv, 'validate'),
    importCsv: jest.spyOn(csv, 'importCsv'),
    discard: jest.spyOn(csv, 'discard'),
  };
  const pickFolder = jest.fn(port.pickFolder);
  const services = { ...built.value, portability: { csv }, recovery: { pickFolder } } as unknown as AppServices;
  return { db, port, csv, services, pickFolder, realValidate, ...spies };
}

type Stack = { YourData: undefined; ImportReview: undefined };
const Stack = createNativeStackNavigator<Stack>();
const Origin = () => <Text>the origin screen</Text>;

async function open(services: AppServices) {
  const ref = createNavigationContainerRef<Stack>();
  await render(
    <ThemeProvider>
      <ServicesProvider services={services}>
        <ToastHost>
          <NavigationContainer ref={ref}>
            <Stack.Navigator>
              <Stack.Screen name="YourData" component={Origin} />
              <Stack.Screen name="ImportReview" component={ImportScreen as never} />
            </Stack.Navigator>
          </NavigationContainer>
        </ToastHost>
      </ServicesProvider>
    </ThemeProvider>,
  );
  await act(async () => ref.navigate('ImportReview'));
  return { ref, back: () => act(async () => ref.goBack()) };
}

/**
 * Two presses before the screen can render the first: the second reaches the handler while the control is still on.
 * `fireEvent` renders between presses, so the host's click handler is called directly.
 */
const pressTwice = (name: string) =>
  act(async () => {
    const { onClick } = button(name).props as { onClick: (event: object) => void };
    const event = { nativeEvent: {}, persist: () => {}, currentTarget: null, target: null };
    onClick(event);
    onClick(event);
  });

/** A read of five files takes more than the default second on a loaded machine. */
const shown = (text: string | RegExp) => screen.findByText(text, {}, { timeout: 30000 });
const labelled = (text: string) => screen.findByLabelText(text, {}, { timeout: 30000 });
const button = (name: string) => screen.getByRole('button', { name });
const press = (name: string) => fireEvent.press(button(name));
const onScreen = () => screen.queryByRole('button', { name: /^(Choose files|Done)$/ }) !== null;

/** Picks the files and waits for the preview's box. */
async function choose(port: { queuePick(...p: (readonly string[] | null)[]): void }, files: readonly string[]) {
  port.queuePick(files);
  await press('Choose files');
  await labelled('Rows read, 134');
}

/** Picks files and waits for any text, for a refusal or a preview with another count. */
async function chooseAndSee(
  port: { queuePick(...p: (readonly string[] | null)[]): void },
  files: readonly string[],
  text: string,
) {
  port.queuePick(files);
  await press('Choose files');
  await shown(text);
}

const file = (name: string, text: string) => {
  const path = join(root, name);
  writeFileSync(path, text);
  return path;
};

const box = (label: string, value: number) => screen.getByLabelText(`${label}, ${value}`);
const counts = (read: number, skipped: number, fresh: number, problems: number) => {
  box('Rows read', read);
  box('Already here, skipped', skipped);
  box('New', fresh);
  box('With problems', problems);
};

describe('first use and the pick', () => {
  it('says what to choose, with one button, and no confirm', async () => {
    const { services } = await rig();
    await open(services);

    expect(screen.getByText(FIRST_USE)).toBeOnTheScreen();
    expect(button('Choose files')).toBeEnabled();
    expect(screen.queryByRole('button', { name: /^Add |^Nothing new/ })).toBeNull();
  });

  it('keeps the screen as it was on a cancelled pick', async () => {
    const { services, port, validate, db } = await rig();
    const before = await canonicalDump(db);
    await open(services);

    port.queuePick(null);
    await press('Choose files');

    expect(screen.getByText(FIRST_USE)).toBeOnTheScreen();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(validate).not.toHaveBeenCalled();
    expect(await canonicalDump(db)).toBe(before);
  });

  it('keeps the preview on a cancelled second pick', async () => {
    const { services, port, discard } = await rig();
    await open(services);
    port.queuePick(CLEAN);
    await press('Choose files');
    await labelled(`Rows read, ${CLEAN_ROWS}`);

    port.queuePick(null);
    await press('Choose files');

    box('Rows read', CLEAN_ROWS);
    expect(button(`Add ${CLEAN_ROWS} rows`)).toBeEnabled();
    expect(discard).not.toHaveBeenCalled();
  });

  it('shows the reading line and takes no second pick while the files are read', async () => {
    const { services, port, csv, validate, realValidate } = await rig();
    let release = () => {};
    const gate = new Promise<void>((done) => (release = done));
    validate.mockImplementation(async (files) => {
      await gate;
      return realValidate(files);
    });
    const pickFiles = jest.spyOn(csv, 'pickFiles');
    await open(services);

    port.queuePick(CLEAN);
    await press('Choose files');

    expect(await shown('Reading the files…')).toBeOnTheScreen();
    expect(button('Choose files')).toBeDisabled();
    expect(pickFiles).toHaveBeenCalledTimes(1);

    await act(async () => release());
    await labelled(`Rows read, ${CLEAN_ROWS}`);
    expect(screen.queryByText('Reading the files…')).toBeNull();
  });

  it('opens one picker on two presses in one tick', async () => {
    const { services, port, csv } = await rig();
    const pickFiles = jest.spyOn(csv, 'pickFiles');
    await open(services);
    port.queuePick(null, null);

    await pressTwice('Choose files');

    expect(pickFiles).toHaveBeenCalledTimes(1);
  });

  it('asks the picker for CSV files, more than one', async () => {
    const { services, port } = await rig();
    const pickFiles = jest.spyOn(port, 'pickFiles');
    await open(services);

    port.queuePick(null);
    await press('Choose files');

    expect(pickFiles).toHaveBeenCalledWith('csv', true);
  });
});

describe('the preview', () => {
  it('counts a clean set, offers the add, and writes nothing yet', async () => {
    const { services, port, db } = await rig();
    const before = await canonicalDump(db);
    await open(services);

    port.queuePick(CLEAN);
    await press('Choose files');
    await labelled(`Rows read, ${CLEAN_ROWS}`);

    counts(CLEAN_ROWS, 0, CLEAN_ROWS, 0);
    expect(screen.getByText('Already here — skipped')).toBeOnTheScreen();
    expect(screen.getByText(NOTE)).toBeOnTheScreen();
    expect(screen.queryByText(LEFT_OUT)).toBeNull();
    expect(screen.queryByRole('header', { name: 'Rows with problems' })).toBeNull();
    expect(screen.queryByRole('header', { name: 'Notes' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Save the problem list' })).toBeNull();
    expect(button(`Add ${CLEAN_ROWS} rows`)).toBeEnabled();
    expect(button('Choose files')).toBeEnabled();
    expect(await canonicalDump(db)).toBe(before);
  });

  it('names the row and the reason of an unknown account before any write (T-114)', async () => {
    const { services, port, db } = await rig();
    const before = await canonicalDump(db);
    await open(services);

    await choose(port, defect('01-unknown-account.csv'));

    counts(134, 0, 133, 1);
    expect(screen.getByText(LEFT_OUT)).toBeOnTheScreen();
    expect(screen.getByRole('header', { name: 'Rows with problems' })).toBeOnTheScreen();
    expect(screen.getByText('Transactions, row 7')).toBeOnTheScreen();
    expect(screen.getByText('Uses an account that is not on this device or in these files')).toBeOnTheScreen();
    expect(
      screen.getByLabelText('Transactions, row 7. Uses an account that is not on this device or in these files'),
    ).toBeOnTheScreen();
    expect(screen.queryByText(/^The most is/)).toBeNull();
    expect(await canonicalDump(db)).toBe(before);
  });

  it('shows the cap hint once, with the amounts from the money formatter', async () => {
    const { services, port } = await rig();
    await open(services);

    await choose(port, defect('14-over-cap-entry.csv'));

    expect(screen.getByLabelText('Transactions, row 16. That amount is too large.')).toBeOnTheScreen();
    expect(screen.getAllByText(CAP_HINT)).toHaveLength(1);
  });

  it('shows a warning as a note, not as a problem', async () => {
    const { services, port } = await rig();
    await open(services);

    await choose(port, defect('11-formula-text.csv'));

    expect(screen.getByRole('header', { name: 'Notes' })).toBeOnTheScreen();
    expect(
      screen.getByLabelText('Transactions, row 13. Text starting like a spreadsheet formula is kept as plain text'),
    ).toBeOnTheScreen();
    expect(screen.queryByRole('header', { name: 'Rows with problems' })).toBeNull();
    box('With problems', 0);
  });

  it('shows the note of a file with no version line', async () => {
    const { services, port } = await rig();
    await open(services);

    port.queuePick(defect('09-missing-header.csv'));
    await press('Choose files');
    await labelled(`Rows read, ${CLEAN_ROWS}`);

    expect(
      screen.getByLabelText('Transactions, row 1. The version line is missing, so the file’s version could not be checked'),
    ).toBeOnTheScreen();
  });

  it('gives every reason its line and every warning its line, in the sheet names of the app', async () => {
    const { services, port, validate } = await rig();
    const reasons: readonly [ImportIssue['reason'], string][] = [
      ['unknown_account', 'Uses an account that is not on this device or in these files'],
      ['unknown_category', 'Uses a category that is not on this device or in these files'],
      ['unknown_parent', 'The spending this money came back from is not on this device or in these files'],
      ['parent_invalid', 'The spending this money came back from has its own problem'],
      ['loan_row', 'Uses a kind of account this app does not support yet'],
      ['card_without_due_day', 'The card has no due day. Add one in the accounts file'],
      ['name_clash', 'That name is already used by a different item. Rename one and try again'],
      ['partial_group', 'Belongs to a set of linked entries, and another one is missing or has a problem'],
      ['over_refund', 'More cannot come back than was spent'],
      ['invalid_kind', 'The type of entry is not one the app knows'],
      ['invalid_amount', 'The amount is not valid. Use a whole number of paise'],
      ['amount_too_large', 'That amount is too large.'],
      ['future_date', 'The date or time is in the future'],
      ['invalid_date', 'The date is not a real date'],
      ['invalid_time', 'The time is not a real time'],
      ['invalid_id', 'The id in this row is not one the app can read'],
      ['invalid_shape', 'This row is not set up correctly'],
      ['archived_not_zero', 'An archived account would not end at zero. Bring it back, then import again'],
      ['invalid_text', 'The text has characters the app cannot read. Save the file as CSV UTF-8 and try again'],
      ['duplicate_in_file', 'The same id is used earlier in this file'],
    ];
    const warnings: readonly [ImportNote['file'], ImportNote['warning'], string, string][] = [
      ['transactions', 'no_header', 'Transactions', 'The version line is missing, so the file’s version could not be checked'],
      ['accounts', 'unknown_column', 'Accounts', 'A column the app does not know was ignored'],
      ['transactions', 'payee_cleared', 'Transactions', 'The payee was not found, so this is added with no payee'],
      ['commitments', 'bill_cleared', 'Regular bills', 'The regular bill was not found, so this is added with no bill'],
      ['payees', 'payee_name_clash', 'Payees', 'A payee with this name is already here, so this one is not added'],
      ['categories', 'formula_text', 'Categories', 'Text starting like a spreadsheet formula is kept as plain text'],
    ];
    const preview: ImportPreview = {
      token: 'crafted',
      read: 26,
      added: 0,
      skipped: 0,
      invalid: reasons.map(([reason], i) => ({ file: 'transactions', row: i + 3, id: null, reason })),
      warnings: warnings.map(([file, warning], i) => ({ file, row: i + 2, warning })),
      digest: 'crafted',
    };
    validate.mockResolvedValue(ok(preview));
    await open(services);

    port.queuePick([clean('transactions')]);
    await press('Choose files');
    await labelled('Rows read, 26');

    reasons.forEach(([, line], i) => {
      expect(screen.getByLabelText(`Transactions, row ${i + 3}. ${line}`)).toBeOnTheScreen();
    });
    warnings.forEach(([, , sheet, line], i) => {
      expect(screen.getByLabelText(`${sheet}, row ${i + 2}. ${line}`)).toBeOnTheScreen();
    });
  });

  it('keeps the add disabled when only rows with problems are new', async () => {
    const { services, port, importCsv } = await rig();
    await open(services);
    const bad = file('bad.csv', readFileSync(join(D16, '01-unknown-account.csv'), 'utf8'));

    port.queuePick([bad]);
    await press('Choose files');
    await shown('Nothing new to add');

    expect(button('Nothing new to add')).toBeDisabled();
    await press('Nothing new to add');
    expect(importCsv).not.toHaveBeenCalled();
  });

  it('says that files with no rows hold none', async () => {
    const { services, port } = await rig();
    await open(services);
    const columns = readFileSync(clean('transactions'), 'utf8').split('\r\n').slice(0, 2).join('\r\n');

    await chooseAndSee(port, [file('empty.csv', `${columns}\r\n`)], 'These files hold no rows.');

    expect(screen.queryByLabelText(/^Rows read/)).toBeNull();
    expect(screen.queryByRole('button', { name: /^Add |^Nothing new/ })).toBeNull();
    expect(button('Choose files')).toBeEnabled();
  });
});

describe('a file that is refused', () => {
  const refused = async (files: readonly string[], message: string) => {
    const made = await rig();
    const before = await canonicalDump(made.db);
    await open(made.services);
    await chooseAndSee(made.port, files, message);
    expect(screen.getByRole('alert')).toHaveTextContent(message);
    expect(screen.queryByLabelText(/^Rows read/)).toBeNull();
    expect(button('Choose files')).toBeEnabled();
    expect(await canonicalDump(made.db)).toBe(before);
  };

  it('names the two format numbers of a newer file', async () => {
    await refused(
      defect('10-newer-schema.csv'),
      'This file was created by a newer version of the app. Update the app to import it',
    );
    expect(screen.getByText('The file is format 2. This app reads up to format 1.')).toBeOnTheScreen();
  });

  it('gives no format hint for a version that is not a safe whole number', async () => {
    const columns = readFileSync(clean('transactions'), 'utf8').split('\r\n')[1]!;
    await refused(
      [file('huge.csv', `# personal-finance-tracker,schema_version=1e999\r\n${columns}\r\n`)],
      'This file was created by a newer version of the app. Update the app to import it',
    );
    expect(screen.queryByText(/^The file is format/)).toBeNull();
  });

  it('names the row near a broken quote', async () => {
    await refused(
      [file('broken.csv', 'a,b\r\n"open,1\r\n')],
      'This file is not set up as a CSV file. A quote may be missing. Check it and try again',
    );
    expect(screen.getByText('Check near row 2.')).toBeOnTheScreen();
  });

  it('refuses a file that is not an export', async () => {
    await refused([file('other.csv', 'a,b\r\n1,2\r\n')], 'This is not a CSV file exported by this app');
    expect(screen.queryByText(/^Check near|^The file is format/)).toBeNull();
  });

  it('refuses a file that has lost a column', async () => {
    const lines = readFileSync(clean('transactions'), 'utf8').split('\r\n');
    await refused(
      [file('short.csv', `${lines[0]}\r\n${lines[1]!.replace(/,amount_paise/, '')}\r\n`)],
      'A column the app needs is missing from this file',
    );
  });

  it('refuses two files of one kind', async () => {
    await refused(
      [clean('transactions'), join(D16, '01-unknown-account.csv')],
      'Two of these files hold the same kind of records. Choose one of them',
    );
  });

  it('refuses more than five files', async () => {
    await refused([...CLEAN, clean('payees')], 'Choose five files or fewer');
  });

  it('refuses a file that cannot be read', async () => {
    await refused(
      [join(root, 'missing.csv')],
      'This file could not be read. Choose it again, or choose another file',
    );
  });

  it.each([
    ['file_too_large', 'This file is too large for the app to read. Choose a different file'],
    ['csv_total_too_large', 'The amounts in this file add up to more than the app can hold, so nothing was imported'],
  ])('shows the reason for %s', async (rule, message) => {
    const { services, port, validate } = await rig();
    validate.mockResolvedValue(err(storageError(rule)));
    await open(services);

    await chooseAndSee(port, CLEAN, message);

    expect(screen.getByRole('alert')).toHaveTextContent(message);
  });

  it('shows the picker refusal', async () => {
    const { services, csv } = await rig();
    jest.spyOn(csv, 'pickFiles').mockResolvedValue(err(storageError('file_read_failed')));
    await open(services);

    await press('Choose files');

    expect(await screen.findByRole('alert')).toHaveTextContent('This file could not be read.', { exact: false });
  });

  it('shows plain words when the read throws', async () => {
    const { services, port, validate } = await rig();
    validate.mockRejectedValue(new Error('secret cell text'));
    await open(services);

    await chooseAndSee(port, CLEAN, 'This file could not be read. Choose it again, or choose another file');

    expect(screen.queryByText(/secret/)).toBeNull();
  });

  it('can choose again after a refusal', async () => {
    const { services, port } = await rig();
    await open(services);
    await chooseAndSee(port, [file('other.csv', 'a,b\r\n1,2\r\n')], 'This is not a CSV file exported by this app');

    port.queuePick(CLEAN);
    await press('Choose files');
    await labelled(`Rows read, ${CLEAN_ROWS}`);

    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('adding the rows', () => {
  it('adds them and shows the result, then adds none the second time (T-74)', async () => {
    const first = await rig();
    const { back } = await open(first.services);
    first.port.queuePick(CLEAN);
    await press('Choose files');
    await labelled(`Rows read, ${CLEAN_ROWS}`);

    await press(`Add ${CLEAN_ROWS} rows`);
    expect(await shown('Import finished')).toBeOnTheScreen();

    expect(screen.getByRole('header', { name: 'Import finished' })).toBeOnTheScreen();
    box('Rows read', CLEAN_ROWS);
    box('Already here, skipped', 0);
    expect(screen.getByText('Already here — skipped')).toBeOnTheScreen();
    box('Added', CLEAN_ROWS);
    expect(screen.queryByLabelText(/^With problems|^New, /)).toBeNull();
    expect(screen.getByText(NOTE)).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: /^Add |^Choose files$|^Save the problem list$/ })).toBeNull();
    const rows = await first.db.all<{ n: number }>('SELECT COUNT(*) AS n FROM transactions');
    expect(rows[0]!.n).toBe(90);

    await press('Done');
    expect(screen.getByText('the origin screen')).toBeOnTheScreen();
    expect(onScreen()).toBe(false);

    const second = await rig({ db: first.db });
    await open(second.services);
    second.port.queuePick(CLEAN);
    await press('Choose files');
    await labelled(`Rows read, ${CLEAN_ROWS}`);
    counts(CLEAN_ROWS, CLEAN_ROWS, 0, 0);
    expect(button('Nothing new to add')).toBeDisabled();
  });

  it('writes "Add 1 row" for one row, and counts the rows with problems in the result', async () => {
    const first = await rig();
    await addCleanSet(first);
    await open(first.services);

    first.port.queuePick(defect('11-formula-text.csv'));
    await press('Choose files');
    await labelled('Rows read, 134');
    counts(134, CLEAN_ROWS, 1, 0);

    await press('Add 1 row');
    await shown('Import finished');
    box('Added', 1);
    expect(screen.queryByLabelText(/^With problems/)).toBeNull();
  });

  it('shows the rows with problems in the result when there are any', async () => {
    const { services, port } = await rig();
    await open(services);
    await choose(port, defect('01-unknown-account.csv'));

    await press('Add 133 rows');
    await shown('Import finished');

    box('Added', 133);
    box('With problems', 1);
  });

  it('writes once on a double tap, with every control off and Back ignored while it writes', async () => {
    let release = () => {};
    const gate = new Promise<void>((done) => (release = done));
    const made = await rig({ pause: (step) => (step === 'planned' ? gate : Promise.resolve()) });
    const { back } = await open(made.services);
    await choose(made.port, defect('01-unknown-account.csv'));

    await pressTwice('Add 133 rows');

    expect(made.importCsv).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Adding rows…')).toBeOnTheScreen();
    expect(button('Add 133 rows')).toBeDisabled();
    expect(button('Choose files')).toBeDisabled();
    expect(button('Save the problem list')).toBeDisabled();
    await back();
    expect(screen.queryByText('the origin screen')).toBeNull();
    expect(screen.getByText('Adding rows…')).toBeOnTheScreen();

    await act(async () => release());
    await shown('Import finished');
    expect(screen.queryByText('Adding rows…')).toBeNull();
    const rows = await made.db.all<{ n: number }>('SELECT COUNT(*) AS n FROM transactions');
    expect(rows[0]!.n).toBe(90);

    await back();
    expect(screen.getByText('the origin screen')).toBeOnTheScreen();
  });

  it('refuses a preview that the data has moved past, and writes nothing', async () => {
    const { services, port, db } = await rig();
    await open(services);
    await choose(port, defect('01-unknown-account.csv'));
    await addCleanSet(await rig({ db }));
    const before = await canonicalDump(db);

    await press('Add 133 rows');

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Your data changed after this preview. Choose the files again',
    );
    expect(screen.queryByText('Import finished')).toBeNull();
    expect(screen.queryByRole('button', { name: /^Add / })).toBeNull();
    expect(button('Choose files')).toBeEnabled();
    expect(await canonicalDump(db)).toBe(before);
  });

  it.each([
    ['write_failed', 'This could not be saved. Nothing was changed'],
    ['invariant_failure', 'Something did not add up, so nothing was saved'],
  ])('shows the reason when the write refuses with %s', async (rule, message) => {
    const { services, port, importCsv } = await rig();
    importCsv.mockResolvedValue(err(storageError(rule)));
    await open(services);
    await choose(port, defect('01-unknown-account.csv'));

    await press('Add 133 rows');

    expect(await screen.findByRole('alert')).toHaveTextContent(message);
  });

  it('shows plain words when the write throws', async () => {
    const { services, port, importCsv } = await rig();
    importCsv.mockRejectedValue(new Error('secret cell text'));
    await open(services);
    await choose(port, defect('01-unknown-account.csv'));

    await press('Add 133 rows');

    expect(await screen.findByRole('alert')).toHaveTextContent('This could not be saved. Nothing was changed');
    expect(screen.queryByText(/secret/)).toBeNull();
  });
});

describe('the problem list', () => {
  it('writes a file of the rows with problems to the chosen folder, and says so', async () => {
    const { services, port } = await rig();
    await open(services);
    await choose(port, defect('01-unknown-account.csv'));
    expect(screen.getByText(FOLDER_HINT)).toBeOnTheScreen();

    port.queuePick(['out']);
    await press('Save the problem list');

    expect(await shown('Problem list saved')).toBeOnTheScreen();
    const [name] = readdirSync(join(root, 'out'));
    const written = readFileSync(join(root, 'out', name!), 'utf8');
    expect(written).toContain('Transactions,7,d1600000-0000-4000-8000-000000000001,');
    expect(button('Add 133 rows')).toBeEnabled();
  });

  it('writes nothing on a cancelled folder pick', async () => {
    const { services, port, csv } = await rig();
    const save = jest.spyOn(csv, 'failuresCsv');
    await open(services);
    await choose(port, defect('01-unknown-account.csv'));

    port.queuePick(null);
    await press('Save the problem list');

    expect(save).not.toHaveBeenCalled();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByText('Problem list saved')).toBeNull();
    expect(button('Save the problem list')).toBeEnabled();
  });

  it('shows the folder refusal and keeps the preview', async () => {
    const { services, port, pickFolder } = await rig();
    pickFolder.mockResolvedValue(err(storageError('folder_refused')));
    await open(services);
    await choose(port, defect('01-unknown-account.csv'));

    await press('Save the problem list');

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The app cannot use that folder. Choose or create another one',
    );
    box('With problems', 1);
  });

  it('shows the write refusal, keeps the preview, and can try again', async () => {
    const options: Partial<NodeFilePortOptions> = { failAt: 'write' };
    const { services, port } = await rig({ port: options });
    await open(services);
    await choose(port, defect('01-unknown-account.csv'));

    port.queuePick(['out']);
    await press('Save the problem list');

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The file could not be saved. Choose another folder and try again',
    );
    expect(screen.queryByText('Problem list saved')).toBeNull();
    expect(button('Add 133 rows')).toBeEnabled();
  });

  it('shows plain words when the save throws', async () => {
    const { services, port, csv } = await rig();
    jest.spyOn(csv, 'failuresCsv').mockRejectedValue(new Error('secret'));
    await open(services);
    await choose(port, defect('01-unknown-account.csv'));

    port.queuePick(['out']);
    await press('Save the problem list');

    expect(await screen.findByRole('alert')).toHaveTextContent('This could not be saved. Nothing was changed');
    expect(screen.queryByText(/secret/)).toBeNull();
  });

  it('shows the saving line, ignores Back and a second save while it writes', async () => {
    const { services, port, csv } = await rig();
    let release = () => {};
    const gate = new Promise<void>((done) => (release = done));
    const real = csv.failuresCsv;
    const save = jest.spyOn(csv, 'failuresCsv').mockImplementation(async (...args) => {
      await gate;
      return real(...args);
    });
    const { back } = await open(services);
    await choose(port, defect('01-unknown-account.csv'));

    port.queuePick(['out']);
    await press('Save the problem list');

    expect(await shown('Saving the list…')).toBeOnTheScreen();
    expect(button('Save the problem list')).toBeDisabled();
    expect(button('Add 133 rows')).toBeDisabled();
    expect(button('Choose files')).toBeDisabled();
    await back();
    expect(screen.queryByText('the origin screen')).toBeNull();
    expect(save).toHaveBeenCalledTimes(1);

    await act(async () => release());
    expect(await shown('Problem list saved')).toBeOnTheScreen();
  });
});

describe('leaving the screen (T-72)', () => {
  it('discards the held files and returns to the screen before', async () => {
    const { services, port, discard, validate } = await rig();
    const { back } = await open(services);
    await choose(port, defect('01-unknown-account.csv'));
    const held = await validate.mock.results[0]!.value;

    await back();

    expect(screen.getByText('the origin screen')).toBeOnTheScreen();
    expect(held.ok).toBe(true);
    expect(discard).toHaveBeenCalledWith(held.ok && held.value.token);
  });

  it('discards the held files of a read that ends after the screen closed', async () => {
    const { services, port, validate, discard, realValidate } = await rig();
    let release = () => {};
    const gate = new Promise<void>((done) => (release = done));
    let token = '';
    validate.mockImplementation(async (files) => {
      await gate;
      const result = await realValidate(files);
      if (result.ok) token = result.value.token;
      return result;
    });
    const { back } = await open(services);
    port.queuePick(CLEAN);
    await press('Choose files');
    await shown('Reading the files…');

    await back();
    expect(screen.getByText('the origin screen')).toBeOnTheScreen();
    await act(async () => release());
    await act(async () => {
      await validate.mock.results[0]!.value;
    });

    expect(token).not.toBe('');
    expect(discard).toHaveBeenCalledWith(token);
  });

  it('has nothing to discard when nothing was read', async () => {
    const { services, discard } = await rig();
    const { back } = await open(services);

    await back();

    expect(discard).not.toHaveBeenCalled();
  });
});

/** The host nodes that are polite live regions now, and the one that holds a line. TalkBack announces a change only in a region that was there before it. */
const politeRegions = () => screen.container.queryAll((n) => n.props.accessibilityLiveRegion === 'polite');
const regionOf = (text: string) => {
  let node: ReturnType<typeof screen.getByText> | null = screen.getByText(text);
  while (node !== null && node.props.accessibilityLiveRegion !== 'polite') node = node.parent;
  return node;
};

describe('what a screen reader is told', () => {
  it('holds the reading line, the preview and the result in one live region that is there before the pick', async () => {
    const { services, port, validate, realValidate } = await rig();
    let release = () => {};
    const gate = new Promise<void>((done) => (release = done));
    validate.mockImplementation(async (files) => {
      await gate;
      return realValidate(files);
    });
    await open(services);
    const before = politeRegions();

    port.queuePick(CLEAN);
    await press('Choose files');
    await shown('Reading the files…');
    const region = regionOf('Reading the files…');
    expect(before.includes(region!)).toBe(true);

    await act(async () => release());
    await labelled(`Rows read, ${CLEAN_ROWS}`);
    expect(regionOf(NOTE) === region).toBe(true);

    await press(`Add ${CLEAN_ROWS} rows`);
    await shown('Import finished');
    expect(regionOf('Import finished') === region).toBe(true);
  });
});

/** Imports the clean set through the rig's service, beside the screen: another writer of the same database. */
async function addCleanSet(made: { csv: CsvService; port: ReturnType<typeof createNodeFilePort> }) {
  made.port.queuePick(CLEAN);
  const picked = await made.port.pickFiles('csv', true);
  if (!picked.ok) throw new Error(picked.error.rule);
  const preview = await made.csv.validate(picked.value);
  if (!preview.ok) throw new Error(preview.error.rule);
  const written = await made.csv.importCsv(preview.value.token);
  if (!written.ok) throw new Error(written.error.rule);
}
