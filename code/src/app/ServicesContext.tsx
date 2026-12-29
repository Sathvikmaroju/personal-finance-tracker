import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { AppServices } from '../application/createServices';
import type { Account, AccountId, Category } from '../domain/entities';
import type { Payee } from '../domain/payees';

/** The add sheet's chips (the same literal union as the add view model and the query service). */
type Chip = 'Spent' | 'Received' | 'Moved';
type Kind = 'out' | 'in';

/** The data the add sheet needs on open (doc 21 §3, phase-2 Task 26). */
interface PrewarmData {
  /** Open user accounts, in display order. */
  accounts: readonly Account[];
  /**
   * Every category in display order, both kinds, system ones included (BD-55: "Interest & charges" is pickable; a
   * correction's "Not recorded" needs its name). Pickers filter with `isPickableCategory`.
   */
  categories: readonly Category[];
  /** The quick grid of each kind (BD-47): 7 categories at most, ranked. */
  quick: { out: readonly Category[]; in: readonly Category[] };
  /** BD-41: the default account of each chip, or null with no account. */
  defaultAccountId: Readonly<Record<Chip, AccountId | null>>;
  /** G-33: the six payees used last, for the chips on an empty payee field. */
  recentPayees: readonly Payee[];
}

/**
 * Read once at app start and again, in part, after each write (doc 21 §3). The sheet reads this and makes no service
 * call of its own.
 */
export interface Prewarm extends PrewarmData {
  /** False until the first full read has finished. */
  loaded: boolean;
  /** True while the last read failed. The cache then holds what it held before. */
  error: boolean;
  /** Reads again what failed. The add sheet calls it when it opens with `error` set. */
  retry: () => void;
}

const RECENT_PAYEES = 6;
const CHIPS: readonly Chip[] = ['Spent', 'Received', 'Moved'];

/** Which parts of the cache a read covers. */
interface Scope {
  accounts?: boolean;
  categories?: boolean;
  quick?: readonly Kind[];
  payees?: boolean;
  defaults?: readonly Chip[];
}

const ALL: Scope = { accounts: true, categories: true, quick: ['out', 'in'], payees: true, defaults: CHIPS };

const union = <T,>(a: readonly T[] | undefined, b: readonly T[] | undefined): T[] | undefined =>
  a === undefined && b === undefined ? undefined : [...new Set([...(a ?? []), ...(b ?? [])])];

function mergeScope(a: Scope | null, b: Scope): Scope {
  if (a === null) return b;
  return {
    accounts: a.accounts === true || b.accounts === true,
    categories: a.categories === true || b.categories === true,
    quick: union(a.quick, b.quick),
    payees: a.payees === true || b.payees === true,
    defaults: union(a.defaults, b.defaults),
  };
}

const isFull = (s: Scope) => s.accounts === true && s.categories === true && s.quick?.length === 2 && s.payees === true && s.defaults?.length === 3;

const kindOf = (chip: Chip): Kind | null => (chip === 'Spent' ? 'out' : chip === 'Received' ? 'in' : null);

/**
 * What each write changes in the cache. A cheaper read than the whole cache: a Spent entry moves only the "out"
 * quick grid, the Spent default account and the recent payees. Category counts and the account list are not read.
 */
