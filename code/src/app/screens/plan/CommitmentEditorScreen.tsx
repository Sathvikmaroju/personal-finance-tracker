import { createRef, useCallback, useRef, useState } from 'react';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { Text, View, type HostInstance } from 'react-native';
import { SYSTEM_IDS } from '../../../domain/entities';
import { storageError } from '../../../domain/errors';
import { addDays } from '../../../domain/listing';
import { firstDateOnOrAfter } from '../../../domain/commitments/schedule';
import { periodRange } from '../../../domain/periods';
import type { Commitment } from '../../../domain/planning';
import type { IsoDate } from '../../../domain/time';
import { Button } from '../../components/Button';
import { DueDateSheet } from '../../components/DueDateSheet';
import { EmptyState } from '../../components/EmptyState';
import { InlineAlert } from '../../components/InlineAlert';
import { LoadingSkeleton } from '../../components/LoadingSkeleton';
import { Row, RowGroup } from '../../components/RowGroup';
import { Intro, LOAD_FAILED, ScreenBody, Section } from '../../components/ScreenParts';
import { useToast } from '../../components/ToastHost';
import { formatDate } from '../../format/dates';
import { formatMoneyRow } from '../../format/money';
import type { PlanRoutes } from '../../navigation/routes';
import { usePrewarm, useReloadOnWrite, useServices } from '../../ServicesContext';
import { useTheme } from '../../theme/ThemeProvider';
import { useReloadOnFocus } from '../../useReloadOnFocus';
import {
  billButton,
  billCommand,
  CADENCE_LABEL,
  changesTerms,
  matchRule,
  newBillForm,
  NO_PAYEE_RULE,
  refusedField,
  storedBillForm,
  type BillEdits,
  type BillField,
  type BillForm,
} from '../../viewmodels/commitmentEditorModel';
import { CategoryPickerSheet } from '../add/CategoryPickerSheet';
import { CreateCategorySheet } from '../add/CreateCategorySheet';
import { OUTSIDE_NAME } from '../add/AccountPickerSheet';
import {
  BillAmountFieldSheet,
  BillCadenceSheet,
  BillMovesToSheet,
  BillNameSheet,
  BillPaidFromSheet,
  BillPayeeSheet,
} from './BillFieldSheets';

type Props = NativeStackScreenProps<PlanRoutes, 'CommitmentEditor'>;

/** What the form needs beside the person's input: the range of "Next due date", and the stored bill on an edit. */
type Loaded = {
  min: IsoDate;
  max: IsoDate;
  stored: {
    bill: Commitment;
    payeeName: string | null;
    prefill: IsoDate;
    settledUntil: IsoDate | null;
    /** A move's stored target is a card. It may be archived on a bill that is off, so the active accounts cannot say. */
    toCard: boolean;
  } | null;
};

type SheetName = 'name' | 'category' | 'newCategory' | 'movesTo' | 'amount' | 'cadence' | 'nextDue' | 'payee' | 'paidFrom';

/** `formatDate` adds the year only when it differs from this date's, so the value always carries it (brief §5.6). */
const ALWAYS_WITH_YEAR: IsoDate = '1970-01-01';

const INTRO =
  'A regular bill is a memory aid, not a payment — the app never pays anything for you. For a bill that changes, like electricity, treat the amount as a rough estimate.';
const TERMS_NOTE = 'These changes apply from this month on. Unpaid bills from earlier months keep their old amount.';

/**
 * S-24 "New regular bill" and "Edit bill" (prototype 3627-3654; brief phase-5 §5.6; F-11, P5-4, P5-6, PL5-11, PL5-22,
 * PL5-25). The service validates and writes; a refusal shows its message under the field it is about.
 */
