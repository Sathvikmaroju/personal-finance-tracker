import { useCallback, useEffect, useState } from 'react';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { Text } from 'react-native';
import { EmptyState } from '../../components/EmptyState';
import { Row, RowGroup } from '../../components/RowGroup';
import type { SettingsStackParamList } from '../../navigation/routes';
import { useServices } from '../../ServicesContext';
import { useTheme } from '../../theme/ThemeProvider';
import { LOAD_FAILED, ScreenBody, Section } from '../../components/ScreenParts';

type Props = NativeStackScreenProps<SettingsStackParamList, 'Settings'>;

/** The closing note (prototype 3684, S-19). */
const NOTE = 'Everything lives on this device. There is no account, no sync, and no bank connection.';

/**
 * S-19 Settings (BD-36): only the rows that work in this phase. "Your money" holds Account set-up and Categories, each
 * with a count and no balance (D-14). "App" holds Getting started, which replays onboarding (S-31, Task 42).
 */
export function SettingsScreen({ navigation }: Props) {
  const { accounts, categories } = useServices();
  const { colors, type } = useTheme();
  const [counts, setCounts] = useState<{ accounts: number; categories: number } | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    try {
      const [a, c] = await Promise.all([accounts.listActive(), categories.list()]);
      setCounts({ accounts: a.length, categories: c.length });
      setFailed(false);
    } catch {
      // A rejected read: a plain message and Retry, never the raw error (doc 20 §3).
      setFailed(true);
    }
  }, [accounts, categories]);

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
  if (counts === null) return <ScreenBody>{null}</ScreenBody>;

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
        </RowGroup>
      </Section>
      <Section title="App">
        <RowGroup>
          <Row
            title="Getting started"
            sub="Replay the first-run setup"
            iconName="check"
            chevron
            onPress={() => navigation.navigate('Onboarding')}
          />
        </RowGroup>
      </Section>
      <Text style={{ color: colors.n600, fontSize: type.caption.size, lineHeight: type.caption.lineHeight }}>{NOTE}</Text>
    </ScreenBody>
  );
}
