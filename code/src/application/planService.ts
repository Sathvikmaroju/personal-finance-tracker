/**
 * PlanService (Phase 5 Task 14; M-12, M-13, S-22, D-20, FX-07, FX-28, PL5-8, PL5-14, PL5-31): Promised, Left to spend
 * and the Plan tab's figures, for Home and the Plan screen. It reads and never writes, and it picks ranges and rows
 * only: every number comes from domain/ (REPORT-ARITH).
 *
 * Both figures are estimates with no drill query: the rows behind them are the lines of `panel`, which sum to them
 * exactly. Home reads no spending limit (M8).
 */
import { metaRepository } from '../data/repositories/metaRepository';
import { preferencesRepository } from '../data/repositories/preferencesRepository';
import { transactionRepository } from '../data/repositories/transactionRepository';
import type { SqlExecutor } from '../data/sqlite/sqlDatabase';
import { monthlyLoad, setAsidePlan, type SetAsideItem } from '../domain/commitments/amounts';
import { cardDues, cardOwedAt, cardsOwedNow } from '../domain/commitments/cardDues';
import { leftToSpend, promised, sheetLines } from '../domain/commitments/promised';
import type { AccountId, CommitmentId } from '../domain/entities';
import { addDays } from '../domain/listing';
import { onTrack } from '../domain/metrics/limits';
import type { Money } from '../domain/money';
import { periodRange, type PeriodRange } from '../domain/periods';
import {
  CARD_WINDOW_AFTER_DAYS,
  CARD_WINDOW_BEFORE_DAYS,
  type LeftToSpend,
  type LimitRow,
  type OccurrenceView,
  type Promised,
  type PromisedItem,
} from '../domain/planning';
import {
  insufficientMetric,
  okMetric,
  type ExplanationPanel,
  type InsufficientReason,
  type MetricResult,
  type PlanExplainId,
} from '../domain/reports';
import type { Clock, IsoDate } from '../domain/time';
import type { AccountService, AccountSummary } from './accountService';
import { BILL_DAYS_AHEAD, readBillState } from './billState';
import { readLimitRows } from './limitService';
import { ReportReadUnstableError } from './readErrors';

export interface PlanHome {
  /** Home shows Money available from this same read (FX-28). */
  summary: AccountSummary;
  /** Signed; `noAccounts` with no account. */
  leftToSpend: MetricResult;
  /** `noBills` with no bill that is on and no card owing; Left to spend then takes nothing for bills (PL5-16). */
  promised: MetricResult;
  buffer: Money;
  billsKnown: boolean;
  period: PeriodRange;
}

export interface PlanReport extends PlanHome {
  /** Sum to `promised.value` (PL5-14). */
  promisedItems: PromisedItem[];
  /** The overdue and due-now dates, oldest first (P5-5, MT5-4). */
  overdue: OccurrenceView[];
  bills: {
    active: number;
    monthlyLoad: Money;
    next: { commitmentId: CommitmentId; name: string; dueDate: IsoDate } | null;
    /** Bills with an overdue date, not dates; a due-now date does not count. */
    overdueCount: number;
  };
  setAside: { total: Money; items: SetAsideItem[] };
  limits: LimitRow[];
  limitsOver: number;
  /** Bill and card ids to names. */
  names: ReadonlyMap<string, string>;
}

export interface PlanService {
  home(): Promise<PlanHome>;
  plan(): Promise<PlanReport>;
  /** No lines when the figure cannot be computed; `dataState` says why. */
  panel(id: PlanExplainId): Promise<ExplanationPanel>;
}

/** Reads of one figure before it gives up on a database that keeps changing under it. */
const READ_ATTEMPTS = 3;

type Line = ExplanationPanel['lines'][number];

/** One bill can have several open dates, so a line of one date is keyed by both. */
const dateKey = (commitmentId: CommitmentId, dueDate: IsoDate) => `${commitmentId}|${dueDate}`;

/** A line says 'due' for a date that is simply still to come. */
const lineStatus = (status: 'upcoming' | 'dueNow' | 'overdue') => (status === 'upcoming' ? 'due' : status);

