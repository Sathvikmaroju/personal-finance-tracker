import { Text } from 'react-native';
import type { TransactionDetail } from '../../../application/transactionQueryService';
import type { AccountId, CategoryId } from '../../../domain/entities';
import { refundSummary } from '../../../domain/linked';
import type { Money } from '../../../domain/money';
import { BottomSheet } from '../../components/BottomSheet';
import { OptionList } from '../../components/OptionList';
import { formatMoneyRow, MASKED } from '../../format/money';
import { useTheme } from '../../theme/ThemeProvider';

/** Names the sheet needs to say what a linked row is. */
export interface LinkedNames {
  /** True when the row's amount is masked (D-05c, D-05e): its figure shows as the mask. */
  hidden: (rowId: string) => boolean;
  account: (id: AccountId | null) => string | null;
  category: (id: CategoryId | null) => string | null;
}

/**
 * Prototype `linkedRecords` (2086-2099), without the split line (split is P2): what this entry is linked to, in plain
 * words. The bill it pays first, then group rows, money that came back, and the purchase it came back from.
 */
export function linkedRecordList(detail: TransactionDetail, names: LinkedNames, billName?: string): string[] {
  const out: string[] = billName === undefined ? [] : [`the ${billName} bill it pays`];
  const money = (value: Money, rowId?: string) => (rowId !== undefined && names.hidden(rowId) ? MASKED : formatMoneyRow(value, 'none'));
  if (detail.group.length > 0) {
    const parts = detail.group.map((x) => {
      const what = x.kind === 'move' ? ` moved to ${names.account(x.toAccountId) ?? 'another account'}` : ` ${names.category(x.categoryId) ?? 'transaction'}`;
      return `${money(x.amount, x.id)}${what}`;
    });
    out.push(`${parts.join(', ')} recorded with it`);
  }
  if (detail.backs.length > 0) {
    out.push(`${money(refundSummary(detail.transaction.amount, detail.backs).cameBack)} that came back on it`);
  }
  if (detail.parent !== null) out.push(`the ${money(detail.parent.amount, detail.parent.id)} purchase it came back from`);
  return out;
}

type Props = {
  visible: boolean;
  /** What the entry is linked to, from `linkedRecordList`. */
  records: readonly string[];
  /** "Save the new amount": the links stay and the amount changes. */
  onSave: () => void;
  /** "Go back to the sheet", the close button, a backdrop tap and Android back: nothing is saved. */
  onBack: () => void;
};

/**
 * S-09, prototype `editwarn` (2416-2427): a linked row asks before its amount changes (D-22). The split row of the
 * prototype is P2 and is not built.
 */
export function LinkedAmountSheet({ visible, records, onSave, onBack }: Props) {
  const { colors, type } = useTheme();
  return (
    <BottomSheet visible={visible} title="Change a linked amount?" onRequestClose={onBack}>
      <Text style={{ color: colors.n600, fontSize: type.body.size, lineHeight: type.body.lineHeight }}>
        {`This entry is linked to ${records.join('; ')}.`}
      </Text>
      <OptionList
        options={[
          { key: 'save', label: 'Save the new amount', sub: 'The links stay; only this amount changes' },
          { key: 'back', label: 'Go back to the sheet', sub: 'Leave the amount as it was' },
        ]}
        onSelect={(key) => (key === 'save' ? onSave() : onBack())}
      />
    </BottomSheet>
  );
}
