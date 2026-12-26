import { useEffect, useState } from 'react';
import type { Account, AccountId } from '../../../domain/entities';
import { accountIconForSubtype } from '../../../domain/icons';
import { BottomSheet } from '../../components/BottomSheet';
import { Button } from '../../components/Button';
import { EmptyState } from '../../components/EmptyState';
import { Row, RowGroup } from '../../components/RowGroup';
import { LOAD_FAILED } from '../../components/ScreenParts';
import { useServices } from '../../ServicesContext';
import { SUBTYPE_LABEL } from '../../viewmodels/accountsModel';

type Props = {
  visible: boolean;
  onPick: (accountId: AccountId) => void;
  onAddAccount: () => void;
  onClose: () => void;
};

/**
 * Settings "Balance check": which account to check (Phase 3 brief §5.8, ND3-2). Active user accounts only, with no
 * balance; a masked one is listed too, and the check sheet shows it masked.
 */
export function BalanceCheckChooserSheet({ visible, onPick, onAddAccount, onClose }: Props) {
  const { accounts } = useServices();
  const [list, setList] = useState<readonly Account[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  // Each opening reads the accounts again.
  useEffect(() => {
    if (!visible) return;
    let active = true;
    setList(null);
    setFailed(false);
    accounts
      .listUser(false)
      .then((all) => {
        if (active) setList(all);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [visible, accounts, attempt]);

  return (
    <BottomSheet visible={visible} title="Check which account?" onRequestClose={onClose}>
      {failed ? (
        <EmptyState variant="plain" message={LOAD_FAILED} actionLabel="Retry" onAction={() => setAttempt((n) => n + 1)} />
      ) : list === null ? null : list.length === 0 ? (
        <Button label="Add an account" onPress={onAddAccount} />
      ) : (
        <RowGroup tone="bg">
          {list.map((account) => (
            <Row
              key={account.id}
              title={account.name}
              sub={SUBTYPE_LABEL[account.subtype]}
              iconName={accountIconForSubtype(account.subtype)}
              onPress={() => onPick(account.id)}
            />
          ))}
        </RowGroup>
      )}
    </BottomSheet>
  );
}
