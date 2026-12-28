/** S-26, the limit sheet (brief phase-5 §5.11; prototype 2550-2575): suggested amounts, a custom amount, remove. */
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { Text, View, type HostInstance } from 'react-native';
import type { LimitSheet as LimitSheetData } from '../../../application/limitService';
import { parseAmountInput } from '../../../domain/calculator';
import type { CategoryId } from '../../../domain/entities';
import { storageError, validationError } from '../../../domain/errors';
import { isZero, type Money } from '../../../domain/money';
import type { Result } from '../../../domain/result';
import { BottomSheet } from '../../components/BottomSheet';
import { Button } from '../../components/Button';
import { EmptyState } from '../../components/EmptyState';
import { PanelLoading } from '../../components/ExplanationSheet';
import { InlineAlert } from '../../components/InlineAlert';
import { OptionList } from '../../components/OptionList';
import { LOAD_FAILED } from '../../components/ScreenParts';
import { TextField } from '../../components/TextField';
import { useToast } from '../../components/ToastHost';
import { useServices } from '../../ServicesContext';
import { useTheme } from '../../theme/ThemeProvider';
import { cappedAmountText, typedFromMoney } from '../../viewmodels/addSheetModel';
import {
  belowTypicalWarning,
  buildLimitSheetModel,
  CUSTOM_AMOUNT,
  CUSTOM_BODY,
  CUSTOM_PLACEHOLDER,
  LIMIT_REMOVED,
  limitSetToast,
  limitTitle,
  REMOVE_LIMIT,
} from '../../viewmodels/limitsModel';

export type LimitTarget = { categoryId: CategoryId; name: string };

type Props = {
  visible: boolean;
  /** The category the sheet is for. It stays after a close, so focus can return to its row. */
  target: LimitTarget | null;
  onClose: () => void;
  /** A limit was set or removed: the sheet is done, and its row may now be in the other list. */
  onSaved: () => void;
  /** The row that opened the sheet. */
  returnFocusTo?: RefObject<HostInstance | null>;
};

const typedAmount = (text: string): Money | null => parseAmountInput(text.replace(/[\s,]/g, ''));

export function LimitSheet({ visible, target, onClose, onSaved, returnFocusTo }: Props) {
  return (
    <BottomSheet
      visible={visible}
      title={target === null ? '' : limitTitle(target.name)}
      onRequestClose={onClose}
      returnFocusTo={returnFocusTo}
    >
      {/* Mounted only while open: each opening reads again and starts at the options. */}
      {visible && target !== null ? <LimitSteps target={target} onSaved={onSaved} /> : null}
    </BottomSheet>
  );
}

function LimitSteps({ target, onSaved }: { target: LimitTarget; onSaved: () => void }) {
  const { limits } = useServices();
  const toast = useToast();
  const { colors, type } = useTheme();
  const [data, setData] = useState<LimitSheetData | null>(null);
  const [failed, setFailed] = useState(false);
  /** The custom step's field; null on the options step. */
  const [custom, setCustom] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const writing = useRef(false);
  const mounted = useRef(true);
  const { categoryId, name } = target;

  const load = useCallback(async () => {
    setFailed(false);
    try {
      const read = await limits.sheet(categoryId);
      if (mounted.current) setData(read);
    } catch {
      // Plain words and Retry, never the cause (doc 20 §3).
      if (mounted.current) setFailed(true);
    }
  }, [limits, categoryId]);

  useEffect(() => {
    mounted.current = true;
    void load();
    return () => {
      mounted.current = false;
    };
  }, [load]);

  /** A refusal stays in the sheet with its message; success closes it. Limit writes offer no Undo (BD-53). */
  const write = async (run: () => Promise<Result<unknown>>, done: string) => {
    if (writing.current) return;
    writing.current = true;
    setMessage(null);
    try {
      const result = await run();
      if (!result.ok) {
        setMessage(result.error.message);
        return;
      }
      onSaved();
      toast.show(done);
    } catch {
      setMessage(storageError('write_failed').message);
    } finally {
      writing.current = false;
    }
  };

  const set = (amount: Money) => void write(() => limits.set(categoryId, amount), limitSetToast(name, amount));
  const remove = () => void write(() => limits.remove(categoryId), LIMIT_REMOVED);

  if (data === null) {
    return failed ? (
      <View accessibilityLiveRegion="assertive">
        <EmptyState variant="plain" message={LOAD_FAILED} actionLabel="Retry" onAction={() => void load()} />
      </View>
    ) : (
      <PanelLoading />
    );
  }

  const model = buildLimitSheetModel(data);
  const body = { color: colors.n600, fontSize: type.body.size, lineHeight: type.body.lineHeight } as const;

  if (custom !== null) {
    const amount = typedAmount(custom);
    const warning = belowTypicalWarning(amount === null || isZero(amount) ? null : amount, data.typical);
    const save = () => {
      if (amount === null || isZero(amount)) {
        setMessage(validationError('amount', 'amount_positive').message);
        return;
      }
      set(amount);
    };
    return (
      <>
        <Text style={body}>{CUSTOM_BODY}</Text>
        <TextField
          label="Amount"
          placeholder={CUSTOM_PLACEHOLDER}
          keyboardType="decimal-pad"
          size="title"
          value={custom}
          onChangeText={(next) => {
            // As the Spent keypad: a longer figure would also overflow the pace arithmetic.
            setCustom(cappedAmountText(next, custom, 'out'));
            setMessage(null);
          }}
          error={message ?? undefined}
        />
        {warning === null ? null : <InlineAlert>{warning}</InlineAlert>}
        <Button label="Save" onPress={save} />
      </>
    );
  }

  return (
    <>
      <Text style={body}>{model.body}</Text>
      <OptionList
        label={limitTitle(name)}
        selectedKey={model.selectedKey}
        options={model.choices}
        onSelect={(key) => {
          const choice = model.choices.find((c) => c.key === key);
          if (choice) set(choice.amount);
        }}
      />
      <OptionList
        options={[
          { key: 'custom', label: CUSTOM_AMOUNT, sub: model.customSub },
          ...(model.current === null ? [] : [{ key: 'remove', label: REMOVE_LIMIT }]),
        ]}
        onSelect={(key) => {
          if (key === 'remove') {
            remove();
            return;
          }
          setMessage(null);
          setCustom(model.current === null ? '' : typedFromMoney(model.current));
        }}
      />
      {message === null ? null : <InlineAlert>{message}</InlineAlert>}
    </>
  );
}
