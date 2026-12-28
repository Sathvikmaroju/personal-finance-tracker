import { useState, type RefObject } from 'react';
import { Text, View, type HostInstance } from 'react-native';
import type { TransactionId } from '../../domain/entities';
import type { IsoDate } from '../../domain/time';
import { FULL_MONTHS } from '../format/dates';
import { useTheme } from '../theme/ThemeProvider';
import type { TransactionRowModel } from '../viewmodels/transactionListModel';
import { BottomSheet } from './BottomSheet';
import { EmptyState } from './EmptyState';
import { PanelLoading } from './ExplanationSheet';
import { InlineAlert } from './InlineAlert';
import { OptionList } from './OptionList';
import { TransactionRow } from './TransactionRow';

/** What the sheet needs to know about the open date; the screen's view model fills it. */
export type OverdueOccurrence = {
  dueDate: IsoDate;
  /** True for a date before the current period: the skip action then names its month (G5-b). */
  beforeThisPeriod: boolean;
  /** True for a date that is due now, not overdue (PL5-3): the skip action then has no "overdue" line. */
  dueNow: boolean;
} & (
  | {
      kind: 'out';
      /** False for a bill with no payee: the link step then explains its match rule (PL5-4). */
      hasPayee: boolean;
    }
  | {
      kind: 'move';
      /** The target account, named on the link step. */
      toAccountName: string;
    }
);

type Props = {
  visible: boolean;
  /** Null only while the sheet is hidden. */
  occurrence: OverdueOccurrence | null;
  /** "{name} · was due {d Mon}" or "{name} · due now". */
  title: string;
  /** "Link a payment" was chosen: the screen starts to read the candidates. */
  onLink: () => void;
  onRecord: () => void;
  onSkip: () => void;
  /** Newest first, at most 20 (PL5-23). Null while they are being read. */
  candidates: readonly TransactionRowModel[] | null;
  onPickCandidate: (id: TransactionId) => void;
  onClose: () => void;
  /** A refused link or skip, or a failed read of the candidates. */
  message?: string | null;
  returnFocusTo?: RefObject<HostInstance | null>;
};

/**
 * The overdue sheet (brief §5.8, ND5-3, P5-5): three actions, then, after "Link a payment", the payments that can pay
 * the date. It is controlled: the screen writes, shows the toast and closes it.
 */
export function OverdueSheet({ visible, occurrence, title, onClose, returnFocusTo, ...body }: Props) {
  const [linking, setLinking] = useState(false);
  // A closed sheet opens again at the actions.
  if (!visible && linking) setLinking(false);

  return (
    <BottomSheet visible={visible} title={linking ? 'Link a payment' : title} onRequestClose={onClose} returnFocusTo={returnFocusTo}>
      {occurrence === null ? null : (
        <Body
          {...body}
          occurrence={occurrence}
          linking={linking}
          onLink={() => {
            setLinking(true);
            body.onLink();
          }}
        />
      )}
    </BottomSheet>
  );
}

type BodyProps = Pick<Props, 'onLink' | 'onRecord' | 'onSkip' | 'candidates' | 'onPickCandidate' | 'message'> & {
  occurrence: OverdueOccurrence;
  linking: boolean;
};

function Body({ occurrence, linking, onLink, onRecord, onSkip, candidates, onPickCandidate, message }: BodyProps) {
  const { colors, type, space } = useTheme();
  const alert = message ? <InlineAlert>{message}</InlineAlert> : null;

  if (!linking) {
    const month = FULL_MONTHS[Number(occurrence.dueDate.slice(5, 7)) - 1];
    const act = { link: onLink, record: onRecord, skip: onSkip };
    return (
      <>
        {alert}
        <OptionList
          options={[
            { key: 'link', label: 'Link a payment', sub: 'Pick one you already recorded' },
            { key: 'record', label: 'Record it now', sub: 'Opens the keypad pre-filled' },
            {
              key: 'skip',
              label: occurrence.beforeThisPeriod ? `Skip ${month}` : 'Skip this month',
              sub: occurrence.dueNow ? undefined : 'Removes it from your overdue bills',
            },
          ]}
          onSelect={(key) => act[key as keyof typeof act]()}
        />
      </>
    );
  }

  const intro =
    occurrence.kind === 'move'
      ? `Pick the move that paid this. These are recent moves into ${occurrence.toAccountName}.`
      : 'Pick the payment that paid this bill. These are recent payments with the same payee, or the same category when the bill has no payee.';
  const text = { color: colors.n600, fontSize: type.body.size, lineHeight: type.body.lineHeight } as const;

  return (
    <>
      <Text style={text}>{intro}</Text>
      {occurrence.kind === 'out' && !occurrence.hasPayee ? (
        <Text style={text}>
          A bill with no payee does not match a payment that names another bill’s payee. Link that payment yourself.
        </Text>
      ) : null}
      {alert}
      {candidates === null ? (
        message ? null : (
          <PanelLoading />
        )
      ) : candidates.length === 0 ? (
        <EmptyState variant="plain" message="No payment fits this bill yet." actionLabel="Record it now" onAction={onRecord} />
      ) : (
        // The rows carry their own side margin (C-10); the sheet body already pads.
        <View style={{ marginHorizontal: -space[16] }}>
          {candidates.map((row, i) => (
            <TransactionRow
              key={row.id}
              row={row}
              first={i === 0}
              last={i === candidates.length - 1}
              onPress={(id) => onPickCandidate(id as TransactionId)}
            />
          ))}
        </View>
      )}
    </>
  );
}
