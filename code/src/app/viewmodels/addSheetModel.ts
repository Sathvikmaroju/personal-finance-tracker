/**
 * Add-sheet view model (S-02, S-09; phase-2 Task 19): state, reducer, derived values and the two service commands.
 *
 * Pure logic. Amounts come from the domain calculator (`parseAmountInput`, `evaluateExpression`); nothing here does
 * money arithmetic or money formatting (the component formats through `src/app/format`). The typed text is kept raw
 * so the keypad can show "34." (FX-30 a).
 *
 * Accounts: Spent and Moved read `fromId` ("Paid from" and "From"); Received reads `toId` ("Into"); Moved also
 * reads `toId` ("To"). Either side of a Moved entry (never both) may be the Outside account (`SYSTEM_IDS.outside`,
 * "Somewhere else (not tracked)", S-03, P1-34) with an optional label of at most 40 characters (`outsideLabel`); the
 * record command carries it. The account field of the active chip is `primaryAccountId(state)`.
 */
import type { TransactionDetail } from '../../application/transactionQueryService';
import type { EditTransactionCommand, RecordTransactionCommand } from '../../application/transactionService';
import { evaluateExpression, parseAmountInput, typedDigitCap, type AmountChip } from '../../domain/calculator';
import { SYSTEM_IDS, type Category, type CategoryId, type AccountId, type CommitmentId, type Transaction } from '../../domain/entities';
import { refundSummary } from '../../domain/linked';
import { rankQuickCategories } from '../../domain/listing';
import { compareMoney, ZERO_MONEY, type Money } from '../../domain/money';
import type { HhMm, IsoDate } from '../../domain/time';

export type AddChip = 'Spent' | 'Received' | 'Moved';

/** BD-39 and doc 12 C-05 copy. */
export const CALC_DIVIDE_BY_ZERO = "Can't divide by 0. That step was skipped.";
export const CALC_BELOW_ZERO = 'Result is below zero. Change the sum to save it.';
/** BD-49: an over-cap sum stays as typed and shows this. */
export const CALC_TOO_LARGE = "That's more than the amount box can hold.";

/** `below_refunded` and `over_room` apply to an edit only (C-33, prototype `editBlock` 2070-2084). */
export type SaveBlock = 'amount_zero' | 'category_required' | 'self_transfer' | 'calc_error' | 'below_refunded' | 'over_room';

/** Pre-loaded data the sheet needs on open (no reads from the view model). */
export interface AddDefaults {
  today: IsoDate;
  nowTime: HhMm;
  /** Open (not archived) asset accounts in display order. BD-41 falls back to the first. */
  assetAccountIds: readonly AccountId[];
  /** Open owed accounts in display order. The picker lists them after the asset accounts. */
  owedAccountIds: readonly AccountId[];
  /** BD-41: the account of the most recent entry of each chip. */
  lastUsedAccountId: Partial<Record<AddChip, AccountId | null>>;
}

export interface AddPreset {
  chip: AddChip;
  fromId?: AccountId;
  toId?: AccountId;
  amount?: Money;
  categoryId?: CategoryId;
  payeeName?: string;
  bill?: AddPresetBill;
}

/** The bill date a preset pays (P0-11, PL5-24). A date already paid or skipped is saved unlinked (BD-02). */
export interface AddPresetBill {
  commitmentId: CommitmentId;
  dueDate: IsoDate;
  /** For the BD-02 warning. */
  name: string;
  alreadyPaid: boolean;
  skipped?: boolean;
}

