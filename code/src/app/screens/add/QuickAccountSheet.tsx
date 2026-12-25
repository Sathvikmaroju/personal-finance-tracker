import { useRef, useState, type RefObject } from 'react';
import { Pressable, Text, View, type HostInstance } from 'react-native';
import type { AccountId, AccountSubtype } from '../../../domain/entities';
import { storageError, validationError } from '../../../domain/errors';
import { accountIconForSubtype } from '../../../domain/icons';
import { ZERO_MONEY, isZero } from '../../../domain/money';
import { classForSubtype } from '../../../domain/validation/accountRules';
import { BottomSheet } from '../../components/BottomSheet';
import { Button } from '../../components/Button';
import { DueDayPicker } from '../../components/DueDayPicker';
import { PressOverlay } from '../../components/PressOverlay';
import { TextField } from '../../components/TextField';
import { useToast } from '../../components/ToastHost';
import { formatMoneyRow } from '../../format/money';
import { useServices } from '../../ServicesContext';
import { useTheme } from '../../theme/ThemeProvider';
import { radiusFull } from '../../theme/tokens';
import { SUBTYPE_LABEL } from '../../viewmodels/accountsModel';
import { NameField, Notice, nameProblem, parseBalance, placeError, useTakenNames, type FormErrors } from '../accounts/accountFormParts';
import { Section } from '../../components/ScreenParts';

/** Prototype 2366: the four types the quick sheet offers. Savings and the rest are made on the full screen (G-35). */
const TYPES: readonly AccountSubtype[] = ['bank', 'cash', 'upi_wallet', 'card'];

/** Prototype 2368: the balance field is named for what it holds. */
const BALANCE_LABEL = { asset: 'Balance right now', owed: 'Amount owed right now' } as const;
/** Prototype 2371: the Save label that asks for the zero to be confirmed. The figure comes from the formatter. */
const CONFIRM_ZERO = `Confirm a ${formatMoneyRow(ZERO_MONEY, 'none')} balance`;
const NOTE = 'Recorded as a dated starting entry, never as income. Zero is never assumed for you.';

type Props = {
  visible: boolean;
  /** Which field of the entry the new account fills: "came out of" for From and Paid from, "went into" for To and Into. */
  field: 'from' | 'to';
  /** True when the entry saves as soon as the account exists (Save opened this sheet). The button then says so. */
  savesEntry: boolean;
  /** "Back to the entry", the close button and a swipe: back to the entry, nothing created. */
  onBack: () => void;
  /** Called once the account exists. The add sheet chooses it (and saves, when `savesEntry`). */
  onCreated: (accountId: AccountId, name: string) => void;
  /** The field row that opened the sheet: focus goes back to it on close (doc 25 §8). */
  returnFocusTo?: RefObject<HostInstance | null>;
};

/**
 * S-03 "Add an account first" (prototype `needacc` 2356, FX-17, BD-30): the short create inside the add sheet. A new
 * account needs a name, a type, a balance that is typed on purpose (zero asks for a confirmation) and, for a card,
 * its payment due day. Parsing, the name checks and where a refusal shows are the full screen's (`accountFormParts`).
 * The form is a child of the sheet, so each opening starts empty.
 */
export function QuickAccountSheet({ visible, field, savesEntry, onBack, onCreated, returnFocusTo }: Props) {
  return (
    <BottomSheet visible={visible} title="Add an account first" onRequestClose={onBack} returnFocusTo={returnFocusTo}>
      <QuickForm field={field} savesEntry={savesEntry} onBack={onBack} onCreated={onCreated} />
    </BottomSheet>
  );
}

