import { useEffect, useMemo, useState, type RefObject } from 'react';
import { Pressable, Text, View, type HostInstance } from 'react-native';
import { SYSTEM_IDS, type Account, type AccountId } from '../../../domain/entities';
import { accountIconForSubtype } from '../../../domain/icons';
import type { Money } from '../../../domain/money';
import { BottomSheet } from '../../components/BottomSheet';
import { EmptyState } from '../../components/EmptyState';
import { Icon } from '../../components/Icon';
import { Row, RowGroup } from '../../components/RowGroup';
import { usePrewarm, useServices } from '../../ServicesContext';
import { useTheme } from '../../theme/ThemeProvider';
import { balanceText, SUBTYPE_LABEL } from '../../viewmodels/accountsModel';
import { LOAD_FAILED, Section } from '../../components/ScreenParts';

/** The seeded system account's name (schema v1): Moved money that leaves the tracked accounts goes here (S-03). */
export const OUTSIDE_NAME = 'Somewhere else (not tracked)';

/** The two balance reads of one opening: the figures by account, and the Hide all switch (D-05e). */
type Balances = { byId: ReadonlyMap<AccountId, Money>; hideAll: boolean };

type Props = {
  visible: boolean;
  /** Which field opened the picker: "From" and "Paid from" ask "Paid from", "To" and "Into" ask "Into which account?" (prototype 2611). */
  field: 'from' | 'to';
  /** The chosen account, marked in the list. */
  selectedId: AccountId | null;
  onPick: (accountId: AccountId) => void;
  /** True for either side of a Moved entry (not when the other side is already Outside): the list ends with "Somewhere else (not tracked)" (S-03, PC-19, P1-34). */
  allowOutside?: boolean;
  /** Set when the list cannot be complete without a new account (a Moved entry with fewer than two). Shows "+ Add an account". */
  onAdd?: () => void;
  onClose: () => void;
  /** The field row that opened the sheet: focus goes back to it on close (doc 25 §8). */
  returnFocusTo?: RefObject<HostInstance | null>;
};

/**
 * S-03: the open accounts in two groups, "Money I have" and "Money I owe", each with its balance (C-06). It lists the
 * pre-warmed accounts, so an archived or system account is never offered (BD-48, T-79), and reads the balances when it
 * opens. A private balance, or any balance under Hide all, reads "Amount hidden" (BD-46).
 */
export function AccountPickerSheet({ visible, field, selectedId, allowOutside = false, onPick, onAdd, onClose, returnFocusTo }: Props) {
  const { colors, type, space } = useTheme();
  const prewarm = usePrewarm();
  const { accounts, preferences } = useServices();
  const [balances, setBalances] = useState<Balances | null>(null);
  const [balancesFailed, setBalancesFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  // Each opening reads the balances again, so a figure is never older than the last write.
  useEffect(() => {
    if (!visible) return;
    let active = true;
    setBalances(null);
    setBalancesFailed(false);
    Promise.all([accounts.listWithBalances(false), preferences.get()])
      .then(([list, prefs]) => {
        if (active) setBalances({ byId: new Map(list.map((i) => [i.account.id, i.balance])), hideAll: prefs.hideAll });
      })
      .catch(() => {
        if (active) setBalancesFailed(true);
      });
    return () => {
      active = false;
    };
  }, [visible, accounts, preferences, attempt]);

  const have = useMemo(() => prewarm.accounts.filter((a) => a.class === 'asset'), [prewarm.accounts]);
  const owe = useMemo(() => prewarm.accounts.filter((a) => a.class === 'owed'), [prewarm.accounts]);
  const loadFailed = prewarm.error && prewarm.accounts.length === 0;

  const row = (account: Account) => {
    const selected = account.id === selectedId;
    const balance = balances?.byId.get(account.id);
    const shown = balances === null || balance === undefined ? null : balanceText(account, balance, balances.hideAll);
    return (
      <Row
        key={account.id}
        title={account.name}
        sub={SUBTYPE_LABEL[account.subtype]}
        amount={shown?.amount}
        amountLabel={shown?.amountLabel}
        iconName={accountIconForSubtype(account.subtype)}
        role="radio"
        checked={selected}
        titleWeight={selected ? '600' : '500'}
        minHeight={52}
        onPress={() => onPick(account.id)}
        trailing={selected ? <Icon name="check" size={20} color={colors.acc600} strokeWidth={2} /> : undefined}
      />
    );
  };

  const group = (title: string, list: readonly Account[]) =>
    list.length === 0 ? null : (
      <Section title={title}>
        <RowGroup tone="bg">{list.map(row)}</RowGroup>
      </Section>
    );

  return (
    <BottomSheet visible={visible} title={field === 'to' ? 'Into which account?' : 'Paid from'} onRequestClose={onClose} returnFocusTo={returnFocusTo}>
      {loadFailed ? (
        <EmptyState variant="plain" message={LOAD_FAILED} actionLabel="Retry" onAction={prewarm.retry} />
      ) : (
        <>
          <View accessibilityRole="radiogroup" accessibilityLabel="Account" style={{ gap: space[16] }}>
            {group('Money I have', have)}
            {group('Money I owe', owe)}
            {allowOutside ? (
              <RowGroup tone="bg">
                <Row
                  title={OUTSIDE_NAME}
                  sub="Untracked"
                  iconName="wallet"
                  role="radio"
                  checked={selectedId === SYSTEM_IDS.outside}
                  titleWeight={selectedId === SYSTEM_IDS.outside ? '600' : '500'}
                  minHeight={52}
                  onPress={() => onPick(SYSTEM_IDS.outside)}
                  trailing={selectedId === SYSTEM_IDS.outside ? <Icon name="check" size={20} color={colors.acc600} strokeWidth={2} /> : undefined}
                />
              </RowGroup>
            ) : null}
          </View>
          {balancesFailed ? (
            <View style={{ gap: space[4] }}>
              <Text style={{ color: colors.n600, fontSize: type.caption.size, lineHeight: type.caption.lineHeight }}>{LOAD_FAILED}</Text>
              <Pressable accessibilityRole="button" onPress={() => setAttempt((n) => n + 1)} style={{ minHeight: 48, justifyContent: 'center' }}>
                <Text style={{ color: colors.acc600, fontSize: type.bodyStrong.size, lineHeight: type.bodyStrong.lineHeight, fontWeight: '600' }}>Retry</Text>
              </Pressable>
            </View>
          ) : null}
          {onAdd ? (
            <Pressable accessibilityRole="button" onPress={onAdd} style={{ minHeight: 48, justifyContent: 'center' }}>
              <Text style={{ color: colors.acc600, fontSize: type.bodyStrong.size, lineHeight: type.bodyStrong.lineHeight, fontWeight: '600' }}>
                + Add an account
              </Text>
            </Pressable>
          ) : null}
        </>
      )}
    </BottomSheet>
  );
}
