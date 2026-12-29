/** Device composition root: the `expo-sqlite` files, the platform's file port, the real clock and UUIDv4 ids. */
import { CryptoDigestAlgorithm, digestStringAsync, randomUUID } from 'expo-crypto';
import { Platform } from 'react-native';
import { createExpoDatabaseFiles } from '../data/sqlite/expoSqliteDatabase';
import { storageError } from '../domain/errors';
import { err } from '../domain/result';
import { startServices, type AppStartup } from './createServices';
import type { FilePort } from './files/filePort';
import { createWebFilePort } from './files/webFilePort';
import { createSystemClock } from './systemClock';

const DATABASE_NAME = 'personal-finance.db';

const unavailable = (rule: string) => async () => err(storageError(rule, 'file_port_unavailable'));

/** Gate P7: the phone's file port (Task 14) is not built, so every file action refuses and touches no file. */
const PHONE_FILE_PORT: FilePort = {
  pickFolder: unavailable('file_write_failed'),
  pickFiles: unavailable('file_read_failed'),
  writeTextVerified: unavailable('file_write_failed'),
  readText: unavailable('file_read_failed'),
  remove: unavailable('file_write_failed'),
};

/** Opens the device database and builds the services. Hermes has no `crypto`, so ids and hashes come from `expo-crypto`. */
export function createDeviceServices(): Promise<AppStartup> {
  return startServices({
    files: createExpoDatabaseFiles(DATABASE_NAME),
    liveName: DATABASE_NAME,
    filePort: Platform.OS === 'web' ? createWebFilePort() : PHONE_FILE_PORT,
    hasher: { sha256Hex: (text) => digestStringAsync(CryptoDigestAlgorithm.SHA256, text) },
    clock: createSystemClock(),
    newId: randomUUID,
  });
}