/** The stored row an edit opens with. The caller maps the row and its payee name to this shape (S-09). */
export interface AddEditing {
  id: string;
  expectedUpdatedAt: string;
  chip: AddChip;
  amount: Money;
  fromId: AccountId | null;
  toId: AccountId | null;
  categoryId: CategoryId | null;
  payeeName: string | null;
  note: string | null;
  date: IsoDate;
  time: HhMm | null;
  essential: boolean | null;
  /** The label of a move to or from the Outside account. */
  outsideLabel?: string | null;
  /** A money-back or correction row keeps its kind: no chips, no category (S-09). */
  fixed?: 'back' | 'correction' | null;
  /** What has come back on this Spent row; the amount cannot go below it (C-33). Null with no money back. */
  cameBack?: Money | null;
  /** A money-back row: the most it can be, the room left on its purchase (prototype 2078-2080). */
  room?: Money | null;
  /** The row links to other records, so a changed amount asks first (D-22, prototype 2124). */
  linked?: boolean;
  /** The amount is masked on the detail screen (D-05c, D-05e): the sheet hides it until the user types a new one. */
  masked?: boolean;
}

/** What an edit keeps beside the loaded values. */
interface EditingInfo {
  id: string;
  expectedUpdatedAt: string;
  fixed: 'back' | 'correction' | null;
  /** The amount the row had when the sheet opened. */
  amount: Money;
  cameBack: Money | null;
  room: Money | null;
  linked: boolean;
  masked: boolean;
}

interface Baseline {
  chip: AddChip;
  typed: string;
  categoryId: CategoryId | null;
  fromId: AccountId | null;
  toId: AccountId | null;
  payeeName: string;
  note: string;
  date: IsoDate;
  time: HhMm | null;
  essential: boolean | null;
  /** Moved to or from the Outside account only: what the money is for. Empty when none was given. */
  outsideLabel: string;
}

/** The longest outside label (doc 03 §4, T32). The service and the schema refuse more. */
export const OUTSIDE_LABEL_MAX = 40;

export interface AddState extends Baseline {
  /** Operand text before the operator, for example "340 + 120 × ". Empty when no sum is open. */
  expr: string;
  moreOpen: boolean;
  /** Message under the amount line. Empty when none. */
  calcMessage: string;
  /** A Save was tried: the error line may show (brief S-02 "Invalid"). */
  tried: boolean;
  /** A key was pressed: a masked amount shows from then on (D-05c). */
  amountTouched: boolean;
  /** The user picked an account; a chip change then keeps it instead of the BD-41 default. */
  accountTouched: boolean;
  /** "To" is the user's (picked, named by a preset, or stored); else a new "From" equal to it re-runs the default. */
  toPicked: boolean;
  editing: EditingInfo | null;
  /** The bill a new entry was opened from, or null. */
  bill: AddPresetBill | null;
  baseline: Baseline;
  defaults: AddDefaults;
}

export type AddAction =
  | { type: 'key'; key: string }
  | { type: 'chip'; chip: AddChip }
  | { type: 'category'; categoryId: CategoryId | null }
  | { type: 'account'; field: 'from' | 'to'; accountId: AccountId | null }
  | { type: 'outsideLabel'; label: string }
  | { type: 'payee'; name: string; usualCategoryId?: CategoryId | null }
  | { type: 'note'; note: string }
  | { type: 'date'; date: IsoDate }
  | { type: 'time'; time: HhMm | null }
  | { type: 'essential'; essential: boolean | null }
  | { type: 'more'; open: boolean }
  | { type: 'tried' }
  /** A stale write: the stored row has a newer `updatedAt`. Keeps the typed edits and takes the new token (S-09). */
  | { type: 'rebase'; expectedUpdatedAt: string };

const OPERATORS = '+−×÷';
const TRAILING_OPERATOR = /\s*[−+×÷]\s*$/;

function amountChip(chip: AddChip): AmountChip {
  return chip === 'Spent' ? 'out' : chip === 'Received' ? 'in' : 'move';
}

/**
 * What a typed decimal field takes of `next`, by the keypad's rule (BD-50): a third decimal digit is dropped, and a
 * whole part past the chip's digit cap leaves `current`. A shorter one is always taken, so a longer stored figure can
 * still be deleted.
 */
