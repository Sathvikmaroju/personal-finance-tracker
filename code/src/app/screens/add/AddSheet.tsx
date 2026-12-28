import { useEffect, useMemo, useReducer, useRef, useState, type RefObject } from 'react';
import { AccessibilityInfo, PixelRatio, Pressable, StyleSheet, Text, useWindowDimensions, View, type HostInstance } from 'react-native';
import type { TransactionDetail } from '../../../application/transactionQueryService';
import { SYSTEM_IDS, type AccountId, type CategoryId, type Transaction } from '../../../domain/entities';
import { ERROR_MESSAGES } from '../../../domain/errors';
import { isIconKey } from '../../../domain/icons';
import type { Money } from '../../../domain/money';
import type { Payee } from '../../../domain/payees';
import { BottomSheet } from '../../components/BottomSheet';
import { Button } from '../../components/Button';
import { CategoryGrid, type CategoryTile } from '../../components/CategoryGrid';
import { ChipGroup, type ChipOption } from '../../components/ChipGroup';
import { Icon } from '../../components/Icon';
import { InlineAlert } from '../../components/InlineAlert';
import { Keypad } from '../../components/Keypad';
import { OptionList } from '../../components/OptionList';
import { PressOverlay } from '../../components/PressOverlay';
import { TextField } from '../../components/TextField';
import { useToast } from '../../components/ToastHost';
import { formatDate, formatTime } from '../../format/dates';
import { formatMoneyDetail, formatMoneyRow, formatTypedAmount, MASKED, MASKED_LABEL } from '../../format/money';
import { timedMark, useOpenMark } from '../../perf/marks';
import { usePrewarm, useServices } from '../../ServicesContext';
import { useTheme } from '../../theme/ThemeProvider';
import { radiusFull } from '../../theme/tokens';
import {
  addEditingFromDetail,
  type AddEditing,
  addSheetReducer,
  amount,
  amountChanged,
  amountHidden,
  chipChangeClears,
  hasOutsideSide,
  initialAddState,
  isDirty,
  primaryAccountId,
  saveBlock,
  toEditCommand,
  toRecordCommand,
  type AddAction,
  type AddChip,
  type AddPreset,
  type AddState,
  type SaveBlock,
} from '../../viewmodels/addSheetModel';
import { AccountPickerSheet, OUTSIDE_NAME } from './AccountPickerSheet';
import { CategoryPickerSheet } from './CategoryPickerSheet';
import { CreateCategorySheet } from './CreateCategorySheet';
import { DateSheet } from './DateSheet';
import { LinkedAmountSheet, linkedRecordList } from './LinkedAmountSheet';
import { OutsideLabelSheet } from './OutsideLabelSheet';
import { PayeeField } from './PayeeField';
import { QuickAccountSheet } from './QuickAccountSheet';
import { TimeSheet } from './TimeSheet';

const CHIPS: readonly ChipOption<AddChip>[] = [
  { value: 'Spent', label: 'Spent' },
  { value: 'Received', label: 'Received' },
  { value: 'Moved', label: 'Moved' },
];

/** Prototype 2008 and brief §2.4: below this window height the sheet uses its compact tier (3 quick categories). */
const COMPACT_HEIGHT = 710;
const QUICK_FULL = 7;
const QUICK_COMPACT = 3;
/** Doc 19 §2: above this font scale the When row stacks (label, date, time) so no part is clipped. */
const STACK_FONT_SCALE = 1.3;

/** Prototype 2955: the visible Save text and the spoken reason (FX-26). */
const SAVE_REASON: Record<SaveBlock, { label: string; spoken: string }> = {
  amount_zero: { label: 'Enter an amount', spoken: 'enter an amount' },
  category_required: { label: 'Choose a category', spoken: 'choose a category' },
  self_transfer: { label: 'Pick two different accounts', spoken: 'pick two different accounts' },
  calc_error: { label: 'Change the amount', spoken: 'see the message above' },
  // Prototype 2955: an edit that breaks a refund rule says "Change the amount" and the line above says why.
  below_refunded: { label: 'Change the amount', spoken: 'change the amount' },
  over_room: { label: 'Change the amount', spoken: 'change the amount' },
};

/** Prototype 2915: the line a blocked Save shows once it has been pressed. */
const TRIED_LINE: Partial<Record<SaveBlock, string>> = {
  category_required: 'Choose a category so this can appear in your reports',
  self_transfer: 'Pick two different accounts',
};

/** New copy (not in the brief; for the owner's review): the pre-warm read failed and the sheet cannot show its data. */
const PREWARM_FAILED = 'Accounts and categories could not be loaded. Close this sheet and open it again.';

/** NC5-80 and NC5-81 (BD-02, OQ5-4): the bill date is held, so this payment will not be linked. */
function billWarning(bill: AddState['bill']): string | null {
  if (bill === null || (!bill.alreadyPaid && !bill.skipped)) return null;
  return `${bill.name} is ${bill.skipped ? 'skipped' : 'already paid'} this month. You can still save; this payment will not be linked to the bill.`;
}

