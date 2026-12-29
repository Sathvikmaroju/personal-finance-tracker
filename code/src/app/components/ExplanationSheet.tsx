import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { isNegative, isZero, type Money } from '../../domain/money';
import type { DrillQuery, ExplainId, ExplanationPanel, PlanExplainId } from '../../domain/reports';
import type { IsoDate } from '../../domain/time';
import { formatDate } from '../format/dates';
import { formatMoneyRow } from '../format/money';
import { formatPercent } from '../format/percent';
import { useTheme } from '../theme/ThemeProvider';
import {
  buildLeftToSpendModel,
  buildPromisedModel,
  LEFT_TO_SPEND_COPY,
  LEFT_TO_SPEND_STATE,
} from '../viewmodels/homeModel';
import { NO_PERCENTAGES } from '../viewmodels/reportCopy';
import { SKELETON_DELAY_MS } from '../viewmodels/screenState';
import { BottomSheet } from './BottomSheet';
import { EmptyState } from './EmptyState';
import { Icon } from './Icon';
import { PressOverlay } from './PressOverlay';
import { LOAD_FAILED } from './ScreenParts';

const NONE = '—';
const EXACT = 'An exact figure from your entries and balance checks.';
const NO_INCOME = 'No income recorded, so there is no percentage.';
const CAME_BACK = 'Money came back, so spending is lower than what you paid out';

const KEPT = {
  title: 'Kept',
  definition: 'Money received minus money spent. The percentage is that amount out of the money received.',
};

type Copy = { title: string; definition: string };

const FROM_BILLS = 'An estimate, from your bill amounts.';

/** The state line of each Plan panel (brief phase-5 §5.12). Their lines end with no percentage. */
const PLAN_STATE: Record<PlanExplainId, string> = {
  promised: LEFT_TO_SPEND_STATE,
  leftToSpend: LEFT_TO_SPEND_STATE,
  monthlyLoad: FROM_BILLS,
  setAside: FROM_BILLS,
};

/** Title and definition per panel (brief §5.8; the Plan panels brief phase-5 §5.12). */
const COPY: Record<ExplainId, Copy> = {
  promised: LEFT_TO_SPEND_COPY.promised,
  leftToSpend: LEFT_TO_SPEND_COPY.sheet,
  monthlyLoad: {
    title: 'Bills each month',
    definition:
      'What your active bills add up to in a month. A quarterly bill counts a third of its amount and a yearly bill a twelfth. Card dues are not bills, so they are left out.',
  },
  setAside: {
    title: 'Set aside each month',
    definition:
      'For quarterly and yearly bills, the amount shared over the months left before it is due, rounded up to the next rupee.',
  },
  notRecordedOut: {
    title: 'Spent but not recorded',
    definition:
      'Money left an account without an entry for it. A balance check found the gap, so there are no entries to list.',
  },
  notRecordedIn: {
    title: 'Received but not recorded',
    definition:
      'An account held more money than was recorded. A balance check added it, so there are no entries to list.',
  },
  kept: KEPT,
  keptPct: KEPT,
  topThree: { title: 'Top three categories', definition: 'Your three biggest categories, out of categorised spending.' },
};

type Props = {
  visible: boolean;
  /** Which panel this is, known before the read answers, so the title and "Close" are there in every state. */
  id: ExplainId;
  /**
   * The panel from the report service. Its lines are the inputs only: the total and the percentage come from the
   * figure's own `MetricResult` (`total`, `percent`), so nothing is added here. Null while it loads or after a
   * failed read.
   */
  panel: ExplanationPanel | null;
  /** "Aug 2026", or the range when the month starts on another day (D-15). */
  periodText: string;
  today: IsoDate;
  /** The explained figure; for the top three, the categorised spending it is a share of. */
  total: Money | null;
  /** The whole percent of "Kept" or of the top three. Null or absent when the figure has none. */
  percent?: number | null;
  /** Names the top-three lines, whose keys are category ids. */
  categoryName?: (key: string) => string;
  /** The bill and card names of the Plan panels' lines, by id. */
  planNames?: ReadonlyMap<string, string>;
  /** Card accounts whose due line is masked (D-05c, OQ5-1). The total stays exact. */
  maskedCards?: ReadonlySet<string>;
  onClose: () => void;
  onDrill?: (query: DrillQuery) => void;
  /**
   * With a null panel, shows the load error and "Retry" inside the sheet (brief §6). Pass it only after a failed
   * read: a null panel without it is loading.
   */
  onRetry?: () => void;
};