export function cappedAmountText(next: string, current: string, chip: AmountChip): string {
  const wholeDigits = (text: string) => text.replace(/[\s,]/g, '').split('.')[0]!.length;
  if (wholeDigits(next) > typedDigitCap(chip) && wholeDigits(next) > wholeDigits(current)) return current;
  return next.replace(/(\.\d{2})\d+/, '$1');
}

/** Text form of a paise amount ("580", "12.5"), by string slicing only. */
export function typedFromMoney(value: Money): string {
  const s = String(value).padStart(3, '0');
  const whole = s.slice(0, -2);
  const fraction = s.slice(-2).replace(/0+$/, '');
  return fraction === '' ? whole : `${whole}.${fraction}`;
}

/**
 * BD-41: the chip's last used account if still open, else the first open asset account. `exclude` is never chosen: a
 * Moved preset that sets only To must not default From to the same account (self_transfer; Phase 3 brief §5.9).
 */
function defaultAccount(defaults: AddDefaults, chip: AddChip, exclude?: AccountId): AccountId | null {
  const open = exclude === undefined ? defaults.assetAccountIds : defaults.assetAccountIds.filter((id) => id !== exclude);
  const last = defaults.lastUsedAccountId[chip];
  if (last !== undefined && last !== null && open.includes(last)) return last;
  return open[0] ?? null;
}

/** A new "To" of a move: the first open account in picker order that is not "From", or none. */
function defaultDestination(defaults: AddDefaults, fromId: AccountId | null): AccountId | null {
  return [...defaults.assetAccountIds, ...defaults.owedAccountIds].find((id) => id !== fromId) ?? null;
}

/** A label belongs to a move with one side Outside. */
export function hasOutsideSide(fromId: AccountId | null, toId: AccountId | null): boolean {
  return fromId === SYSTEM_IDS.outside || toId === SYSTEM_IDS.outside;
}

export function primaryAccountId(state: AddState): AccountId | null {
  return state.chip === 'Received' ? state.toId : state.fromId;
}

export function initialAddState(input: { defaults: AddDefaults; preset?: AddPreset; editing?: AddEditing }): AddState {
  const { defaults, preset, editing } = input;
  let base: Baseline;
  let accountTouched = false;
  if (editing) {
    accountTouched = true;
    base = {
      chip: editing.chip,
      typed: typedFromMoney(editing.amount),
      categoryId: editing.categoryId,
      fromId: editing.fromId,
      toId: editing.toId,
      payeeName: editing.payeeName ?? '',
      note: editing.note ?? '',
      date: editing.date,
      time: editing.time,
      essential: editing.essential,
      outsideLabel: editing.outsideLabel ?? '',
    };
  } else {
    const chip = preset?.chip ?? 'Spent';
    const presetAccount = chip === 'Received' ? preset?.toId : preset?.fromId;
    accountTouched = presetAccount !== undefined;
    const primary = presetAccount ?? defaultAccount(defaults, chip, chip === 'Moved' ? preset?.toId : undefined);
    base = {
      chip,
      typed: preset?.amount !== undefined ? typedFromMoney(preset.amount) : '',
      categoryId: preset?.categoryId ?? null,
      fromId: chip === 'Received' ? null : primary,
      // A preset that names one side of a move leaves the other as it is: the archive guided move sets only From when
      // there is no other asset account (brief phase-3 §5.9).
      toId: chip === 'Received' ? primary : chip === 'Moved' ? (preset?.toId ?? (presetAccount === undefined ? defaultDestination(defaults, primary) : null)) : null,
      payeeName: preset?.payeeName ?? '',
      note: '',
      date: defaults.today,
      time: defaults.nowTime,
      essential: null,
      outsideLabel: '',
    };
  }
  return {
    ...base,
    expr: '',
    moreOpen: false,
    calcMessage: '',
    tried: false,
    amountTouched: false,
    accountTouched,
    toPicked: editing !== undefined || preset?.toId !== undefined,
    editing: editing
      ? {
          id: editing.id,
          expectedUpdatedAt: editing.expectedUpdatedAt,
          fixed: editing.fixed ?? null,
          amount: editing.amount,
          cameBack: editing.cameBack ?? null,
          room: editing.room ?? null,
          linked: editing.linked ?? false,
          masked: editing.masked ?? false,
        }
      : null,
    bill: editing === undefined ? (preset?.bill ?? null) : null,
    baseline: base,
    defaults,
  };
}