/** Prototype 2076 and 2080 (C-33): the line under an amount that breaks a refund rule. Amounts come from the formatter. */
function editBlockLine(block: SaveBlock | null, editing: AddState['editing']): string | null {
  if (editing === null) return null;
  if (block === 'below_refunded' && editing.cameBack !== null) {
    const came = formatMoneyRow(editing.cameBack, 'none');
    return `${came} of this has already come back, so the amount cannot be less than ${came}.`;
  }
  if (block === 'over_room' && editing.room !== null) {
    return `Money coming back can never exceed ${formatMoneyRow(editing.room, 'none')} on this purchase.`;
  }
  return null;
}

/** Prototype 2934: the spoken form of the open sum. */
function spokenExpression(expr: string): string {
  return expr
    .replace(/×/g, 'times')
    .replace(/÷/g, 'divided by')
    .replace(/\+/g, 'plus')
    .replace(/−/g, 'minus')
    .replace(/\s+/g, ' ')
    .trim();
}

/** What the sheet reduces: the model's actions, a fresh entry, or a fresh entry that keeps what was typed so far. */
type SheetAction = AddAction | { type: 'reset'; state: AddState } | { type: 'reseed'; fresh: AddState };

function sheetReducer(state: AddState, action: SheetAction): AddState {
  switch (action.type) {
    case 'reset':
      return action.state;
    case 'reseed':
      // The pre-warm finished after the sheet opened: take its defaults, keep the entry.
      return {
        ...action.fresh,
        typed: state.typed,
        expr: state.expr,
        calcMessage: state.calcMessage,
        categoryId: state.categoryId,
        payeeName: state.payeeName,
        note: state.note,
        moreOpen: state.moreOpen,
        tried: state.tried,
      };
    default:
      return addSheetReducer(state, action);
  }
}

/** A loaded row to edit (S-09). The detail screen has already read all of it, so the sheet makes no read of its own. */
export type EditSource = {
  detail: TransactionDetail;
  /** For a money-back row: the money-back rows of its purchase, which set the most it can be. */
  parentBacks: readonly Transaction[];
  /** The name of every account the row names, archived ones too (FX-50: the pre-warm cache holds open accounts only). */
  accountNames: Readonly<Record<string, string>>;
  /** The row's amount is masked on the detail screen (D-05c, D-05e): the sheet hides it until the user types a new one. */
  masked: boolean;
  /** Ids of the rows above whose amount is masked: the linked-amount sheet shows the mask for them. */
  maskedRowIds: ReadonlySet<string>;
  /** The bill the row pays, if any: a changed amount then asks first and names it (prototype 2087). */
  bill?: { name: string } | null;
};

/** A row that pays a bill is linked too, whatever else it links to. */
const withBill = (editing: AddEditing, source: EditSource): AddEditing => ({
  ...editing,
  linked: editing.linked === true || source.bill != null,
  masked: source.masked,
});

/** `onSaved` belongs to one open: it runs after that entry is saved. A session with `edit` opens the edit sheet. */
export type AddSheetSession = { id: number; preset?: AddPreset; edit?: EditSource; onSaved?: () => void; onUndone?: () => void };

type Props = {
  visible: boolean;
  /** A new `id` starts a fresh entry (with its `preset`); the same component stays mounted between opens. */
  session: AddSheetSession;
  /** True while a save is in flight. The host reads it to ignore a new open. */
  saving: RefObject<boolean>;
  /** Closes the sheet. State stays with this component, so `onReopen` brings the entry back intact. */
  onClose: () => void;
  onReopen: () => void;
  returnFocusTo?: RefObject<HostInstance | null>;
};

/**
 * S-02: the add sheet (prototype 592-686, 926-937). It reads the pre-warmed cache (`usePrewarm`) and makes no
 * service call on open. Save closes the sheet at once and shows the Undo toast; a refused or failed write puts the
 * sheet back with the entry intact and the reason in an alert (brief S-02 "Saving").
 */
