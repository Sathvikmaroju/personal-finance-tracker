/**
 * The view model of the Accounts list (S-11, C-11): plain strings and flags for the screen. It does no financial
 * arithmetic: every total comes from the service summary, and every figure goes through the money formatter.
 * Masking follows doc 04 §11.1 (D-05c, D-05e): a balance is masked for a private account or under Hide all;
 * the hero and the section totals stay visible.
 */
import type { AccountSummary, AccountWithBalance } from '../../application/accountService';
import type { LastCheck } from '../../domain/balanceCheck';
import type { Account, AccountId, AccountSubtype } from '../../domain/entities';
import { isMaskedBalance } from '../../domain/masking';
import { isNegative, type Money } from '../../domain/money';
import type { IsoDate } from '../../domain/time';
import { formatDate } from '../format/dates';
import { formatBalance, formatMoneyRow, MASKED, MASKED_LABEL } from '../format/money';

/** G-35 labels (brief S-03, S-13). `loan` and `system` never appear in P0. */
export const SUBTYPE_LABEL: Record<AccountSubtype, string> = {
  bank: 'Bank account',
  cash: 'Cash',
  upi_wallet: 'Wallet',
  savings: 'Savings',
  card: 'Credit card',
  loan: 'Loan',
  system: 'System',
};

/** The icon follows the subtype: Savings uses the bank glyph (BD-44). */
const SUBTYPE_ICON: Record<AccountSubtype, string> = {
  bank: 'bank',
  cash: 'cash',
  upi_wallet: 'wallet',
  savings: 'bank',
  card: 'card',
  loan: 'bank',
  system: 'bank',
};

export const ACCOUNTS_HERO_NOTE = 'Everyday accounts only. Cards are shown below as what you owe.';

export interface AccountRowModel {
  id: string;
  title: string;
  /** "Private · Bank account · checked 16 Aug" (or "· never checked") for an asset; the subtype label for an owed account. */
  sub: string;
  /** Formatted by the money formatter: a plain amount, an overdrawn amount, "owed" first, or the masked text. */
  amount: string;
  /** The spoken amount when it differs from the text: "Amount hidden", or the overdrawn note. */
  amountLabel?: string;
  iconName: string;
}

export interface AccountsSection {
  /** The total beside the section heading, always visible. */
  total: string;
  rows: AccountRowModel[];
}

export interface AccountsModel {
  hero: string;
  note: string;
  /** A section with no account is absent, so the empty list shows the hero and "Add an account" only (D-06a). */
  assets: AccountsSection | null;
  owed: AccountsSection | null;
}

/** A total or hero figure: a negative keeps its minus sign (the `none` sign form would drop it). */
function figure(amount: Money): string {
  return formatMoneyRow(amount, isNegative(amount) ? '−' : 'none');
}

/**
 * The balance text of an account and what a screen reader says in its place: the masked text for a private account
 * or under Hide all (BD-46), else the formatted balance with its "overdrawn" note. Lists and pickers share it.
 */
export function balanceText(account: Account, balance: Money, hideAll: boolean): { amount: string; amountLabel?: string } {
  if (isMaskedBalance(account, hideAll)) return { amount: MASKED, amountLabel: MASKED_LABEL };
  const shown = formatBalance(account.class, balance);
  return { amount: shown.text, amountLabel: shown.label === null ? undefined : `${shown.text}, ${shown.label}` };
}

/** An asset row also says when it was last checked (prototype 3691); an owed row does not (3700). */
function subLine(account: Account, last: LastCheck | undefined, today: IsoDate): string {
  const subtypeLabel = SUBTYPE_LABEL[account.subtype];
  if (account.class !== 'asset') return subtypeLabel;
  const name = account.isPrivate ? `Private · ${subtypeLabel}` : subtypeLabel;
  const checked = last === undefined ? 'never checked' : `checked ${formatDate(last.checkedAt.slice(0, 10), today, { relative: false })}`;
  return `${name} · ${checked}`;
}

function rowFor({ account, balance }: AccountWithBalance, hideAll: boolean, sub: string): AccountRowModel {
  return { id: account.id, title: account.name, sub, ...balanceText(account, balance, hideAll), iconName: SUBTYPE_ICON[account.subtype] };
}

export function buildAccountsModel(
  items: readonly AccountWithBalance[],
  summary: AccountSummary,
  hideAll: boolean,
  lastChecks: ReadonlyMap<AccountId, LastCheck>,
  today: IsoDate,
): AccountsModel {
  const listed = items.filter((i) => !i.account.isArchived && !i.account.isSystem);
  const assets = listed.filter((i) => i.account.class === 'asset');
  const owed = listed.filter((i) => i.account.class === 'owed');
  const row = (i: AccountWithBalance) => rowFor(i, hideAll, subLine(i.account, lastChecks.get(i.account.id), today));
  return {
    hero: figure(summary.available),
    note: ACCOUNTS_HERO_NOTE,
    assets: assets.length === 0 ? null : { total: figure(summary.whatYouHave), rows: assets.map(row) },
    owed: owed.length === 0 ? null : { total: figure(summary.owed), rows: owed.map(row) },
  };
}
