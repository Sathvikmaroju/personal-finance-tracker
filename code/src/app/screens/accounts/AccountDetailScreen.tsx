import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, ScrollView, Text, View, type HostInstance } from 'react-native';
import { storageError } from '../../../domain/errors';
import { Button } from '../../components/Button';
import { EmptyState } from '../../components/EmptyState';
import { InlineAlert } from '../../components/InlineAlert';
import { LoadingSkeleton } from '../../components/LoadingSkeleton';
import { Row, RowGroup } from '../../components/RowGroup';
import { useToast } from '../../components/ToastHost';
import { TransactionRow } from '../../components/TransactionRow';
import type { SharedRoutes } from '../../navigation/routes';
import { useBottomClearance } from '../../navigation/TabBarHeight';
import { useReloadOnWrite, useServices } from '../../ServicesContext';
import { useTheme } from '../../theme/ThemeProvider';
import { ARCHIVED_BANNER, buildAccountDetailModel, type AccountDetailModel } from '../../viewmodels/accountDetailModel';
import { BalanceCheckSheet } from './BalanceCheckSheet';

/** Route `AccountDetail { accountId }` of the Home stack (S-12). The title is the account name, set once it loads. */
type Props = {
  navigation: Pick<NativeStackNavigationProp<SharedRoutes<'AccountDetail'>, 'AccountDetail'>, 'navigate' | 'addListener' | 'setOptions' | 'isFocused'>;
  route: { params: { accountId: string } };
};

/** The tab bar (66) plus the Add button's 56 and its 16 margin (brief §2.3, FX-25): the FAB never covers the last button. */

/**
 * S-12: the balance and its last check, "Check this balance", "Undo this fix" while the latest check is a fix (BD-58),
 * the last 12 entries (no running balance, G-61), "See all in Transactions", and "Archive or rename". An archived
 * account is read-only: a banner and "Bring this account back" (BD-48). Reloads on focus only when something was
 * written since the last read (`dataVersion`), so a return is quiet. A failed read shows an inline error with Retry;
 * nothing here throws.
 */
export function AccountDetailScreen({ navigation, route }: Props) {
  const { accountId } = route.params;
  const { accounts, transactionQuery, categories, preferences, balanceChecks, commitments, clock } = useServices();
  const toast = useToast();
  const { colors, type, space, radius } = useTheme();
  const bottomClearance = useBottomClearance();
  const [model, setModel] = useState<AccountDetailModel | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  /** A card's "Payment due day" row (4088); null for any other account. */
  const [due, setDue] = useState<{ amount?: string; sub: string } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  /** `opening` keys the check sheet, so each opening starts empty; 0 means it was never opened. */
  const [sheet, setSheet] = useState({ visible: false, opening: 0 });
  const checkButton = useRef<HostInstance>(null);
  const undoing = useRef(false);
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
      const [list, page, categoryList, prefs, lastChecks] = await Promise.all([
        accounts.listWithBalances(true),
        // One read: the first page holds the newest rows (the model keeps 12) and the payee names their titles need.
        transactionQuery.list({ accountId, period: 'all' }),
        categories.list({ includeSystem: true }),
        preferences.get(),
        // Not `prepare`: it refuses an archived account, whose note still shows.
        balanceChecks.lastChecks(),
      ]);
      if (mine !== generation.current) return;
      const found = list.find(({ account }) => account.id === accountId);
      if (found === undefined) throw new Error('account not found');
      const context = {
        accounts: new Map(list.map(({ account }) => [account.id, account] as const)),
        categories: new Map(categoryList.map((c) => [c.id, c] as const)),
        payeeNames: page.payeeNames,
        parentOf: page.parentOf,
        refunds: page.refunds,
        hideAll: prefs.hideAll,
        showNotes: prefs.showNotes,
        today: clock.today(),
      };
      const next = buildAccountDetailModel(found.account, found.balance, page.rows, context, lastChecks.get(accountId) ?? null);
      const { subtype, dueDay } = found.account;
      let nextDue: { amount?: string; sub: string } | null = null;
      if (subtype === 'card') {
        // A bill that moves money to the card is counted in place of the card's own due (PL5-6, OQ5-7).
        const paidByBill = (await commitments.list()).some(
          ({ commitment: c }) => c.isActive && c.kind === 'move' && c.toAccountId === accountId,
        );
        if (mine !== generation.current) return;
        nextDue = {
          amount: dueDay === null ? undefined : `Day ${dueDay}`,
          sub: paidByBill
            ? 'A regular bill moves money to this card, so Left to spend counts that instead'
            : 'Counted in Left to spend on this day each month',
        };
      }
      setDue(nextDue);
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
  }, [accounts, transactionQuery, categories, preferences, balanceChecks, commitments, clock, accountId, navigation]);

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

  const undoFix = useCallback(
    async (checkId: string) => {
      if (undoing.current) return;
      undoing.current = true;
      setNotice(null);
      let undone = false;
      try {
        const result = await balanceChecks.undo(checkId);
        undone = result.ok;
        if (result.ok) toast.show('Fix undone');
        else setNotice(result.error.message);
      } catch {
        setNotice(storageError('write_failed').message);
      }
      // Also after a refusal: it means the screen is out of date.
      await load();
      // The Undo button is gone after a successful undo, so screen-reader focus would be lost with it (doc 25 §8).
      if (undone && checkButton.current) AccessibilityInfo.sendAccessibilityEvent(checkButton.current, 'focus');
      undoing.current = false;
    },
    [balanceChecks, toast, load],
  );

  if (loadFailed) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg }} accessibilityLiveRegion="assertive">
        <EmptyState variant="plain" message="This account could not be loaded." actionLabel="Retry" onAction={() => void load()} />
      </View>
    );
  }
  if (model === null) return <LoadingSkeleton bars={[['30%', 18], ['55%', 42], ['100%', 48], ['100%', 64], ['100%', 64]]} />;

  const { undoCheckId } = model;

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
            {model.heroValue}
          </Text>
          <Text style={{ color: colors.n600, fontSize: type.caption.size, lineHeight: type.caption.lineHeight }}>{model.checkNote}</Text>
        </View>
      </View>

      {due !== null ? (
        <View style={{ paddingHorizontal: space[16] }}>
          <RowGroup>
            <Row
              title="Payment due day"
              sub={due.sub}
              amount={due.amount}
              chevron={!model.archived}
              onPress={model.archived ? undefined : () => navigation.navigate('AccountEditor', { accountId })}
            />
          </RowGroup>
        </View>
      ) : null}

      {model.canCheck ? (
        <View style={{ paddingHorizontal: space[16], gap: space[12] }}>
          <Button
            label="Check this balance"
            buttonRef={checkButton}
            onPress={() => {
              setNotice(null);
              setSheet((s) => ({ visible: true, opening: s.opening + 1 }));
            }}
          />
          {undoCheckId !== null ? <Button label="Undo this fix" variant="secondary" onPress={() => void undoFix(undoCheckId)} /> : null}
        </View>
      ) : null}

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

      {sheet.opening > 0 ? (
        <BalanceCheckSheet
          key={sheet.opening}
          visible={sheet.visible}
          accountId={accountId}
          returnFocusTo={checkButton}
          onClose={() => setSheet((s) => ({ ...s, visible: false }))}
          onDone={() => void load()}
        />
      ) : null}
    </ScrollView>
  );
}
