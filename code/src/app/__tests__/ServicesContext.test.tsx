/**
 * The reload of the service tree and the write scopes of the portability actions (Phase 7 Task 19). Real services over
 * real files through the Node adapters; only the platform composition root and the safe-area module are replaced.
 */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Text } from 'react-native';
import App from '../../../App';
import { startServices, type AppServices, type AppStartup } from '../../application/createServices';
import { createDeviceServices } from '../../application/deviceServices';
import { readSnapshot } from '../../data/portability/snapshot';
import { SCHEMA_VERSION } from '../../data/schema/v1';
import { createNodeDatabaseFiles } from '../../data/sqlite/nodeSqliteDatabase';
import type { DatabaseFiles } from '../../data/sqlite/sqlDatabase';
import { storageError } from '../../domain/errors';
import { sumMoney } from '../../domain/money';
import { encodeBackup } from '../../domain/portability/backupFormat';
import { err, ok } from '../../domain/result';
import { ANCHOR_TIMESTAMP, testClock } from '../../testfixtures/clock';
import { buildD02 } from '../../testfixtures/d02';
import { buildD06 } from '../../testfixtures/d06';
import type { DatasetSpec } from '../../testfixtures/dataset';
import { nodeHasher } from '../../testfixtures/hash';
import { seededIdGenerator } from '../../testfixtures/ids';
import { loadDataset } from '../../testfixtures/load';
import { createNodeFilePort } from '../../testfixtures/nodeFilePort';
import { formatMoneyRow } from '../format/money';
import { ServicesProvider, usePrewarm, useServices, useWriteTick } from '../ServicesContext';

jest.setTimeout(180000);

jest.mock('../../application/deviceServices', () => ({ createDeviceServices: jest.fn() }));
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);

/** The reload of the tree that Home is mounted in, as a screen would get it. */
const mockTree: { reload: (() => void) | null } = { reload: null };
jest.mock('../screens/home/HomeScreen', () => {
  const actual = jest.requireActual('../screens/home/HomeScreen');
  return {
    HomeScreen: (props: object) => {
      mockTree.reload = require('../ServicesContext').useReload();
      return require('react').createElement(actual.HomeScreen, props);
    },
  };
});

const mockedCreate = jest.mocked(createDeviceServices);

/** The data loaded through the real services, with onboarding done, so the app opens on Home. */
async function loaded(build: () => DatasetSpec) {
  const spec = build();
  const data = await loadDataset(spec);
  await data.db.run('UPDATE preferences SET onboarding_done = 1');
  return { ...data, spec };
}

/** Home's hero line for a dataset: the manifest balances of the accounts that are not cards. */
function heroLabel(spec: DatasetSpec): string {
  const assets = spec.accounts.filter((a) => a.subtype !== 'card').map((a) => spec.manifest.balancesByAccount[a.name]!);
  return `Money available, ${formatMoneyRow(sumMoney(assets), 'none')}. Opens your accounts.`;
}

describe('reload after a restore', () => {
  let folder = '';
  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'pf-reload-'));
    mkdirSync(join(folder, 'db'));
    mockTree.reload = null;
  });
  afterEach(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  test('closes the old handle, rebuilds the services, opens Home and shows the restored figure', async () => {
    const before = await loaded(buildD02);
    await before.db.exec(`VACUUM INTO '${join(folder, 'db', 'live.db').replace(/\\/g, '/')}'`);
    await before.db.close();
    const after = await loaded(buildD06);
    const snapshot = await readSnapshot(after.db);
    if (!snapshot.ok) throw new Error(snapshot.error.rule);
    const header = {
      format: 'personal-finance-tracker-backup' as const,
      formatVersion: 1 as const,
      schemaVersion: SCHEMA_VERSION,
      appVersion: '1.0.0',
      createdAt: ANCHOR_TIMESTAMP,
    };
    const backupFile = join(folder, 'backup.json');
    writeFileSync(backupFile, await encodeBackup(header, snapshot.value, nodeHasher));
    await after.db.close();
    expect(heroLabel(after.spec)).not.toBe(heroLabel(before.spec));

    const launches: { startup: AppStartup; files: DatabaseFiles }[] = [];
    mockedCreate.mockImplementation(async () => {
      const files = createNodeDatabaseFiles(join(folder, 'db'), 'live.db');
      const startup = await startServices({
        files,
        liveName: 'live.db',
        filePort: createNodeFilePort({ root: folder }),
        hasher: nodeHasher,
        clock: testClock(ANCHOR_TIMESTAMP),
        newId: seededIdGenerator(`reload-${launches.length}`),
      });
      launches.push({ startup, files });
      return startup;
    });

    const view = await render(<App />);
    expect(await screen.findByLabelText(heroLabel(before.spec))).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('tab', { name: 'Settings' }));
    expect(screen.getByRole('tab', { name: 'Settings' })).toBeSelected();

    const { backup } = launches[0]!.startup.services!.portability;
    const file = { uri: backupFile, name: 'backup.json' };
    const details = await backup.inspect(file);
    if (!details.ok) throw new Error(details.error.rule);
    expect(await backup.restore(file, { checksum: details.value.checksum })).toEqual(ok(undefined));
    await act(async () => mockTree.reload!());

    expect(await screen.findByLabelText(heroLabel(after.spec))).toBeOnTheScreen();
    expect(screen.queryByLabelText(heroLabel(before.spec))).toBeNull();
    expect(screen.getByRole('tab', { name: 'Home' })).toBeSelected();
    expect(launches).toHaveLength(2);
    expect(launches[0]!.files.isOpen('live.db')).toBe(false);
    expect(launches[1]!.files.isOpen('live.db')).toBe(true);

    await view.unmount();
    await waitFor(() => expect(launches[1]!.files.isOpen('live.db')).toBe(false));
  });
});

