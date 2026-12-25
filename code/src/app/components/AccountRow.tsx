import type { AccountRowModel } from '../viewmodels/accountsModel';
import { Row } from './RowGroup';

type Props = {
  account: AccountRowModel;
  onPress: (accountId: string) => void;
};

/**
 * C-11: one account on a list (prototype 463-494): icon, name, sub line, balance, chevron. Its spoken label
 * is name, sub and balance, so "owed" comes with an owed card and "Amount hidden" replaces a masked figure
 * (BD-46). Text is already formatted by the view model; no figure is formatted here (boundary 5).
 */
export function AccountRow({ account, onPress }: Props) {
  return (
    <Row
      title={account.title}
      sub={account.sub}
      amount={account.amount}
      amountLabel={account.amountLabel}
      iconName={account.iconName}
      chevron
      onPress={() => onPress(account.id)}
    />
  );
}