function pressKey(state: AddState, key: string): AddState {
  const base: AddState = { ...state, calcMessage: '' };
  if (key === 'clear') return { ...base, typed: '', expr: '' };
  if (key === 'del') {
    if (state.typed !== '') return { ...base, typed: state.typed.slice(0, -1) };
    const m = /^(.*?)([\d.]+)$/.exec(state.expr.replace(TRAILING_OPERATOR, ''));
    return { ...base, expr: m ? (m[1] ?? '') : '', typed: m ? (m[2] ?? '') : '' };
  }
  if (key === '-') return pressKey(state, '−');
  if (key.length === 1 && OPERATORS.includes(key)) {
    if (state.typed === '' && TRAILING_OPERATOR.test(state.expr)) {
      return { ...base, expr: state.expr.replace(TRAILING_OPERATOR, ` ${key} `).replace(/^ /, '') };
    }
    return { ...base, expr: `${state.expr}${state.typed === '' ? '0' : state.typed} ${key} `, typed: '' };
  }
  if (key === '=') return evaluate(state);
  if (key === '.') {
    if (state.typed.includes('.')) return base;
    const whole = state.typed.split('.')[0] ?? '';
    return { ...base, typed: whole === '' ? '0.' : `${state.typed}.` };
  }
  if (!/^[0-9]$/.test(key)) return state;
  const [whole = '', fraction] = state.typed.split('.');
  if (fraction !== undefined) {
    return fraction.length >= 2 ? base : { ...base, typed: state.typed + key };
  }
  // BD-50: the cap counts rupee (whole-part) digits only; up to 2 decimals may follow 9 (or 12) digits.
  if (whole.length >= typedDigitCap(amountChip(state.chip))) return base;
  return { ...base, typed: (whole === '0' ? '' : whole) + key };
}

function evaluate(state: AddState): AddState {
  if (state.expr === '') return { ...state, calcMessage: '' };
  const result = evaluateExpression(state.expr + state.typed, typedDigitCap(amountChip(state.chip)));
  if (result.ok) {
    return {
      ...state,
      expr: '',
      typed: typedFromMoney(result.amount),
      calcMessage: result.notice === 'divide_by_zero_skipped' ? CALC_DIVIDE_BY_ZERO : '',
    };
  }
  if (result.reason === 'below_zero') return { ...state, calcMessage: CALC_BELOW_ZERO };
  if (result.reason === 'over_cap') return { ...state, calcMessage: CALC_TOO_LARGE };
  return { ...state, calcMessage: '' };
}

function switchChip(state: AddState, chip: AddChip): AddState {
  // A money-back or correction row keeps its kind (S-09).
  if (chip === state.chip || state.editing?.fixed) return state;
  // Outside is a side of a move only: it is never carried to Spent or Received.
  const picked = state.accountTouched ? primaryAccountId(state) : null;
  const primary = picked !== null && picked !== SYSTEM_IDS.outside ? picked : defaultAccount(state.defaults, chip);
  // An edit that returns to the loaded kind before Save gets back what the change cleared (S-09).
  const loaded = state.baseline;
  const restore = state.editing !== null && chip === loaded.chip;
  const fromOutside = restore && chip === 'Moved' && loaded.fromId === SYSTEM_IDS.outside;
  // T-77: Moved carries no category or flags; Spent and Received use different category kinds.
  return {
    ...state,
    chip,
    categoryId: restore ? loaded.categoryId : null,
    essential: restore ? loaded.essential : null,
    fromId: chip === 'Received' ? null : fromOutside ? loaded.fromId : primary,
    toId: chip === 'Received' ? primary : chip !== 'Moved' ? null : restore ? loaded.toId : defaultDestination(state.defaults, fromOutside ? loaded.fromId : primary),
    outsideLabel: restore ? loaded.outsideLabel : '',
    // The prototype keeps digits and a pending sum on a chip change; only a number over the new cap is dropped.
    typed: state.typed.split('.')[0]!.length > typedDigitCap(amountChip(chip)) ? '' : state.typed,
    calcMessage: '',
    tried: false,
    toPicked: restore,
  };
}