describe('the write scopes of the portability actions', () => {
  function fake() {
    const listActive = jest.fn().mockResolvedValue([]);
    const portability = {
      backup: {
        backup: jest.fn().mockResolvedValue(ok({})),
        restore: jest.fn().mockResolvedValue(ok(undefined)),
        inspect: jest.fn().mockResolvedValue(ok({})),
      },
      csv: {
        exportCsv: jest.fn().mockResolvedValue(ok({})),
        validate: jest.fn().mockResolvedValue(ok({})),
        importCsv: jest.fn().mockResolvedValue(ok({ added: 1 })),
        discard: jest.fn(),
      },
      erase: { erase: jest.fn().mockResolvedValue(ok(undefined)) },
    };
    const services = {
      portability,
      accounts: { listActive },
      categories: { list: jest.fn().mockResolvedValue([]) },
      transactionQuery: {
        quickCategories: jest.fn().mockResolvedValue([]),
        defaultAccount: jest.fn().mockResolvedValue(null),
      },
      payees: { recent: jest.fn().mockResolvedValue([]) },
    } as unknown as AppServices;
    return { services, listActive, portability };
  }

  let observed: AppServices;
  function Probe() {
    observed = useServices();
    const { loaded: ready } = usePrewarm();
    return <Text>{`tick ${useWriteTick()} ${ready ? 'loaded' : 'loading'}`}</Text>;
  }

  async function mount() {
    const made = fake();
    await render(
      <ServicesProvider services={made.services}>
        <Probe />
      </ServicesProvider>,
    );
    expect(await screen.findByText('tick 0 loaded')).toBeOnTheScreen();
    made.listActive.mockClear();
    return made;
  }

  const file = { uri: 'f', name: 'f' };
  const writes: [string, () => Promise<unknown>][] = [
    ['a restore', () => observed.portability!.backup.restore(file, { checksum: 'c' })],
    ['an import', () => observed.portability!.csv.importCsv('token')],
    ['an erase', () => observed.portability!.erase.erase('erase everything')],
  ];

  it.each(writes)('%s bumps the tick and reads the whole cache again', async (_name, write) => {
    const { listActive } = await mount();
    await act(async () => void (await write()));
    expect(screen.getByText('tick 1 loaded')).toBeOnTheScreen();
    await waitFor(() => expect(listActive).toHaveBeenCalledTimes(1));
  });

  it('an erase that left an older copy behind still erased, so it counts as a write', async () => {
    const { listActive, portability } = await mount();
    portability.erase.erase.mockResolvedValue(err(storageError('erase_copy_remains')));
    await act(async () => void (await observed.portability!.erase.erase('erase everything')));
    expect(screen.getByText('tick 1 loaded')).toBeOnTheScreen();
    await waitFor(() => expect(listActive).toHaveBeenCalledTimes(1));
  });

  it('a backup bumps the tick for its time and reads nothing again', async () => {
    const { listActive } = await mount();
    await act(async () => void (await observed.portability!.backup.backup({ uri: 'folder' })));
    expect(screen.getByText('tick 1 loaded')).toBeOnTheScreen();
    expect(listActive).not.toHaveBeenCalled();
  });

  it('reads and refused writes do not bump the tick', async () => {
    const { listActive, portability } = await mount();
    portability.backup.restore.mockResolvedValue(err(storageError('write_failed')));
    portability.erase.erase.mockResolvedValue(err(storageError('write_failed')));
    await act(async () => {
      await observed.portability!.backup.restore(file, { checksum: 'c' });
      await observed.portability!.erase.erase('erase everything');
      await observed.portability!.backup.inspect(file);
      await observed.portability!.csv.exportCsv({ kind: 'all' }, { uri: 'folder' });
      await observed.portability!.csv.validate([file]);
      observed.portability!.csv.discard('token');
    });
    expect(portability.csv.discard).toHaveBeenCalledWith('token');
    expect(screen.getByText('tick 0 loaded')).toBeOnTheScreen();
    expect(listActive).not.toHaveBeenCalled();
  });
});
