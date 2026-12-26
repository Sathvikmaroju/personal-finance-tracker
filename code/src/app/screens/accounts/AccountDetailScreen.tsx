import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { Button } from '../../components/Button';
import { EmptyState } from '../../components/EmptyState';
import { InlineAlert } from '../../components/InlineAlert';
import { TransactionRow } from '../../components/TransactionRow';
import type { HomeStackParamList } from '../../navigation/routes';
import { useBottomClearance } from '../../navigation/TabBarHeight';
import { useReloadOnWrite, useServices } from '../../ServicesContext';
import { useTheme } from '../../theme/ThemeProvider';
import { ARCHIVED_BANNER, buildAccountDetailModel, type AccountDetailModel } from '../../viewmodels/accountDetailModel';

/** Route `AccountDetail { accountId }` of the Home stack (S-12). The title is the account name, set once it loads. */
type Props = {
  navigation: Pick<NativeStackNavigationProp<HomeStackParamList, 'AccountDetail'>, 'navigate' | 'addListener' | 'setOptions' | 'isFocused'>;
  route: { params: { accountId: string } };
};

/** The tab bar (66) plus the Add button's 56 and its 16 margin (brief §2.3, FX-25): the FAB never covers the last button. */

/**
 * S-12: the balance, the last 12 entries (no running balance, G-61), "See all in Transactions", and "Archive or
 * rename". An archived account is read-only: a banner and "Bring this account back" (BD-48). Reloads on focus only when
 * something was written since the last read (`dataVersion`), so a return is quiet. A failed read shows an inline error
 * with Retry; nothing here throws.
 */
export function AccountDetailScreen({ navigation, route }: Props) {
  const { accountId } = route.params;
  const { accounts, transactionQuery, categories, preferences, clock } = useServices();
  const { colors, type, space, radius } = useTheme();
  const bottomClearance = useBottomClearance();
  const [model, setModel] = useState<AccountDetailModel | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  /** The `canonical_version` the screen was read at: a return reloads only when it has moved. */
  const loadedVersion = useRef<number | null>(null);
  const loading = useRef(false);
  /** A newer load makes every older answer stale: two quick writes never let the older read land last. */
  const generation = useRef(0);

  const load = useCallback(async () => {
    const mine = ++generation.current;
    loading.current = true;
    try {
      // Read before the data, so a write that lands mid-load leaves the stored version behind and the next return reloads.
      const version = await transactionQuery.dataVersion();
      const [list, page, categoryList, prefs] = await Promise.all([
        accounts.listWithBalances(true),
        // One read: the first page holds the newest rows (the model keeps 12) and the payee names their titles need.
        transactionQuery.list({ accountId, period: 'all' }),
        categories.list({ includeSystem: true }),
        preferences.get(),
      ]);
      if (mine !== generation.current) return;
      const found = list.find(({ account }) => account.id === accountId);
      if (found === undefined) throw new Error('account not found');
      const next = buildAccountDetailModel(found.account, found.balance, page.rows, {
        accounts: new Map(list.map(({ account }) => [account.id, account] as const)),
        categories: new Map(categoryList.map((c) => [c.id, c] as const)),
        payeeNames: page.payeeNames,
        parentOf: page.parentOf,
        refunds: page.refunds,
        hideAll: prefs.hideAll,
        showNotes: prefs.showNotes,
        today: clock.today(),
      });
      loadedVersion.current = version;
      setModel(next);
      setLoadFailed(false);
      navigation.setOptions({ title: next.title });
    } catch {
      // The cause is a storage failure; the user gets plain words and Retry (doc 18 section 5), never an exception.
      if (mine === generation.current) setLoadFailed(true);
    } finally {
      if (mine === generation.current) loading.current = false;
    }
  }, [accounts, transactionQuery, categories, preferences, clock, accountId, navigation]);

  useEffect(() => {
    void load();
    return navigation.addListener('focus', () => {
      if (loading.current) return;
      void (async () => {
        try {
          // Nothing written since the read (and no failure on screen): keep what is shown.
          if (loadedVersion.current === null || (await transactionQuery.dataVersion()) !== loadedVersion.current) await load();
        } catch {
          // The version could not be read: what is on screen stays.
        }
      })();
    });
  }, [load, navigation, transactionQuery]);

  useReloadOnWrite(navigation, () => void load());

  const bringBack = useCallback(async () => {
    setNotice(null);
    const result = await accounts.unarchive(accountId);
    if (!result.ok) {
      setNotice(result.error.message);
      return;
    }
    await load();
  }, [accounts, accountId, load]);

  if (loadFailed) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg }} accessibilityLiveRegion="assertive">
        <EmptyState variant="plain" message="This account could not be loaded." actionLabel="Retry" onAction={() => void load()} />
      </View>
    );
  }
  if (model === null) return <View style={{ flex: 1, backgroundColor: colors.bg }} />;

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.bg }}
      contentContainerStyle={{ paddingVertical: space[16], paddingBottom: bottomClearance + space[16], gap: space[24] }}
    >
      <View style={{ paddingHorizontal: space[16], gap: space[16] }}>
        {model.archived ? (
          <View style={{ backgroundColor: colors.sunken, borderRadius: radius.md, padding: space[12] }}>
            <Text style={{ color: colors.n800, fontSize: type.body.size, lineHeight: type.body.lineHeight }}>{ARCHIVED_BANNER}</Text>
          </View>
        ) : null}
        {notice !== null ? <InlineAlert>{notice}</InlineAlert> : null}
        <View style={{ gap: space[4] }}>
          <Text style={{ color: colors.n600, fontSize: type.caption.size, lineHeight: type.caption.lineHeight }}>{model.heroLabel}</Text>
          <Text
            accessibilityLabel={model.heroSpoken}
            style={{
              color: colors.n900,
              fontSize: type.hero.size,
              lineHeight: type.hero.lineHeight,
              fontWeight: '600',
              letterSpacing: -0.4,
              fontVariant: ['tabular-nums'],
            }}
          >
            {model.heroValue}
          </Text>
        </View>
      </View>

      <View style={{ gap: space[12] }}>
        <Text
          accessibilityRole="header"
          style={{
            paddingHorizontal: space[16],
            color: colors.n600,
            fontSize: type.caption.size,
            lineHeight: type.caption.lineHeight,
            fontWeight: '600',
            letterSpacing: 0.5,
            textTransform: 'uppercase',
          }}
        >
          Recent activity
        </Text>
        <View>
          {model.rows.map((row, i) => (
            <TransactionRow
              key={row.id}
              row={row}
              first={i === 0}
              last={i === model.rows.length - 1}
              onPress={(id) => navigation.navigate('TransactionDetail', { id })}
            />
          ))}
        </View>
      </View>

      <View style={{ paddingHorizontal: space[16], gap: space[12] }}>
        <Button
          label="See all in Transactions"
          variant="secondary"
          onPress={() => navigation.navigate('TransactionList', { filter: { period: 'all', accountId } })}
        />
        {model.archived ? <Button label="Bring this account back" onPress={() => void bringBack()} /> : null}
        <Button label="Archive or rename" variant="secondary" onPress={() => navigation.navigate('AccountEditor', { accountId })} />
      </View>
    </ScrollView>
  );
}
