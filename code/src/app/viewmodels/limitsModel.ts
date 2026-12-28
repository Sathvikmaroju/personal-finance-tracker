/**
 * The view model of the Spending limits list (S-25, brief phase-5 §5.10) and of the limit sheet (S-26, §5.11): plain
 * strings only. It does no financial arithmetic (REPORT-ARITH); the figures come from `LimitService`, and the
 * below-typical test from `domain/metrics/limits`.
 */
import type { LimitSheet, LimitsOverview } from '../../application/limitService';
import type { Category, CategoryId } from '../../domain/entities';
import { isBelowTypical } from '../../domain/metrics/limits';
import { isNegative, type Money } from '../../domain/money';
import type { LimitRow } from '../../domain/planning';
import { formatMoneyRow } from '../format/money';

export const LIMITS_INTRO = 'Set a limit and the app will show pace from day 5 onward. It never blocks a transaction.';
export const LIMITS_EMPTY = 'Set a limit on a category you’d like to watch.';
export const YOUR_LIMITS = 'Your limits';
export const WITHOUT_LIMIT = 'Without a limit';
export const SET_ACTION = 'Set';
export const REGULAR_BILLS = 'Regular bills';

export const CUSTOM_AMOUNT = 'Enter a custom amount';
export const REMOVE_LIMIT = 'Remove this limit';
export const CUSTOM_BODY = 'Type any monthly amount.';
export const CUSTOM_PLACEHOLDER = 'e.g. 5000';
export const LIMIT_REMOVED = 'Limit removed';

const figure = (amount: Money) => formatMoneyRow(amount, 'none');
/** A spend that money back pushed below zero keeps its minus. */
const spentFigure = (amount: Money) => formatMoneyRow(amount, isNegative(amount) ? '−' : 'none');

export const limitTitle = (name: string) => `${name} limit`;
export const limitSetToast = (name: string, amount: Money) => `${name} limit set to ${figure(amount)}`;

export interface LimitListRow {
  categoryId: CategoryId;
  name: string;
  sub: string;
  over: boolean;
  /** The limit. */
  amount: string;
}

export interface NoLimitRow {
  categoryId: CategoryId;
  name: string;
  iconName: string;
  sub?: string;
}

export interface LimitsModel {
  /** "{ok} of {n} limit(s) on track"; null with no limit. */
  note: string | null;
  limits: LimitListRow[];
  without: NoLimitRow[];
}

function limitSub(row: LimitRow): string {
  // `formatMoneyRow(x, 'none')` drops the sign, so an over row shows how far over.
  return `${spentFigure(row.spent)} spent · ${figure(row.remaining)} ${row.over ? 'over' : 'left'}`;
}

/** The rows keep the service's order (PL5-17 for "Without a limit"). */
export function buildLimitsModel(overview: LimitsOverview, categories: readonly Category[]): LimitsModel {
  const byId = new Map(categories.map((c) => [c.id, c] as const));
  const { ok, total } = overview.onTrack;
  return {
    note: total === 0 ? null : `${ok} of ${total} limit${total === 1 ? '' : 's'} on track`,
    limits: overview.rows.map((row) => ({
      categoryId: row.categoryId,
      name: byId.get(row.categoryId)?.name ?? '',
      sub: limitSub(row),
      over: row.over,
      amount: figure(row.limit),
    })),
    without: overview.withoutLimit.map(({ categoryId, typical }) => ({
      categoryId,
      name: byId.get(categoryId)?.name ?? '',
      iconName: byId.get(categoryId)?.icon ?? 'other',
      sub: typical === null ? undefined : `Typical ${figure(typical)}`,
    })),
  };
}

export interface LimitChoice {
  key: string;
  label: string;
  sub?: string;
  amount: Money;
}

export interface LimitSheetModel {
  body: string;
  choices: LimitChoice[];
  /** The key of the current limit when it is one of the choices; else ''. */
  selectedKey: string;
  /** "Current: {amount}" when the current limit is not one of the choices. */
  customSub?: string;
  current: Money | null;
}

export function buildLimitSheetModel({ typical, current, options }: LimitSheet): LimitSheetModel {
  const choices = options.map((o) => ({
    key: String(o.amount),
    label: figure(o.amount),
    sub: o.isTypical ? 'Your typical month' : undefined,
    amount: o.amount,
  }));
  const selected = choices.find((c) => c.amount === current);
  return {
    body:
      typical === null
        ? 'Pick a monthly amount.'
        : `A typical month is ${figure(typical)}. Setting a limit below that will show you as ahead of pace most months.`,
    choices,
    selectedKey: selected?.key ?? '',
    customSub: current === null || selected !== undefined ? undefined : `Current: ${figure(current)}`,
    current,
  };
}

/** NC5-82: shown under the custom field (ND5-12). */
export function belowTypicalWarning(amount: Money | null, typical: Money | null): string | null {
  if (amount === null || typical === null || !isBelowTypical(amount, typical)) return null;
  return `This is below your typical ${figure(typical)}, so it will show as ahead of pace most months.`;
}
