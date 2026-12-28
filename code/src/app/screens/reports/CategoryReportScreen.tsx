import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import type { CategoryReport } from '../../../application/reportService';
import type { TransactionCursor, TransactionPage } from '../../../application/transactionQueryService';
import type { Account, Category, CategoryId } from '../../../domain/entities';
import { monthKeyOf } from '../../../domain/periods';
import type { MonthKey } from '../../../domain/reports';
import { Button } from '../../components/Button';
import { DayHeader } from '../../components/DayHeader';
import { EmptyState } from '../../components/EmptyState';
import { LimitBar } from '../../components/LimitBar';
import { MonthColumns } from '../../components/MonthColumns';
import { RevisedChip } from '../../components/RevisedChip';
import { LOAD_FAILED, ScreenBody, Section } from '../../components/ScreenParts';
import { TransactionRow } from '../../components/TransactionRow';
import type { ReportRoutes } from '../../navigation/routes';
import { useBottomClearance } from '../../navigation/TabBarHeight';
import { useReloadOnWrite, useServices } from '../../ServicesContext';
import { useTheme } from '../../theme/ThemeProvider';
import { buildCategoryReportModel, COLUMNS_CAPTION, LOAD_MORE, MORE_FAILED } from '../../viewmodels/categoryReportModel';
import { useReloadOnFocus } from '../../useReloadOnFocus';
import { SKELETON_DELAY_MS } from '../../viewmodels/screenState';
import { buildListItems, type RowContext } from '../../viewmodels/transactionListModel';

/** Route `CategoryReport { month, categoryId }` (S-32), on the Home, Reports and Settings stacks. */
type Props = {
  navigation: Pick<
    NativeStackNavigationProp<Pick<ReportRoutes, 'CategoryReport' | 'TransactionDetail'>, 'CategoryReport'>,
    'navigate' | 'push' | 'goBack' | 'setOptions' | 'addListener' | 'isFocused'
  >;
  route: { params: { month: MonthKey; categoryId: string } };
};

interface Loaded {
  report: CategoryReport;
  categoryName: string;
  monthStartDay: number;
  /** The first page of the category's drill, then every page loaded after it. */
  page: TransactionPage;
  lookups: Pick<RowContext, 'accounts' | 'categories' | 'hideAll' | 'showNotes' | 'today'>;
}

type More = 'idle' | 'loading' | 'error';

/** DrillList's settings (doc 21): a first screen of rows, then small batches. */
const INITIAL_RENDER = 12;
const RENDER_BATCH = 10;
const WINDOW = 7;
/** ScreenBody's centred column (brief §2.4). */
const MAX_WIDTH = 560;

/**
 * S-32: one category in one month, its limit, its six month columns and the transactions that add up to the figure. It reads again
 * after a write, and on focus only when the data or the date changed, back at the first page; a return with no change
 * keeps the pages and the scroll position. A column opens that month as a new screen, so Back returns
 * to this one (PC4-19). The rows are a FlatList under all of that (Phase 4 M4). A failed read shows Error with Retry and drops the old figure; a category that is gone (merged or
 * deleted) goes back instead. Nothing here throws.
 */
