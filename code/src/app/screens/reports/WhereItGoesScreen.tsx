import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { ExplanationPanel, MonthKey } from '../../../domain/reports';
import type { IsoDate } from '../../../domain/time';
import { Banner } from '../../components/Banner';
import { CategoryBar } from '../../components/CategoryBar';
import { EmptyState } from '../../components/EmptyState';
import { ExplanationSheet } from '../../components/ExplanationSheet';
import { Icon } from '../../components/Icon';
import { PressOverlay } from '../../components/PressOverlay';
import { RevisedChip } from '../../components/RevisedChip';
import { Row, RowGroup } from '../../components/RowGroup';
import { LOAD_FAILED, ScreenBody, Section } from '../../components/ScreenParts';
import type { ReportRoutes } from '../../navigation/routes';
import { useReloadOnWrite, useServices } from '../../ServicesContext';
import { useTheme } from '../../theme/ThemeProvider';
import { radiusFull } from '../../theme/tokens';
import { useReloadOnFocus } from '../../useReloadOnFocus';
import { CATEGORY_CAPTION, EVERY_CATEGORY, MONEY_SPENT, SPLIT_SECTION, type OverviewAction } from '../../viewmodels/overviewModel';
import { SKELETON_DELAY_MS } from '../../viewmodels/screenState';
import {
  buildWhereItGoesModel,
  EMPTY_ACTION,
  EMPTY_BODY,
  EMPTY_TITLE,
  FOOTER_NOTE,
  PERIOD_GROUP,
  type MonthChip,
  type WhereItGoesModel,
  type WherePanelId,
} from '../../viewmodels/whereItGoesModel';
import { useAddSheet } from '../add/AddSheetHost';

/** Route `WhereItGoes { month }` (R-02), on the Reports and the Home stacks. */
type Props = {
  route: { params: { month: MonthKey } };
  navigation: Pick<
    NativeStackNavigationProp<ReportRoutes, 'WhereItGoes'>,
    'navigate' | 'setParams' | 'addListener' | 'isFocused'
  >;
};

type OpenPanel = { id: WherePanelId; panel: ExplanationPanel | null; failed: boolean };
/** The model with the month it was read for: a press opens what is on screen, not a month still loading. */
type Shown = { month: MonthKey; model: WhereItGoesModel };

/**
 * R-02: the top three, the month chips, every category and the must-pay rows. It reads after a write, and on a focus
 * when the data or the date has moved; a failed read shows Error with Retry and drops the old figures. Nothing here
 * throws.
 */