export function createPlanService(deps: {
  db: SqlExecutor;
  clock: Clock;
  accounts: Pick<AccountService, 'listWithBalances' | 'summary'>;
}): PlanService {
  const { db, clock, accounts } = deps;

  async function snapshot<T>(read: () => Promise<T>): Promise<T> {
    const meta = metaRepository(db);
    for (let attempt = 0; attempt < READ_ATTEMPTS; attempt += 1) {
      const before = await meta.canonicalVersion();
      const result = await read();
      if ((await meta.canonicalVersion()) === before) return result;
    }
    throw new ReportReadUnstableError();
  }

  /** The one read set behind every figure: balances, bills, card rows and the buffer. */
  async function read() {
    const { monthStartDay, bufferPaise: buffer } = await preferencesRepository(db).get();
    const today = clock.today();
    const period = periodRange('this', today, monthStartDay);
    const listed = await accounts.listWithBalances(false);
    const summary = await accounts.summary(listed);
    const balances = new Map<AccountId, Money>(listed.map((l) => [l.account.id, l.balance]));
    // Only ever inside `snapshot`, which checks the version around the balance read and this one together.
    const state = await readBillState(db, { clock, monthStartDay }, { to: addDays(today, BILL_DAYS_AHEAD), balances });
    const active = state.commitments.filter((c) => c.isActive);

    const cards = listed.map((l) => l.account).filter((a) => a.subtype === 'card');
    const cardIds = cards.map((c) => c.id);
    const owed = cardsOwedNow(cardIds, balances);
    const transactions = transactionRepository(db);
    // No due date is before the period, so these hold every row dated after any card's D - 1.
    const later = await transactions.rowsAfter(cardIds, addDays(period.start, -1));
    const payments = await transactions.billCandidates({
      start: addDays(period.start, -CARD_WINDOW_BEFORE_DAYS),
      end: addDays(period.end, CARD_WINDOW_AFTER_DAYS),
      payeeIds: [],
      categoryIds: [],
      toAccountIds: cardIds,
    });
    const dues = cardDues({
      cards,
      moveBillTargets: new Set(active.flatMap((c) => (c.kind === 'move' && c.toAccountId !== null ? [c.toAccountId] : []))),
      owedNow: owed.owed,
      owedAt: cardOwedAt(cardIds, balances, later),
      payments,
      occurrences: state.occurrences,
      commitments: state.commitments,
      period,
    });
    const result: Promised = promised({
      commitments: state.commitments,
      occurrences: state.occurrences,
      cardDues: dues,
      cards,
      today,
      horizon: period.end,
      activeBills: active.length,
      anyCardOwing: owed.anyOwing,
    });
    // FX-28: with no account there is no Money available, so there is no Left to spend.
    const left: LeftToSpend | null = leftToSpend(listed.length === 0 ? null : summary.available, result, buffer);
    return { today, monthStartDay, period, buffer, summary, state, active, cards, dues, promised: result, left };
  }

  type Reading = Awaited<ReturnType<typeof read>>;

  function homeOf(r: Reading): PlanHome {
    const { period } = r;
    const estimate = { basis: 'money', estimate: true } as const;
    return {
      summary: r.summary,
      leftToSpend:
        r.left === null
          ? insufficientMetric('noAccounts', period, { basis: 'money', explain: 'leftToSpend' })
          : okMetric(r.left.left, period, null, { ...estimate, explain: 'leftToSpend' }),
      promised: r.promised.known
        ? okMetric(r.promised.total, period, null, { ...estimate, explain: 'promised' })
        : insufficientMetric('noBills', period, { basis: 'money', explain: 'promised' }),
      buffer: r.buffer,
      billsKnown: r.promised.known,
      period,
    };
  }

  const setAsideOf = (r: Reading) => setAsidePlan(r.active, r.state.occurrences, r.today, r.monthStartDay);

  const promisedLine = (item: PromisedItem): Line => ({
    ...(item.kind === 'card'
      ? { key: item.accountId }
      : { key: dateKey(item.commitmentId, item.dueDate), commitmentId: item.commitmentId }),
    ref: item.kind,
    amount: item.amount,
    date: item.dueDate,
    status: item.kind === 'card' ? 'due' : lineStatus(item.status),
    drillQuery: null,
  });

  /** The Left to spend sheet (prototype 1811-1815). With bills unknown it has no line for them (brief §5.2). */
  function sheetOf(r: Reading, left: LeftToSpend): Line[] {
    const line = (ref: 'available' | 'buffer' | 'left', amount: Money): Line => ({ key: ref, ref, amount, drillQuery: null });
    const spending = (): Line[] => {
      const sheet = sheetLines(r.promised, r.state.occurrences, r.dues, r.period.end, {
        commitments: r.state.commitments,
        periodStart: r.period.start,
      });
      const noDueDayKeys = new Set(sheet.noDueDay.map((c) => dateKey(c.commitmentId, c.dueDate)));
      // The items are by due date, so the first plain bill is the oldest one counted.
      const oldest = r.promised.items.find((i) => i.kind === 'bill' && !noDueDayKeys.has(dateKey(i.commitmentId, i.dueDate)));
      const bills: Line = {
        key: 'bills',
        ref: 'bills',
        amount: sheet.bills.amount,
        count: sheet.bills.count,
        ...(oldest === undefined ? {} : { date: oldest.dueDate }),
        drillQuery: null,
      };
      // BD-76: the same lines as in the Promised panel.
      const noDueDay = r.promised.items
        .filter((i) => i.kind === 'bill' && noDueDayKeys.has(dateKey(i.commitmentId, i.dueDate)))
        .map(promisedLine);
      const moves = sheet.moves.map((m): Line => {
        const unpaid = r.promised.items.find((i) => i.kind === 'move' && i.commitmentId === m.commitmentId && i.dueDate === m.dueDate);
        return {
          key: dateKey(m.commitmentId, m.dueDate),
          commitmentId: m.commitmentId,
          ref: 'move',
          amount: m.amount,
          date: m.paidOn ?? m.dueDate,
          status: m.paidOn !== null ? 'paid' : unpaid?.kind === 'move' ? lineStatus(unpaid.status) : 'due',
          drillQuery: null,
        };
      });
      const cards = sheet.cards.map(
        (c): Line => ({
          key: c.accountId,
          ref: 'card',
          amount: c.amount,
          date: c.paidOn ?? c.dueDate,
          status: c.paidOn !== null ? 'paid' : 'due',
          drillQuery: null,
        }),
      );
      return [bills, ...noDueDay, ...moves, ...cards];
    };
    return [
      line('available', left.available),
      ...(r.promised.known ? spending() : []),
      line('buffer', left.buffer),
      line('left', left.left),
    ];
  }

  function panelOf(r: Reading, id: PlanExplainId): ExplanationPanel {
    const base = { id, period: r.period };
    const panel = (lines: Line[] | null, reason: InsufficientReason): ExplanationPanel =>
      lines === null
        ? { ...base, dataState: { kind: 'insufficient', reason }, lines: [] }
        : { ...base, dataState: { kind: 'ok' }, lines };

    if (id === 'promised') return panel(r.promised.known ? r.promised.items.map(promisedLine) : null, 'noBills');
    if (id === 'leftToSpend') return panel(r.left === null ? null : sheetOf(r, r.left), 'noAccounts');
    if (id === 'monthlyLoad') {
      const lines = r.active.map(
        (c): Line => ({
          key: c.id,
          commitmentId: c.id,
          ref: c.kind === 'move' ? 'move' : 'bill',
          amount: monthlyLoad([c]),
          drillQuery: null,
        }),
      );
      return panel(lines.length === 0 ? null : lines, 'noBills');
    }
    id satisfies 'setAside';
    const lines = setAsideOf(r).items.map(
      (i): Line => ({
        key: i.commitmentId,
        commitmentId: i.commitmentId,
        ref: 'bill',
        amount: i.perMonth,
        date: i.dueDate,
        drillQuery: null,
      }),
    );
    // With bills that are all monthly there is nothing to set aside: a known zero, not missing data.
    return panel(r.active.length === 0 ? null : lines, 'noBills');
  }

  return {
    home: () => snapshot(async () => homeOf(await read())),

    plan: () =>
      snapshot(async () => {
        const r = await read();
        const { commitments, occurrences } = r.state;
        const names = new Map<string, string>([...commitments, ...r.cards].map((x) => [x.id, x.name]));
        const overdue = occurrences.filter((o) => o.status === 'overdue' || o.status === 'dueNow');
        // PL5-8: the first date from today that is still to pay.
        const next = occurrences.find((o) => (o.status === 'upcoming' || o.status === 'dueNow') && o.dueDate >= r.today);
        const limits = await readLimitRows(db, { clock, monthStartDay: r.monthStartDay }, 'this');
        return {
          ...homeOf(r),
          promisedItems: r.promised.items,
          overdue,
          bills: {
            active: r.active.length,
            monthlyLoad: monthlyLoad(r.active),
            next:
              next === undefined
                ? null
                : { commitmentId: next.commitmentId, name: names.get(next.commitmentId)!, dueDate: next.dueDate },
            overdueCount: new Set(overdue.filter((o) => o.status === 'overdue').map((o) => o.commitmentId)).size,
          },
          setAside: setAsideOf(r),
          limits,
          limitsOver: onTrack(limits).over,
          names,
        };
      }),

    panel: (id) => snapshot(async () => panelOf(await read(), id)),
  };
}
