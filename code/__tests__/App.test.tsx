import { render, screen, waitFor } from '@testing-library/react-native';
import App from '../App';
import { createDeviceServices } from '../src/application/deviceServices';
import { storageError } from '../src/domain/errors';
import { err, ok } from '../src/domain/result';

// A factory, so Jest does not load the real module (it imports the native expo-sqlite).
jest.mock('../src/application/deviceServices', () => ({ createDeviceServices: jest.fn() }));

// The documented Jest mock for safe-area-context (it has no native module under Jest).
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);

// The Home screen is not under test here; it would need real services.
jest.mock('../src/app/screens/home/HomeScreen', () => ({ HomeScreen: () => null }));

const mockedCreate = jest.mocked(createDeviceServices);
const preferences = { theme: 'light', palette: 'sage' };
const readyServices = (close: () => Promise<void>, get: () => Promise<unknown> = async () => preferences) =>
  ok({ close, preferences: { get } } as never);

describe('App', () => {
  it('shows the heading and the loading line while the database opens', async () => {
    mockedCreate.mockReturnValue(new Promise(() => {}));
    await render(<App />);
    expect(screen.getByRole('header', { name: 'Personal Finance Tracker' })).toBeOnTheScreen();
    expect(screen.getByText('Opening the database…')).toBeOnTheScreen();
  });

  it('shows the startup error message when the services cannot be built', async () => {
    const error = storageError('startup_check_failed');
    mockedCreate.mockResolvedValue(err(error));
    await render(<App />);
    expect(await screen.findByText(error.message)).toBeOnTheScreen();
    expect(screen.getByRole('header', { name: 'Personal Finance Tracker' })).toBeOnTheScreen();
    expect(screen.queryByText('Opening the database…')).toBeNull();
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
