import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, ScrollView, Text, View } from 'react-native';
import type { TransactionCursor, TransactionFilter, TransactionPage } from '../../../application/transactionQueryService';
import type { Account, Category, Transaction, TransactionId } from '../../../domain/entities';
import { monthKeyOf, periodRange } from '../../../domain/periods';
import { Button } from '../../components/Button';
import { DayHeader } from '../../components/DayHeader';
import { EmptyState } from '../../components/EmptyState';
import { RowGroup } from '../../components/RowGroup';
import { TransactionRow } from '../../components/TransactionRow';
import type { SharedRoutes, TransactionListFilter } from '../../navigation/routes';
import { useBottomClearance } from '../../navigation/TabBarHeight';
import { useReloadOnWrite, useServices } from '../../ServicesContext';
import { clearTransactionFilter, publishTransactionFilter } from '../../state/currentTransactionFilter';
import { useTheme } from '../../theme/ThemeProvider';
import { useReloadOnFocus } from '../../useReloadOnFocus';
import { useFilterState, type FilterState } from '../../viewmodels/filterModel';
import {
  buildListItems,
  emptyCopy,
  isFilteredList,
  summaryLine,
  toQueryFilter,
  type DayItem,
  type RowContext,
  type SummaryItem,
} from '../../viewmodels/transactionListModel';
import { useAddSheet } from '../add/AddSheetHost';
import { FilterBar } from './FilterBar';

/**
 * The Transactions tab root (`Transactions`, no params) and the Home stack's drill-down (`TransactionList { filter }`)
 * (S-07). `route` is absent on the tab root. Each instance holds its own filter, so a drill-down never changes the tab's
 * (FX-01); the search and filter bar (S-10, Task 33) is the list's header.
 */
type Props = {
  navigation: Pick<NativeStackNavigationProp<SharedRoutes<'Transactions' | 'TransactionList'>>, 'navigate' | 'addListener' | 'isFocused'>;
  route?: { params?: { filter?: TransactionListFilter } };
};

const THIS_MONTH: FilterState = { period: 'this' };
const NO_CATEGORIES: ReadonlyMap<string, Category> = new Map();
/** Brief S-01 and doc 18 §4: a skeleton shows only when the load takes longer than this. */
const SKELETON_DELAY_MS = 300;
/** The tab bar (66) plus the Add button's 56 and its 16 margin (brief §2.3, FX-25): the FAB never covers the last row. */
/** Doc 21: a first screen of rows, then small batches, so scrolling stays at 60 fps (BD-27). */
const INITIAL_RENDER = 12;
const RENDER_BATCH = 10;
const WINDOW = 7;

/** The summary line is the one sticky element (prototype 188). The filter bar is the list header and counts as index 0. */
const SUMMARY_STICKY_INDEX = 1;
const stickyIndices = [SUMMARY_STICKY_INDEX];

interface EmptyItem {
  type: 'empty';
  key: 'empty';
}
type ScreenItem = SummaryItem | DayItem | ReturnType<typeof buildListItems>[number] | EmptyItem;

/** Everything one load reads once: nothing in a row calls a service. */
interface Lookups {
  accounts: ReadonlyMap<string, Account>;
  categories: ReadonlyMap<string, Category>;
  hideAll: boolean;
  showNotes: boolean;
  today: string;
}

interface Loaded {
  lookups: Lookups;
  rows: Transaction[];
  payeeNames: Record<TransactionId, string>;
  parentOf: TransactionPage['parentOf'];
  refunds: TransactionPage['refunds'];
  cursor: TransactionCursor | null;
  summary: string | null;
  /** The filter this load read, its month pinned: later pages use it, so a month end cannot shift the bounds. */
  query: TransactionFilter;
}

type Status = 'loading' | 'ready' | 'error';
type More = 'idle' | 'loading' | 'error';

