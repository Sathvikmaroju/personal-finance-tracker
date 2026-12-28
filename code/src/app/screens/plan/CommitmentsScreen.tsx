import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useCallback, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { storageError } from '../../../domain/errors';
import { refundSummary } from '../../../domain/linked';
import type { Result } from '../../../domain/result';
import type { TransactionId } from '../../../domain/entities';
import { Button } from '../../components/Button';
import { EmptyState } from '../../components/EmptyState';
import { LoadingSkeleton, type SkeletonBar } from '../../components/LoadingSkeleton';
import { OverdueSheet } from '../../components/OverdueSheet';
import { Row, RowGroup } from '../../components/RowGroup';
import { LOAD_FAILED, ScreenBody, Section } from '../../components/ScreenParts';
import { useToast } from '../../components/ToastHost';
import { formatDate } from '../../format/dates';
import type { PlanRoutes } from '../../navigation/routes';
import { useReloadOnWrite, useServices } from '../../ServicesContext';
import { useTheme } from '../../theme/ThemeProvider';
import { useReloadOnFocus } from '../../useReloadOnFocus';
import {
  ADD_BILL,
  BILLS_EMPTY,
  BILLS_NOTE,
  BILLS_SECTION,
  buildBillRows,
  CHOOSE_ACTION,
  type BillRow,
  type OverdueTarget,
} from '../../viewmodels/commitmentsModel';
import { buildRowModel, type TransactionRowModel } from '../../viewmodels/transactionListModel';
import { useAddSheet } from '../add/AddSheetHost';

/** Route `Commitments` (S-23, title "Regular bills"), on the Plan and Settings stacks. */
type Props = {
  navigation: Pick<NativeStackNavigationProp<PlanRoutes, 'Commitments'>, 'navigate' | 'addListener' | 'isFocused'>;
};

/** The loading shape: the section label and three rows. */
const SKELETON: readonly SkeletonBar[] = [['40%', 18], ['100%', 56], ['100%', 56], ['100%', 56]];

/**
 * S-23: every regular bill, the memory-aid note and the inline "Add a regular bill" (D-08). An overdue or due-now row
 * offers the overdue sheet. It reads again on focus and after a write. Nothing here throws.
 */
