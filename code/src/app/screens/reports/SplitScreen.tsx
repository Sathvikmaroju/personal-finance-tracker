import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { MonthKey } from '../../../domain/reports';
import { CategoryBar } from '../../components/CategoryBar';
import { EmptyState } from '../../components/EmptyState';
import { LOAD_FAILED, ScreenBody, Section } from '../../components/ScreenParts';
import type { ReportRoutes } from '../../navigation/routes';
import { useReloadOnWrite, useServices } from '../../ServicesContext';
import { useTheme } from '../../theme/ThemeProvider';
import { useReloadOnFocus } from '../../useReloadOnFocus';
import { CATEGORY_CAPTION } from '../../viewmodels/overviewModel';
import { SKELETON_DELAY_MS } from '../../viewmodels/screenState';
import { buildSplitModel, CATEGORIES, type SplitModel } from '../../viewmodels/whereItGoesModel';

/** Route `Split { month, essential }`: the Must-pay or the Flexible page (brief §5.5). */
type Props = {
  route: { params: { month: MonthKey; essential: boolean } };
  navigation: Pick<NativeStackNavigationProp<ReportRoutes, 'Split'>, 'navigate' | 'addListener' | 'isFocused'>;
};

/**
 * One group of categories in one month; each row opens its category. No stacked bar and no toggle (G-54). It reads after
 * a write, and on a focus when the data or the date has moved; a failed read shows Error with Retry and drops the old
 * figures. Nothing here throws.
 */
export function SplitScreen({ route, navigation }: Props) {
  const { month, essential } = route.params;
  const { reports, categories, clock } = useServices();
  const { colors, type, space } = useTheme();
  const [model, setModel] = useState<SplitModel | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [showSkeleton, setShowSkeleton] = useState(false);

  const load = useCallback(async (isLatest: () => boolean) => {
    try {
      const [report, list] = await Promise.all([reports.split(month, essential), categories.list({ includeSystem: true })]);
      if (!isLatest()) return false;
      setModel(buildSplitModel(report, list, clock.today()));
      setLoadFailed(false);
      return true;
    } catch {
      // An unstable read or a storage failure: plain words and Retry, never the cause (doc 20 §3).
      if (!isLatest()) return false;
      setModel(null);
      setLoadFailed(true);
      return false;
    }
  }, [reports, categories, clock, month, essential]);

  const reload = useReloadOnFocus(navigation, load);
  useReloadOnWrite(navigation, () => void reload());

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
  if (model === null) return showSkeleton ? <SplitSkeleton /> : null;

  const note = { color: colors.n600, fontSize: type.body.size, lineHeight: type.body.lineHeight } as const;
  const caption = { color: colors.n600, fontSize: type.caption.size, lineHeight: type.caption.lineHeight } as const;

  return (
    <ScreenBody>
      <View style={{ gap: space[4] }}>
        <Text style={caption}>{model.hero.label}</Text>
        <Text
          maxFontSizeMultiplier={1.5}
          style={[styles.hero, { color: colors.n900, fontSize: type.hero.size, lineHeight: type.hero.lineHeight }]}
        >
          {model.hero.value}
        </Text>
        <Text style={note}>{model.hero.note}</Text>
      </View>

      <Section title={CATEGORIES}>
        {model.emptyText !== null ? (
          <EmptyState message={model.emptyText} />
        ) : (
          <>
            <Text style={caption}>{CATEGORY_CAPTION}</Text>
            {model.noShares !== null ? <Text style={note}>{model.noShares}</Text> : null}
            <View style={{ gap: space[16] }}>
              {model.bars.map((bar) => (
                <CategoryBar
                  key={bar.categoryId}
                  name={bar.name}
                  sub={bar.sub}
                  amountText={bar.amountText}
                  widthRatio={bar.widthRatio}
                  hatched={false}
                  note={bar.note}
                  onPress={() => navigation.navigate('CategoryReport', { month, categoryId: bar.categoryId })}
                />
              ))}
            </View>
          </>
        )}
      </Section>
    </ScreenBody>
  );
}

/** The loading shape: the hero, its note and the first bars. */
function SplitSkeleton() {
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
      {bar('90%', 44)}
      {bar('35%', 18)}
      {bar('100%', 168)}
    </View>
  );
}

const styles = StyleSheet.create({
  hero: { fontWeight: '600', letterSpacing: -0.5, fontVariant: ['tabular-nums'] },
});
