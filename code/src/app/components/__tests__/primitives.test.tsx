import * as React from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { ThemeProvider } from '../../theme/ThemeProvider';
import { Button } from '../Button';
import { EmptyState } from '../EmptyState';
import { OptionList } from '../OptionList';
import { Row, RowGroup } from '../RowGroup';
import { SwitchRow } from '../SwitchRow';
import { TextField } from '../TextField';

function inTheme(node: React.ReactElement) {
  return <ThemeProvider>{node}</ThemeProvider>;
}

describe('Button', () => {
  it.each(['primary', 'secondary', 'destructive', 'text'] as const)('shows its label and calls onPress (%s)', async (variant) => {
    const onPress = jest.fn();
    await render(inTheme(<Button label="Save" variant={variant} onPress={onPress} />));
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('defaults to the primary variant', async () => {
    const onPress = jest.fn();
    await render(inTheme(<Button label="Record something" onPress={onPress} />));
    await fireEvent.press(screen.getByText('Record something'));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('is disabled: reports the state, ignores presses, and keeps a longer spoken label', async () => {
    const onPress = jest.fn();
    await render(
      inTheme(<Button label="Enter an amount" accessibilityLabel="Save, enter an amount" disabled onPress={onPress} />),
    );
    const button = screen.getByRole('button', { name: 'Save, enter an amount' });
    expect(button).toBeDisabled();
    expect(screen.getByText('Enter an amount')).toBeOnTheScreen();
    await fireEvent.press(button);
    expect(onPress).not.toHaveBeenCalled();
  });
});

describe('RowGroup and Row (prototype 463-494)', () => {
  it('reads a pressable row as one focus stop: title, sub and amount', async () => {
    const onPress = jest.fn();
    await render(
      inTheme(
        <RowGroup>
          <Row title="Cash" sub="Private · Cash" amount="₹1,200" iconName="cash" chevron onPress={onPress} />
          <Row title="Bank" amount="₹5,000" iconName="bank" chevron onPress={() => {}} />
        </RowGroup>,
      ),
    );
    expect(screen.getAllByRole('button')).toHaveLength(2);
    await fireEvent.press(screen.getByRole('button', { name: 'Cash, Private · Cash, ₹1,200' }));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('shows title, sub and amount as text', async () => {
    await render(inTheme(<Row title="Salary" sub="Money in" amount="₹80,000" />));
    expect(screen.getByText('Salary')).toBeOnTheScreen();
    expect(screen.getByText('Money in')).toBeOnTheScreen();
    expect(screen.getByText('₹80,000')).toBeOnTheScreen();
  });

  it('is not a button when it has no handler', async () => {
    await render(inTheme(<Row title="Total" amount="₹6,200" />));
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByLabelText('Total, ₹6,200')).toBeOnTheScreen();
  });

  it('lets the caller replace the spoken amount (a masked amount holds no digit)', async () => {
    await render(inTheme(<Row title="Savings" amount="₹•••••" amountLabel="Amount hidden" onPress={() => {}} />));
    expect(screen.getByRole('button', { name: 'Savings, Amount hidden' })).toBeOnTheScreen();
  });
});

describe('SwitchRow', () => {
  it('is a switch with its checked state and the visible words On and Off', async () => {
    const { rerender } = await render(
      inTheme(<SwitchRow title="Hide all" value={false} onValueChange={() => {}} />),
    );
    expect(screen.getByRole('switch', { name: 'Hide all', checked: false })).toBeOnTheScreen();
    expect(screen.getByText('Off', { includeHiddenElements: true })).toBeOnTheScreen();
    await rerender(inTheme(<SwitchRow title="Hide all" value onValueChange={() => {}} />));
    expect(screen.getByRole('switch', { name: 'Hide all', checked: true })).toBeOnTheScreen();
    expect(screen.getByText('On', { includeHiddenElements: true })).toBeOnTheScreen();
  });

  it('asks for the opposite value when pressed', async () => {
    const onValueChange = jest.fn();
    await render(inTheme(<SwitchRow title="Hide all" value={false} onValueChange={onValueChange} />));
    await fireEvent.press(screen.getByRole('switch'));
    expect(onValueChange).toHaveBeenCalledWith(true);
  });

  it('includes the sub line in its label', async () => {
    await render(
      inTheme(<SwitchRow title="Private" sub="Hides this balance" value onValueChange={() => {}} />),
    );
    expect(screen.getByRole('switch', { name: 'Private, Hides this balance' })).toBeOnTheScreen();
  });
});

describe('EmptyState (C-22)', () => {
  it.each(['card', 'plain'] as const)('shows the message and one action button (%s)', async (variant) => {
    const onAction = jest.fn();
    await render(
      inTheme(
        <EmptyState
          variant={variant}
          message="Add your first expense to see where your money goes."
          actionLabel="Record something"
          onAction={onAction}
        />,
      ),
    );
    expect(screen.getByText('Add your first expense to see where your money goes.')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Record something' }));
    expect(onAction).toHaveBeenCalledTimes(1);
  });

  it('shows no button when there is no action', async () => {
    await render(inTheme(<EmptyState message="Nothing here yet." />));
    expect(screen.getByText('Nothing here yet.')).toBeOnTheScreen();
    expect(screen.queryByRole('button')).toBeNull();
  });
});

describe('TextField', () => {
  it('has an accessible label, shows its value and reports typing', async () => {
    const onChangeText = jest.fn();
    await render(
      inTheme(
        <TextField label="Payee" value="Big Bazaar" placeholder="Who did you pay?" onChangeText={onChangeText} />,
      ),
    );
    const field = screen.getByLabelText('Payee');
    expect(field.props.value).toBe('Big Bazaar');
    expect(field.props.placeholder).toBe('Who did you pay?');
    await fireEvent.changeText(field, 'Reliance');
    expect(onChangeText).toHaveBeenCalledWith('Reliance');
  });

  it('shows an error line as an alert', async () => {
    await render(inTheme(<TextField label="Name" value="" onChangeText={() => {}} error="That name is already used" />));
    expect(screen.getByRole('alert')).toHaveTextContent('That name is already used');
    expect(screen.getByText('That name is already used')).toBeOnTheScreen();
    expect(screen.getByText('!', { includeHiddenElements: true })).toBeOnTheScreen();
  });
});

describe('OptionList (prototype 721-743)', () => {
  const OPTIONS = [
    { key: 'keep', label: 'Keep editing', sub: 'Back to the entry' },
    { key: 'discard', label: 'Discard', sub: 'Close without saving' },
  ];

  it('lists action rows as buttons and reports the pressed key', async () => {
    const onSelect = jest.fn();
    await render(inTheme(<OptionList options={OPTIONS} onSelect={onSelect} />));
    await fireEvent.press(screen.getByRole('button', { name: 'Discard, Close without saving' }));
    expect(onSelect).toHaveBeenCalledWith('discard');
  });

  it('is a radiogroup with the chosen row checked when it is a single-choice list', async () => {
    const onSelect = jest.fn();
    await render(
      inTheme(
        <OptionList
          label="Paid from"
          selectedKey="cash"
          options={[
            { key: 'cash', label: 'Cash', iconName: 'cash' },
            { key: 'bank', label: 'Bank', iconName: 'bank' },
          ]}
          onSelect={onSelect}
        />,
      ),
    );
    expect(screen.getByLabelText('Paid from').props.accessibilityRole).toBe('radiogroup');
    expect(screen.getByRole('radio', { name: 'Cash', checked: true })).toBeOnTheScreen();
    expect(screen.getByRole('radio', { name: 'Bank', checked: false })).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('radio', { name: 'Bank' }));
    expect(onSelect).toHaveBeenCalledWith('bank');
  });
});
