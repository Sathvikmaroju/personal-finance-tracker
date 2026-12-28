/**
 * The view model of Home (S-01, BD-38): plain strings and a state for the screen, and of the Left to spend sheet. It
 * does no financial arithmetic: the figures come from the plan and the Home report and go through the money formatter.
 * The insight (G-38) is not built. The totals stay visible under Hide all (D-05e); only a card due line is masked
 * (OQ5-1). Copy: phase-4 brief §5.1; phase-5 brief §5.1, §5.2 and §5.12.
 */
import type { PlanHome } from '../../application/planService';
import type { HomeReport } from '../../application/reportService';
import type { SpendComparison } from '../../domain/metrics/comparison';
import type { ReliabilityState } from '../../domain/metrics/reliability';
import { isNegative, isZero, type Money } from '../../domain/money';
import { monthKeyOf, periodRange, type PeriodRange } from '../../domain/periods';
import type { ExplanationPanel } from '../../domain/reports';
import type { IsoDate } from '../../domain/time';
import { formatDate } from '../format/dates';
import { formatMoneyRow, MASKED, MASKED_LABEL } from '../format/money';

export const HOME_FIRST_USE_MESSAGE = 'Add your first expense to see where your money goes.';
export const HOME_FIRST_USE_ACTION = 'Record something';
export const HOME_NO_ACCOUNTS_ACTION = 'Add an account';

/** PL5-16: only when there is no bill that is on and no card owing. */
const BILLS_UNKNOWN = 'I don\u2019t know your bills yet \u2014 add them for a better picture';

export type HomeState = 'noAccounts' | 'firstUse' | 'ready';

const RELIABILITY_LINES: Record<ReliabilityState, string> = {
  starting: 'Just starting — after a month of recording I can start comparing',
  gaps: 'A few things may be missing — check your balance?',
  ok: 'Your spending picture looks reliable',
};

export interface HomeModel {
  state: HomeState;
  /** The key of the month of the Spent card, for the Overview it opens. */
  monthKey: string;
  /** Plain text under the label: "16 Aug · Aug 2026", or the range when the month does not start on the 1st (D-15). */
  dateLine: string;
  hero: string;
  heroLabel: string;
  owedLine: string;
  owedLabel: string;
  /** Left to spend, an estimate (T-49). Null with no account: there is no card then (FX-28). */
  leftLine: string | null;
  /** The maths sentence, or that the bills are not known (PL5-16). */
  leftWhy: string;
  leftNegative: boolean;
  leftLabel: string;
  /** The figure under "Spent this month"; may be negative (money back). */
  spentLine: string;
  spentLabel: string;
  /** Null at three or more qualifying months (EX-10). */
  comparisonLine: string | null;
  /** Null while no reliability rule exists (G-40). */
  reliabilityLine: string | null;
  showCheckPrompt: boolean;
}

