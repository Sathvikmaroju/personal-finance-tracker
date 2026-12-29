/**
 * The filter of the Transactions tab, held in memory for the export sheet's "Current filter" (Phase 7 Task 22,
 * MT7-12, PL7-13). It is gone after a restart.
 */
import type { TransactionFilter } from '../../application/transactionQueryService';
import { isFilteredList, toQueryFilter } from '../viewmodels/transactionListModel';
import type { FilterState } from '../viewmodels/filterModel';

/** Doc 17 §2: Period is a filter, and it is "This month" until the person chooses another. */
const DEFAULT_FILTER: TransactionFilter = { period: 'this' };

let current: TransactionFilter = DEFAULT_FILTER;

/**
 * The export holds what the list shows (PL7-13, P1-37). Only "All time" with nothing else chosen is "no filter": it
 * is kept empty, which exports everything (NC7-139).
 */
export function publishTransactionFilter(filter: FilterState): void {
  const none = filter.period === 'all' && !isFilteredList(filter);
  current = none ? {} : { ...toQueryFilter(filter), period: filter.period ?? 'this' };
}

export function clearTransactionFilter(): void {
  current = DEFAULT_FILTER;
}

export function currentTransactionFilter(): TransactionFilter {
  return current;
}
