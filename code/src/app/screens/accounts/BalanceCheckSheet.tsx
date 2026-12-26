import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { Text, View, type HostInstance } from 'react-native';
import type { BalanceCheckPrompt } from '../../../application/balanceCheckService';
import type { AccountId } from '../../../domain/entities';
import { storageError } from '../../../domain/errors';
import { isMaskedBalance } from '../../../domain/masking';
import type { Money } from '../../../domain/money';
import { BottomSheet } from '../../components/BottomSheet';
import { Button } from '../../components/Button';
import { InlineAlert } from '../../components/InlineAlert';
import { LOAD_FAILED } from '../../components/ScreenParts';
import { TextField } from '../../components/TextField';
import { useToast } from '../../components/ToastHost';
import { usePrewarm, useServices } from '../../ServicesContext';
import { useTheme } from '../../theme/ThemeProvider';
import { buildBalanceCheckModel } from '../../viewmodels/balanceCheckModel';

type Props = {
  visible: boolean;
  accountId: AccountId;
  onClose: () => void;
  /** Runs after a check is saved, and again after an Undo of a fix: the screen reads the account afresh. */
  onDone: () => void;
  /** The action that opened the sheet: focus goes back to it on close (doc 25 §8). */
  returnFocusTo?: RefObject<HostInstance | null>;
};

type Loaded = { prompt: BalanceCheckPrompt; name: string; masked: boolean };

/**
 * S-14, the balance check (C-18; prototype 745-767, Phase 3 brief §5.1): the figure the app has, the figure counted,
 * what the difference means, and what to do about it. Each opening reads the figure again and starts with an empty
 * field. It closes without asking (brief §2), and "Not now" writes nothing (T-67).
 */
