/** The device composition root (Phase 7 Task 19): what it hands to `startServices` on each platform. */
import { digestStringAsync, randomUUID } from 'expo-crypto';
import { Platform } from 'react-native';
import { createExpoDatabaseFiles } from '../../data/sqlite/expoSqliteDatabase';
import { startServices, type AppStartup } from '../createServices';
import { createDeviceServices } from '../deviceServices';
import { createDeviceFileMover, createExpoFilePort } from '../files/expoFilePort';
import { createWebFilePort } from '../files/webFilePort';

// Factories, so Jest loads none of the native expo-sqlite, expo-file-system and expo-crypto.
jest.mock('../../data/sqlite/expoSqliteDatabase', () => ({
  createExpoDatabaseFiles: jest.fn(),
  defaultDatabaseDirectory: '/db',
}));
jest.mock('../files/expoFilePort', () => ({ createExpoFilePort: jest.fn(), createDeviceFileMover: jest.fn() }));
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
const mover = { name: 'the mover' } as never;
const phonePort = { name: 'phone port' } as never;

const passed = () => mockedStart.mock.calls[0]![0];

beforeEach(() => {
  jest.clearAllMocks();
  mockedFiles.mockReturnValue(files);
  mockedStart.mockResolvedValue(startup);
  jest.mocked(createDeviceFileMover).mockReturnValue(mover);
  jest.mocked(createExpoFilePort).mockReturnValue(phonePort);
});

describe('createDeviceServices', () => {
  it('starts on the app database with a UUID generator, and returns that startup', async () => {
    expect(await createDeviceServices()).toBe(startup);
    expect(createDeviceFileMover).toHaveBeenCalledWith('/db');
    expect(mockedFiles).toHaveBeenCalledWith('personal-finance.db', mover);
    expect(passed()).toMatchObject({ files, liveName: 'personal-finance.db', newId: randomUUID });
    expect(passed().clock.today()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('hashes with the platform SHA-256', async () => {
    jest.mocked(digestStringAsync).mockResolvedValue('abc123');
    await createDeviceServices();
    expect(await passed().hasher.sha256Hex('text')).toBe('abc123');
    expect(digestStringAsync).toHaveBeenCalledWith('SHA-256', 'text');
  });

  it('hands a phone the device file port, not the web one', async () => {
    await createDeviceServices();
    expect(passed().filePort).toBe(phonePort);
    expect(createWebFilePort).not.toHaveBeenCalled();
  });

  it('uses the web file port in the browser', async () => {
    const webPort = { name: 'web port' } as never;
    jest.mocked(createWebFilePort).mockReturnValue(webPort);
    const os = jest.replaceProperty(Platform, 'OS', 'web');
    try {
      await createDeviceServices();
      expect(passed().filePort).toBe(webPort);
      // No database folder in the browser, so no mover.
      expect(mockedFiles).toHaveBeenCalledWith('personal-finance.db', undefined);
      expect(createDeviceFileMover).not.toHaveBeenCalled();
      expect(createExpoFilePort).not.toHaveBeenCalled();
    } finally {
      os.restore();
    }
  });
});
