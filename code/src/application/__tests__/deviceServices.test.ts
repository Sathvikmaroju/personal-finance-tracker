/** The device composition root (Phase 7 Task 19): what it hands to `startServices` on each platform. */
import { digestStringAsync, randomUUID } from 'expo-crypto';
import { Platform } from 'react-native';
import { createExpoDatabaseFiles } from '../../data/sqlite/expoSqliteDatabase';
import { startServices, type AppStartup } from '../createServices';
import { createDeviceServices } from '../deviceServices';
import { createWebFilePort } from '../files/webFilePort';

// Factories, so Jest loads neither the native expo-sqlite nor expo-crypto.
jest.mock('../../data/sqlite/expoSqliteDatabase', () => ({ createExpoDatabaseFiles: jest.fn() }));
jest.mock('expo-crypto', () => ({
  randomUUID: jest.fn(),
  digestStringAsync: jest.fn(),
  CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
}));
jest.mock('../createServices', () => ({ startServices: jest.fn() }));
jest.mock('../files/webFilePort', () => ({ createWebFilePort: jest.fn() }));

const mockedFiles = jest.mocked(createExpoDatabaseFiles);
const mockedStart = jest.mocked(startServices);
const files = { name: 'the files' } as never;
const startup = { name: 'the startup' } as unknown as AppStartup;

const passed = () => mockedStart.mock.calls[0]![0];

beforeEach(() => {
  jest.clearAllMocks();
  mockedFiles.mockReturnValue(files);
  mockedStart.mockResolvedValue(startup);
});

describe('createDeviceServices', () => {
  it('starts on the app database with a UUID generator, and returns that startup', async () => {
    expect(await createDeviceServices()).toBe(startup);
    expect(mockedFiles).toHaveBeenCalledWith('personal-finance.db');
    expect(passed()).toMatchObject({ files, liveName: 'personal-finance.db', newId: randomUUID });
    expect(passed().clock.today()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('hashes with the platform SHA-256', async () => {
    jest.mocked(digestStringAsync).mockResolvedValue('abc123');
    await createDeviceServices();
    expect(await passed().hasher.sha256Hex('text')).toBe('abc123');
    expect(digestStringAsync).toHaveBeenCalledWith('SHA-256', 'text');
  });

  it('refuses every file action on a phone until the device file port is built (gate P7)', async () => {
    await createDeviceServices();
    const port = passed().filePort;
    const file = { uri: 'file://x', name: 'x' };
    const refused = (rule: string) => ({ ok: false, error: { rule, cause: 'file_port_unavailable' } });
    expect(await port.pickFolder()).toMatchObject(refused('file_write_failed'));
    expect(await port.writeTextVerified({ uri: 'x' }, 'x', 'text/csv', 'x', async () => true)).toMatchObject(
      refused('file_write_failed'),
    );
    expect(await port.pickFiles('backup', false)).toMatchObject(refused('file_read_failed'));
    expect(await port.readText(file, 10)).toMatchObject(refused('file_read_failed'));
    expect(await port.remove(file)).toMatchObject(refused('file_write_failed'));
    expect(createWebFilePort).not.toHaveBeenCalled();
  });

  it('uses the web file port in the browser', async () => {
    const webPort = { name: 'web port' } as never;
    jest.mocked(createWebFilePort).mockReturnValue(webPort);
    const os = jest.replaceProperty(Platform, 'OS', 'web');
    try {
      await createDeviceServices();
      expect(passed().filePort).toBe(webPort);
    } finally {
      os.restore();
    }
  });
});
