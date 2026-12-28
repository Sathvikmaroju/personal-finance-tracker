import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, type HostInstance } from 'react-native';
import type { TransactionDetail } from '../../../application/transactionQueryService';
import { storageError } from '../../../domain/errors';
import { isMaskedAmount } from '../../../domain/masking';
import { canDuplicate } from '../../../domain/validation/editRules';
import { ConfirmSheet } from '../../components/ConfirmSheet';
import { EmptyState } from '../../components/EmptyState';
import { Icon } from '../../components/Icon';
import { InlineAlert } from '../../components/InlineAlert';
import { LoadingSkeleton } from '../../components/LoadingSkeleton';
import { PressOverlay } from '../../components/PressOverlay';
import { RowGroup } from '../../components/RowGroup';
import { useToast } from '../../components/ToastHost';
import type { PlanRoutes, ReportRoutes } from '../../navigation/routes';
import { useBottomClearance } from '../../navigation/TabBarHeight';
import { useServices } from '../../ServicesContext';
import { useAddSheet } from '../add/AddSheetHost';
import { useTheme } from '../../theme/ThemeProvider';
import {
  buildDeleteConfirm,
  buildDetailModel,
  deletedMessage,
  type DetailLookups,
  type TransactionDetailModel,
} from '../../viewmodels/transactionDetailModel';
import { moneyBackAction } from '../../viewmodels/moneyBackModel';
import { MoneyBackSheet } from './MoneyBackSheet';

/**
 * S-08, the `TransactionDetail { id }` route of the Home and Transactions stacks (brief S-08, prototype 222-250 and
 * `detailVals` 4402-4444). Actions: "Mark money came back" on a purchase with money left (C-34, `MoneyBackSheet`),
 * then Edit, Duplicate to today and Delete (BD-53 gives each an Undo toast). Edit
 * opens the add sheet in edit mode (S-09) with the row this screen has read. A row that no longer exists shows "Deleted" (4404). Errors show inline.
 */
type Props = {
  /** ND5-13: `Bill` is not on every stack that has this screen; the "Bill" row opens it only where it is. */
  navigation: Pick<NativeStackNavigationProp<Pick<ReportRoutes, 'TransactionDetail'> & Pick<PlanRoutes, 'Bill'>, 'TransactionDetail'>, 'push' | 'goBack' | 'addListener' | 'getState'>;
  route: { params: { id: string } };
};

/** The tab bar (66) plus the Add button's 56 and its 16 margin (brief §2.3, FX-25): the FAB never covers the last action. */

type Loaded = { detail: TransactionDetail; lookups: DetailLookups; model: TransactionDetailModel; monthStartDay: number };
type State = { status: 'loading' } | { status: 'error' } | { status: 'missing' } | ({ status: 'ready' } & Loaded);

