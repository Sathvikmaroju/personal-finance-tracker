/**
 * The view model of the balance-check sheet (S-14; prototype `balanceVals` 2962-2991, Phase 3 brief §5.1): plain
 * strings, and the figure each action reports. It does no financial arithmetic: the difference and its direction come
 * from the domain `balanceCheckOutcome`, typed text goes through the domain parser, and every figure goes through the
 * money formatter.
 */
import { balanceCheckOutcome, type CheckDirection } from '../../domain/balanceCheck';
import { parseSignedAmountInput } from '../../domain/calculator';
import type { AccountClass } from '../../domain/entities';
import { absMoney, isNegative, isZero, negateMoney, type Money } from '../../domain/money';
import { formatBalance, formatMoneyRow, MASKED, MASKED_LABEL } from '../format/money';

export interface BalanceCheckInput {
  accountName: string;
  accountClass: AccountClass;
  /** Signed as `prepare` gives it: negative for an owed account or an overdrawn asset. */
  appBalance: Money;
  /** A private account, or Hide all (D-05e). */
  masked: boolean;
  /** The amount field's text, as typed. */
  typed: string;
}

export interface BalanceCheckModel {
  title: string;
  figureLabel: string;
  figure: string;
  /** What a screen reader says for the figure when the text does not say it: "Amount hidden". */
  figureSpoken: string | undefined;
  /** Why a masked account cannot be checked; then there is no input and no action (OQ3-3). */
  hidden: string | null;
  input: { label: string; hint: string | undefined; allowMinus: boolean } | null;
  /** The box under the input; null while there is nothing to say. */
  status: { tone: 'pos' | 'att'; line: string; body: string } | null;
  /** The first button. `report` is the signed balance to submit; null disables the button, and its label says why. */
  primary: { label: string; report: Money | null } | null;
  /** "Not now — I will look for it" (T-67). */
  notNow: boolean;
  /** The toast after the save. */
  toast: string | null;
}

const money = (amount: Money) => formatMoneyRow(amount, 'none');

const MISSED_SPENDING =
  'Most likely some spending never got recorded. I can log it as “Not recorded” so your balance is true again — it shows as its own line, never inside a category.';

/** The status line, its body and the action for each way the figures differ (prototype 2975, 2984-2987; D-18a). */
const DIFFERENCE: Record<
  Exclude<CheckDirection, 'matched'>,
  (amount: string, owed: boolean) => { line: string; body: string; action: string }
> = {
  missedSpending: (amount, owed) => ({
    line: `${amount} ${owed ? 'more owed than recorded' : 'less than expected'}`,
    body: MISSED_SPENDING,
    action: `Record ${amount} of spending I missed`,
  }),
  missedIncome: (amount) => ({
    line: `${amount} more than expected`,
    body: 'More money is here than recorded. I can log it as “Not recorded” money in, so your balance is true again.',
    action: `Record ${amount} I forgot to add`,
  }),
  owedLess: (amount) => ({
    line: `You owe ${amount} less than recorded`,
    body: 'I can log it as “Not recorded” so what you owe is true again. It does not count as spending or money received.',
    action: `Record ${amount} less owed`,
  }),
};

/**
 * The typed figure, signed like the app balance. An owed account types what is owed as a positive figure, which is a
 * negative balance; only an asset may be typed with a minus (P1-36). Grouping commas and spaces are ignored.
 */
function reportedBalance(typed: string, owed: boolean): Money | null {
  const parsed = parseSignedAmountInput(typed.replace(/[\s,]/g, ''), !owed);
  if (parsed === null) return null;
  return owed ? negateMoney(parsed) : parsed;
}

export function buildBalanceCheckModel({ accountName, accountClass, appBalance, masked, typed }: BalanceCheckInput): BalanceCheckModel {
  const owed = accountClass === 'owed';
  const title = `Check ${accountName}`;
  const expects = owed ? 'App thinks you owe' : 'App thinks you have';
  // Masking is decided first, so nothing below can leak the figure, its sign or a difference.
  if (masked) {
    return {
      title,
      figureLabel: expects,
      figure: MASKED,
      figureSpoken: MASKED_LABEL,
      hidden: 'This balance is hidden. Turn off private or Hide all to check it.',
      input: null,
      status: null,
      primary: null,
      notNow: false,
      toast: null,
    };
  }

  const owes = owed && (isNegative(appBalance) || isZero(appBalance));
  const inCredit = owed && !owes;
  const base = {
    title,
    figureLabel: inCredit ? 'App thinks the card has' : expects,
    // The label already says "owe", so an owed figure reads alone (brief §5.1).
    figure: owes ? money(absMoney(appBalance)) : formatBalance(accountClass, appBalance).text,
    figureSpoken: undefined,
    hidden: null,
    input: {
      label: owed ? 'What you actually owe' : 'What is actually there',
      hint: inCredit ? 'If the card still shows credit, close this sheet. A credit amount cannot be entered yet.' : undefined,
      allowMinus: !owed,
    },
  };

  const reported = reportedBalance(typed, owed);
  if (reported === null) {
    return { ...base, status: null, primary: { label: 'Enter what you counted', report: null }, notNow: false, toast: null };
  }

  const { difference, direction } = balanceCheckOutcome(accountClass, appBalance, reported);
  if (direction === 'matched') {
    return {
      ...base,
      status: { tone: 'pos', line: 'That matches exactly', body: 'Your record is keeping up with reality.' },
      primary: { label: 'Mark as checked', report: reported },
      notNow: false,
      toast: `${accountName} matched`,
    };
  }

  const amount = money(absMoney(difference));
  const { line, body, action } = DIFFERENCE[direction](amount, owed);
  return {
    ...base,
    status: { tone: 'att', line, body },
    primary: { label: action, report: reported },
    notNow: true,
    toast: `Recorded ${amount}`,
  };
}