export function CommitmentEditorScreen({ navigation, route }: Props) {
  const commitmentId = route.params?.commitmentId;
  const editing = commitmentId !== undefined;
  const { accounts, commitments, preferences, clock } = useServices();
  const prewarm = usePrewarm();
  const toast = useToast();
  const { colors, type, space } = useTheme();

  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);
  const [edits, setEdits] = useState<BillEdits>({});
  const [refusal, setRefusal] = useState<{ field: BillField; message: string } | null>(null);
  const [sheet, setSheet] = useState<SheetName | null>(null);
  const [categoryName, setCategoryName] = useState('');
  const busy = useRef(false);
  // One ref for each row that opens a sheet (doc 25 §8). The new category sheet returns to the category row.
  const [openers] = useState(() => {
    const row = () => createRef<HostInstance>();
    return {
      name: row(),
      category: row(),
      movesTo: row(),
      amount: row(),
      cadence: row(),
      nextDue: row(),
      payee: row(),
      paidFrom: row(),
    };
  });

  // The person's input lives in `edits`, so a reload (focus, or a write) never overwrites it.
  const load = useCallback(
    async (isLatest: () => boolean) => {
      navigation.setOptions({ title: commitmentId === undefined ? 'New regular bill' : 'Edit bill' });
      try {
        let next: Loaded;
        if (commitmentId === undefined) {
          const { monthStartDay } = await preferences.get();
          const today = clock.today();
          next = {
            min: periodRange('this', today, monthStartDay).start,
            // Today plus 12 months, as the service allows (T-106).
            max: firstDateOnOrAfter({ anchor: today, cadence: 'annual' }, addDays(today, 1)),
            stored: null,
          };
        } else {
          const detail = await commitments.detail(commitmentId as Commitment['id']);
          if (detail === null) throw new Error('bill not found');
          const { min, max, prefill, settledUntil } = await commitments.editDefaults(detail.commitment.id);
          const { kind, toAccountId } = detail.commitment;
          const toCard =
            kind === 'move' && (await accounts.listUser(true)).some((a) => a.id === toAccountId && a.subtype === 'card');
          next = { min, max, stored: { bill: detail.commitment, payeeName: detail.payeeName, prefill, settledUntil, toCard } };
        }
        if (!isLatest()) return false;
        setLoaded(next);
        setFailed(false);
        return true;
      } catch {
        // A plain message and Retry, never the raw error (doc 20 §3).
        if (!isLatest()) return false;
        setFailed(true);
        return false;
      }
    },
    [accounts, commitments, preferences, clock, commitmentId, navigation],
  );
  const reload = useReloadOnFocus(navigation, load);
  useReloadOnWrite(navigation, () => void reload());

  if (failed || (prewarm.error && !prewarm.loaded)) {
    const retry = () => {
      prewarm.retry();
      void reload();
    };
    return (
      <ScreenBody>
        <View accessibilityLiveRegion="assertive">
          <EmptyState variant="plain" message={LOAD_FAILED} actionLabel="Retry" onAction={retry} />
        </View>
      </ScreenBody>
    );
  }
  if (loaded === null || !prewarm.loaded) {
    return <LoadingSkeleton bars={[['100%', 80], ['30%', 18], ['100%', 168], ['30%', 18], ['100%', 224]]} />;
  }

  const { stored } = loaded;
  const base: BillForm =
    stored === null
      ? newBillForm(prewarm.accounts[0]?.id ?? null)
      : storedBillForm(stored.bill, stored.payeeName, stored.prefill);
  const form: BillForm = { ...base, ...edits };
  const isMove = form.kind === 'move';
  const accountName = (id: string | null) =>
    id === SYSTEM_IDS.outside ? OUTSIDE_NAME : prewarm.accounts.find((a) => a.id === id)?.name;
  const toCard =
    prewarm.accounts.some((a) => a.id === form.toAccountId && a.subtype === 'card') ||
    (stored !== null && stored.toCard && form.toAccountId === stored.bill.toAccountId);
  const rule = matchRule(form.kind, toCard);
  const button = billButton(form, editing);
  const termsChanged = stored !== null && changesTerms(stored.bill, stored.payeeName, stored.prefill, form);
  const category = prewarm.categories.find((c) => c.id === form.categoryId)?.name;

  const change = (patch: BillEdits) => {
    setEdits((previous) => ({ ...previous, ...patch }));
    setRefusal(null);
    setSheet(null);
  };
  const close = () => setSheet(null);

  const save = async () => {
    const command = billCommand(form, edits, editing);
    if (command === null || busy.current) return;
    busy.current = true;
    setRefusal(null);
    try {
      const result =
        stored === null ? await commitments.create(command) : await commitments.update(stored.bill.id, command);
      if (!result.ok) {
        busy.current = false;
        setRefusal({ field: refusedField(result.error), message: result.error.message });
        return;
      }
    } catch {
      busy.current = false;
      setRefusal({ field: 'general', message: storageError('write_failed').message });
      return;
    }
    // `busy` stays set: a second tap while the screen closes must not add the bill twice. No Undo (BD-53).
    const name = command.name.trim();
    toast.show(editing ? `${name} updated` : `${name} added as a regular bill`);
    navigation.goBack();
  };

  const alert = (field: BillField) =>
    refusal?.field === field ? (
      <View style={{ padding: space[8] }}>
        <InlineAlert>{refusal.message}</InlineAlert>
      </View>
    ) : null;

  const note = (text: string) => (
    <Text style={{ color: colors.n600, fontSize: type.caption.size, lineHeight: type.caption.lineHeight }}>{text}</Text>
  );

  /** A value row: the empty word in `n500`, as the prototype does (3640-3648). */
  const field = (title: string, value: string | undefined, empty: string, open: keyof typeof openers, sub?: string) => (
    <Row
      title={title}
      sub={sub}
      amount={value ?? empty}
      textValue={open !== 'amount'}
      amountColor={value === undefined ? colors.n500 : undefined}
      chevron
      rowRef={openers[open]}
      onPress={() => setSheet(open)}
    />
  );

  const kindRow = (kind: BillForm['kind'], title: string, sub: string) => (
    <Row
      title={title}
      sub={sub}
      role="radio"
      checked={form.kind === kind}
      titleWeight={form.kind === kind ? '600' : '500'}
      amount={form.kind === kind ? 'Chosen' : undefined}
      amountColor={colors.acc600}
      onPress={() => change(kind === 'move' ? { kind, categoryId: null } : { kind })}
    />
  );

  return (
    <ScreenBody>
      <View style={{ gap: space[12] }}>
        <Intro>{INTRO}</Intro>
        <Intro>{isMove ? rule : `${rule} ${NO_PAYEE_RULE}`}</Intro>
      </View>
      {stored === null ? (
        // ND5-17: a bill's kind is fixed once it exists.
        <Section title="Kind">
          <View accessibilityRole="radiogroup" accessibilityLabel="Kind">
            <RowGroup>
              {kindRow('out', 'A bill you pay', 'Rent, electricity, a subscription')}
              {kindRow('move', 'Money you move regularly', 'A card payment, a SIP or RD somewhere else')}
            </RowGroup>
          </View>
        </Section>
      ) : null}
      <Section title="What & how much">
        <RowGroup>
          <Row
            title={form.name || 'Name this bill'}
            sub="Tap to name it"
            chevron
            rowRef={openers.name}
            onPress={() => setSheet('name')}
          />
          {alert('name')}
          {isMove
            ? field('Moves to', accountName(form.toAccountId), 'Choose', 'movesTo')
            : field('Category', category, 'Choose', 'category')}
          {alert('kindField')}
          {field(
            'Amount',
            form.expected === null ? undefined : formatMoneyRow(form.expected, 'none'),
            'Set',
            'amount',
            'One payment; a rough figure is fine',
          )}
          {alert('amount')}
        </RowGroup>
      </Section>
      <Section title="When & how">
        <RowGroup>
          {field('Repeats', CADENCE_LABEL[form.cadence], '', 'cadence')}
          {alert('cadence')}
          {/* One child, so the hint sits under its row with no divider between them (brief §5.6). */}
          <View>
            {field(
              'Next due date',
              form.nextDue === null ? undefined : formatDate(form.nextDue, ALWAYS_WITH_YEAR, { relative: false }),
              'Choose',
              'nextDue',
            )}
            {alert('nextDue')}
            {stored !== null && stored.settledUntil !== null ? (
              <View style={{ paddingHorizontal: space[16], paddingBottom: space[12] }}>
                {note(
                  `This month’s bill is already paid or skipped, so choose a date after ${formatDate(stored.settledUntil, clock.today(), { relative: false })}.`,
                )}
              </View>
            ) : null}
          </View>
          {isMove
            ? null
            : field('Paid to', form.payeeName || undefined, 'Match by category', 'payee', 'Merchant name, used to match transactions')}
          {alert('payee')}
          {field('Paid from', accountName(form.accountId), 'Choose', 'paidFrom')}
          {alert('paidFrom')}
        </RowGroup>
      </Section>
      <View style={{ gap: space[12] }}>
        {termsChanged ? note(TERMS_NOTE) : null}
        {refusal?.field === 'general' ? <InlineAlert>{refusal.message}</InlineAlert> : null}
        <Button label={button.label} disabled={!button.ready} onPress={() => void save()} />
      </View>

      <BillNameSheet
        visible={sheet === 'name'}
        value={form.name}
        onSave={(name) => change({ name })}
        onClose={close}
        returnFocusTo={openers.name}
      />
      <CategoryPickerSheet
        visible={sheet === 'category'}
        kind="out"
        selectedId={form.categoryId}
        onPick={(categoryId) => change({ categoryId })}
        onCreate={(typed) => {
          setCategoryName(typed);
          setSheet('newCategory');
        }}
        onClose={close}
        returnFocusTo={openers.category}
      />
      <CreateCategorySheet
        visible={sheet === 'newCategory'}
        kind="out"
        initialName={categoryName}
        onBack={() => setSheet('category')}
        onCreated={(categoryId) => change({ categoryId })}
        returnFocusTo={openers.category}
      />
      <BillMovesToSheet
        visible={sheet === 'movesTo'}
        accounts={prewarm.accounts}
        selectedId={form.toAccountId}
        onPick={(toAccountId) => change({ toAccountId })}
        onClose={close}
        returnFocusTo={openers.movesTo}
      />
      <BillAmountFieldSheet
        visible={sheet === 'amount'}
        value={form.expected}
        chip={isMove ? 'move' : 'out'}
        body={`For a bill that changes, like electricity, enter a rough figure for one payment. ${rule}`}
        onSave={(expected) => change({ expected })}
        onClose={close}
        returnFocusTo={openers.amount}
      />
      <BillCadenceSheet
        visible={sheet === 'cadence'}
        value={form.cadence}
        onPick={(cadence) => change({ cadence })}
        onClose={close}
        returnFocusTo={openers.cadence}
      />
      <DueDateSheet
        visible={sheet === 'nextDue'}
        value={form.nextDue}
        min={loaded.min}
        max={loaded.max}
        onPick={(nextDue) => change({ nextDue })}
        onClose={close}
        returnFocusTo={openers.nextDue}
      />
      <BillPayeeSheet
        visible={sheet === 'payee'}
        value={form.payeeName}
        recent={prewarm.recentPayees}
        onSave={(payeeName) => change({ payeeName })}
        onClose={close}
        returnFocusTo={openers.payee}
      />
      <BillPaidFromSheet
        visible={sheet === 'paidFrom'}
        accounts={prewarm.accounts}
        selectedId={form.accountId}
        onPick={(accountId) => change({ accountId })}
        onClose={close}
        returnFocusTo={openers.paidFrom}
      />
    </ScreenBody>
  );
}
