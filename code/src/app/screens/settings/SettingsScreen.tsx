import { useCallback, useEffect, useState } from 'react';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { Text } from 'react-native';
import type { AccountId } from '../../../domain/entities';
import { EmptyState } from '../../components/EmptyState';
import { LoadingSkeleton } from '../../components/LoadingSkeleton';
import { Row, RowGroup } from '../../components/RowGroup';
import type { SettingsStackParamList } from '../../navigation/routes';
import { useServices } from '../../ServicesContext';
import { useTheme } from '../../theme/ThemeProvider';
import { LOAD_FAILED, ScreenBody, Section } from '../../components/ScreenParts';
import { BalanceCheckSheet } from '../accounts/BalanceCheckSheet';
import { BalanceCheckChooserSheet } from './BalanceCheckChooserSheet';

type Props = NativeStackScreenProps<SettingsStackParamList, 'Settings'>;

/** The closing note (prototype 3684, S-19). */
const NOTE = 'Everything lives on this device. There is no account, no sync, and no bank connection.';

const counted = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`;

/**
 * S-19 Settings (BD-36): only the rows that work in this phase. "Your money" holds Account set-up and Categories, each
 * with a count and no balance (D-14), Regular
 * bills and Spending limits with their counts (BD-07), then Balance check, which asks for the account first (P2-02). "App" holds Your data (Phase 7), Getting started, which replays onboarding (S-31, Task 42), and About.
 */
export function SettingsScreen({ navigation }: Props) {
  const { accounts, categories, commitments, limits } = useServices();
  const { colors, type } = useTheme();
  const [counts, setCounts] = useState<{ accounts: number; categories: number; bills: number; limits: number } | null>(null);
  const [failed, setFailed] = useState(false);
  const [choosing, setChoosing] = useState(false);
  /** `opening` keys the check sheet, so each opening starts empty; 0 means it was never opened. */
  const [check, setCheck] = useState<{ accountId: AccountId; visible: boolean; opening: number } | null>(null);

  const load = useCallback(async () => {
    try {
      const [a, c, bills, overview] = await Promise.all([accounts.listActive(), categories.list(), commitments.list(), limits.overview()]);
      setCounts({ accounts: a.length, categories: c.length, bills: bills.length, limits: overview.rows.length });
      setFailed(false);
    } catch {
      // A rejected read: a plain message and Retry, never the raw error (doc 20 §3).
      setFailed(true);
    }
  }, [accounts, categories, commitments, limits]);

  // Load on mount, and again when a child screen returns here with a change.
  useEffect(() => {
    void load();
    return navigation.addListener('focus', () => void load());
  }, [load, navigation]);

  if (failed) {
    return (
      <ScreenBody>
        <EmptyState variant="plain" message={LOAD_FAILED} actionLabel="Retry" onAction={() => void load()} />
      </ScreenBody>
    );
  }
  if (counts === null) return <LoadingSkeleton bars={[['30%', 18], ['100%', 280], ['20%', 18], ['100%', 112]]} />;

  return (
    <ScreenBody>
      <Section title="Your money">
        <RowGroup>
          <Row
            title="Account set-up"
            sub={`${counts.accounts} accounts`}
            iconName="wallet"
            chevron
            onPress={() => navigation.navigate('AccountSetup')}
          />
          <Row
            title="Categories"
            sub={`${counts.categories} categories`}
            iconName="tag"
            chevron
            onPress={() => navigation.navigate('Categories')}
          />
          <Row
            title="Regular bills"
            sub={counted(counts.bills, 'bill')}
            iconName="bills"
            chevron
            onPress={() => navigation.navigate('Commitments')}
          />
          <Row
            title="Spending limits"
            sub={counted(counts.limits, 'limit')}
            iconName="tab_reports"
            chevron
            onPress={() => navigation.navigate('Limits')}
          />
          <Row
            title="Balance check"
            sub="Compare an account with what is really there"
            iconName="not_recorded"
            chevron
            onPress={() => setChoosing(true)}
          />
        </RowGroup>
      </Section>
      <Section title="App">
        <RowGroup>
          <Row
            title="Your data"
            sub="Backup, export, erase"
            iconName="move"
            chevron
            onPress={() => navigation.navigate('YourData')}
          />
          <Row
            title="Getting started"
            sub="Replay the first-run setup"
            iconName="check"
            chevron
            onPress={() => navigation.navigate('Onboarding')}
          />
          <Row
            title="About"
            sub="Version 1.0 · offline only"
            iconName="other"
            chevron
            onPress={() => navigation.navigate('About')}
          />
        </RowGroup>
      </Section>
      <Text style={{ color: colors.n600, fontSize: type.caption.size, lineHeight: type.caption.lineHeight }}>{NOTE}</Text>
      <BalanceCheckChooserSheet
        visible={choosing}
        onClose={() => setChoosing(false)}
        onPick={(accountId) => {
          setChoosing(false);
          setCheck((c) => ({ accountId, visible: true, opening: (c?.opening ?? 0) + 1 }));
        }}
        onAddAccount={() => {
          setChoosing(false);
          navigation.navigate('AccountEditor');
        }}
      />
      {check !== null ? (
        <BalanceCheckSheet
          key={check.opening}
          visible={check.visible}
          accountId={check.accountId}
          onClose={() => setCheck((c) => (c === null ? c : { ...c, visible: false }))}
          // Nothing on this screen depends on a balance.
          onDone={() => {}}
        />
      ) : null}
    </ScreenBody>
  );
}
