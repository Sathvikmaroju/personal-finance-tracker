import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useCallback, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import type { CommitmentDetail } from '../../../application/commitmentService';
import { notFound, storageError } from '../../../domain/errors';
import type { TransactionId } from '../../../domain/entities';
import type { Money } from '../../../domain/money';
import type { Result } from '../../../domain/result';
import { Button } from '../../components/Button';
import { EmptyState } from '../../components/EmptyState';
import { InlineAlert } from '../../components/InlineAlert';
import { LoadingSkeleton, type SkeletonBar } from '../../components/LoadingSkeleton';
import { OverdueSheet } from '../../components/OverdueSheet';
import { Row, RowGroup } from '../../components/RowGroup';
import { LOAD_FAILED, ScreenBody, Section } from '../../components/ScreenParts';
import { SwitchRow } from '../../components/SwitchRow';
import { useToast } from '../../components/ToastHost';
import { formatDate } from '../../format/dates';
import { formatMoneyRow } from '../../format/money';
import type { SharedRoutes } from '../../navigation/routes';
import { readCandidateRows } from '../../readCandidateRows';
import { useReloadOnWrite, useServices } from '../../ServicesContext';
import { useTheme } from '../../theme/ThemeProvider';
import { useReloadOnFocus } from '../../useReloadOnFocus';
import {
  buildBillModel,
  MATCHED_SHOWN,
  type BillModel,
  type BillOverdueLine,
} from '../../viewmodels/billModel';
import type { TransactionRowModel } from '../../viewmodels/transactionListModel';
import { useAddSheet } from '../add/AddSheetHost';
import { BillAmountSheet } from './BillAmountSheet';

/** Route `Bill { commitmentId }` (S-24 detail, title "Bill"), on all five stacks. */
type Props = {
  navigation: Pick<NativeStackNavigationProp<SharedRoutes<'Bill'>, 'Bill'>, 'navigate' | 'addListener' | 'isFocused'>;
  route: { params: { commitmentId: string } };
};

type Data = { detail: CommitmentDetail; model: BillModel };

/** The open overdue sheet. */
type Overdue = { line: BillOverdueLine; candidates: TransactionRowModel[] | null; message: string | null };

/** The loading shape: the figure and two groups of rows. */
const SKELETON: readonly SkeletonBar[] = [['30%', 18], ['55%', 42], ['100%', 56], ['100%', 56], ['100%', 56]];

/**
 * S-24 (brief §5.7, prototype 4151-4171): the expected amount, the dates still to clear with the overdue sheet, the
 * set-aside line, the price history, the settings, the matched payments and "Record this payment now". It reads again
 * on focus and after a write. A failed read shows Error with Retry and drops the old figures. Nothing here throws.
 */
