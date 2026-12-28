import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { Banner } from '../../components/Banner';
import { EmptyState } from '../../components/EmptyState';
import { Row, RowGroup } from '../../components/RowGroup';
import { Intro, LOAD_FAILED, ScreenBody, Section } from '../../components/ScreenParts';
import type { ReportsStackParamList } from '../../navigation/routes';
import { useReloadOnWrite, useServices } from '../../ServicesContext';
import { useTheme } from '../../theme/ThemeProvider';
import {
  buildHubModel,
  HUB_CHECK_ACTION,
  HUB_FILL_IN_BODY,
  HUB_FILL_IN_TITLE,
  HUB_GAPS_BODY,
  HUB_GAPS_TITLE,
  HUB_INTRO,
  HUB_LIMITS_TITLE,
  HUB_OVERVIEW_TITLE,
  HUB_SECTION,
  type HubModel,
} from '../../viewmodels/reportsHubModel';
import { useReloadOnFocus } from '../../useReloadOnFocus';
import { SKELETON_DELAY_MS } from '../../viewmodels/screenState';

/** Route `ReportsHub` (S-15), the Reports tab root. */
type Props = {
  navigation: Pick<NativeStackNavigationProp<ReportsStackParamList, 'ReportsHub'>, 'navigate' | 'addListener' | 'isFocused'>;
};

/**
 * S-15 Reports hub: the intro, the reliability slot, the "fill in" banner and the Overview and Limits rows. It reads again after a
 * write, and on a focus only when there is a reason (`useReloadOnFocus`). A failed read shows Error with Retry and drops the old figure. Nothing here throws.
 */
export function ReportsHubScreen({ navigation }: Props) {
  const { reports } = useServices();
  const [model, setModel] = useState<HubModel | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [showSkeleton, setShowSkeleton] = useState(false);

  const load = useCallback(async (isLatest: () => boolean) => {
    try {
      const report = await reports.hub();
      if (!isLatest()) return false;
      setModel(buildHubModel(report));
      setLoadFailed(false);
      return true;
    } catch {
      // An unstable read or a storage failure: plain words and Retry, never the cause (doc 20 §3).
      if (!isLatest()) return false;
      setModel(null);
      setLoadFailed(true);
      return false;
    }
  }, [reports]);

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
  if (model === null) return showSkeleton ? <HubSkeleton /> : null;

  return (
    <ScreenBody>
      <Intro>{HUB_INTRO}</Intro>
      {model.reliability?.kind === 'gaps' ? (
        <Banner
          tone="attention"
          title={HUB_GAPS_TITLE}
          body={HUB_GAPS_BODY}
          actionLabel={HUB_CHECK_ACTION}
          onAction={() => navigation.navigate('Accounts')}
        />
      ) : null}
      {model.reliability?.kind === 'note' ? <Intro>{model.reliability.text}</Intro> : null}
      {model.showFillIn ? <Banner tone="info" title={HUB_FILL_IN_TITLE} body={HUB_FILL_IN_BODY} /> : null}
      <Section title={HUB_SECTION}>
        <RowGroup>
          <Row
            title={HUB_OVERVIEW_TITLE}
            sub={model.overviewSub ?? undefined}
            chevron
            onPress={() => navigation.navigate('Overview', { month: { month: model.monthKey } })}
          />
          <Row title={HUB_LIMITS_TITLE} sub={model.limitsSub} chevron onPress={() => navigation.navigate('LimitsReport')} />
        </RowGroup>
      </Section>
    </ScreenBody>
  );
}

/** The loading shape: the intro, the section label and the rows. */
function HubSkeleton() {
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
      {bar('90%', 22)}
      {bar('25%', 18)}
      {bar('100%', 112)}
    </View>
  );
}