export function AddSheet({ visible, session, saving, onClose, onReopen, returnFocusTo }: Props) {
  const { colors, type, space, radius } = useTheme();
  const services = useServices();
  const toast = useToast();
  const prewarm = usePrewarm();
  const { height } = useWindowDimensions();
  useOpenMark(session.id, visible); // dev-only timing (Task 41); a release build does nothing
  const compact = height < COMPACT_HEIGHT;
  const firstTile = useRef<HostInstance>(null);
  const allTile = useRef<HostInstance>(null);
  const fromField = useRef<HostInstance>(null);
  const toField = useRef<HostInstance>(null);
  const labelField = useRef<HostInstance>(null);
  const dateField = useRef<HostInstance>(null);
  const timeField = useRef<HostInstance>(null);

  const defaults = () => ({
    today: services.clock.today(),
    nowTime: services.clock.nowTime(),
    assetAccountIds: prewarm.accounts.filter((a) => a.class === 'asset').map((a) => a.id),
    owedAccountIds: prewarm.accounts.filter((a) => a.class === 'owed').map((a) => a.id),
    lastUsedAccountId: prewarm.defaultAccountId,
  });
  const fresh = (preset: AddPreset | undefined): AddState => initialAddState({ preset, defaults: defaults() });
  /** A new open: a fresh entry, or the row to edit (C-33). */
  const start = (s: AddSheetSession): AddState =>
    s.edit === undefined
      ? fresh(s.preset)
      : initialAddState({
          defaults: defaults(),
          editing: withBill(addEditingFromDetail(s.edit.detail, s.edit.parentBacks), s.edit),
        });

  const [state, dispatchRaw] = useReducer(sheetReducer, undefined, () => start(session));
  const [message, setMessage] = useState<string | null>(null);
  const [discardOpen, setDiscardOpen] = useState(false);
  // S-04: the full category picker, and the inline create it opens (which starts from what was typed in search).
  const [catSheet, setCatSheet] = useState<'closed' | 'list' | 'create'>('closed');
  const [createName, setCreateName] = useState('');
  // S-03: the account picker and the quick create. `accField` stays after a close, so focus returns to the right row.
  // `accSave` is set when Save opened the quick sheet: the entry then saves.
  const [accSheet, setAccSheet] = useState<'closed' | 'pick' | 'quick'>('closed');
  const [accField, setAccField] = useState<'from' | 'to'>('from');
  const [accSave, setAccSave] = useState(false);
  // An account made here: its name shows at once, before the pre-warm read has caught up. `saveAfter` is its id while a save waits.
  const [justAdded, setJustAdded] = useState<{ id: AccountId; name: string } | null>(null);
  const [saveAfter, setSaveAfter] = useState<AccountId | null>(null);
  // S-03 `outlabel`: the "What is it for?" sheet of a move to or from Somewhere else.
  const [labelOpen, setLabelOpen] = useState(false);
  // S-06: the date and time sheets, opened from the When row in More.
  const [whenSheet, setWhenSheet] = useState<'closed' | 'date' | 'time'>('closed');
  // S-09: the linked-amount sheet, asked before a linked row's amount changes.
  const [linkedOpen, setLinkedOpen] = useState(false);
  // Whether the entry was seeded from a loaded cache. If not, it is seeded again when the cache loads.
  // An edit holds every value it needs, so it never waits for the cache.
  const [seeded, setSeeded] = useState(prewarm.loaded || session.edit !== undefined);
  const [seenSession, setSeenSession] = useState(session.id);

  // A new open: start a fresh entry in the same render, so the old entry never shows for a frame.
  if (session.id !== seenSession) {
    setSeenSession(session.id);
    setSeeded(prewarm.loaded || session.edit !== undefined);
    setLinkedOpen(false);
    setMessage(null);
    setDiscardOpen(false);
    setCatSheet('closed');
    setAccSheet('closed');
    setLabelOpen(false);
    setWhenSheet('closed');
    setJustAdded(null);
    setSaveAfter(null);
    dispatchRaw({ type: 'reset', state: start(session) });
  }

  useEffect(() => {
    if (seeded || !prewarm.loaded) return;
    setSeeded(true);
    dispatchRaw({ type: 'reseed', fresh: fresh({ ...session.preset, chip: state.chip }) });
    // `fresh` reads the same values as the dependencies listed here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seeded, prewarm.loaded]);

  const dispatch = (action: AddAction) => {
    setMessage(null);
    dispatchRaw(action);
  };

  const chipKind = state.chip === 'Received' ? 'in' : 'out';
  const accountName = (id: AccountId | null): string | null =>
    (id === SYSTEM_IDS.outside ? OUTSIDE_NAME : null) ??
    prewarm.accounts.find((a) => a.id === id)?.name ??
    (justAdded !== null && justAdded.id === id ? justAdded.name : null) ??
    (id === null ? null : (session.edit?.accountNames[id] ?? null));

  const tiles = useMemo<CategoryTile[]>(() => {
    if (state.chip === 'Moved') return [];
    const quick = prewarm.quick[chipKind].slice(0, compact ? QUICK_COMPACT : QUICK_FULL);
    // A category picked outside the quick set (the full picker, a payee's usual) still shows, so the choice is visible.
    const picked = prewarm.categories.find((c) => c.id === state.categoryId);
    const shown = picked !== undefined && !quick.some((c) => c.id === picked.id) ? [...quick, picked] : quick;
    return shown.map((c) => ({ id: c.id, name: c.name, icon: isIconKey(c.icon) ? c.icon : 'other' }));
  }, [prewarm.quick, prewarm.categories, state.chip, chipKind, compact, state.categoryId]);

  const block = saveBlock(state);
  const today = services.clock.today();
  const nowTime = services.clock.nowTime();
  const typedNothing = state.typed === '' && state.expr === '';
  const triedLine = state.tried && block !== null ? (TRIED_LINE[block] ?? null) : null;
  // S-09: the refund rule an edit breaks (prototype 2912: the block line shows as soon as the amount breaks it).
  const blockLine = editBlockLine(block, state.editing);
  // One alert: a refused write first, then the refund rule, then a failed pre-warm, then what a pressed Save found missing.
  const alertLine = message ?? blockLine ?? (prewarm.error ? PREWARM_FAILED : triedLine);
  // S-09, NC-12: a kind change lists what it clears before Save. It warns; it does not block.
  const cleared = chipChangeClears(state);
  const clearsLine = cleared.length === 0 ? null : `Changing the kind clears: ${cleared.join(', ')}.`;
  const heldBillLine = billWarning(state.bill);
  const fixedLabel = state.editing?.fixed === 'back' ? 'Came back' : 'Balance fix';

  /** G-33: a known payee's usual category fills an empty category when its kind fits the chip. */
  const choosePayee = (name: string, known: Payee | null) => {
    const usual = prewarm.categories.find((c) => c.id === known?.usualCategoryId && c.kind === chipKind);
    dispatch({ type: 'payee', name, usualCategoryId: usual?.id ?? null });
  };

  const openAccountSheet = (sheet: 'pick' | 'quick', field: 'from' | 'to', save = false) => {
    setAccField(field);
    setAccSave(save);
    setAccSheet(sheet);
  };

  /** The account row was pressed: the picker, or the quick create when there is no account to pick (S-03). */
  const onAccountField = (field: 'from' | 'to') => {
    if (!prewarm.loaded) return; // the accounts are still being read
    openAccountSheet(prewarm.accounts.length === 0 && state.editing === null ? 'quick' : 'pick', field);
  };

  // The quick sheet made the account Save was waiting for: the entry saves now that its state holds it.
  useEffect(() => {
    if (saveAfter === null || primaryAccountId(state) !== saveAfter) return;
    setSaveAfter(null);
    void onSave(true);
    // `onSave` reads the same state as the dependencies listed here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saveAfter, state]);

  const requestClose = () => {
    if (isDirty(state)) setDiscardOpen(true);
    else onClose();
  };

  /** Prototype 2180-2182: the toast after a save, the same words for a new entry and an edit. */
  const savedMessage = (
    chip: AddChip,
    money: Money,
    fromId: AccountId | null,
    toId: AccountId | null,
    categoryId: CategoryId | null,
    hidden = false,
  ): string => {
    const text = hidden ? MASKED : formatMoneyRow(money, 'none');
    if (chip === 'Moved') return `Moved ${text} from ${accountName(fromId) ?? ''} to ${accountName(toId) ?? ''}`;
    const category = prewarm.categories.find((c) => c.id === categoryId)?.name;
    return `${chip} ${text}${category === undefined ? '' : ` on ${category}`}`;
  };
  const successMessage = (cmd: NonNullable<ReturnType<typeof toRecordCommand>>): string =>
    savedMessage(cmd.chip, cmd.amount, cmd.accountId, cmd.destinationAccountId ?? null, cmd.categoryId ?? null);

  /** Prototype 2066: a blocked Save says what is missing and moves focus to it. */
  const onBlockedSave = (reason: SaveBlock) => {
    if (reason === 'calc_error') {
      dispatch({ type: 'key', key: '=' }); // keeps the sum and says why (prototype 2102-2104)
      return;
    }
    dispatch({ type: 'tried' });
    if (reason === 'category_required' && firstTile.current) AccessibilityInfo.sendAccessibilityEvent(firstTile.current, 'focus');
  };

  /**
   * S-09: Save in edit mode. A linked row whose amount changed asks first (D-22). The write goes through
   * `transactions.edit` with the row's `updatedAt`; a refusal (`stale_write` among them) puts the sheet back as the user left it.
   */
  const onSaveEdit = async (linkConfirmed: boolean) => {
    const editing = state.editing;
    const cmd = toEditCommand(state);
    if (editing === null || cmd === null) {
      setMessage(ERROR_MESSAGES.account_required!);
      return;
    }
    if (editing.linked && amountChanged(state) && !linkConfirmed) {
      setLinkedOpen(true);
      return;
    }
    saving.current = true;
    setMessage(null);
    const { onSaved, onUndone } = session;
    // Prototype 2180: a money-back or correction row says "Updated to"; the other kinds read as when created (PC-7).
    // A masked amount the user did not retype stays masked in the toast (D-05c).
    const keepMasked = amountHidden(state);
    const toastText =
      editing.fixed !== null
        ? `Updated to ${keepMasked ? MASKED : formatMoneyRow(amount(state), 'none')}`
        : savedMessage(state.chip, amount(state), state.fromId, state.toId, state.categoryId, keepMasked);
    onClose();
    try {
      const result = await services.transactions.edit(editing.id, cmd);
      if (result.ok) {
        toast.show(toastText, onUndone === undefined ? { undoable: true } : { undoable: true, onUndone });
        onSaved?.();
      } else {
        // A stale write: keep the edits and take the stored row's new token, so the next Save can go through.
        if (result.error.rule === 'stale_write') {
          const stored = await services.transactions.get(editing.id).catch(() => null);
          if (stored?.ok) dispatchRaw({ type: 'rebase', expectedUpdatedAt: stored.value.updatedAt });
        }
        setMessage(result.error.message);
        onReopen();
      }
    } catch {
      setMessage(ERROR_MESSAGES.write_failed!);
      onReopen();
    } finally {
      saving.current = false;
    }
  };

  const onSave = async (afterCreate = false, linkConfirmed = false) => {
    if (saving.current) return;
    if (block !== null) {
      onBlockedSave(block);
      return;
    }
    if (state.editing !== null) {
      await onSaveEdit(linkConfirmed);
      return;
    }
    if (!prewarm.loaded) return; // the accounts are still being read; the alert already says so if that failed
    const cmd = toRecordCommand(state);
    if (cmd === null) {
      // Save is not blocked here only when an account is missing (no account at all, or Moved without a "To").
      // With no account at all, the quick sheet takes the entry's account (S-03); the entry is kept.
      if (prewarm.accounts.length === 0 && !afterCreate) {
        openAccountSheet('quick', state.chip === 'Received' ? 'to' : 'from', true);
      } else {
        setMessage(ERROR_MESSAGES.account_required!);
      }
      return;
    }
    saving.current = true;
    setMessage(null);
    const { onSaved } = session; // read now: a later open must not change which callback this save runs
    onClose(); // optimistic: the sheet closes now and comes back intact if the write fails
    try {
      const result = await timedMark('save_ms', () => services.transactions.record(cmd));
      if (result.ok) {
        // OQ5-5: say "matched" only when the link was stored. A save with no bill reads nothing more.
        const match = cmd.bill === undefined ? null : await services.commitments.billFor(result.value).catch(() => null);
        toast.show(`${successMessage(cmd)}${match === null ? '' : ` · matched to ${match.name}`}`, { undoable: true });
        onSaved?.();
      } else {
        setMessage(result.error.message);
        onReopen();
      }
    } catch {
      // The cause is dropped on purpose: an error message could echo user data (doc 20 §3).
      setMessage(ERROR_MESSAGES.write_failed!);
      onReopen();
    } finally {
      saving.current = false;
    }
  };

  const hidden = amountHidden(state);
  const spoken = hidden
    ? MASKED_LABEL
    : typedNothing
      ? `Amount ${formatTypedAmount('')}`
      : `Amount ${formatMoneyDetail(amount(state), 'none')}${state.expr === '' ? '' : `, sum so far ${spokenExpression(state.expr)}`}`;

  const field = (key: 'from' | 'to', label: string, id: AccountId | null) => {
    const name = accountName(id);
    return (
      <FieldRow
        key={key}
        label={label}
        value={name ?? 'Add an account'}
        placeholder={name === null}
        wide={!(compact && state.chip === 'Moved')}
        buttonRef={key === 'from' ? fromField : toField}
        onPress={() => onAccountField(key)}
      />
    );
  };

  /** A money-back or correction row keeps its account (BD-54, C-33): prototype 2892 and 2894, read-only. */
  const lockedField = (label: string, id: AccountId | null) => (
    <FieldRow key="locked" label={label} value={accountName(id) ?? ''} placeholder={false} wide />
  );

  const fixed = state.editing?.fixed;
  const fields = fixed
    ? [fixed === 'back' ? lockedField('Into', state.toId) : lockedField('Account', primaryAccountId(state))]
    : state.chip === 'Spent'
      ? [field('from', 'Paid from', state.fromId)]
      : state.chip === 'Received'
        ? [field('to', 'Into', state.toId)]
        : [field('from', 'From', state.fromId), field('to', 'To', state.toId)];
  // Prototype 2898: money moved to or from somewhere untracked takes an optional label.
  if (state.chip === 'Moved' && hasOutsideSide(state.fromId, state.toId)) {
    fields.push(
      <FieldRow
        key="outside-label"
        label="What for"
        value={state.outsideLabel === '' ? 'Give it a label' : state.outsideLabel}
        placeholder={state.outsideLabel === ''}
        wide
        buttonRef={labelField}
        onPress={() => setLabelOpen(true)}
      />,
    );
  }

  return (
    <>
      <BottomSheet
        visible={visible}
        title={state.editing === null ? 'Record something' : 'Edit transaction'}
        onRequestClose={requestClose}
        returnFocusTo={returnFocusTo}
        footer={
          <View
            style={{
              gap: space[8],
              marginHorizontal: -space[16],
              paddingHorizontal: space[16],
              paddingTop: space[8],
              borderTopWidth: 1,
              borderTopColor: colors.divider,
            }}
          >
            <Keypad compact={compact} onKey={(k) => dispatch({ type: 'key', key: k })} />
            {/* ND5-10: in the footer, so it stays in view above Save. */}
            {heldBillLine !== null ? <InlineAlert>{heldBillLine}</InlineAlert> : null}
            <Button
              label={block === null ? (state.editing === null ? 'Save' : 'Save changes') : SAVE_REASON[block].label}
              accessibilityLabel={
                block === null ? (state.editing === null ? 'Save' : 'Save changes') : `Save, ${SAVE_REASON[block].spoken}`
              }
              softDisabled={block !== null}
              onPress={() => void onSave()}
            />
          </View>
        }
      >
        {state.editing?.fixed ? (
          // Prototype 2867: a money-back or correction row keeps its kind, so its one chip is fixed.
          <ChipGroup<'fixed'> label="Kind" options={[{ value: 'fixed', label: fixedLabel }]} value="fixed" onChange={() => {}} />
        ) : (
          <ChipGroup<AddChip> label="Kind" options={CHIPS} value={state.chip} onChange={(chip) => dispatch({ type: 'chip', chip })} />
        )}

        <View style={{ gap: space[2] }}>
          <View accessible accessibilityLabel={spoken} accessibilityLiveRegion="polite" style={styles.amountLine}>
            <Text
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
              numberOfLines={1}
              style={{ flexShrink: 1, maxWidth: '55%', color: colors.n600, fontSize: type.body.size, lineHeight: type.body.lineHeight }}
            >
              {state.expr}
            </Text>
            <Text
              style={{
                flex: 1,
                textAlign: 'right',
                color: typedNothing && !hidden ? colors.n600 : hidden ? colors.n500 : colors.n900,
                fontSize: type.figureLg.size,
                lineHeight: type.figureLg.lineHeight,
                fontWeight: '600',
              }}
            >
              {hidden ? MASKED : formatTypedAmount(state.typed)}
            </Text>
          </View>
          {state.calcMessage !== '' ? (
            <View accessibilityLiveRegion="polite">
              <Text style={{ textAlign: 'right', color: colors.att, fontSize: type.caption.size, lineHeight: type.caption.lineHeight }}>
                {state.calcMessage}
              </Text>
            </View>
          ) : null}
        </View>

        {state.chip === 'Moved' || state.editing?.fixed ? null : (
          <CategoryGrid
            categories={tiles}
            value={state.categoryId}
            compact={compact}
            firstTileRef={firstTile}
            allTileRef={allTile}
            onPick={(id) => dispatch({ type: 'category', categoryId: id as CategoryId })}
            onAll={() => setCatSheet('list')}
          />
        )}

        <View style={[styles.fields, { gap: space[8] }]}>{fields}</View>

        {clearsLine !== null ? <Notice text={clearsLine} /> : null}
        {alertLine !== null ? <Notice text={alertLine} alert /> : null}

        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: state.moreOpen }}
          onPress={() => dispatch({ type: 'more', open: !state.moreOpen })}
          style={styles.more}
        >
          <Text style={{ color: colors.acc600, fontSize: type.bodyStrong.size, lineHeight: type.bodyStrong.lineHeight, fontWeight: '600' }}>
            {state.moreOpen
              ? 'Hide payee, note, date and time'
              : `More: payee, note, date, time${state.date === today ? '' : ` (${formatDate(state.date, today, { relative: true })})`}`}
          </Text>
        </Pressable>

        {state.moreOpen ? (
          <WhenRow
            date={formatDate(state.date, today, { relative: true })}
            time={formatTime(state.time ?? nowTime)}
            dateRef={dateField}
            timeRef={timeField}
            onDate={() => setWhenSheet('date')}
            onTime={() => setWhenSheet('time')}
          />
        ) : null}

        {state.moreOpen ? (
          <PayeeField value={state.payeeName} recent={prewarm.recentPayees} onChange={choosePayee}>
            <TextField
              label="Note"
              placeholder="Note (optional)"
              value={state.note}
              onChangeText={(note) => dispatch({ type: 'note', note })}
            />
          </PayeeField>
        ) : null}
      </BottomSheet>

      <CategoryPickerSheet
        visible={catSheet === 'list'}
        kind={chipKind}
        selectedId={state.categoryId}
        onClose={() => setCatSheet('closed')}
        returnFocusTo={allTile}
        onPick={(categoryId) => {
          dispatch({ type: 'category', categoryId });
          setCatSheet('closed');
        }}
        onCreate={(typed) => {
          setCreateName(typed);
          setCatSheet('create');
        }}
      />

      <CreateCategorySheet
        visible={catSheet === 'create'}
        kind={chipKind}
        initialName={createName}
        onBack={() => setCatSheet('list')}
        returnFocusTo={allTile}
        onCreated={(categoryId) => {
          dispatch({ type: 'category', categoryId });
          setCatSheet('closed');
        }}
      />

      <AccountPickerSheet
        visible={accSheet === 'pick'}
        field={accField}
        selectedId={accField === 'from' ? state.fromId : state.toId}
        // Either side of a move, never both (P1-34).
        allowOutside={state.chip === 'Moved' && (accField === 'from' ? state.toId : state.fromId) !== SYSTEM_IDS.outside}
        returnFocusTo={accField === 'from' ? fromField : toField}
        onClose={() => setAccSheet('closed')}
        onPick={(accountId) => {
          dispatch({ type: 'account', field: accField, accountId });
          setAccSheet('closed');
        }}
        onAdd={state.chip === 'Moved' && prewarm.accounts.length < 2 ? () => openAccountSheet('quick', accField) : undefined}
      />

      <DateSheet
        visible={whenSheet === 'date'}
        selected={state.date}
        today={today}
        returnFocusTo={dateField}
        onPick={(date) => {
          dispatch({ type: 'date', date });
          // FX-30 d: today takes no time later than now, so a later time moves back to now.
          if (date === today && state.time !== null && state.time > nowTime) dispatch({ type: 'time', time: nowTime });
          setWhenSheet('closed');
        }}
        onClose={() => setWhenSheet('closed')}
      />

      <TimeSheet
        visible={whenSheet === 'time'}
        time={state.time ?? nowTime}
        date={state.date}
        today={today}
        nowTime={nowTime}
        returnFocusTo={timeField}
        onSet={(time) => dispatch({ type: 'time', time })}
        onClose={() => setWhenSheet('closed')}
      />

      <OutsideLabelSheet
        visible={labelOpen}
        label={state.outsideLabel}
        returnFocusTo={labelField}
        onChange={(label) => dispatch({ type: 'outsideLabel', label })}
        onClose={() => setLabelOpen(false)}
      />

      <QuickAccountSheet
        visible={accSheet === 'quick'}
        field={accField}
        savesEntry={accSave}
        returnFocusTo={accField === 'from' ? fromField : toField}
        onBack={() => setAccSheet('closed')}
        onCreated={(accountId, name) => {
          setJustAdded({ id: accountId, name });
          dispatch({ type: 'account', field: accField, accountId });
          setAccSheet('closed');
          if (accSave) setSaveAfter(accountId);
        }}
      />

      <LinkedAmountSheet
        visible={linkedOpen}
        records={session.edit === undefined ? [] : linkedRecordList(session.edit.detail, { hidden: (id) => session.edit?.maskedRowIds.has(id) === true, account: accountName, category: (id) => prewarm.categories.find((c) => c.id === id)?.name ?? null }, session.edit.bill?.name)}
        onSave={() => {
          setLinkedOpen(false);
          void onSave(false, true);
        }}
        onBack={() => setLinkedOpen(false)}
      />

      <BottomSheet visible={discardOpen} title="Discard this entry?" onRequestClose={() => setDiscardOpen(false)}>
        <Text style={{ color: colors.n600, fontSize: type.body.size, lineHeight: type.body.lineHeight }}>
          What you typed has not been saved.
        </Text>
        <OptionList
          options={[
            { key: 'keep', label: 'Keep editing', sub: 'Back to the entry' },
            { key: 'discard', label: 'Discard', sub: 'Close without saving' },
          ]}
          onSelect={(key) => {
            setDiscardOpen(false);
            if (key === 'discard') onClose();
          }}
        />
      </BottomSheet>
    </>
  );
}

/**
 * The `attBg` line with the warning mark (brief S-02 "Error"). An alert is a refusal or a missing field (role `alert`);
 * without `alert` it is a warning that announces politely (S-09: the fields a kind change clears).
 */
function Notice({ text, alert = false }: { text: string; alert?: boolean }) {
  const { colors, type, space, radius } = useTheme();
  return (
    <View
      accessible
      accessibilityRole={alert ? 'alert' : undefined}
      accessibilityLiveRegion={alert ? undefined : 'polite'}
      style={[styles.alert, { backgroundColor: colors.attBg, borderRadius: radius.md, padding: space[12], gap: space[8] }]}
    >
      <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[styles.alertMark, { borderColor: colors.att }]}>
        <Text style={{ color: colors.att, fontSize: type.micro.size, fontWeight: '600' }}>!</Text>
      </View>
      <Text style={{ flex: 1, color: colors.att, fontSize: type.caption.size, lineHeight: type.caption.lineHeight }}>{text}</Text>
    </View>
  );
}

type FieldRowProps = {
  label: string;
  value: string;
  placeholder: boolean;
  wide: boolean;
  /** Without it the row is read-only: not a button, and no chevron. */
  onPress?: () => void;
  /** The row's node: the pickers return focus to it when they close. */
  buttonRef?: RefObject<HostInstance | null>;
  /** The spoken name when it is not "label, value" (the refund sheet's date row, prototype 2929). */
  accessibilityLabel?: string;
};

/**
 * Prototype 619-637: a bordered row with the field name and its value (two lines at most, ellipsized), a button with a chevron
 * that opens the account picker (S-03). With no `onPress` it only shows the value.
 */
export function FieldRow({ label, value, placeholder, wide, onPress, buttonRef, accessibilityLabel }: FieldRowProps) {
  const { colors, type, space, radius } = useTheme();
  const boxStyle = [
    styles.field,
    {
      flexBasis: wide ? ('100%' as const) : ('45%' as const),
      borderColor: colors.border,
      backgroundColor: colors.bg,
      borderRadius: radius.md,
      paddingHorizontal: space[16],
      gap: space[8],
    },
  ];
  const texts = (
    <>
      <Text style={{ flexShrink: 0, minWidth: wide ? 76 : undefined, color: colors.n600, fontSize: type.caption.size, lineHeight: type.caption.lineHeight }}>
        {label}
      </Text>
      <Text
        numberOfLines={2}
        style={{
          flex: 1,
          color: placeholder ? colors.n600 : colors.n800,
          fontSize: type.body.size,
          lineHeight: type.body.lineHeight,
        }}
      >
        {value}
      </Text>
    </>
  );
  const spoken = accessibilityLabel ?? `${label}, ${value}`;
  if (onPress === undefined) {
    return (
      <View accessible accessibilityLabel={spoken} style={boxStyle}>
        {texts}
      </View>
    );
  }
  return (
    <Pressable ref={buttonRef} accessibilityRole="button" accessibilityLabel={spoken} onPress={onPress} style={boxStyle}>
      {({ pressed }) => (
        <>
          <PressOverlay pressed={pressed} radius={radius.md} />
          {texts}
          <Icon name="chevron_right" size={16} color={colors.n600} strokeWidth={2} />
        </>
      )}
    </Pressable>
  );
}

type WhenRowProps = {
  /** The date and time as text (`Today`, `9:07 pm`). */
  date: string;
  time: string;
  dateRef: RefObject<HostInstance | null>;
  timeRef: RefObject<HostInstance | null>;
  onDate: () => void;
  onTime: () => void;
};

/**
 * S-06 entry (prototype 649-662): one bordered row, "When", a date button and a time button split by a divider.
 * Each button opens its sheet and takes focus back when the sheet closes.
 */
function WhenRow({ date, time, dateRef, timeRef, onDate, onTime }: WhenRowProps) {
  const { colors, type, space, radius } = useTheme();
  useWindowDimensions(); // a font-scale change re-renders the row (the scale is part of the window dimensions)
  const stacked = PixelRatio.getFontScale() > STACK_FONT_SCALE;
  const button = (ref: RefObject<HostInstance | null>, label: string, glyph: 'calendar' | 'clock', text: string, onPress: () => void, grow: boolean) => (
    <Pressable
      ref={ref}
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={[
        styles.whenButton,
        stacked ? { alignSelf: 'stretch' } : grow ? { flex: 1 } : { paddingLeft: space[4] },
        { gap: space[8], borderRadius: radius.sm },
      ]}
    >
      {({ pressed }) => (
        <>
          <PressOverlay pressed={pressed} radius={radius.sm} />
          <Icon name={glyph} size={17} color={colors.n600} />
          <Text
            style={{ flexShrink: 1, color: colors.n800, fontSize: type.body.size, lineHeight: type.body.lineHeight, fontVariant: ['tabular-nums'] }}
          >
            {text}
          </Text>
        </>
      )}
    </Pressable>
  );
  return (
    <View
      testID="when-row"
      style={[
        styles.when,
        stacked ? { flexDirection: 'column', alignItems: 'stretch', paddingVertical: space[8], gap: space[4] } : { gap: space[12] },
        { borderColor: colors.border, backgroundColor: colors.bg, borderRadius: radius.md, paddingHorizontal: space[16] },
      ]}
    >
      <Text style={{ flexShrink: 0, minWidth: stacked ? undefined : 52, color: colors.n600, fontSize: type.caption.size, lineHeight: type.caption.lineHeight }}>When</Text>
      {button(dateRef, `Date, ${date}. Change`, 'calendar', date, onDate, true)}
      {stacked ? null : <View style={{ width: 1, height: 24, backgroundColor: colors.border }} />}
      {button(timeRef, `Time, ${time}. Change`, 'clock', time, onTime, false)}
    </View>
  );
}

const styles = StyleSheet.create({
  when: { minHeight: 48, borderWidth: 1, flexDirection: 'row', alignItems: 'center', overflow: 'hidden' },
  whenButton: { minHeight: 48, minWidth: 0, flexDirection: 'row', alignItems: 'center', overflow: 'hidden' },
  amountLine: { flexDirection: 'row', alignItems: 'baseline', gap: 8, minWidth: 0 },
  fields: { flexDirection: 'row', flexWrap: 'wrap' },
  field: { flexGrow: 1, minWidth: 0, minHeight: 48, borderWidth: 1, flexDirection: 'row', alignItems: 'center', overflow: 'hidden' },
  more: { minHeight: 48, justifyContent: 'center', alignSelf: 'flex-start' },
  alert: { flexDirection: 'row', alignItems: 'flex-start' },
  alertMark: { width: 16, height: 16, marginTop: 2, borderRadius: radiusFull, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
});