export function BillScreen({ navigation, route }: Props) {
  const id = route.params.commitmentId as CommitmentDetail['commitment']['id'];
  const services = useServices();
  const { commitments, accounts, categories, preferences, transactionQuery, clock } = services;
  const { open: openAddSheet } = useAddSheet();
  const toast = useToast();
  const { colors, type, space } = useTheme();
  const [data, setData] = useState<Data | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [overdue, setOverdue] = useState<Overdue | null>(null);
  const [amount, setAmount] = useState<{ message: string | null } | null>(null);
  /** The date whose sheet is open: a late answer for another one is dropped. */
  const openKey = useRef<string | null>(null);
  const writing = useRef(false);

  const load = useCallback(
    async (isLatest: () => boolean) => {
      try {
        const [detail, listed, categoryList, prefs] = await Promise.all([
          commitments.detail(id),
          accounts.listUser(true),
          categories.list({ includeSystem: true }),
          preferences.get(),
        ]);
        if (detail === null) throw notFound('commitment', id);
        const found = await Promise.all(
          detail.matched.slice(0, MATCHED_SHOWN).map(async (date) => {
            const transaction = await transactionQuery.getDetail(date.transactionId!);
            return transaction === null ? [] : [{ date, transaction }];
          }),
        );
        if (!isLatest()) return false;
        const today = clock.today();
        const accountMap = new Map(listed.map((a) => [a.id, a] as const));
        const categoryMap = new Map(categoryList.map((c) => [c.id, c] as const));
        const rowContext = { accounts: accountMap, categories: categoryMap, hideAll: prefs.hideAll, showNotes: prefs.showNotes, today };
        setData({
          detail,
          model: buildBillModel({
            detail,
            accounts: accountMap,
            payments: found.flat(),
            rowContext,
            today,
            monthStartDay: prefs.monthStartDay,
          }),
        });
        setLoadFailed(false);
        return true;
      } catch {
        // A missing bill or a storage failure: plain words and Retry, never the cause (doc 20 §3).
        if (!isLatest()) return false;
        setData(null);
        setLoadFailed(true);
        return false;
      }
    },
    [commitments, accounts, categories, preferences, transactionQuery, clock, id],
  );

  const reload = useReloadOnFocus(navigation, load);
  useReloadOnWrite(navigation, () => void reload());

  if (loadFailed) {
    return (
      <ScreenBody>
        <View accessibilityLiveRegion="assertive">
          <EmptyState variant="plain" message={LOAD_FAILED} actionLabel="Retry" onAction={() => void reload()} />
        </View>
      </ScreenBody>
    );
  }
  if (data === null) return <LoadingSkeleton bars={SKELETON} />;
  const { detail, model } = data;
  const { commitment } = detail;

  const openOverdue = (line: BillOverdueLine) => {
    openKey.current = line.dueDate;
    setOverdue({ line, candidates: null, message: null });
  };
  const closeOverdue = () => {
    openKey.current = null;
    setOverdue(null);
  };
  const patchOverdue = (key: string, change: Partial<Overdue>) => {
    if (openKey.current === key) setOverdue((open) => open && { ...open, ...change });
  };

  const readCandidates = async ({ dueDate }: BillOverdueLine) => {
    // A refused skip must not stay on the link step, where it would also hide the loader.
    patchOverdue(dueDate, { candidates: null, message: null });
    try {
      patchOverdue(dueDate, { candidates: await readCandidateRows(services, id, dueDate) });
    } catch {
      patchOverdue(dueDate, { message: LOAD_FAILED });
    }
  };

  /** One write at a time. A refusal or a failure goes to `refused`; success runs `done`. */
  const write = async (run: () => Promise<Result<void>>, refused: (message: string) => void, done: () => void) => {
    if (writing.current) return;
    writing.current = true;
    try {
      const result = await run();
      if (result.ok) done();
      else refused(result.error.message);
    } catch {
      refused(storageError('write_failed').message);
    } finally {
      writing.current = false;
    }
  };

  /** Link or skip: on success the sheet closes and the toast offers Undo (no timer, D-02). */
  const resolve = (line: BillOverdueLine, run: () => Promise<Result<void>>, said: string) => {
    patchOverdue(line.dueDate, { message: null });
    void write(
      run,
      (message) => patchOverdue(line.dueDate, { message }),
      () => {
        closeOverdue();
        toast.show(said, { undoable: true });
      },
    );
  };
  const link = (line: BillOverdueLine, transactionId: TransactionId) =>
    resolve(line, () => commitments.link(id, line.dueDate, transactionId), `${model.name} marked as paid`);
  const skip = (line: BillOverdueLine) =>
    resolve(
      line,
      () => commitments.skip(id, line.dueDate),
      `${model.name} skipped for ${formatDate(line.dueDate, clock.today(), { relative: false })}`,
    );

  const setActive = (active: boolean) => {
    setNotice(null);
    void write(
      () => commitments.setActive(id, active),
      setNotice,
      () => toast.show(`${model.name} turned ${active ? 'on' : 'off'}`),
    );
  };

  /** A new amount is a terms edit (PL5-11): everything else as stored, "Next due" as the form would prefill it. */
  const saveAmount = (expected: Money) => {
    if (expected === commitment.expected) {
      setAmount(null);
      toast.show('Unchanged');
      return;
    }
    setAmount({ message: null });
    void write(
      async () => {
        const { prefill } = await commitments.editDefaults(id);
        // No "Paid to" and no "Paid from": the stored ones stay.
        return commitments.update(id, {
          name: commitment.name,
          kind: commitment.kind,
          ...(commitment.categoryId === null ? {} : { categoryId: commitment.categoryId }),
          ...(commitment.toAccountId === null ? {} : { toAccountId: commitment.toAccountId }),
          expected,
          cadence: commitment.cadence,
          nextDue: prefill,
        });
      },
      // A sheet that was closed during the write stays closed.
      (message) => setAmount((open) => open && { message }),
      () => {
        setAmount(null);
        toast.show(`${model.name} now ${formatMoneyRow(expected, 'none')}`);
      },
    );
  };

  const caption = { color: colors.n600, fontSize: type.caption.size, lineHeight: type.caption.lineHeight } as const;
  const edit = () => navigation.navigate('CommitmentEditor', { commitmentId: commitment.id });
  const record = model.record;

  return (
    <>
      <ScreenBody>
        {notice !== null ? <InlineAlert>{notice}</InlineAlert> : null}
        <View
          accessible
          accessibilityRole="header"
          accessibilityLabel={`${model.name}, ${model.value}, ${model.note}`}
          style={{ gap: space[4] }}
        >
          <Text style={caption}>{model.name}</Text>
          <Text
            maxFontSizeMultiplier={1.5}
            style={{
              color: colors.n900,
              fontSize: type.hero.size,
              lineHeight: type.hero.lineHeight,
              fontWeight: type.hero.weight,
              fontVariant: ['tabular-nums'],
            }}
          >
            {model.value}
          </Text>
          <Text style={caption}>{model.note}</Text>
        </View>

        {model.overdue.length > 0 ? (
          <RowGroup>
            {model.overdue.map((line) => (
              <Row
                key={line.dueDate}
                title={line.text}
                titleColor={line.overdue ? colors.att : undefined}
                sub={line.note}
                amount={line.amount}
                chevron
                onPress={() => openOverdue(line)}
              />
            ))}
          </RowGroup>
        ) : null}

        {model.setAside !== null ? <Text style={caption}>{model.setAside}</Text> : null}

        {model.history !== null ? (
          <Section title="Price history">
            <RowGroup>
              {model.history.rows.map((row) => (
                <Row key={row.key} title={row.amount} sub={row.sub} />
              ))}
              <Row title="A year at the new price" sub={model.history.yearSub} amount={model.history.yearAmount} />
            </RowGroup>
          </Section>
        ) : null}

        <Section title="Settings">
          <RowGroup>
            <Row title="Amount" amount={model.value} chevron onPress={() => setAmount({ message: null })} />
            <Row title="Repeats" amount={model.cadence} chevron onPress={edit} />
            <Row title="Edit details" chevron onPress={edit} />
            <SwitchRow
              title="Active"
              sub="Off keeps history, stops matching and drops unpaid dates"
              value={model.active}
              onValueChange={setActive}
            />
          </RowGroup>
        </Section>

        <Section title="Matched payments">
          {model.matched.length === 0 ? (
            <Text style={caption}>No payments matched yet.</Text>
          ) : (
            <RowGroup>
              {model.matched.map((payment) => (
                <Row
                  key={payment.id}
                  title={payment.date}
                  sub={payment.sub}
                  amount={payment.amount}
                  amountLabel={payment.amountLabel}
                  chevron
                  onPress={() => navigation.navigate('TransactionDetail', { id: payment.id })}
                />
              ))}
            </RowGroup>
          )}
        </Section>

        {record !== null ? <Button label="Record this payment now" onPress={() => openAddSheet(record)} /> : null}
      </ScreenBody>
      <OverdueSheet
        visible={overdue !== null}
        occurrence={overdue?.line.occurrence ?? null}
        title={overdue?.line.title ?? ''}
        candidates={overdue?.candidates ?? null}
        message={overdue?.message ?? null}
        onLink={() => overdue && void readCandidates(overdue.line)}
        onPickCandidate={(transactionId) => overdue && link(overdue.line, transactionId)}
        onSkip={() => overdue && skip(overdue.line)}
        onRecord={() => {
          if (!overdue) return;
          closeOverdue();
          openAddSheet(overdue.line.preset);
        }}
        onClose={closeOverdue}
      />
      <BillAmountSheet
        visible={amount !== null}
        options={model.amountOptions}
        chip={detail.commitment.kind === 'move' ? 'move' : 'out'}
        message={amount?.message ?? null}
        onPick={saveAmount}
        onClose={() => setAmount(null)}
      />
    </>
  );
}
