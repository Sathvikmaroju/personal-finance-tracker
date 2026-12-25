import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { EmptyState } from '../../components/EmptyState';
import { PressOverlay } from '../../components/PressOverlay';
import type { HomeStackParamList } from '../../navigation/routes';
import { useBottomClearance } from '../../navigation/TabBarHeight';
import { useReloadOnWrite, useServices } from '../../ServicesContext';
import { useTheme } from '../../theme/ThemeProvider';
import {
  buildHomeModel,
  HOME_FIRST_USE_ACTION,
  HOME_FIRST_USE_MESSAGE,
  HOME_NO_ACCOUNTS_ACTION,
  type HomeModel,
} from '../../viewmodels/homeModel';
import { useAddSheet } from '../add/AddSheetHost';

/** Route `Home` of the Home stack (S-01, BD-38, no params). Register it as the stack root. */
type Props = {
  navigation: Pick<NativeStackNavigationProp<HomeStackParamList, 'Home'>, 'navigate' | 'addListener' | 'isFocused'>;
};

/** Brief S-01 and doc 18 section 4: a skeleton shows only when the load takes longer than this. */
const SKELETON_DELAY_MS = 300;
/** The tab bar (66) plus the Add button's 56 and its 16 margin (brief 2.3): the FAB never covers the last block. */

/**
 * S-01 Home: the date line, Money available, and the Owed line (two buttons that open Accounts), then the first-use
 * card or the no-accounts card. Left to spend, Spent this month, the insight and the reliability line are not built
 * (BD-38). Reloads on focus only when something was written (`dataVersion`). A failed read shows an inline error with
 * Retry. Nothing here throws.
 */
export function HomeScreen({ navigation }: Props) {
  const { accounts, transactionQuery, preferences, clock } = useServices();
  const { colors, type, space, radius } = useTheme();
  const bottomClearance = useBottomClearance();
  const addSheet = useAddSheet();
  const [model, setModel] = useState<HomeModel | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [showSkeleton, setShowSkeleton] = useState(false);
  const loadedVersion = useRef<number | null>(null);
  const loading = useRef(false);
  /** A newer load makes every older answer stale: two quick writes never let the older read land last. */
  const generation = useRef(0);

  const load = useCallback(async () => {
    const mine = ++generation.current;
    loading.current = true;
    try {
      // Read the version first: a write that lands mid-load leaves it behind, so the next focus reloads.
      const version = await transactionQuery.dataVersion();
      // The count needs no balances; the totals read them once, inside summary.
      const [listed, summary, hasEntries, prefs] = await Promise.all([
        accounts.listUser(false),
        accounts.summary(),
        transactionQuery.hasAny(),
        preferences.get(),
      ]);
      if (mine !== generation.current) return;
      setModel(
        buildHomeModel({
          summary,
          accountCount: listed.length,
          entryCount: hasEntries ? 1 : 0,
          today: clock.today(),
          monthStartDay: prefs.monthStartDay,
        }),
      );
      loadedVersion.current = version;
      setLoadFailed(false);
    } catch {
      // The cause is a storage failure; the user gets plain words and Retry (doc 18 section 5).
      if (mine === generation.current) setLoadFailed(true);
    } finally {
      if (mine === generation.current) loading.current = false;
    }
  }, [accounts, transactionQuery, preferences, clock]);

  useEffect(() => {
    void load();
    return navigation.addListener('focus', () => {
      if (loading.current) return;
      void (async () => {
        try {
          if (loadedVersion.current === null || (await transactionQuery.dataVersion()) !== loadedVersion.current) await load();
        } catch {
          // The version could not be read: what is on screen stays.
        }
      })();
    });
  }, [load, navigation, transactionQuery]);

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
      <View style={{ flex: 1, backgroundColor: colors.bg }} accessibilityLiveRegion="assertive">
        <EmptyState variant="plain" message="Home could not be loaded." actionLabel="Retry" onAction={() => void load()} />
      </View>
    );
  }
  if (model === null) return showSkeleton ? <HomeSkeleton /> : null;

  const openAccounts = () => navigation.navigate('Accounts');

  return (
    <ScrollView
      testID="home-scroll"
      style={{ flex: 1, backgroundColor: colors.bg }}
      contentContainerStyle={{ padding: space[16], paddingBottom: bottomClearance + space[16], gap: space[24] }}
    >
      {model.state === 'noAccounts' ? (
        <EmptyState
          message="Add an account to see your money."
          actionLabel={HOME_NO_ACCOUNTS_ACTION}
          onAction={() => navigation.navigate('AccountEditor')}
        />
      ) : (
        <View>
          <Text style={{ color: colors.n600, fontSize: type.caption.size, lineHeight: type.caption.lineHeight }}>
            Money available
          </Text>
          <Text style={{ color: colors.n500, fontSize: type.micro.size, lineHeight: type.micro.lineHeight, fontWeight: '500' }}>
            {model.dateLine}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={model.heroLabel}
            onPress={openAccounts}
            style={{ minHeight: 48, justifyContent: 'center', borderRadius: radius.md, marginTop: space[8] }}
          >
            {({ pressed }) => (
              <>
                <PressOverlay pressed={pressed} radius={radius.md} />
                <Text
                  style={{
                    color: colors.n900,
                    fontSize: type.display.size,
                    lineHeight: type.display.lineHeight,
                    fontWeight: '600',
                    letterSpacing: -0.5,
                    fontVariant: ['tabular-nums'],
                  }}
                >
                  {model.hero}
                </Text>
              </>
            )}
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={model.owedLabel}
            onPress={openAccounts}
            style={{ minHeight: 48, justifyContent: 'center', borderRadius: radius.md }}
          >
            {({ pressed }) => (
              <>
                <PressOverlay pressed={pressed} radius={radius.md} />
                <Text style={{ color: colors.n800, fontSize: type.body.size, lineHeight: type.body.lineHeight }}>
                  {model.owedLine}
                </Text>
              </>
            )}
          </Pressable>
        </View>
      )}

      {model.state === 'firstUse' ? (
        <EmptyState message={HOME_FIRST_USE_MESSAGE} actionLabel={HOME_FIRST_USE_ACTION} onAction={() => addSheet.open()} />
      ) : null}
    </ScrollView>
  );
}

/** The loading shape of the screen: the label, the hero and the Owed line, so nothing shifts when the data arrives. */
function HomeSkeleton() {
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
      {bar('30%', 18)}
      {bar('55%', 46)}
      {bar('40%', 22)}
    </View>
  );
}