export function TransactionsScreen({ navigation, route }: Props) {
  const { transactionQuery, accounts, categories, preferences, clock } = useServices();
  const { open: openAddSheet } = useAddSheet();
  const { colors, space } = useTheme();
  const bottomClearance = useBottomClearance();
  const controls = useFilterState(route?.params?.filter ?? THIS_MONTH);
  const { filter, clearAll } = controls;
  const [status, setStatus] = useState<Status>('loading');
  const [more, setMore] = useState<More>('idle');
  const [data, setData] = useState<Loaded | null>(null);
  const [showSkeleton, setShowSkeleton] = useState(false);

  // A newer load makes every older answer stale: a filter change or a refocus never shows an old page.
  const generation = useRef(0);
  const loading = useRef(false);
  const paging = useRef(false);
  /** True after a failed page: the list asks for no more by itself until the user presses Retry. */
  const pageFailed = useRef(false);
  const dataRef = useRef<Loaded | null>(null);
  dataRef.current = data;

  const query = useMemo(() => toQueryFilter(filter), [filter]);

  // The export sheet's "Current filter" is the tab's filter. A drill-down holds its own (FX-01) and is not published.
  const isTabRoot = route?.params?.filter === undefined;
  useEffect(() => {
    if (isTabRoot) publishTransactionFilter(filter);
  }, [isTabRoot, filter]);
  // Cleared with the screen, so a restart of the services (after a restore or an erase) leaves no old filter.
  useEffect(() => (isTabRoot ? clearTransactionFilter : undefined), [isTabRoot]);

  const load = useCallback(async () => {
    const mine = ++generation.current;
    loading.current = true;
    paging.current = false;
    pageFailed.current = false;
    setMore('idle');
    try {
      const prefs = await preferences.get();
      const today = clock.today();
      // "This month" and "Last month" become a month key once per load.
      const period = query.period ?? 'this';
      const pinned: TransactionFilter =
        period === 'this' || period === 'last'
          ? { ...query, period: { month: monthKeyOf(periodRange(period, today, prefs.monthStartDay)) } }
          : query;
      // The totals scan the whole filtered set: ask once per load, never per page (doc 17 §3).
      const summaryRead = transactionQuery.summary(pinned).then(
        (value) => ({ value }),
        () => null,
      );
      const [page, accountList, categoryList] = await Promise.all([
        transactionQuery.list(pinned),
        accounts.listUser(true),
        categories.list({ includeSystem: true }),
      ]);
      if (mine !== generation.current) return false;
      const lookups: Lookups = {
        accounts: new Map(accountList.map((account) => [account.id, account] as const)),
        categories: new Map(categoryList.map((c) => [c.id, c] as const)),
        hideAll: prefs.hideAll,
        showNotes: prefs.showNotes,
        today,
      };
      // Rows first; the line above them fills in when the count finishes.
      setData((prev) => ({
        lookups,
        rows: page.rows,
        payeeNames: page.payeeNames,
        parentOf: page.parentOf,
        refunds: page.refunds,
        cursor: page.nextCursor,
        summary: prev?.summary ?? null,
        query: pinned,
      }));
      setStatus('ready');
      loading.current = false;
      const total = await summaryRead;
      if (mine !== generation.current) return false;
      if (total === null) {
        setStatus('error');
        return false;
      }
      setData((prev) => (prev === null ? prev : { ...prev, summary: summaryLine(total.value) }));
      return true;
    } catch {
      // The cause is a storage failure; the user gets plain words and Retry (doc 18 §5), never an exception.
      if (mine === generation.current) setStatus('error');
      return false;
    } finally {
      if (mine === generation.current) loading.current = false;
    }
  }, [transactionQuery, accounts, categories, preferences, clock, query]);

  // Reload on return: an entry added or edited elsewhere shows, and so does a new date ("This month", "Today").
  // With nothing new, the rows, the paging position and the totals stay as they are.
  const reload = useReloadOnFocus(navigation, load);
  useReloadOnWrite(navigation, () => void reload());

  const loadMore = useCallback(async (retry: boolean) => {
    const current = dataRef.current;
    if (current === null || current.cursor === null || paging.current || loading.current) return;
    if (pageFailed.current && !retry) return;
    pageFailed.current = false;
    paging.current = true;
    const mine = generation.current;
    setMore('loading');
    try {
      const page = await transactionQuery.list(current.query, current.cursor);
      if (mine !== generation.current) return;
      setData((prev) =>
        prev === null
          ? prev
          : {
              ...prev,
              rows: [...prev.rows, ...page.rows],
              payeeNames: { ...prev.payeeNames, ...page.payeeNames },
              parentOf: { ...prev.parentOf, ...page.parentOf },
              refunds: { ...prev.refunds, ...page.refunds },
              cursor: page.nextCursor,
            },
      );
      setMore('idle');
    } catch {
      if (mine === generation.current) {
        pageFailed.current = true;
        setMore('error');
      }
    } finally {
      if (mine === generation.current) paging.current = false;
    }
  }, [transactionQuery]);

  const waiting = status === 'loading';
  useEffect(() => {
    if (!waiting) {
      setShowSkeleton(false);
      return undefined;
    }
    const timer = setTimeout(() => setShowSkeleton(true), SKELETON_DELAY_MS);
    return () => clearTimeout(timer);
  }, [waiting]);

  const openDetail = useCallback((id: string) => navigation.navigate('TransactionDetail', { id }), [navigation]);

  const items = useMemo<ScreenItem[]>(() => {
    if (data === null) return [];
    const ctx: RowContext = {
      accounts: data.lookups.accounts,
      categories: data.lookups.categories,
      payeeNames: data.payeeNames,
      parentOf: data.parentOf,
      refunds: data.refunds,
      hideAll: data.lookups.hideAll,
      showNotes: data.lookups.showNotes,
      today: data.lookups.today,
      ...(filter.accountId === undefined ? {} : { accountInView: filter.accountId }),
    };
    const body = buildListItems(data.rows, ctx);
    return [{ type: 'summary', key: 'summary', text: data.summary }, ...(body.length === 0 ? [{ type: 'empty', key: 'empty' } as const] : body)];
  }, [data, filter.accountId]);

  const allAccounts = useMemo(() => (data === null ? [] : [...data.lookups.accounts.values()]), [data]);

  const renderItem = useCallback(
    ({ item }: { item: ScreenItem }) => {
      switch (item.type) {
        case 'summary':
          return <SummaryLine text={item.text} />;
        case 'day':
          return <DayHeader label={item.label} total={item.total} />;
        case 'row':
          return <TransactionRow row={item.row} first={item.first} last={item.last} onPress={openDetail} />;
        case 'empty': {
          const copy = emptyCopy(isFilteredList(filter));
          return (
            <EmptyState
              variant="plain"
              message={copy.message}
              actionLabel={copy.action}
              onAction={isFilteredList(filter) ? clearAll : () => openAddSheet()}
            />
          );
        }
      }
    },
    [openDetail, filter, clearAll, openAddSheet],
  );

  // The bar stays on screen when a read fails, so a filtered user can still clear the filters (a filter may be the cause).
  const filterBar = (
    <FilterBar
      filter={filter}
      searchText={controls.searchText}
      onSearchText={controls.setSearchText}
      onClearSearch={controls.clearSearch}
      onPatch={controls.patch}
      onClearAll={clearAll}
      today={data?.lookups.today ?? clock.today()}
      categories={data?.lookups.categories ?? NO_CATEGORIES}
      accounts={allAccounts}
      payeeName={controls.payeeName}
      onPayeeName={controls.setPayeeName}
    />
  );

  if (status === 'error') {
    return (
      <ScrollView style={{ flex: 1, backgroundColor: colors.bg }} keyboardShouldPersistTaps="handled">
        {filterBar}
        <View accessibilityLiveRegion="assertive">
          <EmptyState variant="plain" message="Your transactions could not be loaded." actionLabel="Retry" onAction={() => void reload()} />
        </View>
      </ScrollView>
    );
  }
  if (data === null) return showSkeleton ? <ListSkeleton /> : null;

  return (
    <FlatList
      testID="transaction-list"
      style={{ flex: 1, backgroundColor: colors.bg }}
      contentContainerStyle={{ paddingBottom: bottomClearance + space[16] }}
      data={items}
      renderItem={renderItem}
      keyExtractor={keyOf}
      stickyHeaderIndices={stickyIndices}
      keyboardShouldPersistTaps="handled"
      ListHeaderComponent={filterBar}
      onEndReached={() => void loadMore(false)}
      onEndReachedThreshold={0.6}
      initialNumToRender={INITIAL_RENDER}
      maxToRenderPerBatch={RENDER_BATCH}
      windowSize={WINDOW}
      ListFooterComponent={<PageFooter state={more} onRetry={() => void loadMore(true)} />}
    />
  );
}

