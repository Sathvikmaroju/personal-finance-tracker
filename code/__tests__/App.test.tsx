import { render, screen } from '@testing-library/react-native';
import App from '../App';
import { createDeviceServices } from '../src/application/deviceServices';
import { storageError } from '../src/domain/errors';
import { err } from '../src/domain/result';

// A factory, so Jest does not load the real module (it imports the native expo-sqlite).
jest.mock('../src/application/deviceServices', () => ({ createDeviceServices: jest.fn() }));

const mockedCreate = jest.mocked(createDeviceServices);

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
});