const TRANSACTION_ENTRY: Scope = { quick: ['out', 'in'], payees: true, defaults: CHIPS };
const WRITE_SCOPES: Record<string, Record<string, (args: unknown[]) => Scope>> = {
  transactions: {
    record: (args) => {
      const cmd = args[0] as { chip?: Chip; payeeName?: string } | undefined;
      const chip = cmd?.chip;
      if (chip === undefined) return TRANSACTION_ENTRY;
      const kind = kindOf(chip);
      return { quick: kind === null ? [] : [kind], defaults: [chip], payees: cmd?.payeeName !== undefined };
    },
    edit: () => TRANSACTION_ENTRY,
    delete: () => TRANSACTION_ENTRY,
    duplicate: () => TRANSACTION_ENTRY,
    // Money back changes no quick grid, default account or payee; it still bumps the tick (Phase 3 T15).
    recordMoneyBack: () => ({}),
  },
  accounts: {
    create: () => ({ accounts: true, defaults: CHIPS }),
    update: () => ({ accounts: true, defaults: CHIPS }),
    archive: () => ({ accounts: true, defaults: CHIPS }),
    unarchive: () => ({ accounts: true, defaults: CHIPS }),
    delete: () => ({ accounts: true, defaults: CHIPS }),
  },
  categories: {
    create: () => ({ categories: true, quick: ['out', 'in'] }),
    update: () => ({ categories: true, quick: ['out', 'in'] }),
    delete: () => ({ categories: true, quick: ['out', 'in'], payees: true }),
    merge: () => ({ categories: true, quick: ['out', 'in'], payees: true }),
  },
  // A check, and "Undo this fix", change no quick grid, default account or payee; they still bump the tick (T19).
  balanceChecks: {
    submit: () => ({}),
    undo: () => ({}),
  },
  // Bills and limits change no quick grid, default account or payee; they still bump the tick (Phase 5).
  commitments: {
    create: () => ({}),
    update: () => ({}),
    setActive: () => ({}),
    link: () => ({}),
    skip: () => ({}),
  },
  // The buffer moves Left to spend on Home and Plan; it changes nothing else in the cache (PL5-13).
  preferences: { setBuffer: () => ({}) },
  limits: {
    set: () => ({}),
    create: () => ({}),
    remove: () => ({}),
  },
  // An undo can reverse any of the above.
  undo: { apply: () => ALL },
};

type AnyFn = (...args: unknown[]) => unknown;
type Writes = Record<string, (args: unknown[]) => Scope>;

/** The portability actions sit one level down (`services.portability.csv.importCsv`). */
const PORTABILITY_SCOPES: Record<string, Writes> = {
  // A backup changes only the time of the last one; the tick makes a screen read it.
  backup: { backup: () => ({}), restore: () => ALL },
  csv: { importCsv: () => ALL },
  erase: { erase: () => ALL },
};

/**
 * A result that says it failed changed nothing (the services write in one transaction). `erase_copy_remains` is the
 * exception: the records are erased, and only an older copy is left.
 */
function failed(result: unknown): boolean {
  if (typeof result !== 'object' || result === null) return false;
  const { ok, error } = result as { ok?: unknown; error?: { rule?: unknown } };
  return ok === false && error?.rule !== 'erase_copy_remains';
}

/** A copy of one service whose write methods tell `onWrite` which part of the cache they changed. */
function noticing(target: object, writes: Writes, onWrite: (scope: Scope) => void): object {
  const service = target as Record<string, unknown>;
  const copy: Record<string, unknown> = { ...service };
  for (const method of Object.keys(service)) {
    if (typeof service[method] !== 'function') continue;
    const scopeOf = writes[method];
    if (scopeOf !== undefined) {
      copy[method] = async (...args: unknown[]) => {
        const result = await (service[method] as AnyFn)(...args);
        if (!failed(result)) onWrite(scopeOf(args));
        return result;
      };
    } else {
      // Reads and the sync methods pass straight through, with their own return type.
      copy[method] = (...args: unknown[]) => (service[method] as AnyFn)(...args);
    }
  }
  return copy;
}

/** A copy of `group` with every service named in `scopes` noticing its writes. */
function noticingAll(group: object, scopes: Record<string, Writes>, onWrite: (scope: Scope) => void): Record<string, unknown> {
  const wrapped: Record<string, unknown> = { ...(group as Record<string, unknown>) };
  for (const [name, writes] of Object.entries(scopes)) {
    const target = wrapped[name];
    if (typeof target === 'object' && target !== null) wrapped[name] = noticing(target, writes, onWrite);
  }
  return wrapped;
}

/**
 * A copy of `services` whose write methods tell `onWrite` which part of the cache they changed. Every method looks
 * its target up when it is called, so a test spy on the original service still sees the call.
 */
function withWriteNotice(services: AppServices, onWrite: (scope: Scope) => void): AppServices {
  const wrapped = noticingAll(services, WRITE_SCOPES, onWrite);
  if (services.portability !== undefined) {
    wrapped.portability = noticingAll(services.portability, PORTABILITY_SCOPES, onWrite);
  }
  return wrapped as unknown as AppServices;
}

