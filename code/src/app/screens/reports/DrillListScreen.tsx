import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, StyleSheet, Text, View } from 'react-native';
import type { DrillTotal } from '../../../application/reportService';
import type { TransactionCursor, TransactionPage } from '../../../application/transactionQueryService';
import type { Account, Category } from '../../../domain/entities';
import { Button } from '../../components/Button';
import { DayHeader } from '../../components/DayHeader';
import { EmptyState } from '../../components/EmptyState';
import { LOAD_FAILED } from '../../components/ScreenParts';
import { TransactionRow } from '../../components/TransactionRow';
import type { ReportRoutes } from '../../navigation/routes';
import { useBottomClearance } from '../../navigation/TabBarHeight';
import { useReloadOnWrite, useServices } from '../../ServicesContext';
import { useTheme } from '../../theme/ThemeProvider';
import { appendPage, buildDrillHeader } from '../../viewmodels/drillListModel';
import { SKELETON_DELAY_MS } from '../../viewmodels/screenState';
import { buildListItems, emptyCopy } from '../../viewmodels/transactionListModel';
import { useAddSheet } from '../add/AddSheetHost';

/** Route `DrillList { query, title }` (PL4-10): on the Reports and the Home stack. */
type Props = {
  navigation: Pick<NativeStackNavigationProp<ReportRoutes, 'DrillList'>, 'navigate' | 'addListener' | 'isFocused' | 'setOptions'>;
  route: { params: ReportRoutes['DrillList'] };
};

/** Everything one load reads once, plus the pages loaded since. */
interface Loaded {
  total: DrillTotal;
  accounts: ReadonlyMap<string, Account>;
  categories: ReadonlyMap<string, Category>;
  hideAll: boolean;
  showNotes: boolean;
  monthStartDay: number;
  today: string;
  rows: TransactionPage['rows'];
  payeeNames: TransactionPage['payeeNames'];
  parentOf: TransactionPage['parentOf'];
  refunds: TransactionPage['refunds'];
  hasMore: boolean;
}

type More = 'idle' | 'loading' | 'error';

/** Doc 21: a first screen of rows, then small batches (as the Transactions list). */
const INITIAL_RENDER = 12;
const RENDER_BATCH = 10;
const WINDOW = 7;

/**
 * The rows that add up to one report figure (brief §5.7, ND4-5): the sentence, the total line from `drillTotal`, then
 * day-grouped pages from `drillDown`. It reads page 1 again after a write, and on a focus only when data changed while
 * away, so a return keeps the loaded pages. A failed read shows Error with Retry and drops the old figure.
 */
