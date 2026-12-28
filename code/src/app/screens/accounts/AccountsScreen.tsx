import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useCallback, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { AccountRow } from '../../components/AccountRow';
import { Button } from '../../components/Button';
import { EmptyState } from '../../components/EmptyState';
import { Row, RowGroup } from '../../components/RowGroup';
import { SwitchRow } from '../../components/SwitchRow';
import type { SharedRoutes } from '../../navigation/routes';
import { useBottomClearance } from '../../navigation/TabBarHeight';
import { useReloadOnWrite, useServices } from '../../ServicesContext';
import { useTheme } from '../../theme/ThemeProvider';
import { buildAccountsModel, type AccountsModel, type AccountsSection } from '../../viewmodels/accountsModel';

/** Route `Accounts` of the Home stack (S-11, title "Accounts", no params). */
type Props = {
  navigation: Pick<NativeStackNavigationProp<SharedRoutes<'Accounts'>, 'Accounts'>, 'navigate' | 'addListener' | 'setOptions' | 'isFocused'>;
};

/** Brief S-01 and doc 18 §4: a skeleton shows only when the load takes longer than this. */
const SKELETON_DELAY_MS = 300;
/** The header slot for the Hide all switch: the title keeps the rest of the width. */
const HEADER_SWITCH_WIDTH = 176;

/** The tab bar (66) plus the Add button's 56 and its 16 margin (brief §2.3, FX-25): the FAB never covers the last row. */

interface Loaded {
  model: AccountsModel;
  hideAll: boolean;
}

/**
 * S-11: Money available, "What you have", "What you owe", "Somewhere else", "Add an account", and the Hide all switch in the
 * header (BD-16). Reloads from the services on every focus, so an account added or edited elsewhere shows on
 * return. A failed read shows an inline error with Retry; a failed Hide all write shows its message and leaves the
 * switch as it was. Nothing here throws.
 */
