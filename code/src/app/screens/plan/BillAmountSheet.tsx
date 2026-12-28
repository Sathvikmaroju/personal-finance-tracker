/**
 * The bill screen's "Expected amount" sheet (brief phase-5 §5.7; prototype 2620-2627 and the custom step 2562-2573):
 * the current amount, 10 per cent up and down, or a typed amount. It only picks; the screen writes.
 */
import { useState } from 'react';
import { Text } from 'react-native';
import { parseAmountInput, type AmountChip } from '../../../domain/calculator';
import { validationError } from '../../../domain/errors';
import { isZero, type Money } from '../../../domain/money';
import { BottomSheet } from '../../components/BottomSheet';
import { Button } from '../../components/Button';
import { InlineAlert } from '../../components/InlineAlert';
import { OptionList } from '../../components/OptionList';
import { TextField } from '../../components/TextField';
import { useTheme } from '../../theme/ThemeProvider';
import { cappedAmountText, typedFromMoney } from '../../viewmodels/addSheetModel';
import { AMOUNT_BODY, type BillModel } from '../../viewmodels/billModel';

type Props = {
  visible: boolean;
  options: BillModel['amountOptions'];
  /** 'move' for a move bill: the custom field then takes as many digits as Moved does. */
  chip: AmountChip;
  onPick: (amount: Money) => void;
  onClose: () => void;
  /** A refused or failed save. */
  message: string | null;
};

/** Every opening starts at the options, with the current amount in the field. */
export function BillAmountSheet({ visible, onClose, ...rest }: Props) {
  return (
    <BottomSheet visible={visible} title="Expected amount" onRequestClose={onClose}>
      {visible ? <Fields {...rest} /> : null}
    </BottomSheet>
  );
}

function Fields({ options, chip, onPick, message }: Pick<Props, 'options' | 'chip' | 'onPick' | 'message'>) {
  const { colors, type } = useTheme();
  const current = options.find((o) => o.current);
  const [custom, setCustom] = useState(false);
  const [text, setText] = useState(current === undefined ? '' : typedFromMoney(current.amount));
  const [error, setError] = useState<string | undefined>();

  const save = () => {
    const amount = parseAmountInput(text.replace(/[\s,]/g, ''));
    if (amount === null || isZero(amount)) {
      setError(validationError('expected', 'bill_amount').message);
      return;
    }
    onPick(amount);
  };

  return (
    <>
      <Text style={{ color: colors.n600, fontSize: type.body.size, lineHeight: type.body.lineHeight }}>{AMOUNT_BODY}</Text>
      {message === null ? null : <InlineAlert>{message}</InlineAlert>}
      {custom ? (
        <>
          <TextField
            label="Amount"
            placeholder="e.g. 2000"
            keyboardType="decimal-pad"
            size="title"
            value={text}
            onChangeText={(next) => {
              setText(cappedAmountText(next, text, chip));
              setError(undefined);
            }}
            error={error}
          />
          <Button label="Save" onPress={save} />
        </>
      ) : (
        <>
          <OptionList
            label="Expected amount"
            selectedKey={String(current?.amount)}
            options={options.map((o) => ({ key: String(o.amount), label: o.label, sub: o.current ? 'Current' : undefined }))}
            onSelect={(key) => {
              const picked = options.find((o) => String(o.amount) === key);
              if (picked !== undefined) onPick(picked.amount);
            }}
          />
          <OptionList options={[{ key: 'custom', label: 'Enter a custom amount' }]} onSelect={() => setCustom(true)} />
        </>
      )}
    </>
  );
}
