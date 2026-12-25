import { render, screen, waitFor } from '@testing-library/react-native';
import App from '../App';
import { createDeviceServices } from '../src/application/deviceServices';
import { storageError } from '../src/domain/errors';
import { err, ok } from '../src/domain/result';

// A factory, so Jest does not load the real module (it imports the native expo-sqlite).
jest.mock('../src/application/deviceServices', () => ({ createDeviceServices: jest.fn() }));

// The harness screen is not under test here; it would need real services.
jest.mock('../src/app/harness/HarnessScreen', () => ({ HarnessScreen: () => null }));

const mockedCreate = jest.mocked(createDeviceServices);
const readyServices = (close: () => Promise<void>) => ok({ close } as never);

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

  it('closes the database once when the app unmounts after the services are ready', async () => {
    const close = jest.fn().mockResolvedValue(undefined);
    mockedCreate.mockResolvedValue(readyServices(close));
    const view = await render(<App />);
    await waitFor(() => expect(screen.queryByText('Opening the database�')).toBeNull());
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
