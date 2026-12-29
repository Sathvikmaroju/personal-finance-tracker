/**
 * TransactionQueryService (phase-2 Task 24; doc 17, doc 21 §3, BD-40, BD-41, BD-47, G-61, G-65, D-05c, D-05e).
 * Read side of the Transactions list and the add sheet's pre-warm reads. No SQL here (it lives in the repository) and no
 * money arithmetic (every total comes from `summarize` and `groupByDay` in the domain).
 *
 * Paging: the repository filters period, kind, account, category and payee in SQL and reads by keyset cursor, so a page
 * costs the same at any depth. A page holds 50 rows and the rest of the last day (`pageOf`). Text and digit search run
 * in the domain over the rows the SQL filters leave (doc 21: a scan is fine below 10k): `list` reads them in chunks from
 * the cursor and stops at the first match past the page. A `back` row is filtered by its purchase's category, and
 * searched by its purchase's category and payee (doc 04 §4), which the page statement joins in; its own category stays null.
 * The totals are a separate call, `summary(filter)`, that scans the whole filtered set once; the caller keeps the answer for as long as the filter is
 * the same (doc 17 §3), so scrolling never re-scans.
 */
import { accountRepository } from '../data/repositories/accountRepository';
import { balanceCheckRepository } from '../data/repositories/balanceCheckRepository';
import { categoryRepository } from '../data/repositories/categoryRepository';
import { metaRepository } from '../data/repositories/metaRepository';
import { payeeRepository } from '../data/repositories/payeeRepository';
import { preferencesRepository } from '../data/repositories/preferencesRepository';
import {
  cursorOf,
  transactionRepository,
  type TransactionCursor,
  type TransactionListEntry,
  type TransactionPageFilter,
  type TransactionRepository,
} from '../data/repositories/transactionRepository';
import type { SqlExecutor } from '../data/sqlite/sqlDatabase';
import type {
  Account,
  AccountId,
  BalanceCheck,
  Category,
  CategoryId,
  CategoryKind,
  Preferences,
  Transaction,
  TransactionId,
} from '../domain/entities';
import {
  addDays,
  groupByDay,
  matchesSearch,
  QUICK_WINDOW_DAYS,
  rankQuickCategories,
  SEARCH_MIN_CHARS,
  summarize,
  type DayGroup,
  type ListSummary,
} from '../domain/listing';
import { refundSummary, type RefundSummary } from '../domain/linked';
import { isMaskedAmount } from '../domain/masking';
import type { Money } from '../domain/money';
import { outsideLabelSummaries, type OutsideLabelSummary } from '../domain/outside';
import { periodRange, type PeriodKey } from '../domain/periods';
import type { Clock } from '../domain/time';
import { reachLinked } from './linkedRows';

export type { TransactionCursor } from '../data/repositories/transactionRepository';

/** Rows per page (doc 21 §3). */
export const PAGE_SIZE = 50;
/** Rows per statement while a scan reads a filtered set. */
const SCAN_CHUNK = 500;

/** G-65: kind chips, account, payee, period, category; no amount range. `out` means every spend row. */
export interface TransactionFilter {
  /** Default `this` (BD-40: this month, last month, all time, or a chosen month). */
  period?: PeriodKey;
  kind?: 'out' | 'in' | 'move' | 'back' | 'correction';
  accountId?: AccountId;
  categoryId?: CategoryId;
  payeeId?: string;
  /** Under 2 characters (after trimming) it is ignored (doc 17 §1). */
  query?: string;
  /** Rows that touch only archived accounts are left out unless this is true. An `accountId` filter always shows its own rows (S-12). */
  includeArchived?: boolean;
}

export interface TransactionPage {
  /** `PAGE_SIZE` in display order, more when the last row's day has more: the page holds every day it shows in full. */
  rows: Transaction[];
  /** Pass it back to `list` for the next page; null on the last page. */
  nextCursor: TransactionCursor | null;
  /** `rows` by day, with each day's spent. */
  days: DayGroup[];
  /** The payee's name of each row that has one, by transaction id: the row title needs it and a page holds no payee table. */
  payeeNames: Record<TransactionId, string>;
  /** For each `back` row of the page, by its id: the category and payee name of its purchase, in any period. */
  parentOf: Record<TransactionId, { categoryId: CategoryId | null; payeeName: string | null }>;
  /** For each `out` row of the page that has money back, by its id: the totals over all its `back` rows, in any period. */
  refunds: Record<TransactionId, RefundSummary>;
}

