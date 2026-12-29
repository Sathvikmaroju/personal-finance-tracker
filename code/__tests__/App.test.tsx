import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import App from '../App';
import { createDeviceServices } from '../src/application/deviceServices';
import { toastAfterReload } from '../src/app/components/ToastHost';
import { storageError } from '../src/domain/errors';

// A factory, so Jest does not load the real module (it imports the native expo-sqlite).
jest.mock('../src/application/deviceServices', () => ({ createDeviceServices: jest.fn() }));

// The documented Jest mock for safe-area-context (it has no native module under Jest).
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);

// The Home screen is not under test here; it would need real services. It hands the test the reload of its tree.
const mockTree: { reload: (() => void) | null } = { reload: null };
jest.mock('../src/app/screens/home/HomeScreen', () => ({
  HomeScreen: () => {
    mockTree.reload = require('../src/app/ServicesContext').useReload();
    return null;
  },
}));

const mockedCreate = jest.mocked(createDeviceServices);
const preferences = { theme: 'light', palette: 'sage' };
const readyServices = (close: () => Promise<void>, get: () => Promise<unknown> = async () => preferences) =>
  ({ outcome: { kind: 'ok' }, services: { preferences: { get } }, recovery: {}, close }) as never;
const notReady = (outcome: object, close: () => Promise<void> = async () => {}) =>
  ({
    outcome,
    services: null,
    recovery: { canRestore: async () => false },
    clock: { today: () => '2026-08-16' },
    close,
  }) as never;