export interface HomeInput {
  /** Money available, Owed and Left to spend come from this one read (FX-28). */
  plan: PlanHome;
  /** Listed accounts: not archived, not system. */
  accountCount: number;
  /** Entries the user made: start rows are not counted. */
  entryCount: number;
  today: IsoDate;
  /** Its `period` also labels the date line, so the label and the Spent card come from one read. */
  report: HomeReport;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** The period that holds `date`: "Aug 2026", or its range when the month starts on another day (D-15). */
export function periodLabel(date: IsoDate, monthStartDay: number, today: IsoDate = date): string {
  return rangeLabel(periodRange('this', date, monthStartDay), today);
}

/** A period that starts on the 1st is a calendar month (start days are 1 to 28). */
function rangeLabel(range: PeriodRange, today: IsoDate): string {
  if (range.start.endsWith('-01')) return `${MONTHS[Number(range.start.slice(5, 7)) - 1]} ${range.start.slice(0, 4)}`;
  return `${formatDate(range.start, today, { relative: false })} – ${formatDate(range.end, today, { relative: false })}`;
}

/** The amount of the difference carries no sign: "more" and "less" say which way (prototype 4582). Home and Overview share it. */
export function comparisonLine(comparison: SpendComparison): string | null {
  if (comparison.kind === 'none') return null;
  if (comparison.kind === 'needMonths') {
    const months = comparison.monthsToGo === 1 ? 'month' : 'months';
    return `Keep recording — a comparison with last month starts after ${comparison.monthsToGo} more complete ${months} of recording`;
  }
  const { difference, day } = comparison;
  if (isZero(difference)) return `The same as last month by day ${day}`;
  return `${formatMoneyRow(difference, 'none')} ${isNegative(difference) ? 'less' : 'more'} than last month by day ${day}`;
}

/** A figure that may be below zero keeps its minus sign (the `none` sign form drops it). */
function figure(amount: Money): string {
  return formatMoneyRow(amount, isNegative(amount) ? '\u2212' : 'none');
}

function leftCard(plan: PlanHome): Pick<HomeModel, 'leftLine' | 'leftWhy' | 'leftNegative' | 'leftLabel'> {
  const left = plan.leftToSpend.value;
  if (left === null) return { leftLine: null, leftWhy: '', leftNegative: false, leftLabel: '' };
  const why = plan.billsKnown
    ? `${figure(plan.summary.available)} available, ${figure(plan.promised.value!)} of bills and dues still to come, ${figure(plan.buffer)} buffer kept back`
    : BILLS_UNKNOWN;
  const negative = isNegative(left);
  const spoken = `${negative ? 'short by about' : 'about'} ${formatMoneyRow(left, 'none')}`;
  return {
    leftLine: figure(left),
    leftWhy: why,
    leftNegative: negative,
    leftLabel: `Left to spend, ${spoken}, an estimate. ${why}. Opens how it is worked out.`,
  };
}

export function buildHomeModel({ plan, accountCount, entryCount, today, report }: HomeInput): HomeModel {
  const { summary } = plan;
  const hero = figure(summary.available);
  const owed = isZero(summary.owed) ? null : formatMoneyRow(summary.owed, 'none');
  // Spent is always computable: an empty month is zero, never an unknown value (`ReportService.home`).
  const spent = report.spent.value!;
  const spentLine = formatMoneyRow(spent, isNegative(spent) ? '−' : 'none');
  const comparisonText = comparisonLine(report.comparison);
  return {
    state: accountCount === 0 ? 'noAccounts' : entryCount === 0 ? 'firstUse' : 'ready',
    monthKey: monthKeyOf(report.period),
    dateLine: `${formatDate(today, today, { relative: false })} · ${rangeLabel(report.period, today)}`,
    hero,
    heroLabel: `Money available, ${hero}. Opens your accounts.`,
    owedLine: owed === null ? 'You owe nothing' : `You owe ${owed}`,
    owedLabel: owed === null ? 'You owe nothing.' : `Separately, you owe ${owed}. Opens your accounts.`,
    ...leftCard(plan),
    spentLine,
    spentLabel: `Spent this month, ${spentLine}. ${comparisonText === null ? '' : `${comparisonText}. `}Opens the month.`,
    comparisonLine: comparisonText,
    reliabilityLine: report.reliability === null ? null : RELIABILITY_LINES[report.reliability],
    showCheckPrompt: report.promptCheck,
  };
}

/** Brief §5.2 and §5.12: the maths, and the itemised list it opens (PL5-14). BD-09's card sentence; no loan word. */
export const LEFT_TO_SPEND_COPY = {
  sheet: {
    title: 'Left to spend',
    definition:
      'A rough guide, not a rule. Bills, regular moves and card dues still to come are estimates, at the amounts you gave me, so this figure is never added to your actual spending anywhere. A bill paid by card is counted once, when the card is due.',
  },
  promised: {
    title: 'Bills and dues still to come',
    definition:
      'An estimate of what is still to pay before this period ends: bills, regular moves and card dues. Overdue ones are included, except earlier months\u2019 bills paid by card and regular payments into a card. A bill paid by card counts when the card is due.',
  },
} as const;
export const LEFT_TO_SPEND_STATE = 'An estimate, from your balances and bills.';

type PanelLine = ExplanationPanel['lines'][number];

/** One row of the sheet or of the itemised list. `amount` is the raw panel figure; `value` is what it shows. */
export interface SheetLine {
  key: string;
  ref: PanelLine['ref'];
  amount: Money;
  label: string;
  sub?: string;
  value: string;
  /** Spoken in place of `value` for a masked card due. */
  valueLabel?: string;
  strong?: true;
  /** The figure is below zero (attention colour, with its minus sign). */
  negative?: boolean;
  /** "Bills still to come": opens the itemised list (PL5-14). */
  opensPromised?: true;
}

export interface SheetModel {
  /** Above the box when the bills are not known. */
  note: string | null;
  lines: SheetLine[];
  periodText: string;
}

interface SheetInput {
  panel: ExplanationPanel;
  /** Bill and card ids to names. */
  names: ReadonlyMap<string, string>;
  /** Card ids whose balance is masked (private, or Hide all). */
  masked: ReadonlySet<string>;
  today: IsoDate;
}

/** A card's line is keyed by its account; a bill's or move's line names its bill. */
const nameOf = (line: PanelLine, names: ReadonlyMap<string, string>) => names.get(line.commitmentId ?? line.key) ?? '';

/** "Rent \u00B7 due 25 Aug": overdue, due now and paid each have their own words (NC5-5, NC5-6). */
function datedLabel(line: PanelLine, names: ReadonlyMap<string, string>, today: IsoDate): string {
  const name = nameOf(line, names);
  if (line.status === 'dueNow') return `${name} \u00B7 due now`;
  if (line.date === undefined) return name;
  const date = formatDate(line.date, today, { relative: false });
  if (line.status === 'overdue') return `${name} \u00B7 was due ${date}`;
  return `${name} \u00B7 ${line.status === 'paid' ? 'paid' : 'due'} ${date}`;
}

/** A card due line of a masked card shows dots (OQ5-1). The total stays exact. */
function masking(line: PanelLine, masked: ReadonlySet<string>, shown: string): Pick<SheetLine, 'value' | 'valueLabel'> {
  return line.ref === 'card' && masked.has(line.key) ? { value: MASKED, valueLabel: MASKED_LABEL } : { value: shown };
}

/** The Left to spend sheet (brief §5.2, prototype 2475-2481), from `plan.panel('leftToSpend')`. */
export function buildLeftToSpendModel({ panel, names, masked, today }: SheetInput): SheetModel {
  /** Money going out, with its minus sign; zero has none. */
  const out = (amount: Money) => formatMoneyRow(amount, '\u2212');
  const lines = panel.lines.map((line): SheetLine => {
    const amount = line.amount!;
    const base = { key: line.key, ref: line.ref, amount };
    switch (line.ref) {
      case 'available':
        return { ...base, label: 'Money available', value: figure(amount) };
      case 'bills': {
        // The date is the oldest counted bill's: one before this period means overdue ones are inside (OQ5-2).
        const older = line.date !== undefined && line.date < panel.period.start;
        const count = line.count ?? 0;
        return {
          ...base,
          label: 'Bills still to come',
          sub: older
            ? `An estimate \u2014 ${count} still to pay, including overdue, at the amounts you gave me`
            : `${count} left this month`,
          value: out(amount),
          // The older sub already says it is an estimate; the other one does not (brief §2).
          ...(older ? {} : { valueLabel: `${out(amount)}, an estimate` }),
          opensPromised: true,
        };
      }
      case 'buffer':
        return { ...base, label: 'Buffer kept back', value: out(amount) };
      case 'left':
        return {
          ...base,
          label: 'Left to spend',
          value: figure(amount),
          valueLabel: `${isNegative(amount) ? 'short by about' : 'about'} ${formatMoneyRow(amount, 'none')}, an estimate`,
          strong: true,
          negative: isNegative(amount),
        };
      default:
        // A move, a card due, and any other line of money going out, so the list still adds up.
        return {
          ...base,
          label: datedLabel(line, names, today),
          ...(line.status === 'paid' ? { value: 'Paid' } : masking(line, masked, out(amount))),
        };
    }
  });
  return {
    note: panel.lines.some((l) => l.ref === 'bills') ? null : BILLS_UNKNOWN,
    lines,
    periodText: rangeLabel(panel.period, today),
  };
}

/**
 * The itemised list behind "Bills still to come" (brief §5.12). `total` is the Promised figure itself. The Plan tab's
 * monthly and set-aside panels list their lines the same way, under their own `totalLabel`. An unknown total has no line.
 */
export function buildPromisedModel({
  panel,
  names,
  masked,
  today,
  total,
  totalLabel = LEFT_TO_SPEND_COPY.promised.title,
  estimate = true,
}: SheetInput & {
  total: Money | null;
  totalLabel?: string;
  /** True for the Promised total, which is said as an estimate (brief §2). */
  estimate?: boolean;
}): SheetModel {
  const items = panel.lines.map(
    (line): SheetLine => ({
      key: line.key,
      ref: line.ref,
      amount: line.amount!,
      label: datedLabel(line, names, today),
      ...masking(line, masked, formatMoneyRow(line.amount!, 'none')),
    }),
  );
  const totalLines: SheetLine[] =
    total === null
      ? []
      : [
          {
            key: 'total',
            ref: undefined,
            amount: total,
            label: totalLabel,
            value: formatMoneyRow(total, 'none'),
            ...(estimate ? { valueLabel: `${formatMoneyRow(total, 'none')}, an estimate` } : {}),
            strong: true,
          },
        ];
  return { note: null, lines: [...items, ...totalLines], periodText: rangeLabel(panel.period, today) };
}