/** One row for the detail screen (S-08) with the records around it. */
export interface TransactionDetail {
  transaction: Transaction;
  /** The `back` rows of this row. */
  backs: Transaction[];
  /** For a `back`: the row it came from. */
  parent: Transaction | null;
  /** The other rows of this row's group (Recorded together). */
  group: Transaction[];
  /** The rows a delete takes with this one (D-22), this row left out. */
  cascade: Transaction[];
  /** The payee name of each of the rows above and of this one that has a payee, by transaction id. */
  payeeNames: Record<TransactionId, string>;
  /** For a `correction`: the check that made it; null for any other row, or when no check names it. */
  balanceCheck: BalanceCheck | null;
}

export type AddChip = 'Spent' | 'Received' | 'Moved';

export interface TransactionQueryService {
  /** One page of the filtered list, from after `cursor`. */
  list(filter: TransactionFilter, cursor?: TransactionCursor): Promise<TransactionPage>;
  /** The totals of the whole filtered set (search applied). It scans the set: ask once per filter and keep the answer. */
  summary(filter: TransactionFilter): Promise<ListSummary>;
  /** Whether any entry exists (`start` rows and rows that touch only archived accounts do not count). One read, one row: Home's first-use test. */
  hasAny(): Promise<boolean>;
  /**
   * The count of committed writes so far (`canonical_version`, bumped by every write). A screen that holds a loaded list
   * compares it on return and reloads only when it has changed. One small read.
   */
  dataVersion(): Promise<number>;
  /** S-08: one row, its backs, parent, group and delete cascade; null when it does not exist (a deleted row). */
  getDetail(id: TransactionId): Promise<TransactionDetail | null>;
  /** G-61: the newest `limit` rows that name the account, `start` rows excluded. */
  recentForAccount(accountId: AccountId, limit: number): Promise<Transaction[]>;
  /** EX-06: every Outside move grouped by label, in any period. There is no total across labels (MT-5). */
  outsideLabels(): Promise<OutsideLabelSummary[]>;
  /** The add sheet's quick grid for a kind (BD-47): 7 categories at most. */
  quickCategories(kind: CategoryKind): Promise<Category[]>;
  /** BD-41: the account of the most recent entry of that chip, else the first asset account in display order; null with none. */
  defaultAccount(chip: AddChip): Promise<AccountId | null>;
}

const CHIP_KIND = { Spent: 'out', Received: 'in', Moved: 'move' } as const;

/** The search text, or undefined when it is too short to search (a 1-character query is ignored). Export uses it too. */
export function searchText(query: string | undefined): string | undefined {
  const trimmed = (query ?? '').trim();
  return [...trimmed].length >= SEARCH_MIN_CHARS ? trimmed : undefined;
}

type EntryTest = (e: TransactionListEntry) => boolean;

/** The money-back totals of the `out` rows among `rows` that have any; one read for a page, none without an `out` row. */
async function refundsOf(repo: TransactionRepository, rows: readonly Transaction[]): Promise<Record<TransactionId, RefundSummary>> {
  const purchases = rows.filter((r) => r.kind === 'out');
  const amounts = new Map<TransactionId, Money[]>();
  for (const b of await repo.backAmountsFor(purchases.map((r) => r.id))) {
    const list = amounts.get(b.parentId);
    if (list === undefined) amounts.set(b.parentId, [b.amount]);
    else list.push(b.amount);
  }
  const refunds: Record<TransactionId, RefundSummary> = {};
  for (const row of purchases) {
    const backs = amounts.get(row.id);
    // `refundSummary` reads only the amount of each back.
    if (backs !== undefined) refunds[row.id] = refundSummary(row.amount, backs.map((amount) => ({ amount })));
  }
  return refunds;
}

