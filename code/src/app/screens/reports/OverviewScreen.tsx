import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { ExplanationPanel, MonthKey } from '../../../domain/reports';
import { Banner } from '../../components/Banner';
import { CategoryBar } from '../../components/CategoryBar';
import { EmptyState } from '../../components/EmptyState';
import { ExplanationSheet } from '../../components/ExplanationSheet';
import { RevisedChip } from '../../components/RevisedChip';
import { Row, RowGroup } from '../../components/RowGroup';
import { LOAD_FAILED, ScreenBody, Section } from '../../components/ScreenParts';
import { SpendCalendar } from '../../components/SpendCalendar';
import type { ReportRoutes } from '../../navigation/routes';
import { useReloadOnWrite, useServices } from '../../ServicesContext';
import { useTheme } from '../../theme/ThemeProvider';
import { useReloadOnFocus } from '../../useReloadOnFocus';
import {
  buildOverviewModel,
  CATEGORY_CAPTION,
  DAILY_CAPTION,
  DAILY_SECTION,
  EMPTY_ACTION,
  EMPTY_BODY,
  EMPTY_TITLE,
  EVERY_CATEGORY,
  MONEY_RECEIVED,
  MONEY_SPENT,
  SPLIT_SECTION,
  WHERE_SUB,
  WHERE_TITLE,
  type DrillTarget,
  type OverviewAction,
  type OverviewModel,
  type OverviewRow,
  type PanelId,
} from '../../viewmodels/overviewModel';
import { SKELETON_DELAY_MS } from '../../viewmodels/screenState';
import { useAddSheet } from '../add/AddSheetHost';

/** Route `Overview { month }` (R-01, PL4-12), on the Reports and the Home stacks. */
type Props = {
  route: { params: { month: MonthKey } };
  navigation: Pick<NativeStackNavigationProp<ReportRoutes, 'Overview'>, 'navigate' | 'addListener' | 'isFocused'>;
};

type OpenPanel = { id: PanelId; panel: ExplanationPanel | null; failed: boolean };

/** G-30 seam (Awaiting owner 1): the period chips go here. Empty until the owner settles the multi-month view. */
function OverviewTimelineSlot() {
  return null;
}

/** G-30 seam: the income and expense trend goes here. Empty until then. */
function OverviewTrendSlot() {
  return null;
}

/**
 * The Overview month view. It reads after a write, and on a focus when the data or the date has moved; a failed read
 * shows Error with Retry and drops the old figures. Every figure opens its entries or its explanation. Nothing here
 * throws.
 */
