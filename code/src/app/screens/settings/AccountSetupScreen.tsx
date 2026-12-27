import { useCallback, useEffect, useState } from 'react';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { Text, View } from 'react-native';
import type { Account } from '../../../domain/entities';
import { storageError } from '../../../domain/errors';
import { accountIconForSubtype } from '../../../domain/icons';
import { Button } from '../../components/Button';
import { EmptyState } from '../../components/EmptyState';
import { LoadingSkeleton } from '../../components/LoadingSkeleton';
import { Row, RowGroup } from '../../components/RowGroup';
import { useToast } from '../../components/ToastHost';
import type { SettingsStackParamList } from '../../navigation/routes';
import { useServices } from '../../ServicesContext';
import { useTheme } from '../../theme/ThemeProvider';
import { SUBTYPE_LABEL } from '../../viewmodels/accountsModel';
import { LOAD_FAILED, ScreenBody, Section } from '../../components/ScreenParts';

type Props = NativeStackScreenProps<SettingsStackParamList, 'AccountSetup'>;

/**
 * S-13 "Account set-up" (BD-07, D-14): every account by name and type, with no balance and no rupee amount. Archived accounts
 * sit in a second group with "Bring this account back". A row opens the editor; "Add an account" opens it empty.
 */
export function AccountSetupScreen({ navigation }: Props) {
  const { accounts } = useServices();
  const toast = useToast();
  const { colors, type, space } = useTheme();
  const [rows, setRows] = useState<Account[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [notice, setNotice] = useState<string | undefined>();

  const load = useCallback(async () => {
    try {
      setRows(await accounts.listUser(true));
      setFailed(false);
    } catch {
      // A rejected read: a plain message and Retry, never the raw error (doc 20 §3).
      setFailed(true);
    }
  }, [accounts]);

  // Load on mount, and again whenever the editor returns here with a change.
  useEffect(() => {
    void load();
    return navigation.addListener('focus', () => void load());
  }, [load, navigation]);

  const bringBack = async (account: Account) => {
    setNotice(undefined);
    try {
      const result = await accounts.unarchive(account.id);
      if (!result.ok) {
        setNotice(result.error.message);
        return;
      }
      toast.show(`${account.name} brought back`);
    } catch {
      setNotice(storageError('write_failed').message);
    }
    await load();
  };

  if (failed) {
    return (
      <ScreenBody>
        <EmptyState variant="plain" message={LOAD_FAILED} actionLabel="Retry" onAction={() => void load()} />
      </ScreenBody>
    );
  }
  if (rows === null) return <LoadingSkeleton bars={[['100%', 56], ['100%', 56], ['100%', 56]]} />;

  const active = rows.filter((a) => !a.isArchived);
  const archived = rows.filter((a) => a.isArchived);
  const open = (account: Account) => navigation.navigate('AccountEditor', { accountId: account.id });
  const row = (account: Account) => (
    <Row
      key={account.id}
      title={account.name}
      sub={SUBTYPE_LABEL[account.subtype]}
      iconName={accountIconForSubtype(account.subtype)}
      chevron
      onPress={() => open(account)}
    />
  );

  return (
    <ScreenBody>
      {notice !== undefined ? (
        <Text accessibilityRole="alert" style={{ color: colors.att, fontSize: type.caption.size, lineHeight: type.caption.lineHeight }}>
          {notice}
        </Text>
      ) : null}
      {active.length > 0 ? <RowGroup>{active.map(row)}</RowGroup> : null}
      {archived.length > 0 ? (
        <Section title="Archived" aside={String(archived.length)}>
          <View style={{ gap: space[12] }}>
            {archived.map((account) => (
              <View key={account.id} style={{ gap: space[8] }}>
                <RowGroup>{row(account)}</RowGroup>
                <Button
                  label="Bring this account back"
                  accessibilityLabel={`Bring this account back, ${account.name}`}
                  variant="secondary"
                  onPress={() => void bringBack(account)}
                />
              </View>
            ))}
          </View>
        </Section>
      ) : null}
      <Button label="Add an account" onPress={() => navigation.navigate('AccountEditor')} />
    </ScreenBody>
  );
}
