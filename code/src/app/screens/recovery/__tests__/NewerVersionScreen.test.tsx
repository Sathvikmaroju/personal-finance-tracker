/**
 * The newer-version screen (Phase 7 Task 25; brief §5.6; doc 27 §1; T-70). It offers nothing that writes, and the real
 * app leaves every file as it found it. Expected words are literals from the brief.
 */
/// <reference types="node" />
import { render, screen, waitFor } from '@testing-library/react-native';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import App from '../../../../../App';
import { startServices, type AppStartup } from '../../../../application/createServices';
import { createDeviceServices } from '../../../../application/deviceServices';
import { SCHEMA_VERSION } from '../../../../data/schema/v1';
import { createNodeDatabaseFiles } from '../../../../data/sqlite/nodeSqliteDatabase';
import type { DatabaseFiles } from '../../../../data/sqlite/sqlDatabase';
import { ANCHOR_TIMESTAMP, testClock } from '../../../../testfixtures/clock';
import { buildD02Bills } from '../../../../testfixtures/d02bills';
import { nodeHasher } from '../../../../testfixtures/hash';
import { seededIdGenerator } from '../../../../testfixtures/ids';
import { loadDataset } from '../../../../testfixtures/load';
import { createNodeFilePort } from '../../../../testfixtures/nodeFilePort';
import { NewerVersionScreen } from '../NewerVersionScreen';

jest.setTimeout(180000);

jest.mock('../../../../application/deviceServices', () => ({ createDeviceServices: jest.fn() }));
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);

const MESSAGE = 'This data was created by a newer version of the app';
const LINE = 'Install the newest version of the app to open it. Nothing has been changed.';

it('shows the message and the line, with nothing to press or type in', async () => {
  await render(<NewerVersionScreen />);
  expect(screen.getByRole('header', { name: MESSAGE })).toBeOnTheScreen();
  expect(screen.getByText(LINE)).toBeOnTheScreen();
  expect(screen.queryAllByRole('button')).toHaveLength(0);
  expect(screen.queryAllByRole('link')).toHaveLength(0);
});

it('the app on data of a newer version shows the screen and writes nothing', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'pf-newer-screen-'));
  mkdirSync(join(folder, 'db'));
  const live = join(folder, 'db', 'live.db');
  const source = await loadDataset(buildD02Bills());
  await source.db.exec(`VACUUM INTO '${live.replace(/\\/g, '/')}'`);
  await source.db.close();
  const raw = new DatabaseSync(live);
  raw.exec(`UPDATE app_meta SET schema_version = ${SCHEMA_VERSION + 1}`);
  raw.exec('PRAGMA journal_mode = WAL');
  raw.close();
  const before = readFileSync(live);
  const launches: { startup: AppStartup; files: DatabaseFiles }[] = [];
  jest.mocked(createDeviceServices).mockImplementation(async () => {
    const files = createNodeDatabaseFiles(join(folder, 'db'), 'live.db');
    const startup = await startServices({
      files,
      liveName: 'live.db',
      filePort: createNodeFilePort({ root: folder }),
      hasher: nodeHasher,
      clock: testClock(ANCHOR_TIMESTAMP),
      newId: seededIdGenerator('newer-screen'),
    });
    launches.push({ startup, files });
    return startup;
  });

  await render(<App />);
  // A real start takes longer than the default 1 s wait on a loaded machine.
  expect(await screen.findByRole('header', { name: MESSAGE }, { timeout: 15000 })).toBeOnTheScreen();
  expect(screen.getByText(LINE)).toBeOnTheScreen();
  expect(screen.queryAllByRole('button')).toHaveLength(0);
  await screen.unmount();
  await waitFor(() => expect(launches[0]!.files.isOpen('live.db')).toBe(false));

  expect(launches).toHaveLength(1);
  expect(readFileSync(live).equals(before)).toBe(true);
  expect(readdirSync(join(folder, 'db')).filter((n) => !n.endsWith('-shm') && !n.endsWith('-wal'))).toEqual(['live.db']);
  rmSync(folder, { recursive: true, force: true });
});