describe('App', () => {
  it('shows the heading and the loading line while the database opens', async () => {
    mockedCreate.mockReturnValue(new Promise(() => {}));
    await render(<App />);
    expect(screen.getByRole('header', { name: 'Personal Finance Tracker' })).toBeOnTheScreen();
    expect(screen.getByText('Opening the database…')).toBeOnTheScreen();
  });

  it.each([
    ['the recovery screen', { kind: 'recovery', checks: ['open_failed'] }, 'startup_check_failed'],
    ['the newer-version screen', { kind: 'newer' }, 'newer_schema'],
  ])('shows %s, and releases the database on unmount', async (_name, outcome, rule) => {
    const close = jest.fn().mockResolvedValue(undefined);
    mockedCreate.mockResolvedValue(notReady(outcome, close));
    const view = await render(<App />);
    expect(await screen.findByRole('header', { name: storageError(rule).message })).toBeOnTheScreen();
    expect(screen.queryByText('Opening the database…')).toBeNull();
    expect(screen.queryByLabelText('Sections')).toBeNull();
    await view.unmount();
    await waitFor(() => expect(close).toHaveBeenCalledTimes(1));
  });

  it('Retry on the recovery screen runs the start again, after the first one is closed', async () => {
    let released: () => void = () => {};
    const close = jest.fn(() => new Promise<void>((resolve) => (released = resolve)));
    mockedCreate.mockReset();
    mockedCreate
      .mockResolvedValueOnce(notReady({ kind: 'recovery', checks: ['database_copy_unverified', 'ENOSPC'] }, close))
      .mockResolvedValue(readyServices(jest.fn().mockResolvedValue(undefined)));
    await render(<App />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Retry' }));
    expect(close).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Opening the database…')).toBeOnTheScreen();
    expect(mockedCreate).toHaveBeenCalledTimes(1);

    await act(async () => released());
    expect(await screen.findByLabelText('Sections')).toBeOnTheScreen();
    expect(mockedCreate).toHaveBeenCalledTimes(2);
  });

  it('shows the startup error message when starting throws', async () => {
    mockedCreate.mockRejectedValue(new Error('boom'));
    await render(<App />);
    expect(await screen.findByText(storageError('startup_check_failed').message)).toBeOnTheScreen();
  });

  it('shows the five tabs once the services are ready, without the startup line', async () => {
    mockedCreate.mockResolvedValue(readyServices(jest.fn().mockResolvedValue(undefined)));
    await render(<App />);
    expect(await screen.findByLabelText('Sections')).toBeOnTheScreen();
    expect(screen.getAllByRole('tab').map((t) => t.props.accessibilityLabel)).toEqual(['Home', 'Transactions', 'Reports', 'Plan', 'Settings']);
    expect(screen.queryByText('Opening the database…')).toBeNull();
  });

  it('shows the startup error and closes the database when the preferences cannot be read', async () => {
    const close = jest.fn().mockResolvedValue(undefined);
    mockedCreate.mockResolvedValue(readyServices(close, () => Promise.reject(new Error('boom'))));
    await render(<App />);
    expect(await screen.findByRole('alert')).toBeOnTheScreen();
    expect(screen.queryByLabelText('Sections')).toBeNull();
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('closes the database once when the app unmounts after the services are ready', async () => {
    const close = jest.fn().mockResolvedValue(undefined);
    mockedCreate.mockResolvedValue(readyServices(close));
    const view = await render(<App />);
    await waitFor(() => expect(screen.queryByText('Opening the database…')).toBeNull());
    expect(close).not.toHaveBeenCalled();
    await view.unmount();
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('opens the database again on a reload only after the old handle is closed', async () => {
    let released: () => void = () => {};
    const close = jest.fn(() => new Promise<void>((resolve) => (released = resolve)));
    mockedCreate.mockReset();
    mockedCreate.mockResolvedValue(readyServices(close));
    await render(<App />);
    await screen.findByLabelText('Sections');

    await act(async () => mockTree.reload!());
    expect(close).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Opening the database…')).toBeOnTheScreen();
    expect(mockedCreate).toHaveBeenCalledTimes(1);

    await act(async () => released());
    expect(await screen.findByLabelText('Sections')).toBeOnTheScreen();
    expect(mockedCreate).toHaveBeenCalledTimes(2);
  });

  it('does not start again while a start is still opening: it waits for that start and closes it first', async () => {
    const closeSecond = jest.fn().mockResolvedValue(undefined);
    let finishSecond: (s: Awaited<ReturnType<typeof createDeviceServices>>) => void = () => {};
    mockedCreate.mockReset();
    mockedCreate
      .mockResolvedValueOnce(readyServices(jest.fn().mockResolvedValue(undefined)))
      .mockReturnValueOnce(new Promise((resolve) => (finishSecond = resolve)))
      .mockResolvedValue(readyServices(jest.fn().mockResolvedValue(undefined)));
    await render(<App />);
    await screen.findByLabelText('Sections');
    const reload = mockTree.reload!;

    await act(async () => reload());
    expect(mockedCreate).toHaveBeenCalledTimes(2);
    await act(async () => reload()); // the second start has not finished
    expect(mockedCreate).toHaveBeenCalledTimes(2);

    await act(async () => finishSecond(readyServices(closeSecond)));
    expect(await screen.findByLabelText('Sections')).toBeOnTheScreen();
    expect(closeSecond).toHaveBeenCalledTimes(1);
    expect(mockedCreate).toHaveBeenCalledTimes(3);
  });

  describe('a toast that waits for the next start', () => {
    it('is shown by a start that is ready', async () => {
      toastAfterReload('Backup restored');
      mockedCreate.mockResolvedValue(readyServices(jest.fn().mockResolvedValue(undefined)));
      await render(<App />);
      expect(await screen.findByText('Backup restored')).toBeOnTheScreen();
    });

    // It would otherwise say that a restore worked, on top of whatever a later start shows.
    it('is dropped by a start that lands on the recovery screen', async () => {
      toastAfterReload('Backup restored');
      mockedCreate.mockReset();
      mockedCreate
        .mockResolvedValueOnce(notReady({ kind: 'recovery', checks: ['database_copy_unverified'] }))
        .mockResolvedValue(readyServices(jest.fn().mockResolvedValue(undefined)));
      await render(<App />);

      await fireEvent.press(await screen.findByRole('button', { name: 'Retry' }));

      expect(await screen.findByLabelText('Sections')).toBeOnTheScreen();
      expect(screen.queryByText('Backup restored')).toBeNull();
    });

    it.each<[string, () => void]>([
      ['the start throws', () => mockedCreate.mockRejectedValueOnce(new Error('boom'))],
      [
        'the preferences cannot be read',
        () =>
          mockedCreate.mockResolvedValueOnce(
            readyServices(jest.fn().mockResolvedValue(undefined), () => Promise.reject(new Error('boom'))),
          ),
      ],
    ])('is dropped by a start that fails: %s', async (_name, fail) => {
      // Untimed, as the erase notice is: it would stay until closed.
      toastAfterReload('Backup restored', { untimed: true });
      mockedCreate.mockReset();
      fail();
      const failed = await render(<App />);
      await screen.findByRole('alert');
      await failed.unmount();

      mockedCreate.mockResolvedValue(readyServices(jest.fn().mockResolvedValue(undefined)));
      await render(<App />);

      expect(await screen.findByLabelText('Sections')).toBeOnTheScreen();
      expect(screen.queryByText('Backup restored')).toBeNull();
    });
  });

  it('closes a database that finishes opening after the app has unmounted', async () => {
    const close = jest.fn().mockResolvedValue(undefined);
    let resolveOpen: (r: Awaited<ReturnType<typeof createDeviceServices>>) => void = () => {};
    mockedCreate.mockReturnValue(new Promise((resolve) => (resolveOpen = resolve)));
    const view = await render(<App />);
    await view.unmount();
    expect(close).not.toHaveBeenCalled();
    resolveOpen(readyServices(close));
    await waitFor(() => expect(close).toHaveBeenCalledTimes(1));
  });
});