export function BalanceCheckSheet({ visible, accountId, onClose, onDone, returnFocusTo }: Props) {
  const { colors, type, space, radius } = useTheme();
  const { balanceChecks, accounts, preferences } = useServices();
  const prewarm = usePrewarm();
  const toast = useToast();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [refusal, setRefusal] = useState<string | undefined>();
  const [typed, setTyped] = useState('');
  const [message, setMessage] = useState<string | undefined>();
  const [saving, setSaving] = useState(false);
  // Stops a double tap storing two checks before `saving` has re-rendered the buttons.
  const pending = useRef(false);
  const generation = useRef(0);

  const read = useCallback(async () => {
    const mine = ++generation.current;
    try {
      const [prompt, open, prefs] = await Promise.all([
        balanceChecks.prepare(accountId),
        accounts.listUser(false),
        preferences.get(),
      ]);
      if (mine !== generation.current) return;
      // `prepare` refuses a missing, system or archived account, so an open one is in the list.
      const account = open.find((a) => a.id === accountId);
      if (prompt.ok && account !== undefined) {
        setLoaded({ prompt: prompt.value, name: account.name, masked: isMaskedBalance(account, prefs.hideAll) });
        return;
      }
      setLoaded(null);
      setRefusal(prompt.ok ? LOAD_FAILED : prompt.error.message);
    } catch {
      // A storage failure: plain words, never the raw error (BD-54).
      if (mine !== generation.current) return;
      setLoaded(null);
      setRefusal(LOAD_FAILED);
    }
  }, [accountId, balanceChecks, accounts, preferences]);

  useEffect(() => {
    if (!visible) return;
    pending.current = false;
    setSaving(false);
    setTyped('');
    setMessage(undefined);
    setRefusal(undefined);
    setLoaded(null);
    void read();
    return () => {
      generation.current += 1;
    };
  }, [visible, read]);

  const model =
    loaded === null
      ? null
      : buildBalanceCheckModel({
          accountName: loaded.name,
          accountClass: loaded.prompt.accountClass,
          appBalance: loaded.prompt.appBalance,
          masked: loaded.masked,
          typed,
        });
  // The heading takes focus as the sheet opens, before the read ends, so the name comes from the pre-warmed list.
  const early = prewarm.accounts.find((a) => a.id === accountId)?.name;
  const title = model?.title ?? (early === undefined ? 'Check this balance' : `Check ${early}`);

  const save = async (reported: Money, expected: Money, done: string) => {
    if (pending.current) return;
    pending.current = true;
    setSaving(true);
    setMessage(undefined);
    let failure: string;
    let stale = false;
    try {
      const result = await balanceChecks.submit(accountId, reported, expected);
      if (result.ok) {
        // `pending` stays set: this opening has done its one save.
        onClose();
        // A matched check offers no Undo (prototype 3005).
        toast.show(done, result.value.createdTransactionId === null ? undefined : { undoable: true, onUndone: onDone });
        onDone();
        return;
      }
      failure = result.error.message;
      stale = result.error.rule === 'stale_write';
    } catch {
      failure = storageError('write_failed').message;
    }
    setMessage(failure);
    // The figure moved under the sheet: read it again before the buttons work. The typed text stays.
    if (stale) await read();
    setSaving(false);
    pending.current = false;
  };

  /** Held while a save runs: a sheet opened again then would start from the old figure. */
  const close = () => {
    if (!pending.current) onClose();
  };

  const caption = { color: colors.n600, fontSize: type.caption.size, lineHeight: type.caption.lineHeight };
  const tone = model?.status?.tone === 'att' ? { ink: colors.att, fill: colors.attBg } : { ink: colors.pos, fill: colors.posBg };
  const primary = model?.primary ?? null;

  return (
    <BottomSheet visible={visible} title={title} onRequestClose={close} returnFocusTo={returnFocusTo}>
      {refusal !== undefined ? <InlineAlert>{refusal}</InlineAlert> : null}

      {model !== null ? (
        <View
          accessible
          accessibilityLabel={model.figureSpoken === undefined ? undefined : `${model.figureLabel}, ${model.figureSpoken}`}
          style={{ backgroundColor: colors.sunken, borderRadius: radius.md, padding: space[16] }}
        >
          <Text style={caption}>{model.figureLabel}</Text>
          <Text style={{ color: colors.n900, fontSize: type.figureLg.size, lineHeight: type.figureLg.lineHeight, fontWeight: '600', fontVariant: ['tabular-nums'] }}>
            {model.figure}
          </Text>
        </View>
      ) : null}

      {model !== null && model.hidden !== null ? (
        <Text style={{ color: colors.n800, fontSize: type.body.size, lineHeight: type.body.lineHeight }}>{model.hidden}</Text>
      ) : null}

      {model !== null && model.input !== null ? (
        <View style={{ gap: space[8] }}>
          <Text style={caption}>{model.input.label}</Text>
          <TextField
            label="Actual amount counted"
            placeholder="Count it and type the amount"
            size="title"
            // Android's `numeric` keyboard has a minus key; `decimal-pad` does not.
            keyboardType={model.input.allowMinus ? 'numeric' : 'decimal-pad'}
            value={typed}
            onChangeText={(text) => {
              setMessage(undefined);
              setTyped(text);
            }}
          />
          {model.input.hint !== undefined ? <Text style={caption}>{model.input.hint}</Text> : null}
        </View>
      ) : null}

      {/* Always mounted while there is an input, so a screen reader announces the box when it appears or changes (756). */}
      {model !== null && model.input !== null ? (
        <View testID="balance-status" role="status" accessibilityLiveRegion="polite">
          {model.status === null ? null : (
            <View style={{ backgroundColor: tone.fill, borderRadius: radius.md, padding: space[16], gap: space[4] }}>
              <Text style={{ color: tone.ink, fontSize: type.body.size, lineHeight: type.body.lineHeight, fontWeight: '500' }}>{model.status.line}</Text>
              <Text style={{ color: tone.ink, fontSize: type.caption.size, lineHeight: type.caption.lineHeight }}>{model.status.body}</Text>
            </View>
          )}
        </View>
      ) : null}

      {message !== undefined ? <InlineAlert>{message}</InlineAlert> : null}

      {loaded !== null && primary !== null ? (
        <View style={{ gap: space[12] }}>
          <Button
            label={primary.label}
            disabled={primary.report === null || saving}
            onPress={() => {
              if (primary.report !== null && model?.toast != null) void save(primary.report, loaded.prompt.appBalance, model.toast);
            }}
          />
          {model?.notNow === true ? (
            <Button label="Not now — I will look for it" variant="secondary" disabled={saving} onPress={close} />
          ) : null}
        </View>
      ) : null}
    </BottomSheet>
  );
}
