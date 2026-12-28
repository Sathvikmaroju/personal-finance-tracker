/** The bill form's field sheets (S-24, brief phase-5 §5.6; prototype 2637-2701). Each starts fresh when it opens. */
import { useState, type RefObject } from 'react';
import { Pressable, StyleSheet, Text, View, type HostInstance } from 'react-native';
import { parseAmountInput, type AmountChip } from '../../../domain/calculator';
import { SYSTEM_IDS, type Account, type AccountId } from '../../../domain/entities';
import { validationError } from '../../../domain/errors';
import { isZero, type Money } from '../../../domain/money';
import type { Payee } from '../../../domain/payees';
import type { Cadence } from '../../../domain/planning';
import { BottomSheet } from '../../components/BottomSheet';
import { Button } from '../../components/Button';
import { OptionList } from '../../components/OptionList';
import { PressOverlay } from '../../components/PressOverlay';
import { TextField } from '../../components/TextField';
import { useTheme } from '../../theme/ThemeProvider';
import { radiusFull } from '../../theme/tokens';
import { SUBTYPE_LABEL } from '../../viewmodels/accountsModel';
import { cappedAmountText, typedFromMoney } from '../../viewmodels/addSheetModel';
import { CADENCE_LABEL } from '../../viewmodels/commitmentEditorModel';
import { OUTSIDE_NAME } from '../add/AccountPickerSheet';
import { PayeeField } from '../add/PayeeField';

type SheetProps = {
  visible: boolean;
  onClose: () => void;
  /** The row that opened the sheet: focus goes back to it on close (doc 25 §8). */
  returnFocusTo: RefObject<HostInstance | null>;
};

/** The explanation line of a sheet (prototype 2657). */
function Body({ children }: { children: string }) {
  const { colors, type } = useTheme();
  return <Text style={{ color: colors.n600, fontSize: type.body.size, lineHeight: type.body.lineHeight }}>{children}</Text>;
}

const SUGGESTED_NAMES = ['Electricity', 'Water', 'Internet', 'Phone', 'Gym', 'Insurance', 'Subscription'];

/** "What is this bill?" (prototype 2640-2647). A chip sets the name only: "Paid to" stays (PL5-22). */
export function BillNameSheet(props: SheetProps & { value: string; onSave: (name: string) => void }) {
  return (
    <BottomSheet visible={props.visible} title="What is this bill?" onRequestClose={props.onClose} returnFocusTo={props.returnFocusTo}>
      {props.visible ? <NameFields {...props} /> : null}
    </BottomSheet>
  );
}

function NameFields({ value, onSave }: { value: string; onSave: (name: string) => void }) {
  const { colors, type, space } = useTheme();
  const [text, setText] = useState(value);
  return (
    <>
      <TextField label="Bill name" placeholder="e.g. Electricity" value={text} onChangeText={setText} returnKeyType="done" />
      <View style={[styles.chips, { gap: space[8] }]}>
        {SUGGESTED_NAMES.map((name) => (
          <Pressable
            key={name}
            accessibilityRole="button"
            accessibilityLabel={name}
            onPress={() => onSave(name)}
            style={[styles.chip, { borderColor: colors.border, backgroundColor: colors.bg, paddingHorizontal: space[16] }]}
          >
            {({ pressed }) => (
              <>
                <PressOverlay pressed={pressed} radius={radiusFull} />
                <Text style={{ color: colors.n800, fontSize: type.caption.size, lineHeight: type.caption.lineHeight }}>{name}</Text>
              </>
            )}
          </Pressable>
        ))}
      </View>
      <Button label="Save" onPress={() => onSave(text.trim())} />
    </>
  );
}

/** "Who do you pay?" (prototype 2642-2647), with the built payee suggestions (G-33). Empty is allowed. */
export function BillPayeeSheet(props: SheetProps & { value: string; recent: readonly Payee[]; onSave: (name: string) => void }) {
  return (
    <BottomSheet visible={props.visible} title="Who do you pay?" onRequestClose={props.onClose} returnFocusTo={props.returnFocusTo}>
      {props.visible ? <PayeeFields {...props} /> : null}
    </BottomSheet>
  );
}