export function addSheetReducer(state: AddState, action: AddAction): AddState {
  switch (action.type) {
    case 'key':
      return { ...pressKey(state, action.key), amountTouched: true };
    case 'chip':
      return switchChip(state, action.chip);
    case 'category':
      return { ...state, categoryId: action.categoryId, tried: state.tried };
    case 'account': {
      const fromId = action.field === 'from' ? action.accountId : state.fromId;
      let toId = action.field === 'to' ? action.accountId : state.toId;
      const toPicked = state.toPicked || action.field === 'to';
      if (state.chip === 'Moved' && !toPicked && fromId === toId) toId = defaultDestination(state.defaults, fromId);
      return { ...state, fromId, toId, toPicked, accountTouched: true, outsideLabel: hasOutsideSide(fromId, toId) ? state.outsideLabel : '' };
    }
    case 'outsideLabel':
      // Counted in characters, as the database counts them, so an emoji is never cut in half.
      return state.chip === 'Moved' && hasOutsideSide(state.fromId, state.toId)
        ? { ...state, outsideLabel: Array.from(action.label.trim()).slice(0, OUTSIDE_LABEL_MAX).join('') }
        : state;
    case 'payee': {
      // G-33: picking a payee fills its usual category when none is chosen (the caller passes it only when the kind matches).
      const fill = state.categoryId === null && state.chip !== 'Moved' && !state.editing?.fixed && action.usualCategoryId != null;
      return { ...state, payeeName: action.name, categoryId: fill ? (action.usualCategoryId ?? null) : state.categoryId };
    }
    case 'note':
      return { ...state, note: action.note };
    case 'date':
      return { ...state, date: action.date };
    case 'time':
      return { ...state, time: action.time };
    case 'essential':
      return state.chip === 'Spent' ? { ...state, essential: action.essential } : state;
    case 'more':
      return { ...state, moreOpen: action.open };
    case 'tried':
      return { ...state, tried: true };
    case 'rebase':
      return state.editing === null ? state : { ...state, editing: { ...state.editing, expectedUpdatedAt: action.expectedUpdatedAt } };
  }
}

type Calc = { kind: 'ok'; amount: Money } | { kind: 'error' };

function calc(state: AddState): Calc {
  if (state.expr === '') return { kind: 'ok', amount: parseAmountInput(state.typed) ?? ZERO_MONEY };
  const r = evaluateExpression(state.expr + state.typed, typedDigitCap(amountChip(state.chip)));
  if (r.ok) return { kind: 'ok', amount: r.amount };
  return r.reason === 'empty' ? { kind: 'ok', amount: ZERO_MONEY } : { kind: 'error' };
}

/** The amount Save would record: the typed number, or the open sum evaluated. Zero when empty or in error. */
export function amount(state: AddState): Money {
  const c = calc(state);
  return c.kind === 'ok' ? c.amount : ZERO_MONEY;
}

export function saveBlock(state: AddState): SaveBlock | null {
  const c = calc(state);
  if (c.kind === 'error') return 'calc_error';
  if (c.amount === ZERO_MONEY) return 'amount_zero';
  const edit = state.editing;
  if (edit !== null) {
    if (edit.cameBack !== null && compareMoney(c.amount, edit.cameBack) < 0) return 'below_refunded';
    if (edit.room !== null && compareMoney(c.amount, edit.room) > 0) return 'over_room';
    if (edit.fixed !== null) return null;
  }
  if (state.chip === 'Moved') {
    return state.fromId !== null && state.fromId === state.toId ? 'self_transfer' : null;
  }
  return state.categoryId === null ? 'category_required' : null;
}

