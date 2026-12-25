/** Device composition root: the `expo-sqlite` adapter, the real clock and a UUIDv4 id generator. */
import { randomUUID } from 'expo-crypto';
import { openExpoSqliteDatabase } from '../data/sqlite/expoSqliteDatabase';
import type { SqlDatabase } from '../data/sqlite/sqlDatabase';
import { storageError } from '../domain/errors';
import { err, ok, type Result } from '../domain/result';
import { createServices, type AppServices } from './createServices';
import { createSystemClock } from './systemClock';

const DATABASE_NAME = 'personal-finance.db';

/** The services plus the way to release the database handle behind them (the app calls it on unmount). */
export interface DeviceServices extends AppServices {
  close(): Promise<void>;
}

/**
 * Opens the device database and builds the services. Hermes has no `crypto.randomUUID`, so ids
 * come from `expo-crypto`. An open failure is returned, not thrown. Its cause is a code only,
 * never a message (a message could echo user data, doc 20 §3).
 */
export async function createDeviceServices(): Promise<Result<DeviceServices>> {
  let db: SqlDatabase | undefined;
  try {
    db = await openExpoSqliteDatabase(DATABASE_NAME);
    const services = await createServices({ db, clock: createSystemClock(), newId: randomUUID });
    if (!services.ok) {
      await closeQuietly(db);
      return services;
    }
    const handle = db;
    return ok({ ...services.value, close: () => closeQuietly(handle) });
  } catch (e) {
    if (db !== undefined) await closeQuietly(db);
    return err(storageError('startup_check_failed', e instanceof Error ? e.name : 'unknown'));
  }
}

/** The app cannot use this handle, so release it. A failed close must not replace the real error. */
async function closeQuietly(db: SqlDatabase): Promise<void> {
  try {
    await db.close();
  } catch {
    // nothing more to do
  }
}