/** A negative amount keeps its minus sign (MT4-3); "Kept" above zero also shows "+" (brief §2). */
function money(amount: Money | null, plus = false): string {
  if (amount === null) return NONE;
  if (isNegative(amount)) return formatMoneyRow(amount, '−');
  return formatMoneyRow(amount, plus ? '+' : 'none');
}

export type Line = {
  id: string;
  label: string;
  value: string;
  /** Spoken in place of `label`, when the label holds a mark a screen reader would read badly. */
  labelSpoken?: string;
  /** A second line under the label. */
  sub?: string;
  /** Spoken in place of `value` (a masked amount). */
  valueLabel?: string;
  valueColor?: string;
  strong?: boolean;
  onPress?: () => void;
};

/** One key and value: a button with a chevron when it drills, plain text otherwise. */
export function PanelLine({ label, labelSpoken, value, sub, valueLabel, valueColor, strong = false, onPress }: Omit<Line, 'id'>) {
  const { colors, type, space } = useTheme();
  const text = {
    color: strong ? colors.n900 : colors.n800,
    fontSize: type.body.size,
    lineHeight: type.body.lineHeight,
    fontWeight: strong ? ('600' as const) : ('400' as const),
  };
  const spoken = [labelSpoken ?? label, sub, valueLabel ?? value].filter((part) => part !== undefined).join(', ');
  const layout = [styles.line, { gap: space[12], paddingVertical: space[12] }];
  const body = (
    <>
      <View style={[styles.pair, { columnGap: space[12] }]}>
        <View style={styles.key}>
          <Text style={text}>{label}</Text>
          {sub !== undefined ? (
            <Text style={{ color: colors.n600, fontSize: type.caption.size, lineHeight: type.caption.lineHeight }}>{sub}</Text>
          ) : null}
        </View>
        <Text style={[text, styles.value, valueColor === undefined ? null : { color: valueColor }]}>{value}</Text>
      </View>
      {onPress ? <Icon name="chevron_right" size={20} color={colors.n400} strokeWidth={2} /> : null}
    </>
  );
  if (!onPress) {
    return (
      <View accessible accessibilityLabel={spoken} style={layout}>
        {body}
      </View>
    );
  }
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={spoken} onPress={onPress} style={[layout, styles.target]}>
      {({ pressed }) => (
        <>
          <PressOverlay pressed={pressed} />
          {body}
        </>
      )}
    </Pressable>
  );
}

/** The sunken key and value box of a sheet: one `PanelLine` each, with a divider between them. */
export function PanelBox({ lines }: { lines: readonly Line[] }) {
  const { colors, space, radius } = useTheme();
  return (
    <View style={{ backgroundColor: colors.sunken, borderRadius: radius.md, paddingHorizontal: space[16], paddingVertical: space[8] }}>
      {lines.map(({ id, ...line }, i) => (
        <View key={id} style={i > 0 ? { borderTopWidth: 1, borderTopColor: colors.border } : null}>
          <PanelLine {...line} />
        </View>
      ))}
    </View>
  );
}

type BodyProps = Omit<Props, 'visible' | 'id' | 'panel' | 'onClose' | 'onRetry'> & { panel: ExplanationPanel };

type FrameProps = { id: ExplainId; lines: readonly Line[]; periodText: string; state: string; note?: string | null };

/** The definition, a note, the lines in their box, the period and the data state. */
function PanelFrame({ id, lines, periodText, state, note = null }: FrameProps) {
  const { colors, type } = useTheme();
  const body = { color: colors.n600, fontSize: type.body.size, lineHeight: type.body.lineHeight } as const;
  return (
    <>
      <Text style={body}>{COPY[id].definition}</Text>
      {note !== null ? <Text style={body}>{note}</Text> : null}
      <PanelBox lines={lines} />
      <PanelLine label="Period" value={periodText} />
      <Text style={{ color: colors.n600, fontSize: type.caption.size, lineHeight: type.caption.lineHeight }}>{state}</Text>
    </>
  );
}

type PlanBodyProps = Pick<BodyProps, 'periodText' | 'today' | 'total' | 'planNames' | 'maskedCards'> & {
  panel: ExplanationPanel;
  id: PlanExplainId;
};