function QuickForm({ field, savesEntry, onBack, onCreated }: Pick<Props, 'field' | 'savesEntry' | 'onBack' | 'onCreated'>) {
  const { colors, type, space } = useTheme();
  const { accounts } = useServices();
  const toast = useToast();
  const [name, setName] = useState('');
  const [subtype, setSubtype] = useState<AccountSubtype>('bank');
  const [balanceText, setBalanceText] = useState('');
  const [confirmedZero, setConfirmedZero] = useState(false);
  const [dueDay, setDueDay] = useState<number | null>(null);
  const [errors, setErrors] = useState<FormErrors>({});
  const taken = useTakenNames();
  const busy = useRef(false);

  const trimmed = name.trim();
  const owed = classForSubtype(subtype) === 'owed';
  const balance = parseBalance(balanceText);
  const nameError = nameProblem(trimmed, taken);
  const asking = balance.kind === 'ok' && isZero(balance.amount) && !confirmedZero;

  // The first thing Save still needs. It is the button's label (FX-26); a zero balance is the one that can be pressed.
  let reason: string | undefined;
  if (trimmed === '') reason = 'Type a name first';
  else if (nameError !== undefined) reason = nameError;
  else if (balance.kind === 'empty') reason = 'Enter the balance';
  else if (balance.kind === 'bad') reason = validationError('openingBalance', 'amount_positive').message;
  else if (owed && dueDay === null && !asking) reason = validationError('dueDay', 'due_day_required').message;

  const label = asking && reason === undefined ? CONFIRM_ZERO : (reason ?? (savesEntry ? `Add ${trimmed} and save the entry` : `Add ${trimmed}`));

  const create = async () => {
    if (reason !== undefined || busy.current) return;
    if (asking) {
      setConfirmedZero(true);
      return;
    }
    if (balance.kind !== 'ok') return;
    busy.current = true;
    setErrors({});
    try {
      const result = await accounts.create({
        name,
        subtype,
        icon: accountIconForSubtype(subtype),
        openingBalance: balance.amount,
        ...(owed && dueDay !== null ? { dueDay } : {}),
      });
      if (!result.ok) {
        setErrors(placeError(result.error));
        return;
      }
      if (!savesEntry) toast.show(`${trimmed} added`);
      onCreated(result.value, trimmed);
    } catch {
      // The cause is dropped on purpose: an error message could echo user data (doc 20 §3).
      setErrors({ general: storageError('write_failed').message });
    } finally {
      busy.current = false;
    }
  };

  const clearError = (which: keyof FormErrors) => setErrors((e) => ({ ...e, [which]: undefined, general: undefined }));

  return (
    <View style={{ gap: space[16] }}>
      <Text style={{ color: colors.n600, fontSize: type.body.size, lineHeight: type.body.lineHeight }}>
        {`Your entry is kept. Say which account the money ${field === 'from' ? 'came out of' : 'went into'}, then it saves.`}
      </Text>

      <NameField
        value={name}
        onChange={(text) => {
          setName(text);
          clearError('name');
        }}
        error={nameError ?? errors.name}
      />

      <View accessibilityRole="radiogroup" accessibilityLabel="Type of account" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[8] }}>
        {TYPES.map((t) => {
          const selected = t === subtype;
          return (
            <Pressable
              key={t}
              accessibilityRole="radio"
              accessibilityLabel={SUBTYPE_LABEL[t]}
              accessibilityState={{ checked: selected }}
              onPress={() => {
                if (t === subtype) return;
                setSubtype(t);
                setDueDay(null);
                setConfirmedZero(false);
                setErrors({});
              }}
              style={{
                minHeight: 48,
                paddingHorizontal: space[16],
                borderRadius: radiusFull,
                borderWidth: 1,
                borderColor: selected ? colors.acc600 : colors.border,
                backgroundColor: selected ? colors.acc100 : colors.bg,
                alignItems: 'center',
                justifyContent: 'center',
                overflow: 'hidden',
              }}
            >
              {({ pressed }) => (
                <>
                  <PressOverlay pressed={pressed} radius={radiusFull} />
                  <Text
                    style={{
                      color: selected ? colors.acc600 : colors.n800,
                      fontSize: type.caption.size,
                      lineHeight: type.caption.lineHeight,
                      fontWeight: selected ? '600' : '400',
                    }}
                  >
                    {SUBTYPE_LABEL[t]}
                  </Text>
                </>
              )}
            </Pressable>
          );
        })}
      </View>

      <TextField
        label={BALANCE_LABEL[owed ? 'owed' : 'asset']}
        placeholder={BALANCE_LABEL[owed ? 'owed' : 'asset']}
        // An asset may open overdrawn, so it needs a minus sign; a card takes an amount owed of zero or more.
        keyboardType={owed ? 'decimal-pad' : 'numeric'}
        value={balanceText}
        onChangeText={(text) => {
          setBalanceText(text);
          setConfirmedZero(false);
          clearError('balance');
        }}
        error={balance.kind === 'bad' ? validationError('openingBalance', 'amount_positive').message : errors.balance}
      />

      {owed ? (
        <Section title="Payment due day">
          <DueDayPicker
            value={dueDay}
            onChange={(day) => {
              setDueDay(day);
              clearError('dueDay');
            }}
          />
          {errors.dueDay !== undefined ? <Notice>{errors.dueDay}</Notice> : null}
        </Section>
      ) : null}

      <Text style={{ color: colors.n600, fontSize: type.caption.size, lineHeight: type.caption.lineHeight }}>{NOTE}</Text>

      {errors.general !== undefined ? <Notice>{errors.general}</Notice> : null}

      <Button label={label} disabled={reason !== undefined} onPress={() => void create()} />
      <Button label="Back to the entry" variant="secondary" onPress={onBack} />
    </View>
  );
}