/**
 * G-43: a new entry is dirty when digits other than "0", an expression, a payee or a note were typed. A bill preset's
 * prefilled amount counts as typed (brief Phase 5 §5.9); another preset's does not. FX-29: an edit
 * is dirty when any field differs from the loaded values. Payee and note compare trimmed, and "0.0" counts as clean
 * (deliberate: the prototype, line 2327, tests raw truthiness; G-43 says "has digits"). `loaded` defaults to the values the sheet opened with.
 */
export function isDirty(state: AddState, loaded: Baseline = state.baseline): boolean {
  if (state.expr !== '') return true;
  const typedChanged = state.editing
    ? state.typed !== loaded.typed && amount(state) !== (parseAmountInput(loaded.typed) ?? ZERO_MONEY)
    : /[1-9]/.test(state.typed) && (state.bill !== null || state.typed !== loaded.typed);
  if (typedChanged) return true;
  if (state.payeeName.trim() !== loaded.payeeName.trim() || state.note.trim() !== loaded.note.trim()) return true;
  if (!state.editing) return false;
  return (
    state.chip !== loaded.chip ||
    state.categoryId !== loaded.categoryId ||
    state.fromId !== loaded.fromId ||
    state.toId !== loaded.toId ||
    state.date !== loaded.date ||
    state.time !== loaded.time ||
    state.essential !== loaded.essential ||
    state.outsideLabel.trim() !== loaded.outsideLabel.trim()
  );
}

/** The record command, or null while Save is blocked or an account is missing. */
export function toRecordCommand(state: AddState): RecordTransactionCommand | null {
  if (saveBlock(state) !== null) return null;
  const accountId = primaryAccountId(state);
  if (accountId === null) return null;
  if (state.chip === 'Moved' && state.toId === null) return null;
  const payeeName = state.payeeName.trim();
  const note = state.note.trim();
  const cmd: RecordTransactionCommand = {
    chip: state.chip,
    amount: amount(state),
    date: state.date,
    accountId,
  };
  if (state.time !== null) cmd.time = state.time;
  if (state.chip === 'Moved') {
    cmd.destinationAccountId = state.toId ?? undefined;
    const label = state.outsideLabel.trim();
    if (hasOutsideSide(state.fromId, state.toId) && label !== '') cmd.outsideLabel = label;
  }
  else cmd.categoryId = state.categoryId ?? undefined;
  if (payeeName !== '') cmd.payeeName = payeeName;
  if (note !== '') cmd.note = note;
  if (state.chip === 'Spent' && state.essential !== null) cmd.essential = state.essential;
  if (state.bill !== null && !state.bill.alreadyPaid && !state.bill.skipped) {
    cmd.bill = { commitmentId: state.bill.commitmentId, dueDate: state.bill.dueDate };
  }
  return cmd;
}

/** The edit command (D-22), or null outside edit mode or while Save is blocked. */
export function toEditCommand(state: AddState): EditTransactionCommand | null {
  if (state.editing === null || saveBlock(state) !== null) return null;
  const common = {
    expectedUpdatedAt: state.editing.expectedUpdatedAt,
    amount: amount(state),
    date: state.date,
    time: state.time,
    payeeName: state.payeeName.trim() === '' ? null : state.payeeName.trim(),
    note: state.note.trim() === '' ? null : state.note.trim(),
  };
  if (state.editing.fixed !== null) {
    // The kind and the category stay on the row. A correction or money-back row also keeps its account (BD-54, C-33);
    // `applyEdit` refuses another one, so the add sheet shows their account row read-only.
    return {
      ...common,
      kind: state.editing.fixed,
      fromAccountId: state.chip === 'Received' ? null : state.fromId,
      toAccountId: state.chip === 'Received' ? state.toId : null,
    };
  }
  const moved = state.chip === 'Moved';
  const label = state.outsideLabel.trim();
  return {
    ...common,
    kind: state.chip === 'Spent' ? 'out' : state.chip === 'Received' ? 'in' : 'move',
    categoryId: moved ? null : state.categoryId,
    fromAccountId: state.chip === 'Received' ? null : state.fromId,
    toAccountId: state.chip === 'Spent' ? null : state.toId,
    essential: state.chip === 'Spent' ? state.essential : null,
    outsideLabel: moved && hasOutsideSide(state.fromId, state.toId) && label !== '' ? label : null,
  };
}

