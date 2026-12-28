import type { AppServices } from '../application/createServices';
import type { CommitmentId } from '../domain/entities';
import type { IsoDate } from '../domain/time';
import { formatDate } from './format/dates';
import { buildPaymentRow } from './viewmodels/commitmentsModel';
import type { TransactionRowModel } from './viewmodels/transactionListModel';

/**
 * The payments that can be linked to one open date, as rows: the link step of every overdue sheet. The list has no day
 * headers, so each sub line starts with the payment's date (prototype 3554: "date · account").
 */
export async function readCandidateRows(
  {
    commitments,
    accounts,
    categories,
    preferences,
    transactionQuery,
    clock,
  }: Pick<AppServices, 'commitments' | 'accounts' | 'categories' | 'preferences' | 'transactionQuery' | 'clock'>,
  commitmentId: CommitmentId,
  dueDate: IsoDate,
): Promise<TransactionRowModel[]> {
  const [found, accountList, categoryList, prefs] = await Promise.all([
    commitments.linkCandidates(commitmentId, dueDate),
    accounts.listUser(true),
    categories.list({ includeSystem: true }),
    preferences.get(),
  ]);
  const details = await Promise.all(found.map((t) => transactionQuery.getDetail(t.id)));
  const context = {
    accounts: new Map(accountList.map((a) => [a.id, a] as const)),
    categories: new Map(categoryList.map((c) => [c.id, c] as const)),
    hideAll: prefs.hideAll,
    showNotes: prefs.showNotes,
    today: clock.today(),
  };
  return details.flatMap((d) => {
    if (d === null) return [];
    const row = buildPaymentRow(d, context);
    return [{ ...row, sub: `${formatDate(d.transaction.date, context.today, { relative: true })} · ${row.sub}` }];
  });
}
