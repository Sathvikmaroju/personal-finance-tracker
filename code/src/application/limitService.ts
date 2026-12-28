/**
 * LimitService (Phase 5 Task 13; F-12, G-47, P5-1, P5-3, PL5-17 to PL5-19): the limits list (S-25), the limit sheet
 * (S-26) and the writes behind them. It picks ranges, reads rows and asks the domain for every number (REPORT-ARITH).
 *
 * A category has at most one limit that is on (`uq_limit_active`). The writes show no Undo (BD-53).
 */
import { accountRepository } from '../data/repositories/accountRepository';
import { categoryRepository } from '../data/repositories/categoryRepository';
import { limitRepository, limitSnapshot } from '../data/repositories/limitRepository';
import { metaRepository } from '../data/repositories/metaRepository';
import { preferencesRepository } from '../data/repositories/preferencesRepository';
import { transactionRepository } from '../data/repositories/transactionRepository';
import type { SqlDatabase, SqlExecutor } from '../data/sqlite/sqlDatabase';
import type { Writer } from '../data/writer';
import type { AccountId, CategoryId, LimitId, TransactionId } from '../domain/entities';
import { constraintViolation, notFound, validationError } from '../domain/errors';
import { withinEntryBound } from '../domain/amountBounds';
import { addDays } from '../domain/listing';
import { isLimitEligible, limitOptions, limitRow, onTrack, withoutLimitOrder } from '../domain/metrics/limits';
import { isQualifyingMonth, monthQuality } from '../domain/metrics/comparison';
import { periodFigures } from '../domain/metrics/periodMetrics';
import { categorySpend, categoryTypicals } from '../domain/metrics/typical';
import { ZERO_MONEY, type Money } from '../domain/money';
import { completeMonthsBefore, periodRange } from '../domain/periods';
import { TYPICAL_LOOKBACK_MONTHS, type LimitOption, type LimitRow, type SpendingLimit } from '../domain/planning';
import { ARCHIVED_ONLY_ROWS_IN_REPORTS, type MonthKey } from '../domain/reports';
import { err, ok, type Result } from '../domain/result';
import type { Clock, IdGenerator, IsoDate } from '../domain/time';
import { BILL_DAYS_AHEAD, readBillState } from './billState';
import { ReportReadUnstableError } from './readErrors';

export interface LimitsOverview {
  rows: LimitRow[];
  onTrack: { ok: number; total: number; over: number };
  withoutLimit: { categoryId: CategoryId; typical: Money | null }[];
}

export interface LimitSheet {
  categoryId: CategoryId;
  current: Money | null;
  typical: Money | null;
  options: LimitOption[];
  eligible: boolean;
}

export interface LimitService {
  /** S-25. */
  overview(): Promise<LimitsOverview>;
  /** S-26. */
  sheet(categoryId: CategoryId): Promise<LimitSheet>;
  /** Creates the category's limit or changes the one that is on. */
  set(categoryId: CategoryId, amount: Money): Promise<Result<LimitId>>;
  /** Refuses `limit_exists` when the category has a limit (T-110). */
  create(categoryId: CategoryId, amount: Money): Promise<Result<LimitId>>;
  remove(categoryId: CategoryId): Promise<Result<void>>;
}

/** Reads of one figure before it gives up on a database that keeps changing under it. */
const READ_ATTEMPTS = 3;

interface Deps {
  clock: Clock;
  monthStartDay: number;
}

/** PL4-9: rows that touch only archived accounts are hidden, as in the reports. */
async function hiddenAccounts(ex: SqlExecutor) {
  const accounts = await accountRepository(ex).listAll();
  const hide: AccountId[] = ARCHIVED_ONLY_ROWS_IN_REPORTS ? [] : accounts.filter((a) => a.isArchived).map((a) => a.id);
  return { accounts, hide };
}

/**
 * The limits that are on, with what was spent in the month's period (PL5-18). Spent is the category figure of the
 * Overview report, so the two cannot disagree.
 */
export async function readLimitRows(ex: SqlExecutor, deps: Deps, month: MonthKey): Promise<LimitRow[]> {
  const limits = await limitRepository(ex).listActive();
  if (limits.length === 0) return [];
  const { accounts, hide } = await hiddenAccounts(ex);
  const categories = await categoryRepository(ex).listAll();
  const today = deps.clock.today();
  const range = periodRange(month, today, deps.monthStartDay);
  const rows = await transactionRepository(ex).reportRows(range.start, range.end, hide);
  const spent = new Map(periodFigures(rows, accounts, categories).categories.map((c) => [c.categoryId, c.amount] as const));
  return limits.map((l) => limitRow(l, spent.get(l.categoryId) ?? ZERO_MONEY, range, today));
}

/** The payments of quarterly and yearly bills, which no monthly baseline counts (doc 07 §2, T-40). */
async function nonMonthlyPayments(ex: SqlExecutor, deps: Deps, to: IsoDate): Promise<Set<TransactionId>> {
  // The typical month reads only `out` and `back` rows, so no move into a card can change it. Only ever inside
  // `snapshot`, which checks the version around this read too.
  const { commitments, occurrences } = await readBillState(ex, deps, { to, withoutCardTest: true, outerSnapshot: true });
  const rare = new Set(commitments.filter((c) => c.cadence !== 'monthly').map((c) => c.id));
  const ids = new Set<TransactionId>();
  for (const o of occurrences) if (o.transactionId !== null && rare.has(o.commitmentId)) ids.add(o.transactionId);
  return ids;
}

