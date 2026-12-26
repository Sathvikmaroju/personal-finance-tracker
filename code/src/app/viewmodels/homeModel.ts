/**
 * The view model of Home (S-01, BD-38): plain strings and a state for the screen. It does no financial arithmetic:
 * the figures come from the account summary and go through the money formatter. BD-38 leaves out Left to spend,
 * Spent this month, the insight and the reliability line. The totals stay visible under Hide all (D-05e).
 */
import type { AccountSummary } from '../../application/accountService';
import { isZero } from '../../domain/money';
import { periodRange } from '../../domain/periods';
import type { IsoDate } from '../../domain/time';
import { formatDate } from '../format/dates';
import { formatMoneyRow } from '../format/money';

export const HOME_FIRST_USE_MESSAGE = 'Add your first expense to see where your money goes.';
export const HOME_FIRST_USE_ACTION = 'Record something';
export const HOME_NO_ACCOUNTS_ACTION = 'Add an account';

export type HomeState = 'noAccounts' | 'firstUse' | 'ready';

export interface HomeModel {
  state: HomeState;
  /** Plain text under the label: "16 Aug · Aug 2026", or the range when the month does not start on the 1st (D-15). */
  dateLine: string;
  hero: string;
  heroLabel: string;
  owedLine: string;
  owedLabel: string;
}

export interface HomeInput {
  summary: AccountSummary;
  /** Listed accounts: not archived, not system. */
  accountCount: number;
  /** Entries the user made: start rows are not counted. */
  entryCount: number;
  today: IsoDate;
  monthStartDay: number;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** The period that holds `date`: "Aug 2026", or its range when the month starts on another day (D-15). */
export function periodLabel(date: IsoDate, monthStartDay: number, today: IsoDate = date): string {
  const range = periodRange('this', date, monthStartDay);
  if (monthStartDay === 1) return `${MONTHS[Number(range.start.slice(5, 7)) - 1]} ${range.start.slice(0, 4)}`;
  return `${formatDate(range.start, today, { relative: false })} – ${formatDate(range.end, today, { relative: false })}`;
}

export function buildHomeModel({ summary, accountCount, entryCount, today, monthStartDay }: HomeInput): HomeModel {
  const hero = formatMoneyRow(summary.available, 'none');
  const owed = isZero(summary.owed) ? null : formatMoneyRow(summary.owed, 'none');
  return {
    state: accountCount === 0 ? 'noAccounts' : entryCount === 0 ? 'firstUse' : 'ready',
    dateLine: `${formatDate(today, today, { relative: false })} · ${periodLabel(today, monthStartDay)}`,
    hero,
    heroLabel: `Money available, ${hero}. Opens your accounts.`,
    owedLine: owed === null ? 'You owe nothing' : `You owe ${owed}`,
    owedLabel: owed === null ? 'You owe nothing.' : `Separately, you owe ${owed}. Opens your accounts.`,
  };
}
