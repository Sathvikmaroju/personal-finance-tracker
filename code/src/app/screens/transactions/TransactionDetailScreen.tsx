import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { TransactionDetail } from '../../../application/transactionQueryService';
import { storageError } from '../../../domain/errors';
import { ConfirmSheet } from '../../components/ConfirmSheet';
import { EmptyState } from '../../components/EmptyState';
import { InlineAlert } from '../../components/InlineAlert';
import { PressOverlay } from '../../components/PressOverlay';
import { RowGroup } from '../../components/RowGroup';
import { useToast } from '../../components/ToastHost';
import type { HomeStackParamList } from '../../navigation/routes';
import { useServices } from '../../ServicesContext';
import { useTheme } from '../../theme/ThemeProvider';
import {
  buildDeleteConfirm,
  buildDetailModel,
  deletedMessage,
  type DetailLookups,
  type TransactionDetailModel,
} from '../../viewmodels/transactionDetailModel';

/**
 * S-08, the `TransactionDetail { id }` route of the Home and Transactions stacks (brief S-08, prototype 222-250 and
 * `detailVals` 4402-4444). Phase 2 actions: Duplicate to today and Delete; Edit arrives with Task 43 (BD-53 gives delete
 * and duplicate an Undo toast). A row that no longer exists shows "Deleted" (4404). Errors show inline.
 */
type Props = {
  navigation: Pick<NativeStackNavigationProp<HomeStackParamList, 'TransactionDetail'>, 'push' | 'goBack' | 'addListener'>;
  route: { params: { id: string } };
};

/** The tab bar (66) plus the Add button's 56 and its 16 margin (brief §2.3, FX-25): the FAB never covers the last action. */
const BOTTOM_CLEARANCE = 66 + 56 + 16;

type Loaded = { detail: TransactionDetail; lookups: DetailLookups; model: TransactionDetailModel };
type State = { status: 'loading' } | { status: 'error' } | { status: 'missing' } | ({ status: 'ready' } & Loaded);

export function TransactionDetailScreen({ navigation, route }: Props) {
  const { id } = route.params;
  const { transactions, transactionQuery, accounts, categories, preferences, clock } = useServices();
  const toast = useToast();
  const { colors, type, space, radius } = useTheme();
  const [state, setState] = useState<State>({ status: 'loading' });
  const [confirming, setConfirming] = useState(false);
  const [deleteError, setDeleteError] = useState<string | undefined>();
  const [deleting, setDeleting] = useState(false);
  const [actionError, setActionError] = useState<string | undefined>();
  const busy = useRef(false);
  const generation = useRef(0);
  /** The `canonical_version` the screen was read at: a return reloads only when it has moved. */
  const loadedVersion = useRef<number | null>(null);

  const load = useCallback(async () => {
    const mine = ++generation.current;
    try {
      // Read before the data, so a write that lands mid-load leaves the stored version behind and the next focus reloads.
      const version = await transactionQuery.dataVersion();
      const [detail, accountList, categoryList, prefs] = await Promise.all([
        transactionQuery.getDetail(id),
        accounts.listWithBalances(true),
        categories.list({ includeSystem: true }),
        preferences.get(),
      ]);
      if (mine !== generation.current) return;
      loadedVersion.current = version;
      if (detail === null) {
        setState({ status: 'missing' });
        return;
      }
      const lookups: DetailLookups = {
        accounts: new Map(accountList.map(({ account }) => [account.id, account] as const)),
        categories: new Map(categoryList.map((c) => [c.id, c] as const)),
        hideAll: prefs.hideAll,
        today: clock.today(),
      };
      setState({ status: 'ready', detail, lookups, model: buildDetailModel(detail, lookups) });
    } catch {
      // A storage failure: plain words and Retry (doc 18 §5), never an exception.
      if (mine === generation.current) setState({ status: 'error' });
    }
  }, [id, transactionQuery, accounts, categories, preferences, clock]);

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

  if (state.status === 'loading') return <View style={{ flex: 1, backgroundColor: colors.bg }} />;

  if (state.status === 'error') {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg, padding: space[16] }} accessibilityLiveRegion="assertive">
        <EmptyState variant="plain" message="This transaction could not be loaded." actionLabel="Retry" onAction={() => void load()} />
      </View>
    );
  }

  const page = { flexGrow: 1, backgroundColor: colors.bg, paddingTop: space[20], paddingHorizontal: space[16], paddingBottom: BOTTOM_CLEARANCE + space[16], gap: space[20] };

  if (state.status === 'missing') {
    return (
      <ScrollView style={{ flex: 1, backgroundColor: colors.bg }} contentContainerStyle={page}>
        <View>
          <Text style={{ color: colors.n500, fontSize: type.hero.size, lineHeight: type.hero.lineHeight, fontWeight: '600' }}>—</Text>
          <Text style={{ color: colors.n600, fontSize: type.body.size, lineHeight: type.body.lineHeight, marginTop: 2 }}>Deleted</Text>
        </View>
      </ScrollView>
    );
  }

  const { detail, lookups, model } = state;
  const confirm = buildDeleteConfirm(detail, lookups);
  const amountColor = model.tone === 'pos' ? colors.pos : model.tone === 'masked' ? colors.n500 : colors.n900;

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
          {model.rows.map((r) => (
            <View
              key={r.key}
              accessible
              accessibilityLabel={`${r.key}, ${r.value}`}
              style={[styles.detailRow, { paddingVertical: space[12], paddingHorizontal: 14, gap: space[16] }]}
            >
              <Text style={{ flexShrink: 0, color: colors.n600, fontSize: type.caption.size, lineHeight: 20 }}>{r.key}</Text>
              <Text style={{ flex: 1, textAlign: 'right', color: colors.n800, fontSize: type.body.size, lineHeight: 20 }}>{r.value}</Text>
            </View>
          ))}
        </RowGroup>

        {model.linked !== null ? (
          <View style={{ backgroundColor: colors.infoBg, borderRadius: radius.md, padding: 14, gap: space[8] }}>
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
          <OutlineAction label="Duplicate to today" onPress={() => void duplicate()} />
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
    </>
  );
}

/** Prototype 245: a 48 dp bordered action; Delete reads in `crit`. */
function OutlineAction({ label, onPress, danger = false }: { label: string; onPress: () => void; danger?: boolean }) {
  const { colors, type, radius } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={[styles.action, { borderColor: colors.border, borderRadius: radius.md }]}
    >
      {({ pressed }) => (
        <>
          <PressOverlay pressed={pressed} radius={radius.md} />
          <Text style={{ color: danger ? colors.crit : colors.n800, fontSize: type.bodyStrong.size, lineHeight: type.bodyStrong.lineHeight, fontWeight: '600' }}>{label}</Text>
        </>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  detailRow: { flexDirection: 'row', justifyContent: 'space-between' },
  linkedRow: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  action: { minHeight: 48, borderWidth: 1, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
});
