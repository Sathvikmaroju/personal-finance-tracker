import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import type { CommitmentService } from '../../../application/commitmentService';
import type { PlanReport } from '../../../application/planService';
import { storageError } from '../../../domain/errors';
import type { Money } from '../../../domain/money';
import type { ExplanationPanel, PlanExplainId } from '../../../domain/reports';
import type { IsoDate } from '../../../domain/time';
import { Button } from '../../components/Button';
import { EmptyState } from '../../components/EmptyState';
import { ExplanationSheet } from '../../components/ExplanationSheet';
import { LimitBar } from '../../components/LimitBar';
import { OverdueSheet } from '../../components/OverdueSheet';
import { Row, RowGroup } from '../../components/RowGroup';
import { LOAD_FAILED, ScreenBody, Section } from '../../components/ScreenParts';
import { useToast } from '../../components/ToastHost';
import { formatDate } from '../../format/dates';
import type { PlanStackParamList } from '../../navigation/routes';
import { useReloadOnWrite, useServices } from '../../ServicesContext';
import { useTheme } from '../../theme/ThemeProvider';
import { useReloadOnFocus } from '../../useReloadOnFocus';
import { periodTextOf } from '../../viewmodels/overviewModel';
import { buildCandidateRow, buildPlanModel, type OverdueRowModel, type PlanModel } from '../../viewmodels/planModel';
import { SKELETON_DELAY_MS } from '../../viewmodels/screenState';
import type { RowContext, TransactionRowModel } from '../../viewmodels/transactionListModel';
import { useAddSheet } from '../add/AddSheetHost';
import { BufferSheet } from './BufferSheet';

/** Route `Plan` (S-22), the Plan tab root. */
type Props = {
  navigation: Pick<NativeStackNavigationProp<PlanStackParamList, 'Plan'>, 'navigate' | 'addListener' | 'isFocused'>;
};

type Data = {
  report: PlanReport;
  model: PlanModel;
  today: IsoDate;
  /** What a link candidate's row needs. */
  rowContext: Pick<RowContext, 'accounts' | 'categories' | 'hideAll' | 'showNotes' | 'today'>;
};

/** The open overdue sheet. */
type Overdue = { row: OverdueRowModel; candidates: TransactionRowModel[] | null; message: string | null };

/** The open explanation panel; `panel` is null while it loads and after a failed read. */
type Panel = { id: Exclude<PlanExplainId, 'leftToSpend'>; panel: ExplanationPanel | null; failed: boolean };

const panelTotal = (report: PlanReport, id: Panel['id']): Money | null =>
  id === 'promised' ? report.promised.value : id === 'monthlyLoad' ? report.bills.monthlyLoad : report.setAside.total;

/**
 * S-22 Plan hub (prototype 3559-3584, brief phase-5 §5.3): Left to spend, the overdue dates with their sheet, the
 * maths, the regular bills, the spending limits, and the buffer sheet. It reads again after a write, and on a focus
 * only when there is a reason. A failed read shows Error with Retry and drops the old figures. Nothing here throws.
 */
