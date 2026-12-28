/**
 * The bill form (S-24, brief phase-5 §5.6). Pure: what the form holds, when it is ready, what it sends and where a
 * refusal shows. No money arithmetic: amounts go to the service as typed.
 */
import type { CommitmentCommand } from '../../application/commitmentService';
import type { AccountId, CategoryId, PayeeId } from '../../domain/entities';
import type { DomainError } from '../../domain/errors';
import type { Money } from '../../domain/money';
import { normalizePayeeName } from '../../domain/payees';
import type { Cadence, Commitment } from '../../domain/planning';
import type { IsoDate } from '../../domain/time';
import { isTermsChange } from '../../domain/validation/commitmentRules';

export interface BillForm {
  name: string;
  kind: 'out' | 'move';
  categoryId: CategoryId | null;
  toAccountId: AccountId | null;
  /** "Paid to"; empty means matched by category (PL5-22). */
  payeeName: string;
  accountId: AccountId | null;
  expected: Money | null;
  cadence: Cadence;
  nextDue: IsoDate | null;
}

/** What the person changed. The form shows the stored or default value of every other field. */
export type BillEdits = Partial<BillForm>;

/** A new bill: a bill you pay, monthly, from the first own account; no next due date (OQ5-3). */
export const newBillForm = (firstAccount: AccountId | null): BillForm => ({
  name: '',
  kind: 'out',
  categoryId: null,
  toAccountId: null,
  payeeName: '',
  accountId: firstAccount,
  expected: null,
  cadence: 'monthly',
  nextDue: null,
});

/** The edit form: the stored bill, with the next due date the service offers (PL5-11). */
export const storedBillForm = (bill: Commitment, payeeName: string | null, prefill: IsoDate): BillForm => ({
  name: bill.name,
  kind: bill.kind,
  categoryId: bill.categoryId,
  toAccountId: bill.toAccountId,
  payeeName: payeeName ?? '',
  accountId: bill.accountId,
  expected: bill.expected,
  cadence: bill.cadence,
  nextDue: prefill,
});

export const CADENCE_LABEL: Record<Cadence, string> = { monthly: 'Monthly', quarterly: 'Quarterly', annual: 'Yearly' };

const SAME_PAYEE =
  'A payment is matched to a bill when it has the same payee (or, for a bill with no payee, the same category), is within 7 days of the due date and within 20% of the amount.';
const INTO_ACCOUNT = 'A move is matched when money goes into that account within 7 days of the due date and within 20% of the amount.';
const INTO_CARD =
  'A card payment is matched when it is made from 5 days before to 7 days after the bill’s due date, within 20% of what the card owes.';

/** How a payment finds this bill (NC5-49, NC5-51, NC5-52). */
export const matchRule = (kind: BillForm['kind'], toCard: boolean): string =>
  kind === 'out' ? SAME_PAYEE : toCard ? INTO_CARD : INTO_ACCOUNT;

/** NC5-45: only a bill you pay can have no payee. */
export const NO_PAYEE_RULE =
  'A bill with no payee does not match a payment that names another bill’s payee. Link that payment yourself.';

const isReady = (f: BillForm): boolean =>
  f.name.trim() !== '' &&
  f.expected !== null &&
  f.nextDue !== null &&
  (f.kind === 'out' ? f.categoryId !== null : f.toAccountId !== null);

/** The button: "Add {name}" or "Save" when ready, else what is missing (FX-26, NC5-60, NC5-61). */
export function billButton(f: BillForm, editing: boolean): { label: string; ready: boolean } {
  if (!isReady(f)) {
    const label =
      f.kind === 'out' ? 'Name it, pick a category, an amount and a date' : 'Name it, pick where it goes, an amount and a date';
    return { label, ready: false };
  }
  return { label: editing ? 'Save' : `Add ${f.name.trim()}`, ready: true };
}

/** The fields of the other kind are not sent. */
const kindFields = (f: BillForm) => ({
  categoryId: f.kind === 'out' ? f.categoryId : null,
  toAccountId: f.kind === 'move' ? f.toAccountId : null,
});

/** The command of a ready form. On an edit, an untouched "Paid to" is left out, so the stored payee stays. */
export function billCommand(f: BillForm, edits: BillEdits, editing: boolean): CommitmentCommand | null {
  if (!isReady(f) || f.expected === null || f.nextDue === null) return null;
  const { categoryId, toAccountId } = kindFields(f);
  return {
    name: f.name,
    kind: f.kind,
    ...(categoryId === null ? {} : { categoryId }),
    ...(toAccountId === null ? {} : { toAccountId }),
    ...(editing && edits.payeeName === undefined ? {} : { payeeName: f.kind === 'out' ? f.payeeName : null }),
    accountId: f.accountId,
    expected: f.expected,
    cadence: f.cadence,
    nextDue: f.nextDue,
  };
}

/** True when Save would change a term, not only the name (PL5-11): the form then says what that does. */
export function changesTerms(bill: Commitment, payeeName: string | null, prefill: IsoDate, f: BillForm): boolean {
  if (f.expected === null || f.nextDue === null) return true;
  const samePayee = f.kind === 'move' || normalizePayeeName(f.payeeName) === normalizePayeeName(payeeName ?? '');
  return isTermsChange(
    bill,
    {
      name: f.name,
      kind: f.kind,
      ...kindFields(f),
      // Any other name is another payee to the service; which one does not matter here.
      payeeId: samePayee ? bill.payeeId : ('another' as PayeeId),
      accountId: f.accountId,
      expected: f.expected,
      cadence: f.cadence,
      nextDue: f.nextDue,
    },
    prefill,
  );
}

/** Where a refusal shows: under the field it is about, else above the button. */
export type BillField = 'name' | 'kindField' | 'amount' | 'cadence' | 'nextDue' | 'payee' | 'paidFrom' | 'general';

const FIELD_OF: Record<string, BillField> = {
  name: 'name',
  categoryId: 'kindField',
  toAccountId: 'kindField',
  expected: 'amount',
  cadence: 'cadence',
  nextDue: 'nextDue',
  payeeName: 'payee',
  accountId: 'paidFrom',
};

export const refusedField = (error: DomainError): BillField =>
  error.type === 'ValidationError' ? (FIELD_OF[error.field] ?? 'general') : 'general';
