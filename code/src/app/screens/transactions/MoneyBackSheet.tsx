import { useRef, useState, type RefObject } from 'react';
import { StyleSheet, Text, View, type HostInstance } from 'react-native';
import type { AccountId, Transaction } from '../../../domain/entities';
import { storageError } from '../../../domain/errors';
import type { Money } from '../../../domain/money';
import { BottomSheet } from '../../components/BottomSheet';
import { Button } from '../../components/Button';
import { InlineAlert } from '../../components/InlineAlert';
import { TextField } from '../../components/TextField';
import { useToast } from '../../components/ToastHost';
import { usePrewarm, useServices } from '../../ServicesContext';
import { useTheme } from '../../theme/ThemeProvider';
import { buildMoneyBackModel, defaultBackAccount, moneyBackToast } from '../../viewmodels/moneyBackModel';
import { AccountPickerSheet } from '../add/AccountPickerSheet';
import { FieldRow } from '../add/AddSheet';
import { DateSheet } from '../add/DateSheet';
import { QuickAccountSheet } from '../add/QuickAccountSheet';

type Props = {
  visible: boolean;
  /** The Spent row the money came back on, and what is already back. */
  parent: Transaction;
  backs: readonly Transaction[];
  categoryName: string;
  payeeName: string | undefined;
  monthStartDay: number;
  onClose: () => void;
  /** Runs after the save, and again after an Undo of it: the screen reads the purchase afresh. */
  onChanged: () => void;
  /** The action that opened the sheet: focus goes back to it on close (doc 25 §8). */
  returnFocusTo?: RefObject<HostInstance | null>;
};

/**
 * C-34, "Money came back" (prototype `refundVals` 4539-4569, brief §5.6): the figure left, the amount, the account
 * (D-23), the date from the purchase day to today (BD-03), what it does, and the save. Its fields start afresh for
 * each mount, so the owner gives it a new `key` for each opening. It closes without asking (brief §2).
 */