export function PlanScreen({ navigation }: Props) {
  const { plan, commitments, accounts, categories, preferences, transactionQuery, clock } = useServices();
  const { colors, type, space, radius } = useTheme();
  const toast = useToast();
  const addSheet = useAddSheet();
  const [data, setData] = useState<Data | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [showSkeleton, setShowSkeleton] = useState(false);
  const [overdue, setOverdue] = useState<Overdue | null>(null);
  const [panel, setPanel] = useState<Panel | null>(null);
  const [bufferOpen, setBufferOpen] = useState(false);
  /** The date whose sheet is open: a late answer for another one is dropped. */
  const openKey = useRef<string | null>(null);
  const openPanelId = useRef<Panel['id'] | null>(null);
  const writing = useRef(false);

  const load = useCallback(
    async (isLatest: () => boolean) => {
      try {
        const [report, bills, listed, allCategories, prefs] = await Promise.all([
          plan.plan(),
          commitments.list(),
          accounts.listUser(true),
          categories.list({ includeSystem: true }),
          preferences.get(),
        ]);
        if (!isLatest()) return false;
        const today = clock.today();
        const { hideAll, showNotes } = prefs;
        setData({
          report,
          today,
          model: buildPlanModel({ report, bills, accounts: listed, categories: allCategories, hideAll, today }),
          rowContext: {
            accounts: new Map(listed.map((a) => [a.id, a])),
            categories: new Map(allCategories.map((c) => [c.id, c])),
            hideAll,
            showNotes,
            today,
          },
        });
        setLoadFailed(false);
        return true;
      } catch {
        // An unstable read or a storage failure: plain words and Retry, never the cause (doc 20 §3).
        if (!isLatest()) return false;
        setData(null);
        setLoadFailed(true);
        return false;
      }
    },
    [plan, commitments, accounts, categories, preferences, clock],
  );

  const reload = useReloadOnFocus(navigation, load);
  useReloadOnWrite(navigation, () => void reload());

  const waiting = data === null && !loadFailed;
  useEffect(() => {
    if (!waiting) {
      setShowSkeleton(false);
      return undefined;
    }
    const timer = setTimeout(() => setShowSkeleton(true), SKELETON_DELAY_MS);
    return () => clearTimeout(timer);
  }, [waiting]);

  if (loadFailed) {
    return (
      <ScreenBody>
        <View accessibilityLiveRegion="assertive">
          <EmptyState variant="plain" message={LOAD_FAILED} actionLabel="Retry" onAction={() => void reload()} />
        </View>
      </ScreenBody>
    );
  }
  if (data === null) return showSkeleton ? <PlanSkeleton /> : null;
  const { report, model, today, rowContext } = data;

  const openOverdue = (row: OverdueRowModel) => {
    openKey.current = row.key;
    setOverdue({ row, candidates: null, message: null });
  };
  const closeOverdue = () => {
    openKey.current = null;
    setOverdue(null);
  };
  const patchOverdue = (key: string, change: Partial<Overdue>) => {
    if (openKey.current === key) setOverdue((open) => open && { ...open, ...change });
  };

  const readCandidates = async ({ key, commitmentId, dueDate }: OverdueRowModel) => {
    // A refused skip must not stay on the link step, where it would also hide the loader.
    patchOverdue(key, { candidates: null, message: null });
    try {
      const found = await commitments.linkCandidates(commitmentId, dueDate);
      const details = await Promise.all(found.map((t) => transactionQuery.getDetail(t.id)));
      patchOverdue(key, {
        candidates: details.flatMap((detail) => (detail === null ? [] : [buildCandidateRow(detail, rowContext)])),
      });
    } catch {
      patchOverdue(key, { message: LOAD_FAILED });
    }
  };

  /** Link or skip: on success the sheet closes and the toast offers Undo (no timer, D-02). */
  const resolve = async (row: OverdueRowModel, write: (s: CommitmentService) => ReturnType<CommitmentService['skip']>, done: string) => {
    if (writing.current) return;
    writing.current = true;
    patchOverdue(row.key, { message: null });
    try {
      const result = await write(commitments);
      if (!result.ok) {
        patchOverdue(row.key, { message: result.error.message });
        return;
      }
      closeOverdue();
      toast.show(done, { undoable: true });
      void reload();
    } catch {
      patchOverdue(row.key, { message: storageError('write_failed').message });
    } finally {
      writing.current = false;
    }
  };

  const openPanel = async (id: Panel['id']) => {
    openPanelId.current = id;
    setPanel({ id, panel: null, failed: false });
    try {
      const read = await plan.panel(id);
      if (openPanelId.current === id) setPanel({ id, panel: read, failed: false });
    } catch {
      if (openPanelId.current === id) setPanel({ id, panel: null, failed: true });
    }
  };
  const closePanel = () => {
    openPanelId.current = null;
    setPanel(null);
  };

  const caption = { color: colors.n600, fontSize: type.caption.size, lineHeight: type.caption.lineHeight } as const;
  const { hero, maths, bills, limits } = model;

  return (
    <>
      <ScreenBody>
        {hero === null || maths === null ? (
          <EmptyState
            message="Add an account to see your money."
            actionLabel="Add an account"
            onAction={() => navigation.navigate('AccountEditor')}
          />
        ) : (
          <View accessible accessibilityLabel={hero.spoken}>
            <Text style={caption}>{hero.label}</Text>
            <Text
              maxFontSizeMultiplier={1.5}
              style={{
                color: hero.negative ? colors.att : colors.n900,
                fontSize: type.hero.size,
                lineHeight: type.hero.lineHeight,
                fontWeight: type.hero.weight,
                fontVariant: ['tabular-nums'],
                marginVertical: space[4],
              }}
            >
              {hero.value}
            </Text>
            <Text style={caption}>{hero.note}</Text>
          </View>
        )}

        {model.overdue !== null ? (
          <Section title={model.overdue.title}>
            <RowGroup>
              {model.overdue.rows.map((row) => (
                <Row
                  key={row.key}
                  title={row.name}
                  sub={row.sub}
                  subColor={row.overdue ? colors.att : undefined}
                  note={row.note}
                  amount={row.amount}
                  chevron
                  onPress={() => openOverdue(row)}
                />
              ))}
            </RowGroup>
          </Section>
        ) : null}

        {maths !== null ? (
          <Section title="The maths">
            <RowGroup>
              <Row title="Money available" amount={maths.available} chevron onPress={() => navigation.navigate('Accounts')} />
              <Row
                title="Bills still to come"
                sub={maths.billsSub}
                amount={maths.billsAmount}
                chevron={maths.billsKnown}
                onPress={maths.billsKnown ? () => void openPanel('promised') : undefined}
              />
              <Row title="Buffer kept back" amount={maths.buffer} chevron onPress={() => setBufferOpen(true)} />
              <Row
                title="Left to spend"
                amount={maths.left}
                amountColor={maths.leftNegative ? colors.att : undefined}
                titleWeight="600"
              />
            </RowGroup>
          </Section>
        ) : null}

        <Section title="Regular bills" aside={bills.aside}>
          {bills.row === null ? (
            <EmptyState
              message="Add your regular bills so I can tell you what’s coming."
              actionLabel="Add a regular bill"
              onAction={() => navigation.navigate('CommitmentEditor')}
            />
          ) : (
            <>
              <RowGroup>
                <Row title={bills.row.title} sub={bills.row.sub} chevron onPress={() => navigation.navigate('Commitments')} />
              </RowGroup>
              {bills.hasMonthly ? (
                <Button variant="text" label="How the monthly figure is worked out" onPress={() => void openPanel('monthlyLoad')} />
              ) : null}
              {bills.setAside !== null ? (
                <RowGroup>
                  <Row title={bills.setAside.title} sub={bills.setAside.sub} chevron onPress={() => void openPanel('setAside')} />
                </RowGroup>
              ) : null}
            </>
          )}
        </Section>

        <Section title="Spending limits" aside={limits.aside}>
          {limits.bars.length === 0 ? (
            <EmptyState
              message="Set a limit on a category you’d like to watch."
              actionLabel="Set a limit"
              onAction={() => navigation.navigate('Limits')}
            />
          ) : (
            <>
              <View
                style={{
                  backgroundColor: colors.surface,
                  borderColor: colors.border,
                  borderWidth: 1,
                  borderRadius: radius.md,
                  padding: space[16],
                  gap: space[16],
                }}
              >
                {limits.bars.map((bar) => (
                  <LimitBar
                    key={bar.key}
                    name={bar.name}
                    amountText={bar.amountText}
                    sub={bar.sub}
                    fill={bar.fill}
                    markerAt={bar.markerAt}
                    over={bar.over}
                    warn={false}
                    accessibilityLabel={bar.label}
                    onPress={() => navigation.navigate('Limits')}
                  />
                ))}
              </View>
              <Button variant="secondary" label="Manage limits" onPress={() => navigation.navigate('Limits')} />
            </>
          )}
        </Section>
      </ScreenBody>

      <OverdueSheet
        visible={overdue !== null}
        occurrence={overdue?.row.occurrence ?? null}
        title={overdue?.row.title ?? ''}
        candidates={overdue?.candidates ?? null}
        message={overdue?.message}
        onClose={closeOverdue}
        onLink={() => void readCandidates(overdue!.row)}
        onPickCandidate={(id) => {
          const { row } = overdue!;
          void resolve(row, (s) => s.link(row.commitmentId, row.dueDate, id), `${row.name} marked as paid`);
        }}
        onSkip={() => {
          const { row } = overdue!;
          const date = formatDate(row.dueDate, today, { relative: false });
          void resolve(row, (s) => s.skip(row.commitmentId, row.dueDate), `${row.name} skipped for ${date}`);
        }}
        onRecord={() => {
          const { preset } = overdue!.row;
          closeOverdue();
          addSheet.open(preset);
        }}
      />

      <BufferSheet
        visible={bufferOpen}
        current={report.buffer}
        onClose={() => setBufferOpen(false)}
        onSaved={() => {
          setBufferOpen(false);
          void reload();
        }}
      />

      {panel !== null ? (
        <ExplanationSheet
          visible
          id={panel.id}
          panel={panel.panel}
          periodText={periodTextOf(report.period, today)}
          today={today}
          total={panelTotal(report, panel.id)}
          planNames={report.names}
          maskedCards={model.maskedCards}
          onClose={closePanel}
          onRetry={panel.failed ? () => void openPanel(panel.id) : undefined}
        />
      ) : null}
    </>
  );
}

/** The loading shape: the hero and the sections under it. */
function PlanSkeleton() {
  const { colors, space, radius } = useTheme();
  const bar = (width: `${number}%`, height: number) => (
    <View style={{ width, height, borderRadius: radius.sm, backgroundColor: colors.sunken }} />
  );
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel="Loading"
      style={{ flex: 1, backgroundColor: colors.bg, padding: space[16], gap: space[8] }}
    >
      {bar('45%', 18)}
      {bar('55%', 42)}
      {bar('90%', 18)}
      <View style={{ height: space[16] }} />
      {bar('100%', 224)}
      <View style={{ height: space[16] }} />
      {bar('100%', 56)}
    </View>
  );
}
