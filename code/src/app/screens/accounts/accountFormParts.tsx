/**
 * The pieces the account forms share: the full create and edit screen (S-13) and the quick create sheet inside the
 * add sheet (S-03). Parsing, name checks and where a refusal shows are written once, here.
 */
import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import type { AccountSubtype } from '../../../domain/entities';
import { validationError, type DomainError } from '../../../domain/errors';
import { accountIconForSubtype } from '../../../domain/icons';
import { isZero, negateMoney, type Money } from '../../../domain/money';
import { parseAmountInput } from '../../../domain/calculator';
import { ACCOUNT_NAME_MAX, charLength } from '../../../domain/validation/accountRules';
import { TextField } from '../../components/TextField';
import { useServices } from '../../ServicesContext';
import { useTheme } from '../../theme/ThemeProvider';
import { SUBTYPE_LABEL } from '../../viewmodels/accountsModel';

export type Class = 'asset' | 'owed';

/** G-35: the subtypes of each class. Loan is hidden while loans are deferred (D-03c, EX-07). */
export const SUBTYPES: Record<Class, readonly AccountSubtype[]> = {
  asset: ['bank', 'cash', 'upi_wallet', 'savings'],
  owed: ['card'],
};

export const typeOptions = (cls: Class) =>
  SUBTYPES[cls].map((s) => ({ key: s, label: SUBTYPE_LABEL[s], iconName: accountIconForSubtype(s) }));

export const balanceTitle = (cls: Class) => (cls === 'owed' ? 'Amount currently owed' : 'Balance right now');
export const balanceSub = (cls: Class) => (cls === 'owed' ? 'Your latest statement figure' : 'Count it or read it off the app');

export type Balance = { kind: 'empty' } | { kind: 'bad' } | { kind: 'ok'; amount: Money };

/**
 * What the balance field holds. Digits, one dot and two decimals go through the domain parser; grouping commas and
 * spaces are ignored; a leading minus makes an overdrawn asset (BD-30: the service refuses it for a card).
 */
export function parseBalance(text: string): Balance {
  const clean = text.replace(/[\s,]/g, '');
  if (clean === '') return { kind: 'empty' };
  const negative = /^[-−]/.test(clean);
  const parsed = parseAmountInput(negative ? clean.slice(1) : clean);
  if (parsed === null) return { kind: 'bad' };
  return { kind: 'ok', amount: negative && !isZero(parsed) ? negateMoney(parsed) : parsed };
}

/** The message for a name that cannot be used, or undefined. `taken` holds lower-cased names of the other active accounts. */
export function nameProblem(trimmed: string, taken: ReadonlySet<string>): string | undefined {
  if (charLength(trimmed) > ACCOUNT_NAME_MAX) return validationError('name', 'name_length').message;
  if (trimmed !== '' && taken.has(trimmed.toLowerCase())) return validationError('name', 'name_taken').message;
  return undefined;
}

/** Where a service refusal shows: under the field it is about, else as a general line and a toast. */
export type FormErrors = { name?: string; balance?: string; dueDay?: string; general?: string };
export function placeError(error: DomainError): FormErrors {
  const { rule, message } = error;
  if (rule === 'name_taken' || rule === 'name_length') return { name: message };
  if (rule === 'start_shape' || rule === 'start_locked' || rule === 'start_duplicate') return { balance: message };
  if (rule === 'due_day_required' || rule === 'due_day_range') return { dueDay: message };
  return { general: message };
}

/** The names of the other active accounts, lower-cased, for the "taken" state (T-96). The service stays the backstop. */
export function useTakenNames(exceptName?: string): ReadonlySet<string> {
  const { accounts } = useServices();
  const [taken, setTaken] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    let active = true;
    accounts
      .listActive()
      .then((all) => {
        if (!active) return;
        const own = exceptName?.trim().toLowerCase();
        setTaken(new Set(all.map((a) => a.name.trim().toLowerCase()).filter((n) => n !== own)));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [accounts, exceptName]);
  return taken;
}

/** A field heading: the title and its sub line (prototype 4051), above a `TextField` that carries the accessible name. */
function FieldLabel({ title, sub }: { title: string; sub?: string }) {
  const { colors, type } = useTheme();
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Text style={{ color: colors.n900, fontSize: type.body.size, lineHeight: type.body.lineHeight, fontWeight: '500' }}>{title}</Text>
      {sub !== undefined ? (
        <Text style={{ color: colors.n600, fontSize: type.caption.size, lineHeight: type.caption.lineHeight }}>{sub}</Text>
      ) : null}
    </View>
  );
}

export function BalanceField({
  cls,
  value,
  onChange,
  error,
}: {
  cls: Class;
  value: string;
  onChange: (text: string) => void;
  error?: string;
}) {
  const { space } = useTheme();
  return (
    <View style={{ gap: space[8] }}>
      <FieldLabel title={balanceTitle(cls)} sub={balanceSub(cls)} />
      <TextField
        label={balanceTitle(cls)}
        accessibilityHint={balanceSub(cls)}
        placeholder="0"
        // An asset may open overdrawn, so it needs a minus sign; a card takes an amount owed of zero or more.
        keyboardType={cls === 'owed' ? 'decimal-pad' : 'numeric'}
        value={value}
        onChangeText={onChange}
        error={error}
      />
    </View>
  );
}

export function NameField({
  value,
  onChange,
  error,
}: {
  value: string;
  onChange: (text: string) => void;
  error?: string;
}) {
  return (
    <TextField
      label="Account name"
      placeholder="Name it, e.g. Salary bank"
      value={value}
      onChangeText={onChange}
      error={error}
      returnKeyType="done"
    />
  );
}

export function Notice({ children }: { children: string }) {
  const { colors, type } = useTheme();
  return (
    <Text accessibilityRole="alert" style={{ color: colors.att, fontSize: type.caption.size, lineHeight: type.caption.lineHeight }}>
      {children}
    </Text>
  );
}
