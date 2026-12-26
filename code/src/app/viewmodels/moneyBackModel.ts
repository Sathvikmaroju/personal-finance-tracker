/**
 * The view model of "Mark money came back" and the refund sheet (C-34; prototype `refundVals` 4539-4569, brief §5.6):
 * plain strings and the amounts the two buttons record. It does no financial arithmetic: what is left and what stays
 * as spending come from the domain `refundSummary`, typed text goes through the domain parser, and every figure goes
 * through the money formatter.
 */
import { parseAmountInput } from '../../domain/calculator';
import type { Account, AccountId, Transaction } from '../../domain/entities';
import { refundSummary } from '../../domain/linked';
import { compareMoney, isZero, type Money } from '../../domain/money';
import type { IsoDate } from '../../domain/time';
import { formatDate } from '../format/dates';
import { formatMoneyRow } from '../format/money';
import { periodLabel } from './homeModel';

type Purchase = Pick<Transaction, 'kind' | 'amount'>;
type Backs = readonly Pick<Transaction, 'amount'>[];

export interface MoneyBackInput {
  parent: Pick<Transaction, 'amount' | 'date'>;
  /** The money already back on this purchase. */
  backs: Backs;
  /** The amount field's text, as typed. */
  typed: string;
  /** The account the money goes into; null when none is chosen. */
  accountName: string | null;
  /** The purchase's category. */
  categoryName: string;
  date: IsoDate;
  today: IsoDate;
  monthStartDay: number;
}

export interface MoneyBackModel {
  figureLabel: string;
  /** What is left to come back. */
  figure: string;
  /** The box under the input; null while there is nothing to say. */
  status: { tone: 'pos' | 'crit'; line: string; body: string } | null;
  dateLabel: string;
  /** The first button: its label says why when `record` is null. */
  recordLabel: string;
  record: Money | null;
  /** "All of it": what is left. Null without an account to put it in. */
  allLabel: string | null;
  all: Money | null;
}

const money = (amount: Money) => formatMoneyRow(amount, 'none');

/** The detail screen's action (prototype 4436): on a Spent row with money still to come back, else nothing. */
export function moneyBackAction(parent: Purchase, backs: Backs): 'Mark money came back' | 'More of it came back' | null {
  if (parent.kind !== 'out' || refundSummary(parent.amount, backs).inFull) return null;
  return backs.length === 0 ? 'Mark money came back' : 'More of it came back';
}

/** D-23: the account the purchase was paid from when it is still open, else the first open asset account. */
export function defaultBackAccount(
  parent: Pick<Transaction, 'fromAccountId'>,
  open: readonly Pick<Account, 'id' | 'class'>[],
): AccountId | null {
  const paidFrom = open.find((a) => a.id === parent.fromAccountId);
  return (paidFrom ?? open.find((a) => a.class === 'asset'))?.id ?? null;
}

export function buildMoneyBackModel(input: MoneyBackInput): MoneyBackModel {
  const { parent, backs, accountName, categoryName, date, today, monthStartDay } = input;
  const { cameBack, stillCounted: left } = refundSummary(parent.amount, backs);
  // Grouping commas and spaces are ignored, as on the account balance fields.
  const typed = parseAmountInput(input.typed.replace(/[\s,]/g, ''));
  const over = typed !== null && compareMoney(typed, left) > 0;
  const record = accountName !== null && typed !== null && !isZero(typed) && !over ? typed : null;
  const all = accountName !== null && !isZero(left) ? left : null;

  let status: MoneyBackModel['status'] = null;
  if (over) {
    status = {
      tone: 'crit',
      line: 'That is more than the purchase',
      body: `Money coming back can never exceed ${money(left)}. Record the rest as money received instead.`,
    };
  } else if (record !== null) {
    const after = refundSummary(parent.amount, [...backs, { amount: record }]);
    status = {
      tone: 'pos',
      line: `${money(record)} back into ${accountName}`,
      body: after.inFull
        ? `This reduces ${categoryName} spending in ${periodLabel(date, monthStartDay, today)}. It is never counted as income.`
        : `Part of it. ${money(after.stillCounted)} stays as ${categoryName} spending, and you can record more coming back later.`,
    };
  }

  return {
    figureLabel: backs.length === 0 ? 'Original amount' : `Left on this purchase, after ${money(cameBack)} already back`,
    figure: money(left),
    status,
    dateLabel: formatDate(date, today, { relative: true }),
    recordLabel: accountName === null ? 'Choose an account' : record === null ? 'Enter an amount' : `Record ${money(record)} came back`,
    record,
    allLabel: all === null ? null : `All of it — ${money(all)}`,
    all,
  };
}

/** The toast after a save (prototype 4568): the purchase is called by its payee, else its category. */
export function moneyBackToast(amount: Money, payeeName: string | undefined, categoryName: string): string {
  return `${money(amount)} came back from ${payeeName ?? categoryName}`;
}