const keyOf = (item: ScreenItem) => item.key;

/** The only sticky element (prototype 188): a polite live region, so a changed count is read out. */
const SummaryLine = memo(function SummaryLine({ text }: { text: string | null }) {
  const { colors, type, space } = useTheme();
  return (
    <View
      accessibilityLiveRegion="polite"
      style={{
        backgroundColor: colors.bg,
        paddingHorizontal: space[16],
        paddingTop: 6,
        paddingBottom: space[8],
        borderBottomWidth: 1,
        borderBottomColor: colors.divider,
        minHeight: type.caption.lineHeight + 14 + 1,
      }}
    >
      {text === null ? null : (
        <Text style={{ color: colors.n600, fontSize: type.caption.size, lineHeight: type.caption.lineHeight, fontVariant: ['tabular-nums'] }}>
          {text}
        </Text>
      )}
    </View>
  );
});

/** The end of the list: nothing, or a failed page with its own Retry (the rows already loaded stay). */
function PageFooter({ state, onRetry }: { state: More; onRetry: () => void }) {
  const { colors, type, space } = useTheme();
  if (state !== 'error') return null;
  return (
    <View accessibilityLiveRegion="polite" style={{ padding: space[16], gap: space[12], alignItems: 'center' }}>
      <Text style={{ color: colors.n600, fontSize: type.body.size, lineHeight: type.body.lineHeight, textAlign: 'center' }}>
        More transactions could not be loaded.
      </Text>
      <Button label="Retry" variant="secondary" fullWidth={false} onPress={onRetry} />
    </View>
  );
}

/** The loading shape of the screen: the summary line and one day of rows, so nothing shifts when the data arrives. */
function ListSkeleton() {
  const { colors, space, radius } = useTheme();
  const bar = (width: `${number}%`, height: number) => (
    <View style={{ width, height, borderRadius: radius.sm, backgroundColor: colors.sunken }} />
  );
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel="Loading transactions"
      style={{ flex: 1, backgroundColor: colors.bg, padding: space[16], gap: space[16] }}
    >
      {bar('60%', 18)}
      {bar('25%', 18)}
      <RowGroup>
        {[0, 1, 2, 3].map((i) => (
          <View key={i} style={{ height: 64, backgroundColor: colors.surface }} />
        ))}
      </RowGroup>
    </View>
  );
}