export function TransactionDetailScreen({ navigation, route }: Props) {
  const { id } = route.params;
  const { transactions, transactionQuery, accounts, categories, commitments, preferences, clock } = useServices();
  const toast = useToast();
  const addSheet = useAddSheet();
  const { colors, type, space, radius } = useTheme();
  const bottomClearance = useBottomClearance();
  const [state, setState] = useState<State>({ status: 'loading' });
  const [confirming, setConfirming] = useState(false);
  const [deleteError, setDeleteError] = useState<string | undefined>();
  const [deleting, setDeleting] = useState(false);
  const [actionError, setActionError] = useState<string | undefined>();
  /** `opening` keys the refund sheet, so each opening starts empty; 0 means it was never opened. */
  const [refund, setRefund] = useState({ visible: false, opening: 0 });
  const refundButton = useRef<HostInstance>(null);
  const busy = useRef(false);
  const generation = useRef(0);
  /** The `canonical_version` the screen was read at: a return reloads only when it has moved. */
  const loadedVersion = useRef<number | null>(null);

  const load = useCallback(async () => {
    const mine = ++generation.current;
    try {
      // Read before the data, so a write that lands mid-load leaves the stored version behind and the next focus reloads.
      const version = await transactionQuery.dataVersion();
      const [detail, accountList, categoryList, prefs, bill] = await Promise.all([
        transactionQuery.getDetail(id),
        accounts.listUser(true),
        categories.list({ includeSystem: true }),
        preferences.get(),
        commitments.billFor(id),
      ]);
      if (mine !== generation.current) return;
      loadedVersion.current = version;
      if (detail === null) {
        setState({ status: 'missing' });
        return;
      }
      const lookups: DetailLookups = {
        accounts: new Map(accountList.map((account) => [account.id, account] as const)),
        categories: new Map(categoryList.map((c) => [c.id, c] as const)),
        hideAll: prefs.hideAll,
        today: clock.today(),
        bill,
      };
      setState({ status: 'ready', detail, lookups, model: buildDetailModel(detail, lookups), monthStartDay: prefs.monthStartDay });
    } catch {
      // A storage failure: plain words and Retry (doc 18 §5), never an exception.
      if (mine === generation.current) setState({ status: 'error' });
    }
  }, [id, transactionQuery, accounts, categories, commitments, preferences, clock]);

  useEffect(() => {
    void load();
    // Coming back (after an edit, say) reloads only when something was written meanwhile.
    return navigation.addListener('focus', () => {
      void (async () => {
        try {
          if ((await transactionQuery.dataVersion()) !== loadedVersion.current) await load();
        } catch {
          // The version could not be read: what is on screen stays.
        }
      })();
    });
  }, [load, navigation, transactionQuery]);

  if (state.status === 'loading') return <LoadingSkeleton bars={[['50%', 34], ['35%', 18], ['100%', 168], ['100%', 48]]} />;

  if (state.status === 'error') {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg, padding: space[16] }} accessibilityLiveRegion="assertive">
        <EmptyState variant="plain" message="This transaction could not be loaded." actionLabel="Retry" onAction={() => void load()} />
      </View>
    );
  }

  const page = { flexGrow: 1, backgroundColor: colors.bg, paddingTop: space[20], paddingHorizontal: space[16], paddingBottom: bottomClearance + space[16], gap: space[20] };

  if (state.status === 'missing') {
    return (
      <ScrollView style={{ flex: 1, backgroundColor: colors.bg }} contentContainerStyle={page}>
        <View>
          <Text maxFontSizeMultiplier={1.5} style={{ color: colors.n500, fontSize: type.hero.size, lineHeight: type.hero.lineHeight, fontWeight: '600' }}>—</Text>
          <Text style={{ color: colors.n600, fontSize: type.body.size, lineHeight: type.body.lineHeight, marginTop: 2 }}>Deleted</Text>
        </View>
      </ScrollView>
    );
  }

  const { detail, lookups, model, monthStartDay } = state;
  const moneyBack = moneyBackAction(detail.transaction, detail.backs);
  const categoryId = detail.transaction.categoryId;
  const hasBillScreen = navigation.getState().routeNames.includes('Bill') === true;
  const confirm = buildDeleteConfirm(detail, lookups);
  // The service refuses a copy that would touch an archived account (`archive_account_selected`), so it is not offered.
  const touchesArchived = [detail.transaction.fromAccountId, detail.transaction.toAccountId].some(
    (accountId) => accountId !== null && lookups.accounts.get(accountId)?.isArchived === true,
  );
  const amountColor = model.tone === 'pos' ? colors.pos : model.tone === 'masked' ? colors.n500 : colors.n900;

  /** S-09: the add sheet in edit mode. A money-back row also needs its purchase's other money-back rows (the room left). */
  const edit = async () => {
    if (busy.current) return;
    busy.current = true;
    setActionError(undefined);
    try {
      const parentBacks = detail.parent === null ? [] : ((await transactionQuery.getDetail(detail.parent.id))?.backs ?? []);
      const accountNames = Object.fromEntries([...lookups.accounts].map(([accountId, account]) => [accountId, account.name]));
      const rows = [detail.transaction, ...(detail.parent === null ? [] : [detail.parent]), ...detail.backs, ...detail.group];
      const maskedRowIds = new Set(rows.filter((r) => isMaskedAmount(r, lookups.accounts, lookups.hideAll)).map((r) => r.id));
      const masked = maskedRowIds.has(detail.transaction.id);
      // Reload after the save and after an Undo of it, so this screen never holds a stale `updatedAt` (S-09, D-02).
      const reload = () => void load();
      addSheet.openEdit({ detail, parentBacks, accountNames, masked, maskedRowIds, bill: lookups.bill }, { onSaved: reload, onUndone: reload });
    } catch {
      setActionError('This transaction could not be loaded.');
    } finally {
      busy.current = false;
    }
  };

  const duplicate = async () => {
    if (busy.current) return;
    busy.current = true;
    setActionError(undefined);
    try {
      const result = await transactions.duplicate(detail.transaction.id);
      if (!result.ok) {
        setActionError(result.error.message);
        return;
      }
      toast.show('Copied to today', { undoable: true });
    } catch {
      setActionError(storageError('write_failed').message);
    } finally {
      busy.current = false;
    }
  };

  const remove = async () => {
    if (busy.current) return;
    busy.current = true;
    setDeleting(true);
    setDeleteError(undefined);
    try {
      // Every linked record goes with the row once the sheet is confirmed (D-22); `updatedAt` guards a stale screen.
      const result = await transactions.delete(detail.transaction.id, true, detail.transaction.updatedAt);
      if (!result.ok) {
        setDeleteError(result.error.message);
        return;
      }
      setConfirming(false);
      navigation.goBack();
      toast.show(deletedMessage(result.value.linkedDeleted), { undoable: true });
    } catch {
      setDeleteError(storageError('write_failed').message);
    } finally {
      busy.current = false;
      setDeleting(false);
    }
  };

  return (
    <>
      <ScrollView style={{ flex: 1, backgroundColor: colors.bg }} contentContainerStyle={page}>
        <View>
          <Text
            accessibilityLabel={model.amountLabel}
            maxFontSizeMultiplier={1.5}
            style={{ color: amountColor, fontSize: type.hero.size, lineHeight: type.hero.lineHeight, fontWeight: '600', letterSpacing: -0.4, fontVariant: ['tabular-nums'] }}
          >
            {model.amount}
          </Text>
          <Text accessibilityRole="header" style={{ color: colors.n600, fontSize: type.body.size, lineHeight: type.body.lineHeight, marginTop: 2 }}>
            {model.headline}
          </Text>
          {model.effect !== null ? (
            <Text style={{ color: colors.n600, fontSize: type.caption.size, lineHeight: type.caption.lineHeight, marginTop: space[4] }}>{model.effect}</Text>
          ) : null}
        </View>

        <RowGroup>
          {model.rows.map((r) => {
            const label = `${r.key}, ${r.spoken ?? r.value}`;
            const style = [styles.detailRow, { paddingVertical: space[12], paddingHorizontal: space[16], gap: space[16] }];
            const content = (
              <>
                <Text style={{ flexShrink: 1, color: colors.n600, fontSize: type.caption.size, lineHeight: type.caption.lineHeight }}>{r.key}</Text>
                <Text style={{ flex: 1, minWidth: 96, textAlign: 'right', color: colors.n800, fontSize: type.body.size, lineHeight: type.body.lineHeight }}>{r.value}</Text>
              </>
            );
            const { commitmentId } = r;
            return commitmentId !== undefined && hasBillScreen ? (
              <Pressable
                key={r.key}
                accessibilityRole="button"
                accessibilityLabel={label}
                onPress={() => navigation.push('Bill', { commitmentId })}
                style={[style, styles.billRow]}
              >
                {({ pressed }) => (
                  <>
                    <PressOverlay pressed={pressed} radius={0} />
                    {content}
                    <Icon name="chevron_right" size={20} color={colors.n400} strokeWidth={2} />
                  </>
                )}
              </Pressable>
            ) : (
              <View key={r.key} accessible accessibilityLabel={label} style={style}>
                {content}
              </View>
            );
          })}
        </RowGroup>

        {model.linked !== null ? (
          <View style={{ backgroundColor: colors.infoBg, borderRadius: radius.md, padding: space[16], gap: space[8] }}>
            <Text style={{ color: colors.info, fontSize: type.caption.size, lineHeight: type.caption.lineHeight, fontWeight: '600' }}>{model.linked.title}</Text>
            {model.linked.rows.map((l) => (
              <Pressable
                key={l.id}
                accessibilityRole="button"
                accessibilityLabel={l.label}
                onPress={() => navigation.push('TransactionDetail', { id: l.id })}
                style={[styles.linkedRow, { gap: space[12] }]}
              >
                <Text style={{ flex: 1, color: colors.n800, fontSize: type.body.size, lineHeight: type.body.lineHeight }}>{l.title}</Text>
                <Text style={{ color: colors.n800, fontSize: type.body.size, lineHeight: type.body.lineHeight, fontWeight: '600', fontVariant: ['tabular-nums'] }}>{l.amount}</Text>
              </Pressable>
            ))}
          </View>
        ) : null}

        {actionError !== undefined ? <InlineAlert>{actionError}</InlineAlert> : null}

        <View style={{ gap: 10 }}>
          {moneyBack !== null ? (
            <OutlineAction
              label={moneyBack}
              filled
              buttonRef={refundButton}
              onPress={() => setRefund((r) => ({ visible: true, opening: r.opening + 1 }))}
            />
          ) : null}
          {/* A starting balance changes only through its account (doc 04 §6), so it has no Edit. */}
          {detail.transaction.kind === 'start' ? null : (
            <OutlineAction label="Edit" filled={detail.transaction.kind !== 'out'} onPress={() => void edit()} />
          )}
          {canDuplicate(detail.transaction.kind) && !touchesArchived ? <OutlineAction label="Duplicate to today" onPress={() => void duplicate()} /> : null}
          <OutlineAction
            label="Delete"
            danger
            onPress={() => {
              setDeleteError(undefined);
              setConfirming(true);
            }}
          />
        </View>
      </ScrollView>

      <ConfirmSheet
        visible={confirming}
        title={confirm.title}
        body={confirm.body}
        confirmLabel={confirm.confirmLabel}
        message={deleteError}
        busy={deleting}
        onConfirm={() => void remove()}
        onClose={() => setConfirming(false)}
      />

      {refund.opening > 0 ? (
        <MoneyBackSheet
          key={refund.opening}
          visible={refund.visible}
          parent={detail.transaction}
          backs={detail.backs}
          categoryName={(categoryId === null ? undefined : lookups.categories.get(categoryId)?.name) ?? ''}
          payeeName={detail.payeeNames[detail.transaction.id]}
          monthStartDay={monthStartDay}
          returnFocusTo={refundButton}
          onClose={() => setRefund((r) => ({ ...r, visible: false }))}
          onChanged={() => void load()}
        />
      ) : null}
    </>
  );
}

type ActionProps = { label: string; onPress: () => void; danger?: boolean; filled?: boolean; buttonRef?: RefObject<HostInstance | null> };

/** Prototype 245: a 48 dp bordered action; Delete reads in `crit`; Edit is filled unless the row is Spent (4437). */
function OutlineAction({ label, onPress, danger = false, filled = false, buttonRef }: ActionProps) {
  const { colors, type, radius } = useTheme();
  return (
    <Pressable
      ref={buttonRef}
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={[styles.action, { borderColor: filled ? colors.acc600 : colors.border, backgroundColor: filled ? colors.acc600 : undefined, borderRadius: radius.md }]}
    >
      {({ pressed }) => (
        <>
          <PressOverlay pressed={pressed} radius={radius.md} />
          <Text style={{ color: danger ? colors.crit : filled ? colors.onAccent : colors.n800, fontSize: type.bodyStrong.size, lineHeight: type.bodyStrong.lineHeight, fontWeight: '600' }}>{label}</Text>
        </>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  detailRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' },
  billRow: { minHeight: 48, alignItems: 'center' },
  linkedRow: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  action: { minHeight: 48, borderWidth: 1, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
});