/** The edit sheet's input from a loaded detail (S-09). `parentBacks` are the parent's money-back rows, for a `back` row's room. */
export function addEditingFromDetail(detail: TransactionDetail, parentBacks: readonly Transaction[] = []): AddEditing {
  const t = detail.transaction;
  const fixed = t.kind === 'back' || t.kind === 'correction' ? t.kind : null;
  // A correction with a "from" side reads like Spent ("Paid from"); every other incoming row reads like Received.
  const chip: AddChip = t.kind === 'out' || (t.kind === 'correction' && t.fromAccountId !== null) ? 'Spent' : t.kind === 'move' ? 'Moved' : 'Received';
  return {
    id: t.id,
    expectedUpdatedAt: t.updatedAt,
    chip,
    amount: t.amount,
    fromId: t.fromAccountId,
    toId: t.toAccountId,
    categoryId: t.categoryId,
    payeeName: detail.payeeNames[t.id] ?? null,
    note: t.note,
    date: t.date,
    time: t.time,
    essential: t.essential,
    outsideLabel: t.outsideLabel,
    fixed,
    cameBack: t.kind === 'out' && detail.backs.length > 0 ? refundSummary(t.amount, detail.backs).cameBack : null,
    room:
      t.kind === 'back' && detail.parent !== null
        ? refundSummary(detail.parent.amount, parentBacks.filter((b) => b.id !== t.id)).stillCounted
        : null,
    linked: detail.parent !== null || detail.backs.length > 0 || detail.group.length > 0,
  };
}

/** D-05c, D-05e: a masked row's amount stays hidden in the edit sheet until the user types a new one. */
export function amountHidden(state: AddState): boolean {
  return state.editing?.masked === true && !state.amountTouched;
}

/** True when an edit's amount differs from the loaded one: a linked row then asks first (prototype 2124). */
export function amountChanged(state: AddState): boolean {
  return state.editing !== null && amount(state) !== state.editing.amount;
}

/**
 * S-09, NC-12: what a chip change clears, named for the user. Empty when the kind is as loaded or nothing the row holds
 * is lost. A money-back or correction row has no chip change.
 */
export function chipChangeClears(state: AddState): string[] {
  if (state.editing === null || state.editing.fixed !== null || state.chip === state.baseline.chip) return [];
  const loaded = state.baseline;
  const cleared: string[] = [];
  if (loaded.categoryId !== null) cleared.push('category');
  if (loaded.chip === 'Spent' && loaded.essential !== null) cleared.push('must-pay or flexible');
  if (loaded.chip === 'Moved') {
    if (loaded.outsideLabel.trim() !== '') cleared.push('what for');
    if (loaded.toId !== null) cleared.push('To account');
  }
  return cleared;
}

/** The quick grid (BD-47): ranked categories for Spent or Received; none for Moved. */
export function quickCategoryIds(
  chip: AddChip,
  uses: readonly { categoryId: CategoryId; date: IsoDate }[],
  categories: readonly Category[],
  today: IsoDate,
): CategoryId[] {
  if (chip === 'Moved') return [];
  return rankQuickCategories(uses, categories, chip === 'Spent' ? 'out' : 'in', today);
}