export function OverviewScreen({ route, navigation }: Props) {
  const { month } = route.params;
  const { reports, categories, clock } = useServices();
  const { colors, type, space } = useTheme();
  const addSheet = useAddSheet();
  const [model, setModel] = useState<OverviewModel | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [showSkeleton, setShowSkeleton] = useState(false);
  const [open, setOpen] = useState<OpenPanel | null>(null);
  const panelGeneration = useRef(0);

  const closePanel = useCallback(() => {
    panelGeneration.current += 1;
    setOpen(null);
  }, []);

  const load = useCallback(async (isLatest: () => boolean) => {
    try {
      const [report, list] = await Promise.all([reports.overview(month), categories.list({ includeSystem: true })]);
      if (!isLatest()) return false;
      // An open panel holds lines of the older figures.
      closePanel();
      setModel(buildOverviewModel({ report, categories: list, today: clock.today(), timeline: 'month' }));
      setLoadFailed(false);
      return true;
    } catch {
      // An unstable read or a storage failure: plain words and Retry, never the cause (doc 20 §3).
      if (!isLatest()) return false;
      closePanel();
      setModel(null);
      setLoadFailed(true);
      return false;
    }
  }, [reports, categories, clock, month, closePanel]);

  const reload = useReloadOnFocus(navigation, load);
  useReloadOnWrite(navigation, () => void reload());

  // Stable, so the memoised calendar does not render again when a panel opens or closes.
  const openDay = useCallback(
    (target: DrillTarget) => navigation.navigate('DrillList', { query: target.query, title: target.title }),
    [navigation],
  );

  const waiting = model === null && !loadFailed;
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
  if (model === null) return showSkeleton ? <OverviewSkeleton /> : null;

  // The month on screen by its key: the route's 'this' resolved again at a tap is another month after a rollover.
  const shownMonth: MonthKey = { month: model.monthKey };

  const openPanel = async (id: PanelId) => {
    const mine = ++panelGeneration.current;
    setOpen({ id, panel: null, failed: false });
    try {
      const panel = await reports.explain(id, shownMonth);
      if (mine === panelGeneration.current) setOpen({ id, panel, failed: false });
    } catch {
      if (mine === panelGeneration.current) setOpen({ id, panel: null, failed: true });
    }
  };

  const act = (action: OverviewAction) => {
    switch (action.kind) {
      case 'drill':
        navigation.navigate('DrillList', { query: action.query, title: action.title });
        return;
      case 'panel':
        void openPanel(action.id);
        return;
      case 'split':
        navigation.navigate('Split', { month: shownMonth, essential: action.essential });
        return;
      case 'category':
        navigation.navigate('CategoryReport', { month: shownMonth, categoryId: action.categoryId });
    }
  };

  const toneColor = { plain: colors.n900, pos: colors.pos, att: colors.att } as const;
  const rows = (list: OverviewRow[]) => (
    <RowGroup>
      {list.map((row) => (
        <Row
          key={row.title}
          title={row.title}
          sub={row.sub}
          amount={row.amount}
          amountColor={toneColor[row.tone]}
          titleWeight={row.strong ? '600' : '500'}
          chevron
          onPress={() => act(row.action)}
        />
      ))}
    </RowGroup>
  );
  const note = { color: colors.n600, fontSize: type.body.size, lineHeight: type.body.lineHeight } as const;
  const caption = { color: colors.n600, fontSize: type.caption.size, lineHeight: type.caption.lineHeight } as const;

  return (
    <>
      <ScreenBody>
        <OverviewTimelineSlot />
        <View style={{ gap: space[4] }}>
          <Text style={caption}>{model.hero.label}</Text>
          <Text
            maxFontSizeMultiplier={1.5}
            style={[
              styles.hero,
              { color: colors.n900, fontSize: type.hero.size, lineHeight: type.hero.lineHeight },
            ]}
          >
            {model.hero.value}
          </Text>
          {model.hero.note !== null ? <Text style={note}>{model.hero.note}</Text> : null}
          {model.revised ? <RevisedChip key={model.periodStart} /> : null}
        </View>

        <Section title={model.summaryTitle}>{rows(model.summary)}</Section>

        {model.emptyBanner ? (
          <Banner tone="info" title={EMPTY_TITLE} body={EMPTY_BODY} actionLabel={EMPTY_ACTION} onAction={() => addSheet.open()} />
        ) : null}

        {model.categories !== null ? (
          <Section title={EVERY_CATEGORY} aside={model.categories.aside}>
            <Text style={caption}>{CATEGORY_CAPTION}</Text>
            {model.categories.noShares !== null ? <Text style={note}>{model.categories.noShares}</Text> : null}
            <View style={{ gap: space[16] }}>
              {model.categories.bars.map((bar) => (
                <CategoryBar
                  key={bar.key}
                  name={bar.name}
                  sub={bar.sub}
                  amountText={bar.amountText}
                  widthRatio={bar.widthRatio}
                  hatched={bar.hatched}
                  aside={bar.aside}
                  note={bar.note}
                  tone={bar.tone}
                  onPress={() => act(bar.action)}
                />
              ))}
            </View>
            <RowGroup>
              <Row title={WHERE_TITLE} sub={WHERE_SUB} chevron onPress={() => navigation.navigate('WhereItGoes', { month: shownMonth })} />
            </RowGroup>
          </Section>
        ) : null}

        {model.split !== null ? <Section title={SPLIT_SECTION}>{rows(model.split)}</Section> : null}

        <OverviewTrendSlot />

        <Section title={DAILY_SECTION}>
          <Text style={caption}>{DAILY_CAPTION}</Text>
          {/* Keyed by the period: a selected day never carries into another month. */}
          <SpendCalendar key={model.periodStart} calendar={model.calendar} onOpen={openDay} />
        </Section>
      </ScreenBody>

      {open !== null ? (
        <ExplanationSheet
          visible
          id={open.id}
          panel={open.panel}
          periodText={model.periodText}
          today={model.today}
          total={model.panels[open.id].total}
          percent={model.panels[open.id].percent}
          // Only the top-three panel names its lines, and this screen does not open it.
          categoryName={(key) => key}
          onClose={closePanel}
          onDrill={(query) => {
            closePanel();
            navigation.navigate('DrillList', { query, title: query.scope === 'received' ? MONEY_RECEIVED : MONEY_SPENT });
          }}
          onRetry={open.failed ? () => void openPanel(open.id) : undefined}
        />
      ) : null}
    </>
  );
}

/** The loading shape: the hero, the summary rows and the first bars. */
function OverviewSkeleton() {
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
      {bar('100%', 168)}
      {bar('35%', 18)}
      {bar('100%', 48)}
      {bar('100%', 48)}
    </View>
  );
}

const styles = StyleSheet.create({
  hero: { fontWeight: '600', letterSpacing: -0.5, fontVariant: ['tabular-nums'] },
});
