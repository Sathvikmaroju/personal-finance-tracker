import { fireEvent, render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import type { AppServices } from '../../../application/createServices';
import { ok } from '../../../domain/result';
import { DUE_DAY_COLUMNS, DueDayPicker } from '../../components/DueDayPicker';
import { ToastHost } from '../../components/ToastHost';
import { StackHeader } from '../../navigation/StackHeader';
import { ServicesProvider } from '../../ServicesContext';
import { ThemeProvider } from '../../theme/ThemeProvider';
import { MergeCategorySheet } from '../settings/MergeCategorySheet';
import { MonthSheet, PayeeFilterSheet } from '../transactions/FilterSheets';

jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);

const wrap = async (services: unknown, ui: React.ReactElement) =>
  await render(
    <ThemeProvider>
      <ServicesProvider services={services as AppServices}>
        <ToastHost>{ui}</ToastHost>
      </ServicesProvider>
    </ThemeProvider>,
  );

const undoOnly = { undo: { clear: jest.fn(), register: jest.fn(), apply: jest.fn(), current: jest.fn() } };

describe('Task 44 polish, part 3', () => {
  it('the due day grid has 5 columns, so a cell is at least 48 dp wide at 320 dp', async () => {
    await render(
      <ThemeProvider>
        <DueDayPicker value={null} onChange={() => {}} />
      </ThemeProvider>,
    );
    const gaps = 8;
    const containerAt320 = 320 - 2 * 16;
    expect((containerAt320 - gaps * (DUE_DAY_COLUMNS - 1)) / DUE_DAY_COLUMNS).toBeGreaterThanOrEqual(48);
    expect(screen.getAllByRole('radio')).toHaveLength(31);
    for (const day of screen.getAllByRole('radio')) expect(StyleSheet.flatten(day.props.style).minHeight).toBeGreaterThanOrEqual(48);
  });

  it('the due day picker says what the day counts (FX-17, PL5-6)', async () => {
    await render(
      <ThemeProvider>
        <DueDayPicker value={null} onChange={() => {}} />
      </ThemeProvider>,
    );
    expect(
      screen.getByText(
        'What the card owes, plus card bills charged up to this day, is counted once in Left to spend. If a regular bill moves money to this card, Left to spend counts that bill instead.',
      ),
    ).toBeOnTheScreen();
  });

  it('a stack header title wraps to 2 lines (BD-15)', async () => {
    await render(
      <ThemeProvider>
        <StackHeader
          navigation={{ goBack: jest.fn() } as never}
          route={{ key: 'k', name: 'Edit' } as never}
          options={{ title: 'A very long screen title that needs two lines' }}
          back={{ title: 'x', href: undefined }}
        />
      </ThemeProvider>,
    );
    expect(screen.getByRole('header').props.numberOfLines).toBe(2);
  });

  it('the month sheet is titled "Choose a month" (NC-9)', async () => {
    await wrap(undoOnly, <MonthSheet visible today="2026-08-10" selected={null} onPick={() => {}} onClose={() => {}} />);
    expect(screen.getByText('Choose a month')).toBeOnTheScreen();
  });

  it('a failed payee read offers Retry, which reads again', async () => {
    const recent = jest.fn().mockRejectedValueOnce(new Error('disk')).mockResolvedValue([]);
    await wrap({ ...undoOnly, payees: { recent } }, <PayeeFilterSheet visible selectedId={null} onPick={() => {}} onClose={() => {}} />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('radio', { name: /Everyone/ })).toBeOnTheScreen();
    expect(recent).toHaveBeenCalledTimes(2);
  });

  it('a failed merge preview offers Retry, which reads again', async () => {
    const previewMerge = jest
      .fn()
      .mockRejectedValueOnce(new Error('disk'))
      .mockResolvedValue(ok({ transactions: 3, bills: 0, limits: [] }));
    await wrap(
      { ...undoOnly, categories: { previewMerge } },
      <MergeCategorySheet visible source={{ id: 'a', name: 'A' } as never} target={{ id: 'b', name: 'B' } as never} onClose={() => {}} onMerged={() => {}} />,
    );
    await fireEvent.press(await screen.findByRole('button', { name: 'Retry' }));
    expect(await screen.findByText(/Move 3 transactions/)).toBeOnTheScreen();
    expect(previewMerge).toHaveBeenCalledTimes(2);
  });
});