export function WhereItGoesScreen({ route, navigation }: Props) {
  const { month } = route.params;
  const { reports, categories, transactionQuery, clock } = useServices();
  const { colors, type, space } = useTheme();
  const addSheet = useAddSheet();
  const [shown, setShown] = useState<Shown | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [showSkeleton, setShowSkeleton] = useState(false);
  const [open, setOpen] = useState<OpenPanel | null>(null);
  const panelGeneration = useRef(0);
  /** The chips' months: the same for every chip until a write or a new day. */
  const monthsRead = useRef<{ version: number; today: IsoDate; months: string[] } | null>(null);

  const readMonths = useCallback(async () => {
    const today = clock.today();
    // Without a version nothing is kept, so the months are read each time.
    const version = await transactionQuery.dataVersion().catch(() => null);
    const kept = monthsRead.current;
    if (kept !== null && kept.version === version && kept.today === today) return kept.months;
    const months = await reports.monthsWithData();
    monthsRead.current = version === null ? null : { version, today, months };
    return months;
  }, [reports, transactionQuery, clock]);

  const closePanel = useCallback(() => {
    panelGeneration.current += 1;
    setOpen(null);
  }, []);

  const load = useCallback(async (isLatest: () => boolean) => {
    try {
      const [report, list, months] = await Promise.all([
        reports.whereItGoes(month),
        categories.list({ includeSystem: true }),
        readMonths(),
      ]);
      if (!isLatest()) return false;
      // An open panel holds lines of the older figures.
      closePanel();
      const model = buildWhereItGoesModel({ report, categories: list, months, today: clock.today() });
      // The month on screen by its key: the route's 'this' resolved again at a tap is another month after a rollover.
      setShown({ month: { month: model.monthKey }, model });
      setLoadFailed(false);
      return true;
    } catch {
      // An unstable read or a storage failure: plain words and Retry, never the cause (doc 20 §3).
      if (!isLatest()) return false;
      closePanel();
      setShown(null);
      setLoadFailed(true);
      return false;
    }
  }, [reports, categories, clock, month, closePanel, readMonths]);

  const reload = useReloadOnFocus(navigation, load);
  useReloadOnWrite(navigation, () => void reload());

  const waiting = shown === null && !loadFailed;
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
  if (shown === null) return showSkeleton ? <WhereItGoesSkeleton /> : null;
  const { model } = shown;

  const openPanel = async (id: WherePanelId) => {
    const mine = ++panelGeneration.current;
    setOpen({ id, panel: null, failed: false });
    try {
      const panel = await reports.explain(id, shown.month);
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
        navigation.navigate('Split', { month: shown.month, essential: action.essential });
        return;
      case 'category':
        navigation.navigate('CategoryReport', { month: shown.month, categoryId: action.categoryId });
    }
  };

  const note = { color: colors.n600, fontSize: type.body.size, lineHeight: type.body.lineHeight } as const;
  const caption = { color: colors.n600, fontSize: type.caption.size, lineHeight: type.caption.lineHeight } as const;
  const hero = (
    <>
      <Text style={caption}>{model.hero.label}</Text>
      <View style={[styles.heroLine, { gap: space[8] }]}>
        <Text
          maxFontSizeMultiplier={1.5}
          style={[styles.hero, { color: colors.n900, fontSize: type.hero.size, lineHeight: type.hero.lineHeight }]}
        >
          {model.hero.value}
        </Text>
        {model.hero.explains ? <Icon name="chevron_right" size={20} color={colors.n400} strokeWidth={2} /> : null}
      </View>
    </>
  );
  const heroSpoken = `${model.hero.label}, ${model.hero.value}`;

  return (
    <>
      <ScreenBody>
        <View style={{ gap: space[4] }}>
          {model.hero.explains ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={heroSpoken}
              onPress={() => void openPanel('topThree')}
              style={styles.target}
            >
              {({ pressed }) => (
                <>
                  <PressOverlay pressed={pressed} />
                  {hero}
                </>
              )}
            </Pressable>
          ) : (
            <View accessible accessibilityLabel={heroSpoken}>
              {hero}
            </View>
          )}
          <Text style={note}>{model.hero.note}</Text>
          {model.revised ? <RevisedChip key={model.periodStart} /> : null}
        </View>

        {/* The chips follow the route, not the report on screen: the old month can be picked again during a switch. */}
        <MonthChips
          chips={model.chips}
          selected={month === 'this' ? model.chips[0]?.key : month === 'last' ? model.monthKey : month.month}
          onPick={(picked) => navigation.setParams({ month: picked })}
        />

        {model.emptyBanner ? (
          <Banner tone="info" title={EMPTY_TITLE} body={EMPTY_BODY} actionLabel={EMPTY_ACTION} onAction={() => addSheet.open()} />
        ) : null}

        {model.categories !== null ? (
          <Section title={EVERY_CATEGORY} aside={model.categories.aside}>
            <Text style={caption}>{CATEGORY_CAPTION}</Text>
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
          </Section>
        ) : null}

        <Section title={SPLIT_SECTION}>
          <RowGroup>
            {model.split.map((row) => (
              <Row
                key={row.title}
                title={row.title}
                sub={row.sub}
                amount={row.amount}
                titleWeight={row.strong ? '600' : '500'}
                chevron
                onPress={() => act(row.action)}
              />
            ))}
          </RowGroup>
        </Section>

        <Text style={caption}>{FOOTER_NOTE}</Text>
      </ScreenBody>

      {open !== null ? (
        <ExplanationSheet
          visible
          id={open.id}
          panel={open.panel}
          periodText={model.periodText}
          today={model.today}
          total={model.panels[open.id]?.total ?? null}
          percent={model.panels[open.id]?.percent ?? null}
          categoryName={model.categoryName}
          onClose={closePanel}
          onDrill={(query) => {
            closePanel();
            // A top-three line drills into one category; the list is named after it (brief §5.7).
            const id = query.categoryIds?.[0];
            navigation.navigate('DrillList', { query, title: id === undefined ? MONEY_SPENT : model.categoryName(id) });
          }}
          onRetry={open.failed ? () => void openPanel(open.id) : undefined}
        />
      ) : null}
    </>
  );
}

/** The month chips (prototype 264-269, 3393): 48 dp pills in one scrolling line, the shown month filled and bold. */
function MonthChips({
  chips,
  selected,
  onPick,
}: {
  chips: readonly MonthChip[];
  /** The key of the month the route asks for. */
  selected: string | undefined;
  onPick: (month: MonthKey) => void;
}) {
  const { colors, type, space } = useTheme();
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={PERIOD_GROUP}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space[8] }}>
        {chips.map((chip) => {
          const checked = chip.key === selected;
          return (
            <Pressable
              key={chip.key}
              accessibilityRole="radio"
              accessibilityLabel={chip.label}
              accessibilityState={{ checked }}
              onPress={() => {
                if (!checked) onPick(chip.month);
              }}
              style={[
                styles.chip,
                {
                  paddingHorizontal: space[16],
                  borderColor: checked ? colors.acc600 : colors.border,
                  backgroundColor: checked ? colors.acc100 : colors.surface,
                },
              ]}
            >
              {({ pressed }) => (
                <>
                  <PressOverlay pressed={pressed} radius={radiusFull} />
                  <Text
                    style={{
                      color: checked ? colors.acc600 : colors.n600,
                      fontSize: type.caption.size,
                      lineHeight: type.caption.lineHeight,
                      fontWeight: checked ? '600' : '500',
                    }}
                  >
                    {chip.label}
                  </Text>
                </>
              )}
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

/** The loading shape: the hero, the chips, the first bars and the must-pay rows. */
function WhereItGoesSkeleton() {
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
      {bar('55%', 18)}
      {bar('30%', 42)}
      {bar('90%', 44)}
      {bar('100%', 48)}
      {bar('100%', 168)}
      {bar('100%', 112)}
    </View>
  );
}

const styles = StyleSheet.create({
  target: { minHeight: 48 },
  heroLine: { flexDirection: 'row', alignItems: 'center' },
  hero: { fontWeight: '600', letterSpacing: -0.5, fontVariant: ['tabular-nums'] },
  chip: { minHeight: 48, borderWidth: 1, borderRadius: radiusFull, alignItems: 'center', justifyContent: 'center' },
});