export function AccountsScreen({ navigation }: Props) {
  const { accounts, preferences, balanceChecks, clock } = useServices();
  const { colors, type, space } = useTheme();
  const bottomClearance = useBottomClearance();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [showSkeleton, setShowSkeleton] = useState(false);

  const load = useCallback(async () => {
    try {
      // One balance read: the totals come from the listed balances, not from a second read.
      const [items, prefs, lastChecks] = await Promise.all([
        accounts.listWithBalances(false),
        preferences.get(),
        balanceChecks.lastChecks(),
      ]);
      const summary = await accounts.summary(items);
      setLoaded({ model: buildAccountsModel(items, summary, prefs.hideAll, lastChecks, clock.today()), hideAll: prefs.hideAll });
      setLoadFailed(false);
    } catch {
      // The cause is a storage failure; the user gets plain words and Retry (doc 18 §5), never an exception.
      setLoadFailed(true);
    }
  }, [accounts, preferences, balanceChecks, clock]);

  useEffect(() => {
    void load();
    return navigation.addListener('focus', () => void load());
  }, [load, navigation]);

  useReloadOnWrite(navigation, () => void load());

  // Skeleton only after 300 ms, and only while the first load has neither finished nor failed.
  const waiting = loaded === null && !loadFailed;
  useEffect(() => {
    if (!waiting) {
      setShowSkeleton(false);
      return undefined;
    }
    const timer = setTimeout(() => setShowSkeleton(true), SKELETON_DELAY_MS);
    return () => clearTimeout(timer);
  }, [waiting]);

  const setHideAll = useCallback(
    async (on: boolean) => {
      setNotice(null);
      const result = await preferences.setHideAll(on);
      if (!result.ok) {
        // The switch shows the stored value, so it stays as it was.
        setNotice(result.error.message);
        return;
      }
      await load();
    },
    [preferences, load],
  );

  const hideAll = loaded?.hideAll;
  useEffect(() => {
    navigation.setOptions({
      headerRight:
        hideAll === undefined || loadFailed
          ? undefined
          : () => (
              <View style={{ width: HEADER_SWITCH_WIDTH }}>
                <SwitchRow title="Hide all" value={hideAll} onValueChange={(on) => void setHideAll(on)} />
              </View>
            ),
    });
  }, [navigation, hideAll, loadFailed, setHideAll]);

  if (loadFailed) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg }} accessibilityLiveRegion="assertive">
        <EmptyState variant="plain" message="Your accounts could not be loaded." actionLabel="Retry" onAction={() => void load()} />
      </View>
    );
  }
  if (loaded === null) {
    return showSkeleton ? <AccountsSkeleton /> : null;
  }
  const { model } = loaded;

  const openAccount = (accountId: string) => navigation.navigate('AccountDetail', { accountId });

  const renderSection = (title: string, section: AccountsSection) => (
    <View style={{ gap: space[12] }}>
      <View style={styles.sectionHead}>
        <Text
          accessibilityRole="header"
          style={{
            flexShrink: 1,
            color: colors.n600,
            fontSize: type.caption.size,
            lineHeight: type.caption.lineHeight,
            fontWeight: '600',
            letterSpacing: 0.5,
            textTransform: 'uppercase',
          }}
        >
          {title}
        </Text>
        <Text
          style={{
            color: colors.n500,
            fontSize: type.caption.size,
            lineHeight: type.caption.lineHeight,
            fontVariant: ['tabular-nums'],
          }}
        >
          {section.total}
        </Text>
      </View>
      <RowGroup>
        {section.rows.map((row) => (
          <AccountRow key={row.id} account={row} onPress={openAccount} />
        ))}
      </RowGroup>
    </View>
  );

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.bg }}
      contentContainerStyle={{ padding: space[16], paddingBottom: bottomClearance + space[16], gap: space[24] }}
    >
      {notice !== null ? (
        <Text
          accessibilityRole="alert"
          style={{ color: colors.crit, fontSize: type.body.size, lineHeight: type.body.lineHeight }}
        >
          {notice}
        </Text>
      ) : null}

      <View style={{ gap: space[4] }}>
        <Text style={{ color: colors.n600, fontSize: type.caption.size, lineHeight: type.caption.lineHeight }}>
          Money available
        </Text>
        <Text
          maxFontSizeMultiplier={1.5}
          style={{
            color: colors.n900,
            fontSize: type.hero.size,
            lineHeight: type.hero.lineHeight,
            fontWeight: '600',
            letterSpacing: -0.4,
            fontVariant: ['tabular-nums'],
          }}
        >
          {model.hero}
        </Text>
        <Text style={{ color: colors.n600, fontSize: type.body.size, lineHeight: type.body.lineHeight }}>
          {model.note}
        </Text>
      </View>

      {model.assets !== null ? renderSection('What you have', model.assets) : null}
      {model.owed !== null ? renderSection('What you owe', model.owed) : null}

      <View style={{ gap: space[12] }}>
        <Text
          accessibilityRole="header"
          style={{
            color: colors.n600,
            fontSize: type.caption.size,
            lineHeight: type.caption.lineHeight,
            fontWeight: '600',
            letterSpacing: 0.5,
            textTransform: 'uppercase',
          }}
        >
          Somewhere else
        </Text>
        {/* EX-06, P1-34: no amount here. There is no total across labels (MT-5). */}
        <RowGroup>
          <Row
            title="Money put somewhere untracked"
            sub="Investments, savings elsewhere"
            chevron
            onPress={() => navigation.navigate('Outside')}
          />
        </RowGroup>
      </View>

      <Button label="Add an account" variant="secondary" onPress={() => navigation.navigate('AccountEditor')} />
    </ScrollView>
  );
}

/** The loading shape of the screen: the hero block and one section, so nothing shifts when the data arrives. */
function AccountsSkeleton() {
  const { colors, space, radius } = useTheme();
  const bar = (width: `${number}%`, height: number) => (
    <View style={{ width, height, borderRadius: radius.sm, backgroundColor: colors.sunken }} />
  );
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel="Loading accounts"
      style={{ flex: 1, backgroundColor: colors.bg, padding: space[16], gap: space[24] }}
    >
      <View style={{ gap: space[8] }}>
        {bar('30%', 18)}
        {bar('55%', 42)}
        {bar('90%', 22)}
      </View>
      <View style={{ gap: space[12] }}>
        {bar('35%', 18)}
        <RowGroup>
          <View style={{ height: 56, backgroundColor: colors.surface }} />
          <View style={{ height: 56, backgroundColor: colors.surface }} />
        </RowGroup>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  sectionHead: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'baseline', gap: 12 },
});