/** Each category's typical month (PL5-19); empty below three qualifying months. */
async function readTypicals(ex: SqlExecutor, deps: Deps): Promise<ReadonlyMap<CategoryId, Money>> {
  const transactions = transactionRepository(ex);
  const { hide } = await hiddenAccounts(ex);
  const today = deps.clock.today();
  const { first } = await transactions.firstAndLastEntry(hide);
  const months = completeMonthsBefore(today, deps.monthStartDay, TYPICAL_LOOKBACK_MONTHS, first);
  if (months.length === 0) return new Map();
  const start = months[months.length - 1]!.range.start;
  const end = months[0]!.range.end;
  const figures = await transactions.figureRows(start, end, hide);
  const spending = await transactions.typicalRows(start, end, hide);
  const billPayments = await nonMonthlyPayments(ex, deps, addDays(today, BILL_DAYS_AHEAD));
  return categoryTypicals(
    months.map(({ month, range }) => {
      const inMonth = <R extends { date: IsoDate }>(rows: readonly R[]) =>
        rows.filter((r) => r.date >= range.start && r.date <= range.end);
      return {
        month,
        qualifies: isQualifyingMonth(monthQuality(inMonth(figures))),
        byCategory: categorySpend(inMonth(spending), billPayments),
      };
    }),
  ).typical;
}

export function createLimitService(deps: { db: SqlDatabase; writer: Writer; clock: Clock; newId: IdGenerator }): LimitService {
  const { db, writer, clock, newId } = deps;

  async function snapshot<T>(read: (period: Deps) => Promise<T>): Promise<T> {
    const meta = metaRepository(db);
    for (let attempt = 0; attempt < READ_ATTEMPTS; attempt += 1) {
      const before = await meta.canonicalVersion();
      const { monthStartDay } = await preferencesRepository(db).get();
      const result = await read({ clock, monthStartDay });
      if ((await meta.canonicalVersion()) === before) return result;
    }
    throw new ReportReadUnstableError();
  }

  /** `onExisting` decides what a category that already has a limit means: change it, or refuse. */
  async function save(categoryId: CategoryId, amount: Money, onExisting: 'update' | 'refuse'): Promise<Result<LimitId>> {
    if (!Number.isSafeInteger(amount) || amount <= 0) return err(validationError('amount', 'amount_positive'));
    if (!withinEntryBound(amount, 'entry')) return err(validationError('amount', 'amount_too_large'));
    const written = await writer.run(async (tx) => {
      const category = (await categoryRepository(tx).getById(categoryId)) ?? null;
      if (category === null) return err(notFound('category', categoryId));
      if (category.kind === 'out' && category.repeatingDefault && !category.isSystem) {
        return err(constraintViolation('limit_on_repeating_category'));
      }
      if (!isLimitEligible(category)) return err(constraintViolation('limit_category_ineligible'));
      const before = await limitRepository(tx).activeFor(categoryId);
      if (before !== null && onExisting === 'refuse') return err(constraintViolation('limit_exists'));

      const at = clock.nowTimestamp();
      const after: SpendingLimit =
        before === null
          ? { id: newId() as LimitId, categoryId, amount, isActive: true, createdAt: at, updatedAt: at }
          : { ...before, amount, updatedAt: at };
      return ok({
        plan: {
          touchedAccountIds: [],
          insertedTransactions: [],
          otherRows: [
            {
              table: 'spending_limits' as const,
              id: after.id,
              before: before === null ? null : limitSnapshot(before),
              after: limitSnapshot(after),
            },
          ],
        },
        run: async (ex: SqlExecutor) => {
          const limits = limitRepository(ex);
          if (before === null) await limits.insert(after);
          else await limits.update(after);
          return after.id;
        },
      });
    });
    return written.ok ? ok(written.value.value) : written;
  }

  return {
    overview: () =>
      snapshot(async (period) => {
        const rows = await readLimitRows(db, period, 'this');
        const typical = await readTypicals(db, period);
        const categories = await categoryRepository(db).listAll();
        const limited = new Set(rows.map((r) => r.categoryId));
        return {
          rows,
          onTrack: onTrack(rows),
          withoutLimit: withoutLimitOrder(categories, limited).map((c) => ({ categoryId: c.id, typical: typical.get(c.id) ?? null })),
        };
      }),

    sheet: (categoryId) =>
      snapshot(async (period) => {
        const category = (await categoryRepository(db).getById(categoryId)) ?? null;
        const current = (await limitRepository(db).activeFor(categoryId))?.amount ?? null;
        const typical = (await readTypicals(db, period)).get(categoryId) ?? null;
        return {
          categoryId,
          current,
          typical,
          options: limitOptions(typical, current).options,
          eligible: category !== null && isLimitEligible(category),
        };
      }),

    set: (categoryId, amount) => save(categoryId, amount, 'update'),
    create: (categoryId, amount) => save(categoryId, amount, 'refuse'),

    async remove(categoryId) {
      const written = await writer.run(async (tx) => {
        const before = await limitRepository(tx).activeFor(categoryId);
        if (before === null) return err(notFound('spending_limit', categoryId));
        return ok({
          plan: {
            touchedAccountIds: [],
            insertedTransactions: [],
            otherRows: [{ table: 'spending_limits' as const, id: before.id, before: limitSnapshot(before), after: null }],
          },
          run: (ex: SqlExecutor) => limitRepository(ex).delete(before.id),
        });
      });
      return written.ok ? ok(undefined) : written;
    },
  };
}