/** The index in `found` where the next page starts: the first entry past `PAGE_SIZE` on another day; -1 when none is read yet. */
function nextPageStart(found: readonly TransactionListEntry[]): number {
  if (found.length <= PAGE_SIZE) return -1;
  const lastDay = found[PAGE_SIZE - 1].transaction.date;
  return found.findIndex((e, i) => i >= PAGE_SIZE && e.transaction.date !== lastDay);
}

/**
 * One page of `filter` from after `cursor`, in display order: `PAGE_SIZE` rows, then the rest of the last one's day.
 * A page never ends inside a day, so the total on a day header is the whole day's. The first statement reads one row
 * past the page, to see whether the day ends there; a longer day, or a search, reads on in `SCAN_CHUNK` rows. The
 * Transactions list and the report drill (`ReportService.drillDown`) share it.
 */
export async function pageOf(
  repo: TransactionRepository,
  filter: TransactionPageFilter,
  cursor?: TransactionCursor,
  matches: EntryTest | null = null,
): Promise<TransactionPage> {
  const found: TransactionListEntry[] = [];
  let at = cursor;
  let limit = matches === null ? PAGE_SIZE + 1 : SCAN_CHUNK;
  for (;;) {
    const chunk = await repo.queryPage(filter, limit, at);
    for (const e of chunk) if (matches === null || matches(e)) found.push(e);
    const next = nextPageStart(found);
    if (next !== -1) return buildPage(repo, found.slice(0, next), true);
    if (chunk.length < limit) return buildPage(repo, found, false);
    at = cursorOf(chunk[chunk.length - 1].transaction);
    limit = SCAN_CHUNK;
  }
}

async function buildPage(repo: TransactionRepository, entries: readonly TransactionListEntry[], more: boolean): Promise<TransactionPage> {
  const rows = entries.map((e) => e.transaction);
  const payeeNames: Record<TransactionId, string> = {};
  const parentOf: TransactionPage['parentOf'] = {};
  for (const e of entries) {
    if (e.payeeName !== null) payeeNames[e.transaction.id] = e.payeeName;
    if (e.transaction.kind === 'back') parentOf[e.transaction.id] = { categoryId: e.parentCategoryId, payeeName: e.parentPayeeName };
  }
  const refunds = await refundsOf(repo, rows);
  // `groupByDay` orders a day by time then id; the rows keep the display order (created_at before id), so each day
  // takes its rows from the page as they stand.
  const days = groupByDay(rows).map((d) => ({ ...d, rows: rows.filter((r) => r.date === d.date) }));
  const nextCursor = more ? cursorOf(rows[rows.length - 1]) : null;
  return { rows, nextCursor, days, payeeNames, parentOf, refunds };
}

