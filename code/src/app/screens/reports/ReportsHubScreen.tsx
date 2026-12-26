import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { EmptyState } from '../../components/EmptyState';
import { PressOverlay } from '../../components/PressOverlay';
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
  HUB_OVERVIEW_TITLE,
  HUB_SECTION,
  type HubModel,
} from '../../viewmodels/reportsHubModel';
import { SKELETON_DELAY_MS } from '../../viewmodels/screenState';

/**
 * `Accounts` is not yet on the Reports stack in `routes.ts`: Task 25 adds it there (brief §4). Only the "gaps" banner
 * opens it, and that is held behind G-40.
 */
type Routes = ReportsStackParamList & { Accounts: undefined };

/** Route `ReportsHub` (S-15), the Reports tab root. */
type Props = {
  navigation: Pick<NativeStackNavigationProp<Routes, 'ReportsHub'>, 'navigate' | 'addListener' | 'isFocused'>;
};

/**
 * S-15 Reports hub: the intro, the reliability slot, the "fill in" banner and the Overview row. It reads again on every
 * focus and after a write. A failed read shows Error with Retry and drops the old figure. Nothing here throws.
 */
export function ReportsHubScreen({ navigation }: Props) {
  const { reports } = useServices();
  const [model, setModel] = useState<HubModel | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [showSkeleton, setShowSkeleton] = useState(false);
  /** A newer load makes every older answer stale, a late failure included. */
  const generation = useRef(0);

  const load = useCallback(async () => {
    const mine = ++generation.current;
    try {
      const report = await reports.hub();
      if (mine !== generation.current) return;
      setModel(buildHubModel(report));
      setLoadFailed(false);
    } catch {
      // An unstable read or a storage failure: plain words and Retry, never the cause (doc 20 §3).
      if (mine !== generation.current) return;
      setModel(null);
      setLoadFailed(true);
    }
  }, [reports]);

  useEffect(() => {
    void load();
    return navigation.addListener('focus', () => void load());
  }, [load, navigation]);

  useReloadOnWrite(navigation, () => void load());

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
          <EmptyState variant="plain" message={LOAD_FAILED} actionLabel="Retry" onAction={() => void load()} />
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
            onPress={() => navigation.navigate('Overview', { month: 'this' })}
          />
        </RowGroup>
      </Section>
    </ScreenBody>
  );
}

type BannerProps = {
  tone: 'info' | 'attention';
  title: string;
  body: string;
  actionLabel?: string;
  onAction?: () => void;
};

/** The hub banner (prototype 519-529): title, body and at most one underlined action. */
function Banner({ tone, title, body, actionLabel, onAction }: BannerProps) {
  const { colors, type, space, radius } = useTheme();
  const ink = tone === 'attention' ? colors.att : colors.info;
  return (
    <View
      style={{
        backgroundColor: tone === 'attention' ? colors.attBg : colors.infoBg,
        borderRadius: radius.md,
        paddingVertical: space[12],
        paddingHorizontal: space[16],
        gap: space[8],
      }}
    >
      <Text style={{ color: ink, fontSize: type.body.size, lineHeight: type.body.lineHeight, fontWeight: '500' }}>{title}</Text>
      <Text style={{ color: ink, fontSize: type.caption.size, lineHeight: type.caption.lineHeight }}>{body}</Text>
      {actionLabel !== undefined && onAction !== undefined ? (
        <Pressable
          accessibilityRole="button"
          onPress={onAction}
          style={{ alignSelf: 'flex-start', minHeight: 48, justifyContent: 'center' }}
        >
          {({ pressed }) => (
            <>
              <PressOverlay pressed={pressed} />
              <Text
                style={{
                  color: ink,
                  fontSize: type.body.size,
                  lineHeight: type.body.lineHeight,
                  fontWeight: '600',
                  textDecorationLine: 'underline',
                }}
              >
                {actionLabel}
              </Text>
            </>
          )}
        </Pressable>
      ) : null}
    </View>
  );
}

/** The loading shape: the intro, the section label and the one row. */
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
      {bar('100%', 56)}
    </View>
  );
}