/** A Plan panel: the same lines and words as the Left to spend sheet (`homeModel`). */
function PlanPanelBody({ panel, id, periodText, today, total, planNames = new Map(), maskedCards = new Set() }: PlanBodyProps) {
  const { colors } = useTheme();
  const input = { panel, names: planNames, masked: maskedCards, today };
  const model =
    id === 'leftToSpend' ? buildLeftToSpendModel(input) : buildPromisedModel({ ...input, total, totalLabel: COPY[id].title, estimate: id === 'promised' });
  const lines = model.lines.map((line): Line => ({
    id: line.key,
    label: line.label,
    sub: line.sub,
    value: line.value,
    valueLabel: line.valueLabel,
    valueColor: line.negative ? colors.att : undefined,
    strong: line.strong,
  }));
  return <PanelFrame id={id} lines={lines} periodText={periodText} state={PLAN_STATE[id]} note={model.note} />;
}

const isPlan = (id: ExplainId): id is PlanExplainId => id in PLAN_STATE;

function PanelBody({ panel, periodText, today, total, percent = null, categoryName = () => '', onDrill = () => {} }: BodyProps) {
  const { id } = panel;
  const kept = id === 'kept' || id === 'keptPct';
  const notRecorded = id === 'notRecordedOut' || id === 'notRecordedIn';
  const noPercent = percent === null || panel.dataState.kind === 'insufficient';

  const label = (key: string, date: IsoDate | undefined): string => {
    if (notRecorded) return date === undefined ? 'Balance fix' : `Found on ${formatDate(date, today, { relative: false })}`;
    if (id === 'topThree') return categoryName(key);
    return key === 'received' ? 'Money received' : 'Money spent';
  };

  const inputs: Line[] = panel.lines.map((line) => {
    const query = line.drillQuery;
    return {
      id: line.key,
      label: label(line.key, line.date),
      value: money(line.amount),
      onPress: query === null ? undefined : () => onDrill(query),
    };
  });

  const percentLine: Line = {
    id: 'percent',
    label: id === 'topThree' ? 'Share of the top three' : 'Out of money received',
    value: noPercent ? NONE : formatPercent(percent!, { nonZero: total !== null && !isZero(total) }),
  };
  const totalLine: Line = {
    id: 'total',
    label: id === 'topThree' ? 'Categorised spending' : COPY[id].title,
    value: money(total, kept),
    strong: true,
  };
  // Brief §5.8: "Kept" ends with its total; the top three list their share after the total.
  const lines = notRecorded
    ? [...inputs, totalLine]
    : kept
      ? [...inputs, percentLine, totalLine]
      : [...inputs, totalLine, percentLine];

  let state = EXACT;
  if (kept) {
    const spent = panel.lines.find((line) => line.key === 'spent')?.amount ?? null;
    if (noPercent) state = NO_INCOME;
    else if (spent !== null && isNegative(spent)) state = CAME_BACK;
  } else if (id === 'topThree' && noPercent) {
    state = NO_PERCENTAGES;
  }

  return <PanelFrame id={id} lines={lines} periodText={periodText} state={state} />;
}

/** Nothing for 300 ms, then bars in the shape of the panel (doc 18 §4, as the Home skeleton). */
export function PanelLoading() {
  const { colors, space, radius } = useTheme();
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setShown(true), SKELETON_DELAY_MS);
    return () => clearTimeout(timer);
  }, []);
  if (!shown) return null;
  const bar = (width: `${number}%`, height: number) => (
    <View style={{ width, height, borderRadius: radius.sm, backgroundColor: colors.sunken }} />
  );
  return (
    <View accessible accessibilityRole="progressbar" accessibilityLabel="Loading" style={{ gap: space[8] }}>
      {bar('90%', 22)}
      {bar('60%', 22)}
      {bar('100%', 120)}
      {bar('40%', 22)}
    </View>
  );
}

/**
 * C-30 explanation panel on the bottom sheet (brief §5.8, prototype 577-590): title, definition, the input lines
 * (each drills when it has a query), the total, the period and the data state.
 */
export function ExplanationSheet({ visible, id, panel, onClose, onRetry, ...rest }: Props) {
  return (
    <BottomSheet visible={visible} title={COPY[id].title} onRequestClose={onClose}>
      {panel !== null ? (
        isPlan(panel.id) ? (
          <PlanPanelBody {...rest} panel={panel} id={panel.id} />
        ) : (
          <PanelBody panel={panel} {...rest} />
        )
      ) : onRetry ? (
        <View accessibilityLiveRegion="assertive">
          <EmptyState variant="plain" message={LOAD_FAILED} actionLabel="Retry" onAction={onRetry} />
        </View>
      ) : (
        <PanelLoading />
      )}
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  line: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  target: { minHeight: 48 },
  pair: { flex: 1, minWidth: 0, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' },
  key: { flexGrow: 1, flexShrink: 1 },
  value: { marginLeft: 'auto', flexShrink: 1, fontVariant: ['tabular-nums'] },
});
