import { openExpoSqliteDatabase } from '../../data/sqlite/expoSqliteDatabase';
import type { SqlDatabase } from '../../data/sqlite/sqlDatabase';
import { storageError } from '../../domain/errors';
import { err, ok } from '../../domain/result';
import { createDeviceServices } from '../deviceServices';
import { createServices } from '../createServices';

// Factories, so Jest loads neither the native expo-sqlite nor expo-crypto.
jest.mock('../../data/sqlite/expoSqliteDatabase', () => ({ openExpoSqliteDatabase: jest.fn() }));
jest.mock('expo-crypto', () => ({ randomUUID: jest.fn() }));
jest.mock('../createServices', () => ({ createServices: jest.fn() }));

const mockedOpen = jest.mocked(openExpoSqliteDatabase);
const mockedCreate = jest.mocked(createServices);

function fakeDb(): SqlDatabase & { close: jest.Mock } {
  return { exec: jest.fn(), run: jest.fn(), get: jest.fn(), all: jest.fn(), transaction: jest.fn(), close: jest.fn().mockResolvedValue(undefined) };
}

describe('createDeviceServices', () => {
  it('closes the database when the services cannot be built, and returns that error', async () => {
    const db = fakeDb();
    mockedOpen.mockResolvedValue(db);
    const error = storageError('newer_schema');
    mockedCreate.mockResolvedValue(err(error));
    expect(await createDeviceServices()).toEqual(err(error));
    expect(db.close).toHaveBeenCalledTimes(1);
  });

  it('closes the database when building the services throws, and returns startup_check_failed', async () => {
    const db = fakeDb();
    mockedOpen.mockResolvedValue(db);
    mockedCreate.mockRejectedValue(new TypeError('x'));
    const result = await createDeviceServices();
    expect(result.ok).toBe(false);
    expect(!result.ok && result.error.rule).toBe('startup_check_failed');
    expect(db.close).toHaveBeenCalledTimes(1);
  });

  it('keeps the database open when the services are built', async () => {
    const db = fakeDb();
    mockedOpen.mockResolvedValue(db);
    mockedCreate.mockResolvedValue(ok({} as never));
    expect((await createDeviceServices()).ok).toBe(true);
    expect(db.close).not.toHaveBeenCalled();
  });

  it('returns a close that releases the database once the services are built', async () => {
    const db = fakeDb();
    mockedOpen.mockResolvedValue(db);
    mockedCreate.mockResolvedValue(ok({ clock: {} } as never));
    const result = await createDeviceServices();
    expect(result.ok && typeof result.value.close).toBe('function');
    if (!result.ok) return;
    expect(result.value.clock).toEqual({});
    expect(db.close).not.toHaveBeenCalled();
    await result.value.close();
    expect(db.close).toHaveBeenCalledTimes(1);
  });

  it('returns startup_check_failed when the database cannot be opened', async () => {
    mockedOpen.mockRejectedValue(new Error('cannot open'));
    const result = await createDeviceServices();
    expect(!result.ok && result.error.rule).toBe('startup_check_failed');
  });
});
