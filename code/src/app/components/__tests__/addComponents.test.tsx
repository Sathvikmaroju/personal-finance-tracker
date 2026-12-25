import * as React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react-native';
import { Text } from 'react-native';
import { ThemeProvider } from '../../theme/ThemeProvider';
import { CategoryGrid, type CategoryTile } from '../CategoryGrid';
import { ChipGroup } from '../ChipGroup';
import { Keypad, type KeypadKey } from '../Keypad';

const KINDS = [
  { value: 'out', label: 'Spent' },
  { value: 'in', label: 'Received' },
  { value: 'move', label: 'Moved' },
] as const;

type Kind = (typeof KINDS)[number]['value'];

function inTheme(node: React.ReactElement) {
  return <ThemeProvider>{node}</ThemeProvider>;
}

describe('ChipGroup (C-03)', () => {
  it('is a radiogroup with one radio per option and the selected one checked', async () => {
    await render(inTheme(<ChipGroup<Kind> label="Kind" options={KINDS} value="out" onChange={() => {}} />));
    expect(screen.getByLabelText('Kind').props.accessibilityRole).toBe('radiogroup');
    expect(screen.getAllByRole('radio')).toHaveLength(3);
    expect(screen.getByRole('radio', { name: 'Spent', checked: true })).toBeOnTheScreen();
    expect(screen.getByRole('radio', { name: 'Received', checked: false })).toBeOnTheScreen();
    expect(screen.getByRole('radio', { name: 'Moved', checked: false })).toBeOnTheScreen();
  });

  it('calls onChange with the value when Received is pressed', async () => {
    const onChange = jest.fn();
    await render(inTheme(<ChipGroup<Kind> label="Kind" options={KINDS} value="out" onChange={onChange} />));
    await fireEvent.press(screen.getByRole('radio', { name: 'Received' }));
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith('in');
  });

  it('announces the new chip as checked once the value changes', async () => {
    function Harness() {
      const [v, setV] = React.useState<Kind>('out');
      return <ChipGroup<Kind> label="Kind" options={KINDS} value={v} onChange={setV} />;
    }
    await render(inTheme(<Harness />));
    await fireEvent.press(screen.getByRole('radio', { name: 'Received' }));
    expect(screen.getByRole('radio', { name: 'Received', checked: true })).toBeOnTheScreen();
    expect(screen.getByRole('radio', { name: 'Spent', checked: false })).toBeOnTheScreen();
  });

  it('does not call onChange when the checked chip is pressed again', async () => {
    const onChange = jest.fn();
    await render(inTheme(<ChipGroup<Kind> label="Kind" options={KINDS} value="out" onChange={onChange} />));
    await fireEvent.press(screen.getByRole('radio', { name: 'Spent' }));
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe('Keypad (C-05)', () => {
  const LABELS: [KeypadKey, string][] = [
    ['0', '0'],
    ['1', '1'],
    ['2', '2'],
    ['3', '3'],
    ['4', '4'],
    ['5', '5'],
    ['6', '6'],
    ['7', '7'],
    ['8', '8'],
    ['9', '9'],
    ['.', 'Decimal point'],
    ['+', 'Plus'],
    ['−', 'Minus'],
    ['×', 'Times'],
    ['÷', 'Divide'],
    ['=', 'Equals'],
    ['del', 'Delete last digit'],
    ['clear', 'Clear amount'],
  ];

  it('has 18 keys in a Keypad group, each with its label', async () => {
    await render(inTheme(<Keypad onKey={() => {}} />));
    const group = screen.getByLabelText('Keypad');
    expect(group.props.accessibilityRole).toBe('toolbar');
    expect(within(group).getAllByRole('button')).toHaveLength(18);
    for (const [, label] of LABELS) {
      expect(screen.getByRole('button', { name: label })).toBeOnTheScreen();
    }
  });

  it.each(LABELS)('key %s fires onKey with that key', async (key, label) => {
    const onKey = jest.fn();
    await render(inTheme(<Keypad onKey={onKey} />));
    await fireEvent.press(screen.getByRole('button', { name: label }));
    expect(onKey).toHaveBeenCalledTimes(1);
    expect(onKey).toHaveBeenCalledWith(key);
  });
});

describe('CategoryGrid (C-07, G-32)', () => {
  const NAMES = [
    'Food & Groceries',
    'Eating out',
    'Transport',
    'Bills & Utilities',
    'Health',
    'Shopping',
    'Entertainment',
  ];
  const categories: CategoryTile[] = NAMES.map((name, i) => ({ id: `c${i}`, name, icon: 'food' }));

  it('shows 7 categories plus All, each label with its position', async () => {
    await render(inTheme(<CategoryGrid categories={categories} value={null} onPick={() => {}} onAll={() => {}} />));
    expect(screen.getByLabelText('Category').props.accessibilityRole).toBe('grid');
    expect(screen.getAllByRole('button')).toHaveLength(8);
    expect(screen.getByRole('button', { name: 'Food & Groceries, 1 of 8' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Entertainment, 7 of 8' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'All categories, 8 of 8' })).toBeOnTheScreen();
    expect(screen.getByText('Food & Groceries')).toBeOnTheScreen();
    expect(screen.getByText('All categories')).toBeOnTheScreen();
  });

  it('calls onPick with the id, and onAll for the All tile', async () => {
    const onPick = jest.fn();
    const onAll = jest.fn();
    await render(inTheme(<CategoryGrid categories={categories} value={null} onPick={onPick} onAll={onAll} />));
    await fireEvent.press(screen.getByRole('button', { name: 'Transport, 3 of 8' }));
    expect(onPick).toHaveBeenCalledWith('c2');
    expect(onAll).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByRole('button', { name: 'All categories, 8 of 8' }));
    expect(onAll).toHaveBeenCalledTimes(1);
  });

  it('marks only the chosen tile as selected', async () => {
    await render(inTheme(<CategoryGrid categories={categories} value="c1" onPick={() => {}} onAll={() => {}} />));
    expect(screen.getByRole('button', { name: 'Eating out, 2 of 8', selected: true })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Transport, 3 of 8', selected: false })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'All categories, 8 of 8', selected: false })).toBeOnTheScreen();
  });

  it('never truncates a long label to one line', async () => {
    const long: CategoryTile[] = [{ id: 'x', name: 'Subscriptions and memberships', icon: 'subs' }];
    await render(inTheme(<CategoryGrid categories={long} value={null} onPick={() => {}} onAll={() => {}} />));
    const label = screen.getByText('Subscriptions and memberships');
    const lines = label.props.numberOfLines as number | undefined;
    expect(lines === undefined || lines === 2).toBe(true);
  });

  it('draws icons through the renderIcon prop when given', async () => {
    const renderIcon = (key: string) => <Text>{`glyph:${key}`}</Text>;
    await render(
      inTheme(
        <CategoryGrid
          categories={categories.slice(0, 1)}
          value={null}
          onPick={() => {}}
          onAll={() => {}}
          renderIcon={renderIcon}
        />,
      ),
    );
    expect(screen.getByText('glyph:food', { includeHiddenElements: true })).toBeOnTheScreen();
    expect(screen.getByText('glyph:all', { includeHiddenElements: true })).toBeOnTheScreen();
  });

  it('draws the SVG glyph of each tile, and of the All tile, when no renderIcon is given', async () => {
    await render(
      inTheme(<CategoryGrid categories={categories.slice(0, 1)} value={null} onPick={() => {}} onAll={() => {}} />),
    );
    expect(screen.getByTestId('icon-food', { includeHiddenElements: true })).toBeOnTheScreen();
    expect(screen.getByTestId('icon-all', { includeHiddenElements: true })).toBeOnTheScreen();
  });

  it('shows only the All tile when there are no categories', async () => {
    const onAll = jest.fn();
    await render(inTheme(<CategoryGrid categories={[]} value={null} onPick={() => {}} onAll={onAll} />));
    await fireEvent.press(screen.getByRole('button', { name: 'All categories, 1 of 1' }));
    expect(onAll).toHaveBeenCalledTimes(1);
  });
});