export function createTransactionQueryService(deps: { db: SqlExecutor; clock: Clock }): TransactionQueryService {
  const { db, clock } = deps;
  const repo = transactionRepository(db);

  async function searchTest(query: string, accounts: Account[], prefs: Preferences): Promise<EntryTest> {
    const byId = new Map(accounts.map((a) => [a.id, a] as const));
    const categoryNames = new Map((await categoryRepository(db).listAll()).map((c) => [c.id, c.name] as const));
    return (e) => {
      // A back row has no payee or category of its own: it is found by its purchase's.
      const categoryId = e.transaction.categoryId ?? e.parentCategoryId;
      return matchesSearch(
        e.transaction,
        { payee: e.payeeName ?? e.parentPayeeName, category: categoryId === null ? null : (categoryNames.get(categoryId) ?? null) },
        query,
        isMaskedAmount(e.transaction, byId, prefs.hideAll),
      );
    };
  }

  /** The SQL filter, the accounts, and the match test when there is search text. */
  async function resolve(filter: TransactionFilter): Promise<{ sql: TransactionPageFilter; accounts: Account[]; matches: EntryTest | null }> {
    const [prefs, accounts] = await Promise.all([preferencesRepository(db).get(), accountRepository(db).listAll()]);
    const range = periodRange(filter.period ?? 'this', clock.today(), prefs.monthStartDay);
    const hideAccountIds =
      filter.includeArchived === true || filter.accountId !== undefined ? [] : accounts.filter((a) => a.isArchived).map((a) => a.id);
    const sql: TransactionPageFilter = {
      start: range.start,
      end: range.end,
      hideAccountIds,
      ...(filter.kind === undefined ? {} : { kind: filter.kind }),
      ...(filter.accountId === undefined ? {} : { accountId: filter.accountId }),
      ...(filter.categoryId === undefined ? {} : { categoryId: filter.categoryId }),
      ...(filter.payeeId === undefined ? {} : { payeeId: filter.payeeId }),
    };
    const query = searchText(filter.query);
    return { sql, accounts, matches: query === undefined ? null : await searchTest(query, accounts, prefs) };
  }

  /** Every row that passes `matches` (every row when null), in display order, read in chunks by keyset cursor. */
  async function scan(sql: TransactionPageFilter, matches: EntryTest | null): Promise<TransactionListEntry[]> {
    const found: TransactionListEntry[] = [];
    let at: TransactionCursor | undefined;
    for (;;) {
      const chunk = await repo.queryPage(sql, SCAN_CHUNK, at);
      for (const e of chunk) if (matches === null || matches(e)) found.push(e);
      if (chunk.length < SCAN_CHUNK) return found;
      at = cursorOf(chunk[chunk.length - 1].transaction);
    }
  }

  return {
    async list(filter, cursor) {
      const { sql, matches } = await resolve(filter);
      return pageOf(repo, sql, cursor, matches);
    },

    async summary(filter) {
      const { sql, accounts, matches } = await resolve(filter);
      return summarize((await scan(sql, matches)).map((e) => e.transaction), accounts);
    },

    hasAny: () => repo.hasUserTransactions(),

    dataVersion: () => metaRepository(db).canonicalVersion(),

    async getDetail(id) {
      const root = await repo.getById(id);
      if (root === null) return null;
      // One walk reads every row's backs and group members once; the lists below are cut from what it read.
      const { reached, linked } = await reachLinked(repo, root);
      const cascade = linked.filter((t) => t.id !== root.id);
      const backs = reached.filter((t) => t.kind === 'back' && t.backOfId === root.id);
      const group = root.groupId === null ? [] : reached.filter((t) => t.groupId === root.groupId && t.id !== root.id);
      const parent = root.backOfId === null ? null : await repo.getById(root.backOfId);
      const payeeIds = new Set<string>();
      for (const t of [root, ...(parent === null ? [] : [parent]), ...backs, ...group, ...cascade]) if (t.payeeId !== null) payeeIds.add(t.payeeId);
      const names = new Map((await payeeRepository(db).getByIds([...payeeIds])).map((p) => [p.id, p.name] as const));
      const payeeNames: Record<TransactionId, string> = {};
      for (const t of [root, ...(parent === null ? [] : [parent]), ...backs, ...group, ...cascade]) {
        const name = t.payeeId === null ? undefined : names.get(t.payeeId);
        if (name !== undefined) payeeNames[t.id] = name;
      }
      const balanceCheck = root.kind === 'correction' ? await balanceCheckRepository(db).findByResultingTransaction(root.id) : null;
      return { transaction: root, backs, parent, group, cascade, payeeNames, balanceCheck };
    },

    async recentForAccount(accountId, limit) {
      return (await repo.queryPage({ accountId }, limit)).map((e) => e.transaction);
    },

    async outsideLabels() {
      return outsideLabelSummaries(await repo.listOutside());
    },

    async quickCategories(kind) {
      const today = clock.today();
      const [uses, categories] = await Promise.all([
        repo.recentCategoryUses(kind, addDays(today, -QUICK_WINDOW_DAYS)),
        categoryRepository(db).listAll(),
      ]);
      const byId = new Map(categories.map((c) => [c.id, c] as const));
      return rankQuickCategories(uses, categories, kind, today)
        .map((id) => byId.get(id))
        .filter((c): c is Category => c !== undefined);
    },

    async defaultAccount(chip) {
      const [last, active] = await Promise.all([repo.lastAccountForKind(CHIP_KIND[chip]), accountRepository(db).listActiveUser()]);
      if (last !== null && active.some((a) => a.id === last)) return last;
      return active.find((a) => a.class === 'asset')?.id ?? null;
    },
  };
}
