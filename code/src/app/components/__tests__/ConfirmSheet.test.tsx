import { fireEvent, render, screen } from '@testing-library/react-native';
import { AccessibilityInfo } from 'react-native';
import type { AppServices } from '../../../application/createServices';
import { ServicesProvider } from '../../ServicesContext';
import { ThemeProvider } from '../../theme/ThemeProvider';
import { ConfirmSheet } from '../ConfirmSheet';

jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);

/** C-20, C-25: a confirmation with a destructive button and a "Keep it" button (prototype 919-924). */
const services = { undo: { clear: jest.fn() } } as unknown as AppServices;

async function setup(over: Partial<Parameters<typeof ConfirmSheet>[0]> = {}) {
  const onConfirm = jest.fn();
  const onClose = jest.fn();
  await render(
    <ThemeProvider>
      <ServicesProvider services={services}>
        <ConfirmSheet visible title="Delete this?" body="₹340 · Fresh Mart" confirmLabel="Delete" onConfirm={onConfirm} onClose={onClose} {...over} />
      </ServicesProvider>
    </ThemeProvider>,
  );
  return { onConfirm, onClose };
}

beforeEach(() => {
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
});
afterEach(() => jest.restoreAllMocks());

describe('ConfirmSheet', () => {
  it('shows the title, the body and both buttons; each calls its handler', async () => {
    const { onConfirm, onClose } = await setup();
    expect(await screen.findByText('Delete this?')).toBeOnTheScreen();
    expect(screen.getByText('₹340 · Fresh Mart')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Delete' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    await fireEvent.press(screen.getByRole('button', { name: 'Keep it' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('shows a refusal inline and keeps the sheet open', async () => {
    await setup({ message: 'A starting balance goes only with its account' });
    expect(await screen.findByText('A starting balance goes only with its account')).toBeOnTheScreen();
    expect(screen.getByText('Delete this?')).toBeOnTheScreen();
  });

  it('while busy, both buttons are disabled and a close request is ignored', async () => {
    const { onConfirm, onClose } = await setup({ busy: true });
    expect(await screen.findByRole('button', { name: 'Delete' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Keep it' })).toBeDisabled();
    await fireEvent.press(screen.getByRole('button', { name: 'Delete' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Keep it' }));
    await fireEvent.press(screen.getAllByRole('button', { name: 'Close' })[0]);
    expect(onConfirm).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('shows nothing while closed', async () => {
    await setup({ visible: false });
    expect(screen.queryByText('Delete this?')).toBeNull();
  });
});