/** True for the whole services object. A test may give a partial one, and then there is nothing to pre-warm. */
function canPrewarm(services: AppServices): boolean {
  return (
    typeof services.accounts?.listActive === 'function' &&
    typeof services.categories?.list === 'function' &&
    typeof services.transactionQuery?.quickCategories === 'function' &&
    typeof services.payees?.recent === 'function'
  );
}

/** What one read returned. `quick` and `defaults` hold only the kinds and chips that were read. */
interface Part {
  accounts?: readonly Account[];
  categories?: readonly Category[];
  recentPayees?: readonly Payee[];
  quick?: Partial<Record<Kind, readonly Category[]>>;
  defaults?: Partial<Record<Chip, AccountId | null>>;
}

async function readScope(services: AppServices, scope: Scope): Promise<Part> {
  const kinds = scope.quick ?? [];
  const chips = scope.defaults ?? [];
  const [accounts, categories, recentPayees, quick, defaults] = await Promise.all([
    scope.accounts === true ? services.accounts.listActive() : undefined,
    scope.categories === true ? services.categories.list({ includeSystem: true }) : undefined,
    scope.payees === true ? services.payees.recent(RECENT_PAYEES) : undefined,
    Promise.all(kinds.map((k) => services.transactionQuery.quickCategories(k))),
    Promise.all(chips.map((c) => services.transactionQuery.defaultAccount(c))),
  ]);
  const part: Part = {};
  if (accounts !== undefined) part.accounts = accounts;
  if (categories !== undefined) part.categories = categories;
  if (recentPayees !== undefined) part.recentPayees = recentPayees;
  if (kinds.length > 0) part.quick = Object.fromEntries(kinds.map((k, i) => [k, quick[i]]));
  if (chips.length > 0) part.defaults = Object.fromEntries(chips.map((c, i) => [c, defaults[i] ?? null]));
  return part;
}

const EMPTY: PrewarmData = {
  accounts: [],
  categories: [],
  quick: { out: [], in: [] },
  defaultAccountId: { Spent: null, Received: null, Moved: null },
  recentPayees: [],
};

/** Puts a partial read into the cache. A part that was not read keeps its reference, so memoised readers stay put. */
function applyPart(prev: PrewarmData, part: Part): PrewarmData {
  const next: PrewarmData = { ...prev };
  if (part.accounts) next.accounts = part.accounts;
  if (part.categories) next.categories = part.categories;
  if (part.recentPayees) next.recentPayees = part.recentPayees;
  if (part.quick) next.quick = { out: part.quick.out ?? prev.quick.out, in: part.quick.in ?? prev.quick.in };
  if (part.defaults) next.defaultAccountId = { ...prev.defaultAccountId, ...part.defaults };
  return next;
}

type Loader = {
  start: () => void;
  stop: () => void;
  enqueue: (scope: Scope) => void;
  retry: () => void;
};

/**
 * Reads the cache one read at a time. Writes that arrive while a read runs are merged into one follow-up read.
 * A failed read is kept: `retry` reads it again.
 */
function createLoader(
  services: AppServices,
  onPart: (part: Part) => void,
  onStatus: (status: { loaded?: true; error: boolean }) => void,
): Loader {
  let active = false;
  let running = false;
  let pending: Scope | null = null;
  let lost: Scope | null = null;

  async function drain() {
    running = true;
    try {
      while (active && pending !== null) {
        const scope: Scope = pending;
        pending = null;
        try {
          const part = await readScope(services, scope);
          if (!active) return;
          onPart(part);
          onStatus(isFull(scope) ? { loaded: true, error: lost !== null } : { error: lost !== null });
        } catch {
          // Kept, not hidden: `error` is set, and the next sheet open (or `retry`) reads this part again.
          lost = mergeScope(lost, scope);
          if (active) onStatus({ error: true });
        }
      }
    } finally {
      running = false;
    }
  }

  const enqueue = (scope: Scope) => {
    if (!active || !canPrewarm(services)) return;
    pending = mergeScope(pending, scope);
    if (!running) void drain();
  };

  return {
    start: () => {
      active = true;
      enqueue(ALL);
    },
    stop: () => {
      active = false;
    },
    enqueue,
    retry: () => {
      if (lost === null) return;
      const again = lost;
      lost = null;
      enqueue(again);
    },
  };
}