export function CommitmentsScreen({ navigation }: Props) {
  const { commitments, categories, accounts, preferences, transactionQuery, clock } = useServices();
  const { open: openAddSheet } = useAddSheet();
  const toast = useToast();
  const { colors, type, space } = useTheme();
  const [rows, setRows] = useState<BillRow[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [target, setTarget] = useState<OverdueTarget | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [candidates, setCandidates] = useState<TransactionRowModel[] | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  /** A newer sheet or a close makes an older candidate read stale. */
  const sheetRead = useRef(0);
  const writing = useRef(false);

  const load = useCallback(async (isLatest: () => boolean) => {
    try {
      const [bills, categoryList, accountList, prefs] = await Promise.all([
        commitments.list(),
        categories.list({ includeSystem: true }),
        accounts.listUser(true),
        preferences.get(),
      ]);
      if (!isLatest()) return false;
      setRows(
        buildBillRows({
          bills,
          categories: new Map(categoryList.map((c) => [c.id, c] as const)),
          accounts: new Map(accountList.map((a) => [a.id, a] as const)),
          today: clock.today(),
          monthStartDay: prefs.monthStartDay,
        }),
      );
      setLoadFailed(false);
      return true;
    } catch {
      // A storage failure: plain words and Retry, never the cause (doc 20 §3).
      if (!isLatest()) return false;
      setRows(null);
      setLoadFailed(true);
      return false;
    }
  }, [commitments, categories, accounts, preferences, clock]);

  const reload = useReloadOnFocus(navigation, load);
  useReloadOnWrite(navigation, () => void reload());

  const openSheet = (next: OverdueTarget) => {
    sheetRead.current += 1;
    setTarget(next);
    setCandidates(null);
    setMessage(null);
    setSheetOpen(true);
  };
  const closeSheet = () => {
    sheetRead.current += 1;
    setSheetOpen(false);
  };

  const readCandidates = async ({ commitmentId, occurrence }: OverdueTarget) => {
    const mine = ++sheetRead.current;
    // A refused skip must not stay on the link step, where it would hide the loader.
    setMessage(null);
    setCandidates(null);
    try {
      const [found, accountList, categoryList, prefs] = await Promise.all([
        commitments.linkCandidates(commitmentId, occurrence.dueDate),
        accounts.listUser(true),
        categories.list({ includeSystem: true }),
        preferences.get(),
      ]);
      const details = await Promise.all(found.map((t) => transactionQuery.getDetail(t.id)));
      if (mine !== sheetRead.current) return;
      const accountMap = new Map(accountList.map((a) => [a.id, a] as const));
      const categoryMap = new Map(categoryList.map((c) => [c.id, c] as const));
      setCandidates(
        details.flatMap((d) =>
          d === null
            ? []
            : [
                buildRowModel(d.transaction, {
                  accounts: accountMap,
                  categories: categoryMap,
                  payeeNames: d.payeeNames,
                  parentOf: {},
                  // `getDetail` already holds the row's backs, so the "Came back" badge costs no read.
                  refunds:
                    d.transaction.kind === 'out' && d.backs.length > 0
                      ? { [d.transaction.id]: refundSummary(d.transaction.amount, d.backs) }
                      : {},
                  hideAll: prefs.hideAll,
                  showNotes: prefs.showNotes,
                  today: clock.today(),
                }),
              ],
        ),
      );
    } catch {
      if (mine === sheetRead.current) setMessage(LOAD_FAILED);
    }
  };

  /** Link or skip. A refusal stays in the sheet with its message; success closes it, with Undo on the toast. */
  const write = async (run: () => Promise<Result<void>>, done: string) => {
    if (writing.current) return;
    writing.current = true;
    try {
      const result = await run();
      if (!result.ok) {
        setMessage(result.error.message);
        return;
      }
      closeSheet();
      toast.show(done, { undoable: true, onUndone: () => void reload() });
      await reload();
    } catch {
      setMessage(storageError('write_failed').message);
    } finally {
      writing.current = false;
    }
  };

  const link = (t: OverdueTarget, id: TransactionId) =>
    void write(() => commitments.link(t.commitmentId, t.occurrence.dueDate, id), `${t.name} marked as paid`);
  const skip = (t: OverdueTarget) =>
    void write(
      () => commitments.skip(t.commitmentId, t.occurrence.dueDate),
      `${t.name} skipped for ${formatDate(t.occurrence.dueDate, clock.today(), { relative: false })}`,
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
  if (rows === null) return <LoadingSkeleton bars={SKELETON} />;

  const addButton = (
    <Button label={ADD_BILL} variant="secondary" onPress={() => navigation.navigate('CommitmentEditor')} />
  );

  return (
    <>
      <ScreenBody>
        {rows.length === 0 ? (
          <EmptyState variant="plain" message={BILLS_EMPTY} />
        ) : (
          <Section title={BILLS_SECTION}>
            <RowGroup>
              {rows.map((row) => {
                const action = row.action;
                return (
                  <View key={row.id}>
                    <Row
                      title={row.name}
                      sub={row.sub}
                      subColor={row.overdue ? colors.att : undefined}
                      amount={row.amount}
                      chevron
                      onPress={() => navigation.navigate('Bill', { commitmentId: row.id })}
                    />
                    {action === null ? null : (
                      <View style={{ paddingHorizontal: space[16], paddingBottom: space[4] }}>
                        <Button
                          label={CHOOSE_ACTION}
                          accessibilityLabel={`${CHOOSE_ACTION}, ${row.name}`}
                          variant="text"
                          fullWidth={false}
                          onPress={() => openSheet(action)}
                        />
                      </View>
                    )}
                  </View>
                );
              })}
            </RowGroup>
          </Section>
        )}
        {rows.length === 0 ? null : (
          <Text style={{ color: colors.n600, fontSize: type.caption.size, lineHeight: type.caption.lineHeight }}>
            {BILLS_NOTE}
          </Text>
        )}
        {addButton}
      </ScreenBody>
      <OverdueSheet
        visible={sheetOpen}
        occurrence={target?.occurrence ?? null}
        title={target?.title ?? ''}
        candidates={candidates}
        message={message}
        onLink={() => target && void readCandidates(target)}
        onPickCandidate={(id) => target && link(target, id)}
        onSkip={() => target && skip(target)}
        onRecord={() => {
          if (!target) return;
          closeSheet();
          openAddSheet(target.preset);
        }}
        onClose={closeSheet}
      />
    </>
  );
}
