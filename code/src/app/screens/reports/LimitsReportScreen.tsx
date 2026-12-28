import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import type { LimitsReport } from '../../../application/reportService';
import type { Category } from '../../../domain/entities';
import { isNegative, type Money } from '../../../domain/money';
import { monthKeyOf } from '../../../domain/periods';
import type { LimitRow } from '../../../domain/planning';
import { Button } from '../../components/Button';
import { EmptyState } from '../../components/EmptyState';
import { LimitBar } from '../../components/LimitBar';
import { Intro, LOAD_FAILED, ScreenBody, Section } from '../../components/ScreenParts';
import { formatMoneyRow } from '../../format/money';
import type { ReportsStackParamList } from '../../navigation/routes';
import { useReloadOnWrite, useServices } from '../../ServicesContext';
import { useTheme } from '../../theme/ThemeProvider';
import { useReloadOnFocus } from '../../useReloadOnFocus';
import { SKELETON_DELAY_MS } from '../../viewmodels/screenState';

const INTRO = 'Limits are a target you set, not a rule the app enforces. Nothing is blocked.';
const SECTION = 'This month';
const CHANGE = 'Change limits';
const EMPTY = 'Set a limit on a category you’d like to watch.';
const SET = 'Set a limit';

/** Route `LimitsReport` (S-18), on the Reports stack. */
type Props = {
  navigation: Pick<NativeStackNavigationProp<ReportsStackParamList, 'LimitsReport'>, 'navigate' | 'addListener' | 'isFocused'>;
};

type Loaded = { report: LimitsReport; categories: Category[] };

/** `formatMoneyRow(x, 'none')` drops the minus of a negative figure, so the sign is passed (MT4-3). */
const figure = (value: Money): string => formatMoneyRow(value, isNegative(value) ? '−' : 'none');
/** The size of an over amount, without its sign. */
const size = (value: Money): string => formatMoneyRow(value, 'none');

/** The words of one bar. "Behind pace" is never said, and there is no pace word before day 5 (T-44). */
function barText(row: LimitRow, name: string) {
  const spent = figure(row.spent);
  const limit = figure(row.limit);
  const overBy = size(row.remaining);
  return {
    name,
    amountText: spent,
    sub: row.over ? `${overBy} over your ${limit} limit` : `${figure(row.remaining)} left of ${limit}`,
    aside: row.over ? `${overBy} over` : row.pace === 'ahead' ? 'Ahead of pace' : row.pace === 'on' ? 'On pace' : undefined,
    accessibilityLabel: `${name}, ${spent} of ${limit}, ${row.percent} per cent`,
  };
}

/**
 * S-18 Limits report (brief §5.13): this month's limits, each bar opening its category. It reads after a write, and on
 * a focus only when there is a reason; a failed read shows Error with Retry and drops the old figures. Nothing here
 * throws.
 */
export function LimitsReportScreen({ navigation }: Props) {
  const { reports, categories } = useServices();
  const { space } = useTheme();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [showSkeleton, setShowSkeleton] = useState(false);

  const load = useCallback(async (isLatest: () => boolean) => {
    try {
      const [report, list] = await Promise.all([reports.limits('this'), categories.list({ includeSystem: true })]);
      if (!isLatest()) return false;
      setLoaded({ report, categories: list });
      setLoadFailed(false);
      return true;
    } catch {
      // An unstable read or a storage failure: plain words and Retry, never the cause (doc 20 §3).
      if (!isLatest()) return false;
      setLoaded(null);
      setLoadFailed(true);
      return false;
    }
  }, [reports, categories]);

  const reload = useReloadOnFocus(navigation, load);
  useReloadOnWrite(navigation, () => void reload());

  const waiting = loaded === null && !loadFailed;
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
  if (loaded === null) return showSkeleton ? <LimitsSkeleton /> : null;

  const { report, categories: list } = loaded;
  // The month the figures are of, by its key: 'this' resolved again at a tap is another month after a rollover.
  const month = { month: monthKeyOf(report.period) };
  const { ok, total } = report.onTrack;

  return (
    <ScreenBody>
      <Intro>{INTRO}</Intro>
      {report.rows.length === 0 ? (
        <EmptyState message={EMPTY} actionLabel={SET} onAction={() => navigation.navigate('Limits')} />
      ) : (
        <>
          <Intro>{`${ok} of ${total} ${total === 1 ? 'limit' : 'limits'} on track`}</Intro>
          <Section title={SECTION}>
            <View style={{ gap: space[16] }}>
              {report.rows.map((row) => (
                <LimitBar
                  key={row.limitId}
                  {...barText(row, list.find((c) => c.id === row.categoryId)?.name ?? '')}
                  fill={row.fill}
                  markerAt={row.markerAt}
                  over={row.over}
                  warn={row.pace === 'ahead'}
                  onPress={() => navigation.navigate('CategoryReport', { month, categoryId: row.categoryId })}
                />
              ))}
            </View>
          </Section>
          <Button label={CHANGE} variant="secondary" onPress={() => navigation.navigate('Limits')} />
        </>
      )}
    </ScreenBody>
  );
}

/** The loading shape: the intro, the section label and two bars. */
function LimitsSkeleton() {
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
      {bar('90%', 44)}
      {bar('25%', 18)}
      {bar('100%', 56)}
      {bar('100%', 56)}
    </View>
  );
}