const ServicesContext = createContext<AppServices | null>(null);
const NO_PREWARM: Prewarm = { ...EMPTY, loaded: false, error: false, retry: () => {} };
const PrewarmContext = createContext<Prewarm>(NO_PREWARM);
/** Counts the successful writes and Undos. Its own context, so only a reader of the tick re-renders on a write. */
const WriteTickContext = createContext(0);
const ReloadContext = createContext<(() => void) | null>(null);

/**
 * Gives every screen the services built at startup (phase-2 Task 22). `app/` reaches data only through these.
 *
 * It also pre-warms the add sheet (doc 21 §3, Task 26): the first read runs at mount, and each write through
 * `useServices()` triggers a read of just the parts it changed, so `usePrewarm()` is at most one write behind.
 */
export function ServicesProvider({
  services,
  reload,
  children,
}: {
  services: AppServices;
  /** Starts the app again on the database (`useReload`). */
  reload?: () => void;
  children: ReactNode;
}) {
  const [data, setData] = useState<PrewarmData>(EMPTY);
  const [status, setStatus] = useState({ loaded: false, error: false });

  const loader = useMemo(
    () =>
      createLoader(
        services,
        (part) => setData((prev) => applyPart(prev, part)),
        (s) =>
          setStatus((prev) => {
            const loaded = prev.loaded || s.loaded === true;
            return loaded === prev.loaded && s.error === prev.error ? prev : { loaded, error: s.error };
          }),
      ),
    [services],
  );

  useEffect(() => {
    loader.start();
    return loader.stop;
  }, [loader]);

  const [writeTick, setWriteTick] = useState(0);
  const onWrite = useCallback(
    (scope: Scope) => {
      loader.enqueue(scope);
      setWriteTick((t) => t + 1);
    },
    [loader],
  );

  const observed = useMemo(() => withWriteNotice(services, onWrite), [services, onWrite]);
  const prewarm = useMemo<Prewarm>(() => ({ ...data, ...status, retry: loader.retry }), [data, status, loader]);

  return (
    <ServicesContext.Provider value={observed}>
      <PrewarmContext.Provider value={prewarm}>
        <WriteTickContext.Provider value={writeTick}>
          <ReloadContext.Provider value={reload ?? null}>{children}</ReloadContext.Provider>
        </WriteTickContext.Provider>
      </PrewarmContext.Provider>
    </ServicesContext.Provider>
  );
}

export function useServices(): AppServices {
  const services = useContext(ServicesContext);
  if (services === null) throw new Error('useServices must be used inside a ServicesProvider');
  return services;
}

/** The session's undo slot, or null on a screen that has no services tree (recovery). */
export function useUndoSlot(): AppServices['undo'] | null {
  return useContext(ServicesContext)?.undo ?? null;
}

/**
 * Closes the database, opens it again, rebuilds the services and opens Home. Call it after a restore, an erase or a
 * recovery action: the session's cached reads and revision marks are stale then.
 */
export function useReload(): () => void {
  const reload = useContext(ReloadContext);
  if (reload === null) throw new Error('useReload must be used inside a ServicesProvider with a reload');
  return reload;
}

/** The add sheet's pre-warmed data (doc 21 §3). Reading it makes no service call. */
export function usePrewarm(): Prewarm {
  return useContext(PrewarmContext);
}

/** A counter that goes up after every successful write and Undo made through `useServices()`. Read it to know that data moved. */
export function useWriteTick(): number {
  return useContext(WriteTickContext);
}

/**
 * Runs `reload` after a write or Undo while the screen is focused. A screen that stays open under the add sheet (a
 * Modal) gets no `focus` event, so this is how it learns. An unfocused screen skips the tick: its own focus reload
 * (the `dataVersion` check) picks the write up when the user comes back.
 */
export function useReloadOnWrite(navigation: { isFocused: () => boolean }, reload: () => void): void {
  const tick = useWriteTick();
  const seen = useRef(tick);
  const latest = useRef({ navigation, reload });
  latest.current = { navigation, reload };
  useEffect(() => {
    if (tick === seen.current) return;
    seen.current = tick;
    if (latest.current.navigation.isFocused()) latest.current.reload();
  }, [tick]);
}