export function CategoryReportScreen({ navigation, route }: Props) {
  const { reports, categories, accounts, preferences, clock } = useServices();
  const { colors, type, space } = useTheme();
  const bottomClearance = useBottomClearance();
  const { month, categoryId } = route.params;
  const monthKey = typeof month === 'string' ? month : month.month;
  const [data, setData] = useState<Loaded | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [more, setMore] = useState<More>('idle');
  const [showSkeleton, setShowSkeleton] = useState(false);
  /** A newer load makes every older answer stale, a late failure and a late page included. */
  const generation = useRef(0);
  const paging = useRef(false);
  /** True after a failed page: the list asks for no more by itself until the user presses Retry. */
  const pageFailed = useRef(false);
  /** True while a read is in flight: a page asked for then would join the old cursor to the new rows. */
  const loading = useRef(false);
  /** The next page's cursor, set with the rows it follows. */
  const cursorRef = useRef<TransactionCursor | null>(null);
  const { fontScale } = useWindowDimensions();

  const load = useCallback(async (isLatest: () => boolean) => {
    ++generation.current;
    paging.current = false;
    pageFailed.current = false;
    loading.current = true;
    try {
      const [report, categoryList, accountList, prefs] = await Promise.all([
        reports.category(monthKey === 'this' || monthKey === 'last' ? monthKey : { month: monthKey }, categoryId as CategoryId),
        categories.list({ includeSystem: true }),
        accounts.listUser(true),
        preferences.get(),
      ]);
      if (!isLatest()) return false;
      const byId = new Map<string, Category>(categoryList.map((c) => [c.id, c] as const));
      const category = byId.get(categoryId);
      if (report === null || category === undefined) {
        // Merged or deleted while open: Retry could never succeed.
        navigation.goBack();
        return false;
      }
      cursorRef.current = report.rows.nextCursor;
      setData({
        report,
        categoryName: category.name,
        monthStartDay: prefs.monthStartDay,
        page: report.rows,
        lookups: {
          accounts: new Map<string, Account>(accountList.map((a) => [a.id, a] as const)),
          categories: byId,
          hideAll: prefs.hideAll,
          showNotes: prefs.showNotes,
          today: clock.today(),
        },
      });
      setMore('idle');
      setLoadFailed(false);
      return true;
    } catch {
      // An unstable read or a storage failure: plain words and Retry, never the cause (doc 20 §3).
      if (!isLatest()) return false;
      cursorRef.current = null;
      setData(null);
      setLoadFailed(true);
      return false;
    } finally {
      if (isLatest()) loading.current = false;
    }
  }, [reports, categories, accounts, preferences, clock, navigation, monthKey, categoryId]);

  // A return with nothing new keeps the loaded pages and the scroll.
  const reload = useReloadOnFocus(navigation, load);
  useReloadOnWrite(navigation, () => void reload());

  const name = data?.categoryName;
  useEffect(() => {
    if (name !== undefined) navigation.setOptions({ title: name });
  }, [name, navigation]);

  const waiting = data === null && !loadFailed;
  useEffect(() => {
    if (!waiting) {
      setShowSkeleton(false);
      return undefined;
    }
    const timer = setTimeout(() => setShowSkeleton(true), SKELETON_DELAY_MS);
    return () => clearTimeout(timer);
  }, [waiting]);

  const loadMore = async (retry: boolean) => {
    const query = data?.report.spent.drillQuery;
    const cursor = cursorRef.current;
    if (!query || !cursor || paging.current || loading.current) return;
    if (pageFailed.current && !retry) return;
    pageFailed.current = false;
    paging.current = true;
    const mine = generation.current;
    setMore('loading');
    try {
      const next = await reports.drillDown(query, cursor);
      if (mine !== generation.current) return;
      cursorRef.current = next.nextCursor;
      setData((prev) =>
        prev === null
          ? prev
          : {
              ...prev,
              page: {
                ...next,
                rows: [...prev.page.rows, ...next.rows],
                payeeNames: { ...prev.page.payeeNames, ...next.payeeNames },
                parentOf: { ...prev.page.parentOf, ...next.parentOf },
                refunds: { ...prev.page.refunds, ...next.refunds },
              },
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
  };

  const openDetail = useCallback((id: string) => navigation.navigate('TransactionDetail', { id }), [navigation]);

  const model = useMemo(
    () => (data === null ? null : buildCategoryReportModel(data.report, data.categoryName, data.monthStartDay, data.lookups.today, fontScale)),
    [data, fontScale],
  );
  const items = useMemo(
    () =>
      data === null
        ? []
        : buildListItems(data.page.rows, {
            ...data.lookups,
            payeeNames: data.page.payeeNames,
            parentOf: data.page.parentOf,
            refunds: data.page.refunds,
          }),
    [data],
  );

  if (loadFailed) {
    return (
      <ScreenBody>
        <View accessibilityLiveRegion="assertive">
          <EmptyState variant="plain" message={LOAD_FAILED} actionLabel="Retry" onAction={() => void reload()} />
        </View>
      </ScreenBody>
    );
  }
  if (data === null || model === null) return showSkeleton ? <CategorySkeleton /> : null;

  const caption = { color: colors.n600, fontSize: type.caption.size, lineHeight: type.caption.lineHeight } as const;
  const { limit } = model;
  // Everything above the rows. The rows carry their own 16 dp margin, so only the header and the footer are padded.
  const header = (
    <View style={{ paddingHorizontal: space[16], paddingTop: space[16], paddingBottom: space[12], gap: space[24] }}>
      <View style={{ gap: space[8] }}>
        <Text accessibilityRole="header" style={caption}>
          {model.heroLabel}
        </Text>
        <Text
          testID="category-hero"
          maxFontSizeMultiplier={1.5}
          style={[
            styles.figures,
            { color: colors.n900, fontSize: type.hero.size, lineHeight: type.hero.lineHeight, fontWeight: type.hero.weight },
          ]}
        >
          {model.heroValue}
        </Text>
        {model.negativeNote === null ? null : <Text style={caption}>{model.negativeNote}</Text>}
        {model.revisedKey === null ? null : <RevisedChip key={model.revisedKey} />}
      </View>

      {limit === null ? null : (
        <Section title="Limit">
          <LimitBar
            name={limit.name}
            amountText={limit.amountText}
            sub={limit.sub}
            fill={limit.fill}
            markerAt={limit.markerAt}
            over={limit.over}
            warn={false}
            accessibilityLabel={limit.label}
          />
        </Section>
      )}

      <MonthColumns
        columns={model.columns}
        caption={COLUMNS_CAPTION}
        onSelect={(picked) => {
          if (picked === monthKeyOf(data.report.period)) return;
          navigation.push('CategoryReport', { month: { month: picked }, categoryId });
        }}
      />

      <Section title={model.listTitle}>{null}</Section>
    </View>
  );

  return (
    <FlatList
      testID="category-list"
      style={{ flex: 1, backgroundColor: colors.bg }}
      contentContainerStyle={[styles.column, { paddingBottom: bottomClearance + space[16] }]}
      data={items}
      keyExtractor={(item) => item.key}
      renderItem={({ item }) =>
        item.type === 'day' ? (
          <DayHeader label={item.label} paddingTop={space[12]} />
        ) : (
          <TransactionRow row={item.row} first={item.first} last={item.last} onPress={openDetail} />
        )
      }
      ListHeaderComponent={header}
      ListEmptyComponent={
        model.emptyText === null ? undefined : (
          <View style={{ paddingHorizontal: space[16] }}>
            <EmptyState message={model.emptyText} />
          </View>
        )
      }
      ListFooterComponent={
        data.page.nextCursor === null ? undefined : (
          <View style={{ paddingHorizontal: space[16], paddingTop: space[12] }}>
            {more === 'error' ? (
              <View accessibilityLiveRegion="polite" style={{ gap: space[12], alignItems: 'center' }}>
                <Text style={caption}>{MORE_FAILED}</Text>
                <Button label="Retry" variant="secondary" fullWidth={false} onPress={() => void loadMore(true)} />
              </View>
            ) : (
              <Button label={LOAD_MORE} variant="secondary" onPress={() => void loadMore(true)} disabled={more === 'loading'} />
            )}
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

/** The loading shape: the hero, the columns card and the first rows. */
function CategorySkeleton() {
  const { colors, space, radius } = useTheme();
  const bar = (width: `${number}%`, height: number) => (
    <View style={{ width, height, borderRadius: radius.sm, backgroundColor: colors.sunken }} />
  );
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel="Loading"
      style={{ flex: 1, backgroundColor: colors.bg, padding: space[16], gap: space[16] }}
    >
      {bar('50%', 18)}
      {bar('60%', 42)}
      {bar('100%', 210)}
      {bar('100%', 64)}
    </View>
  );
}

const styles = StyleSheet.create({
  figures: { fontVariant: ['tabular-nums'] },
  column: { width: '100%', maxWidth: MAX_WIDTH, alignSelf: 'center' },
});