function PayeeFields({ value, recent, onSave }: { value: string; recent: readonly Payee[]; onSave: (name: string) => void }) {
  const [text, setText] = useState(value);
  return (
    <>
      <PayeeField value={text} recent={recent} placeholder="e.g. City Power" onChange={setText} />
      <Button label="Save" onPress={() => onSave(text.trim())} />
    </>
  );
}

/** "Typical amount" (prototype 2652-2665). `body` ends with how a payment is matched. */
export function BillAmountFieldSheet(
  props: SheetProps & { value: Money | null; body: string; chip: AmountChip; onSave: (amount: Money) => void },
) {
  return (
    <BottomSheet visible={props.visible} title="Typical amount" onRequestClose={props.onClose} returnFocusTo={props.returnFocusTo}>
      {props.visible ? <AmountFields {...props} /> : null}
    </BottomSheet>
  );
}

function AmountFields({
  value,
  body,
  chip,
  onSave,
}: {
  value: Money | null;
  body: string;
  chip: AmountChip;
  onSave: (amount: Money) => void;
}) {
  const [text, setText] = useState(value === null ? '' : typedFromMoney(value));
  const [error, setError] = useState<string | undefined>();
  const save = () => {
    const amount = parseAmountInput(text.replace(/[\s,]/g, ''));
    if (amount === null || isZero(amount)) {
      setError(validationError('expected', 'bill_amount').message);
      return;
    }
    onSave(amount);
  };
  return (
    <>
      <Body>{body}</Body>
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
  );
}

const CADENCES: readonly Cadence[] = ['monthly', 'quarterly', 'annual'];

/** "How often?" (prototype 2685-2689). */
export function BillCadenceSheet({ visible, value, onPick, onClose, returnFocusTo }: SheetProps & { value: Cadence; onPick: (c: Cadence) => void }) {
  return (
    <BottomSheet visible={visible} title="How often?" onRequestClose={onClose} returnFocusTo={returnFocusTo}>
      <OptionList
        label="How often?"
        selectedKey={value}
        options={CADENCES.map((c) => ({
          key: c,
          label: CADENCE_LABEL[c],
          sub: c === 'monthly' ? undefined : 'Left out of typical-month comparisons',
        }))}
        onSelect={(c) => onPick(c as Cadence)}
      />
    </BottomSheet>
  );
}

type AccountSheetProps = SheetProps & {
  accounts: readonly Account[];
  selectedId: AccountId | null;
  onPick: (id: AccountId) => void;
};

const accountOption = (a: Account) => ({ key: a.id, label: a.name, sub: SUBTYPE_LABEL[a.subtype] });

/** "Where does it go?" (prototype 2681-2682; PC5-C): the active cards and Outside. */
export function BillMovesToSheet({ visible, accounts, selectedId, onPick, onClose, returnFocusTo }: AccountSheetProps) {
  return (
    <BottomSheet visible={visible} title="Where does it go?" onRequestClose={onClose} returnFocusTo={returnFocusTo}>
      <Body>A card, or somewhere the app does not track, like a SIP or RD.</Body>
      <OptionList
        label="Where does it go?"
        selectedKey={selectedId ?? ''}
        options={[
          ...accounts.filter((a) => a.subtype === 'card').map(accountOption),
          { key: SYSTEM_IDS.outside, label: OUTSIDE_NAME, sub: 'Untracked' },
        ]}
        onSelect={(id) => onPick(id as AccountId)}
      />
    </BottomSheet>
  );
}

/** "Paid from" (prototype 2697-2699): the person's own active accounts, cards included. */
export function BillPaidFromSheet({ visible, accounts, selectedId, onPick, onClose, returnFocusTo }: AccountSheetProps) {
  return (
    <BottomSheet visible={visible} title="Paid from" onRequestClose={onClose} returnFocusTo={returnFocusTo}>
      <OptionList
        label="Paid from"
        selectedKey={selectedId ?? ''}
        options={accounts.map(accountOption)}
        onSelect={(id) => onPick(id as AccountId)}
      />
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap' },
  chip: { minHeight: 48, borderRadius: radiusFull, borderWidth: 1, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
});
