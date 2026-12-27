import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import type { AccountId } from '../../../domain/entities';
import { EmptyState } from '../../components/EmptyState';
import { Icon } from '../../components/Icon';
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
 * S-01 Home: the date line, Money available and the Owed line (two buttons that open Accounts), the reliability line
 * and its prompt (nothing while G-40 has no rule), the Spent this month card (opens Overview), then the first-use card.
 * With no accounts, only the card that adds one. Left to spend and the insight are not built (PL4-3, G-38).
 * Reloads on focus and on a write, only when something was written. A failed read shows an inline error with Retry,
 * never an older figure. Nothing here throws.
 */
export function HomeScreen({ navigation }: Props) {
  const { accounts, transactionQuery, reports, clock } = useServices();
  const { colors, type, space, radius } = useTheme();
  const bottomClearance = useBottomClearance();
  const addSheet = useAddSheet();
  const [model, setModel] = useState<HomeModel | null>(null);
  /** The accounts the balance-check prompt covers: the listed asset accounts (T-68). */
  const assetIds = useRef<AccountId[]>([]);
  /** Presses of the prompt: a load that began before one still asks for the prompt. */
  const promptPresses = useRef(0);
  const [loadFailed, setLoadFailed] = useState(false);
  const [showSkeleton, setShowSkeleton] = useState(false);
  const loadedVersion = useRef<number | null>(null);
  const loading = useRef(false);
  /** A newer load makes every older answer stale: two quick writes never let the older read land last. */
  const generation = useRef(0);

  const load = useCallback(async () => {
    const mine = ++generation.current;
    loading.current = true;
    const pressesAtStart = promptPresses.current;
    try {
      // Read the version first: a write that lands mid-load leaves it behind, so the next focus reloads.
      const version = await transactionQuery.dataVersion();
      // The count needs no balances; the totals read them once, inside summary.
      const [listed, summary, hasEntries, report] = await Promise.all([
        accounts.listUser(false),
        accounts.summary(),
        transactionQuery.hasAny(),
        reports.home(),
      ]);
      if (mine !== generation.current) return;
      assetIds.current = listed.filter((a) => a.class === 'asset').map((a) => a.id);
      const next = buildHomeModel({
        summary,
        accountCount: listed.length,
        entryCount: hasEntries ? 1 : 0,
        today: clock.today(),
        report,
      });
      const promptPressed = promptPresses.current !== pressesAtStart;
      setModel(promptPressed ? { ...next, showCheckPrompt: false } : next);
      // After a press the next focus reloads, even when this load finished later.
      loadedVersion.current = promptPressed ? null : version;
      setLoadFailed(false);
    } catch {
      // The cause is a storage failure; the user gets plain words and Retry (doc 18 section 5).
      if (mine === generation.current) setLoadFailed(true);
    } finally {
      if (mine === generation.current) loading.current = false;
    }
  }, [accounts, transactionQuery, reports, clock]);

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
  const checkBalance = () => {
    reports.noteHomePrompt(assetIds.current);
    promptPresses.current += 1;
    setModel((m) => m && { ...m, showCheckPrompt: false });
    // The note is not a write, so the next focus must reload to drop the prompt.
    loadedVersion.current = null;
    openAccounts();
  };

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
                  maxFontSizeMultiplier={1.5}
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
          {model.reliabilityLine !== null ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: space[12] }}>
              <Text
                accessibilityLiveRegion="polite"
                style={{ flexShrink: 1, color: colors.n600, fontSize: type.caption.size, lineHeight: type.caption.lineHeight }}
              >
                {model.reliabilityLine}
              </Text>
              {model.showCheckPrompt ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={checkBalance}
                  style={{ minHeight: 48, justifyContent: 'center', borderRadius: radius.sm }}
                >
                  {({ pressed }) => (
                    <>
                      <PressOverlay pressed={pressed} radius={radius.sm} />
                      <Text
                        style={{
                          color: colors.acc600,
                          fontSize: type.caption.size,
                          lineHeight: type.caption.lineHeight,
                          fontWeight: '600',
                        }}
                      >
                        Check a balance
                      </Text>
                    </>
                  )}
                </Pressable>
              ) : null}
            </View>
          ) : null}
        </View>
      )}

      {model.state !== 'noAccounts' ? (
        <SpentCard model={model} onPress={() => navigation.navigate('Overview', { month: 'this' })} />
      ) : null}

      {model.state === 'firstUse' ? (
        <EmptyState message={HOME_FIRST_USE_MESSAGE} actionLabel={HOME_FIRST_USE_ACTION} onAction={() => addSheet.open()} />
      ) : null}
    </ScrollView>
  );
}

/** "Spent this month" (prototype 137-146): one button with the figure, the comparison line and a chevron. */
function SpentCard({ model, onPress }: { model: HomeModel; onPress: () => void }) {
  const { colors, type, space, radius } = useTheme();
  const caption = { color: colors.n600, fontSize: type.caption.size, lineHeight: type.caption.lineHeight };
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={model.spentLabel}
      onPress={onPress}
      style={{
        flexDirection: 'row',
        gap: space[12],
        padding: space[16],
        backgroundColor: colors.surface,
        borderColor: colors.border,
        borderWidth: 1,
        borderRadius: radius.md,
      }}
    >
      {({ pressed }) => (
        <>
          <PressOverlay pressed={pressed} radius={radius.md} />
          <View style={{ flex: 1 }}>
            <Text style={caption}>Spent this month</Text>
            <Text
              style={{
                color: colors.n900,
                fontSize: type.figureMd.size,
                lineHeight: type.figureMd.lineHeight,
                fontWeight: type.figureMd.weight,
                fontVariant: ['tabular-nums'],
                marginTop: space[4],
              }}
            >
              {model.spentLine}
            </Text>
            {model.comparisonLine !== null ? <Text style={[caption, { marginTop: space[4] }]}>{model.comparisonLine}</Text> : null}
          </View>
          <Icon name="chevron_right" size={20} color={colors.n400} strokeWidth={2} />
        </>
      )}
    </Pressable>
  );
}

/**
 * The loading shape of the screen: the label, the hero, the Owed line and the Spent card, so nothing shifts when the
 * data arrives.
 */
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
      <View style={{ height: space[16] }} />
      {bar('100%', 108)}
    </View>
  );
}