export function MoneyBackSheet({ visible, parent, backs, categoryName, payeeName, monthStartDay, onClose, onChanged, returnFocusTo }: Props) {
  const { colors, type, space, radius } = useTheme();
  const { transactions, clock } = useServices();
  const prewarm = usePrewarm();
  const toast = useToast();
  const today = clock.today();
  const [typed, setTyped] = useState('');
  const [pickedId, setPickedId] = useState<AccountId | null>(null);
  const [date, setDate] = useState(today);
  const [open, setOpen] = useState<'none' | 'account' | 'quick' | 'date'>('none');
  const [message, setMessage] = useState<string | undefined>();
  const [saving, setSaving] = useState(false);
  // The service takes no expected version (doc 26 §1): this is what stops a double tap storing two refunds.
  const pending = useRef(false);
  const accountRow = useRef<HostInstance>(null);
  const dateRow = useRef<HostInstance>(null);

  const accountId = pickedId ?? defaultBackAccount(parent, prewarm.accounts);
  const accountName = prewarm.accounts.find((a) => a.id === accountId)?.name ?? null;
  const model = buildMoneyBackModel({ parent, backs, typed, accountName, categoryName, date, today, monthStartDay });

  const save = async (amount: Money) => {
    if (pending.current || accountId === null) return;
    pending.current = true;
    setSaving(true);
    setMessage(undefined);
    let failure: string;
    try {
      const result = await transactions.recordMoneyBack(parent.id, amount, date, accountId);
      if (result.ok) {
        // `pending` stays set: this opening has done its one save.
        onClose();
        toast.show(moneyBackToast(amount, payeeName, categoryName), { undoable: true, onUndone: onChanged });
        onChanged();
        return;
      }
      failure = result.error.message;
    } catch {
      failure = storageError('write_failed').message;
    }
    setMessage(failure);
    setSaving(false);
    pending.current = false;
  };

  /** Held while a save runs: a sheet opened again then would start from the old figure. */
  const close = () => {
    if (!pending.current) onClose();
  };

  const edit = (change: () => void) => {
    setMessage(undefined);
    change();
    setOpen('none');
  };

  const caption = { color: colors.n600, fontSize: type.caption.size, lineHeight: type.caption.lineHeight };
  const tone = model.status?.tone === 'crit' ? { ink: colors.crit, fill: colors.critBg } : { ink: colors.pos, fill: colors.posBg };

  return (
    <>
      <BottomSheet visible={visible} title="Money came back" onRequestClose={close} returnFocusTo={returnFocusTo}>
        <View accessible style={{ backgroundColor: colors.sunken, borderRadius: radius.md, padding: space[16] }}>
          <Text style={caption}>{model.figureLabel}</Text>
          <Text style={{ color: colors.n900, fontSize: type.figureLg.size, lineHeight: type.figureLg.lineHeight, fontWeight: '600', fontVariant: ['tabular-nums'] }}>
            {model.figure}
          </Text>
        </View>

        <View style={{ gap: space[8] }}>
          <Text style={caption}>How much came back</Text>
          <TextField
            label="Amount that came back"
            placeholder="Type the amount that came back"
            size="title"
            keyboardType="decimal-pad"
            value={typed}
            onChangeText={(text) => {
              setMessage(undefined);
              setTyped(text);
            }}
          />
        </View>

        <View style={[styles.fields, { gap: space[8] }]}>
          <FieldRow
            label="Into"
            value={accountName ?? (prewarm.accounts.length === 0 ? 'Add an account' : 'Choose an account')}
            placeholder={accountName === null}
            wide
            buttonRef={accountRow}
            onPress={() => {
              if (prewarm.loaded) setOpen(prewarm.accounts.length === 0 ? 'quick' : 'account');
            }}
          />
          <FieldRow
            label="When"
            value={model.dateLabel}
            accessibilityLabel={`Date, ${model.dateLabel}. Change`}
            placeholder={false}
            wide
            buttonRef={dateRow}
            onPress={() => setOpen('date')}
          />
        </View>

        {/* Always mounted, so a screen reader announces the box when it appears or changes (prototype 756). */}
        <View accessibilityLiveRegion="polite">
          {model.status === null ? null : (
            <View style={{ backgroundColor: tone.fill, borderRadius: radius.md, padding: space[16], gap: space[4] }}>
              <Text style={{ color: tone.ink, fontSize: type.body.size, lineHeight: type.body.lineHeight, fontWeight: '500' }}>{model.status.line}</Text>
              <Text style={{ color: tone.ink, fontSize: type.caption.size, lineHeight: type.caption.lineHeight }}>{model.status.body}</Text>
            </View>
          )}
        </View>

        {message !== undefined ? <InlineAlert>{message}</InlineAlert> : null}

        <View style={{ gap: space[12] }}>
          <Button
            label={model.recordLabel}
            disabled={model.record === null || saving}
            onPress={() => {
              if (model.record !== null) void save(model.record);
            }}
          />
          {model.allLabel !== null ? (
            <Button
              label={model.allLabel}
              variant="secondary"
              disabled={saving}
              onPress={() => {
                if (model.all !== null) void save(model.all);
              }}
            />
          ) : null}
        </View>
      </BottomSheet>

      <AccountPickerSheet
        visible={open === 'account'}
        field="to"
        selectedId={accountId}
        returnFocusTo={accountRow}
        onClose={() => setOpen('none')}
        onPick={(id) => edit(() => setPickedId(id))}
      />

      <QuickAccountSheet
        visible={open === 'quick'}
        field="to"
        savesEntry={false}
        returnFocusTo={accountRow}
        onBack={() => setOpen('none')}
        onCreated={(id) => edit(() => setPickedId(id))}
      />

      <DateSheet
        visible={open === 'date'}
        selected={date}
        today={today}
        minDate={parent.date}
        returnFocusTo={dateRow}
        onClose={() => setOpen('none')}
        onPick={(picked) => edit(() => setDate(picked))}
      />
    </>
  );
}

const styles = StyleSheet.create({
  fields: { flexDirection: 'row', flexWrap: 'wrap' },
});
