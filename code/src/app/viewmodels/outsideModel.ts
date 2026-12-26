/**
 * The view model of the "Somewhere else" screen (brief §5.4, prototype `scr_outside` 3952-3967): plain strings for the
 * screen. It does no financial arithmetic: each label's figure comes from the domain summary. There is no total across
 * labels (MT-5), and a fully withdrawn label carries no amount (T-85). The rows are moves, so they stay visible under
 * Hide all (D-05c). No account is in view, so a row has no sign (BD-12).
 */
import { SYSTEM_IDS, type Account, type AccountId, type TransactionId } from '../../domain/entities';
import type { OutsideLabelSummary } from '../../domain/outside';
import type { IsoDate } from '../../domain/time';
import { formatDate } from '../format/dates';
import { formatMoneyRow } from '../format/money';

export interface OutsideRowModel {
  id: TransactionId;
  title: string;
  sub: string;
  amount: string;
  /** One spoken label for the whole row. */
  label: string;
}

export interface OutsideSectionModel {
  key: string;
  title: string;
  /** The amount put in followed by "put in", or "fully withdrawn". */
  aside: string;
  rows: OutsideRowModel[];
}

/** The sections in the order the summaries arrive: largest first, withdrawn last. */
export function buildOutsideModel(
  summaries: readonly OutsideLabelSummary[],
  accounts: ReadonlyMap<AccountId, Account>,
  today: IsoDate,
): OutsideSectionModel[] {
  return summaries.map((summary) => ({
    key: summary.key,
    title: summary.label,
    aside: summary.putIn === null ? 'fully withdrawn' : `${formatMoneyRow(summary.putIn, 'none')} put in`,
    rows: summary.rows.map((row) => {
      const out = row.toAccountId === SYSTEM_IDS.outside;
      const tracked = out ? row.fromAccountId : row.toAccountId;
      const account = (tracked === null ? undefined : accounts.get(tracked)?.name) ?? '';
      const title = out ? 'Put in' : 'Taken back out';
      const amount = formatMoneyRow(row.amount, 'none');
      const date = formatDate(row.date, today, { relative: false });
      return { id: row.id, title, sub: `Moved · ${date} · ${account}`, amount, label: `${title}, Moved, ${amount}, ${date}, ${account}` };
    }),
  }));
}
