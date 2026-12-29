/**
 * Device composition root: the `expo-sqlite` files, the platform's file port and file mover, the real clock and UUIDv4
 * ids. Web has no database folder, so no mover.
 */
import { CryptoDigestAlgorithm, digestStringAsync, randomUUID } from 'expo-crypto';
import { Platform } from 'react-native';
import { createExpoDatabaseFiles, defaultDatabaseDirectory } from '../data/sqlite/expoSqliteDatabase';
import { startServices, type AppStartup } from './createServices';
import { createDeviceFileMover, createExpoFilePort } from './files/expoFilePort';
import { createWebFilePort } from './files/webFilePort';
import { createSystemClock } from './systemClock';

const DATABASE_NAME = 'personal-finance.db';

/** Opens the device database and builds the services. Hermes has no `crypto`, so ids and hashes come from `expo-crypto`. */
export function createDeviceServices(): Promise<AppStartup> {
  const web = Platform.OS === 'web';
  return startServices({
    files: createExpoDatabaseFiles(
      DATABASE_NAME,
      web ? undefined : createDeviceFileMover(defaultDatabaseDirectory),
    ),
    liveName: DATABASE_NAME,
    filePort: web ? createWebFilePort() : createExpoFilePort(),
    hasher: { sha256Hex: (text) => digestStringAsync(CryptoDigestAlgorithm.SHA256, text) },
    clock: createSystemClock(),
    newId: randomUUID,
  });
}