export function DrillListScreen({ navigation, route }: Props) {
  const { reports, transactionQuery, accounts, categories, preferences, clock } = useServices();
  const { open: openAddSheet } = useAddSheet();
  const { colors, type, space } = useTheme();
  const bottomClearance = useBottomClearance();
  const { query, title } = route.params;
  const [data, setData] = useState<Loaded | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [more, setMore] = useState<More>('idle');
  const [showSkeleton, setShowSkeleton] = useState(false);

  /** A newer load makes every older answer stale, a late failure or page included. */
  const generation = useRef(0);
  const loading = useRef(false);
  const paging = useRef(false);
  /** True after a failed page: the list asks for no more by itself until the user presses Retry. */
  const pageFailed = useRef(false);
  /** The next page's cursor. A ref, so a signal before the re-render never reuses the old one. */
  const cursorRef = useRef<TransactionCursor | null>(null);
  /** The `canonical_version` the loaded rows were read at: a focus reads again only when it has moved. */
  const loadedVersion = useRef<number | null>(null);

  const load = useCallback(async () => {
    const mine = ++generation.current;
    loading.current = true;
    paging.current = false;
    pageFailed.current = false;
    setMore('idle');
    try {
      // Read before the data, so a write that lands mid-load leaves the stored version behind and the next focus reloads.
      const version = await transactionQuery.dataVersion();
      if (mine !== generation.current) return;
      const [total, page, accountList, categoryList, prefs] = await Promise.all([
        reports.drillTotal(query),
        reports.drillDown(query),
        accounts.listUser(true),
        categories.list({ includeSystem: true }),
        preferences.get(),
      ]);
      if (mine !== generation.current) return;
      loadedVersion.current = version;
      cursorRef.current = page.nextCursor;
      setData({
        total,
        accounts: new Map(accountList.map((a) => [a.id, a] as const)),
        categories: new Map(categoryList.map((c) => [c.id, c] as const)),
        hideAll: prefs.hideAll,
        showNotes: prefs.showNotes,
        monthStartDay: prefs.monthStartDay,
        today: clock.today(),
        rows: page.rows,
        payeeNames: page.payeeNames,
        parentOf: page.parentOf,
        refunds: page.refunds,
        hasMore: page.nextCursor !== null,
      });
      setLoadFailed(false);
    } catch {
      // An unstable read or a storage failure: plain words and Retry, never the cause (doc 20 §3).
      if (mine !== generation.current) return;
      loadedVersion.current = null;
      cursorRef.current = null;
      setData(null);
      setLoadFailed(true);
    } finally {
      if (mine === generation.current) loading.current = false;
    }
  }, [reports, transactionQuery, accounts, categories, preferences, clock, query]);

  useEffect(() => {
    void load();
    // The first mount fires focus too: a load under way is not doubled.
    return navigation.addListener('focus', () => {
      if (loading.current) return;
      void (async () => {
        try {
          if ((await transactionQuery.dataVersion()) !== loadedVersion.current) await load();
        } catch {
          // The version could not be read: the rows on screen stay.
        }
      })();
    });
  }, [load, navigation, transactionQuery]);

  useReloadOnWrite(navigation, () => void load());

  useEffect(() => {
    navigation.setOptions({ title });
  }, [navigation, title]);

  const loadMore = useCallback(
    async (retry: boolean) => {
      const cursor = cursorRef.current;
      // Not during a reload: an old cursor's page would land after the new page 1.
      if (cursor === null || paging.current || loading.current) return;
      if (pageFailed.current && !retry) return;
      pageFailed.current = false;
      paging.current = true;
      const mine = generation.current;
      setMore('loading');
      try {
        const page = await reports.drillDown(query, cursor);
        if (mine !== generation.current) return;
        cursorRef.current = page.nextCursor;
        setData((prev) => (prev === null ? prev : { ...appendPage(prev, page), hasMore: page.nextCursor !== null }));
        setMore('idle');
      } catch {
        if (mine === generation.current) {
          pageFailed.current = true;
          setMore('error');
        }
      } finally {
        if (mine === generation.current) paging.current = false;
      }
    },
    [reports, query],
  );

  const waiting = data === null && !loadFailed;
  useEffect(() => {
    if (!waiting) {
      setShowSkeleton(false);
      return undefined;
    }
    const timer = setTimeout(() => setShowSkeleton(true), SKELETON_DELAY_MS);
    return () => clearTimeout(timer);
  }, [waiting]);

  const openDetail = useCallback((id: string) => navigation.navigate('TransactionDetail', { id }), [navigation]);

  const items = useMemo(() => (data === null ? [] : buildListItems(data.rows, data)), [data]);

  if (loadFailed) {
    return (
      <View style={[styles.fill, { backgroundColor: colors.bg }]} accessibilityLiveRegion="assertive">
        <EmptyState variant="plain" message={LOAD_FAILED} actionLabel="Retry" onAction={() => void load()} />
      </View>
    );
  }
  if (data === null) return showSkeleton ? <DrillSkeleton /> : null;

  const header = buildDrillHeader(data.total, query, data.monthStartDay, data.today);
  const secondary = { color: colors.n600, fontSize: type.body.size, lineHeight: type.body.lineHeight };
  const caption = { fontSize: type.caption.size, lineHeight: type.caption.lineHeight };
  const empty = emptyCopy(false);

  return (
    <FlatList
      testID="drill-list"
      style={[styles.fill, { backgroundColor: colors.bg }]}
      contentContainerStyle={{ paddingBottom: bottomClearance + space[16] }}
      data={items}
      keyExtractor={(item) => item.key}
      renderItem={({ item }) =>
        item.type === 'row' ? (
          <TransactionRow row={item.row} first={item.first} last={item.last} onPress={openDetail} />
        ) : (
          <DayHeader label={item.label} total={item.total} />
        )
      }
      ListHeaderComponent={
        <View style={{ padding: space[16], paddingBottom: 0, gap: space[8] }}>
          <Text style={secondary}>{header.sentence}</Text>
          <View accessibilityLiveRegion="polite">
            {header.totalLine === null ? null : (
              <Text style={[styles.figures, { color: colors.n900, fontSize: type.bodyStrong.size, lineHeight: type.bodyStrong.lineHeight, fontWeight: '600' }]}>
                {header.totalLine}
              </Text>
            )}
          </View>
        </View>
      }
      ListEmptyComponent={
        <EmptyState variant="plain" message={empty.message} actionLabel={empty.action} onAction={() => openAddSheet()} />
      }
      ListFooterComponent={
        !data.hasMore ? undefined : (
          <View accessibilityLiveRegion="polite" style={{ padding: space[16], gap: space[12], alignItems: 'center' }}>
            {more === 'error' ? <Text style={[secondary, styles.centred]}>More transactions could not be loaded.</Text> : null}
            <Button
              label={more === 'error' ? 'Retry' : 'Load more'}
              variant="secondary"
              fullWidth={false}
              disabled={more === 'loading'}
              onPress={() => void loadMore(true)}
            />
          </View>
        )
      }
      onEndReached={() => void loadMore(false)}
      onEndReachedThreshold={0.6}
      initialNumToRender={INITIAL_RENDER}
      maxToRenderPerBatch={RENDER_BATCH}
      windowSize={WINDOW}
    />
  );
}

/** The loading shape: the sentence, the total line and a few rows. */
function DrillSkeleton() {
  const { colors, space, radius } = useTheme();
  const bar = (width: `${number}%`, height: number) => (
    <View style={{ width, height, borderRadius: radius.sm, backgroundColor: colors.sunken }} />
  );
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel="Loading"
      style={[styles.fill, { backgroundColor: colors.bg, padding: space[16], gap: space[8] }]}
    >
      {bar('90%', 22)}
      {bar('60%', 22)}
      {bar('100%', 64)}
      {bar('100%', 64)}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  figures: { fontVariant: ['tabular-nums'] },
  centred: { textAlign: 'center' },
});
