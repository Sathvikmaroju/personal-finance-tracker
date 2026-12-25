/**
 * Add-sheet view model (S-02, S-09; phase-2 Task 19): state, reducer, derived values and the two service commands.
 *
 * Pure logic. Amounts come from the domain calculator (`parseAmountInput`, `evaluateExpression`); nothing here does
 * money arithmetic or money formatting (the component formats through `src/app/format`). The typed text is kept raw
 * so the keypad can show "34." (FX-30 a).
 *
 * Accounts: Spent and Moved read `fromId` ("Paid from" and "From"); Received reads `toId` ("Into"); Moved also
 * reads `toId` ("To"). A Moved entry may go to the Outside account (`SYSTEM_IDS.outside`, "Somewhere else (not
 * tracked)", S-03) with an optional label of at most 40 characters (`outsideLabel`); the record command carries it.
 * The per-label "Somewhere else" screen is Phase 3. The account field of the active chip is `primaryAccountId(state)`.
 */
import type { EditTransactionCommand, RecordTransactionCommand } from '../../application/transactionService';
import { evaluateExpression, parseAmountInput, typedDigitCap, type AmountChip } from '../../domain/calculator';
import { SYSTEM_IDS, type Category, type CategoryId, type AccountId } from '../../domain/entities';
import { rankQuickCategories } from '../../domain/listing';
import { ZERO_MONEY, type Money } from '../../domain/money';
import type { HhMm, IsoDate } from '../../domain/time';

export type AddChip = 'Spent' | 'Received' | 'Moved';

/** BD-39 and doc 12 C-05 copy. */
export const CALC_DIVIDE_BY_ZERO = "Can't divide by 0. That step was skipped.";
export const CALC_BELOW_ZERO = 'Result is below zero. Change the sum to save it.';
/** BD-49: an over-cap sum stays as typed and shows this. */
export const CALC_TOO_LARGE = "That's more than the amount box can hold.";

export type SaveBlock = 'amount_zero' | 'category_required' | 'self_transfer' | 'calc_error';

/** Pre-loaded data the sheet needs on open (no reads from the view model). */
export interface AddDefaults {
  today: IsoDate;
  nowTime: HhMm;
  /** Open (not archived) asset accounts in display order. BD-41 falls back to the first. */
  assetAccountIds: readonly AccountId[];
  /** BD-41: the account of the most recent entry of each chip. */
  lastUsedAccountId: Partial<Record<AddChip, AccountId | null>>;
}

export interface AddPreset {
  chip: AddChip;
  fromId?: AccountId;
  toId?: AccountId;
  amount?: Money;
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
}

/** The longest outside label (doc 03 §4, T32). The service and the schema refuse more. */
export const OUTSIDE_LABEL_MAX = 40;

export interface AddState extends Baseline {
  /** Moved to the Outside account only: what the money is for. Empty when none was given. */
  outsideLabel: string;
  /** Operand text before the operator, for example "340 + 120 × ". Empty when no sum is open. */
  expr: string;
  moreOpen: boolean;
  /** Message under the amount line. Empty when none. */
  calcMessage: string;
  /** A Save was tried: the error line may show (brief S-02 "Invalid"). */
  tried: boolean;
  /** The user picked an account; a chip change then keeps it instead of the BD-41 default. */
  accountTouched: boolean;
  editing: { id: string; expectedUpdatedAt: string } | null;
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
  | { type: 'tried' };

const OPERATORS = '+−×÷';
const TRAILING_OPERATOR = /\s*[−+×÷]\s*$/;

function amountChip(chip: AddChip): AmountChip {
  return chip === 'Spent' ? 'out' : chip === 'Received' ? 'in' : 'move';
}

/** Text form of a paise amount ("580", "12.5"), by string slicing only. */
export function typedFromMoney(value: Money): string {
  const s = String(value).padStart(3, '0');
  const whole = s.slice(0, -2);
  const fraction = s.slice(-2).replace(/0+$/, '');
  return fraction === '' ? whole : `${whole}.${fraction}`;
}

/** BD-41: the chip's last used account if still open, else the first open asset account. */
function defaultAccount(defaults: AddDefaults, chip: AddChip): AccountId | null {
  const last = defaults.lastUsedAccountId[chip];
  if (last !== undefined && last !== null && defaults.assetAccountIds.includes(last)) return last;
  return defaults.assetAccountIds[0] ?? null;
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
    };
  } else {
    const chip = preset?.chip ?? 'Spent';
    const presetAccount = chip === 'Received' ? preset?.toId : preset?.fromId;
    accountTouched = presetAccount !== undefined;
    const primary = presetAccount ?? defaultAccount(defaults, chip);
    base = {
      chip,
      typed: preset?.amount !== undefined ? typedFromMoney(preset.amount) : '',
      categoryId: null,
      fromId: chip === 'Received' ? null : primary,
      toId: chip === 'Received' ? primary : chip === 'Moved' ? (preset?.toId ?? null) : null,
      payeeName: '',
      note: '',
      date: defaults.today,
      time: defaults.nowTime,
      essential: null,
    };
  }
  return {
    ...base,
    outsideLabel: '',
    expr: '',
    moreOpen: false,
    calcMessage: '',
    tried: false,
    accountTouched,
    editing: editing ? { id: editing.id, expectedUpdatedAt: editing.expectedUpdatedAt } : null,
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
  if (chip === state.chip) return state;
  const primary = state.accountTouched ? primaryAccountId(state) : defaultAccount(state.defaults, chip);
  // T-77: Moved carries no category or flags; Spent and Received use different category kinds.
  return {
    ...state,
    chip,
    categoryId: null,
    essential: null,
    fromId: chip === 'Received' ? null : primary,
    toId: chip === 'Received' ? primary : null,
    outsideLabel: '',
    // The prototype keeps digits and a pending sum on a chip change; only a number over the new cap is dropped.
    typed: state.typed.split('.')[0]!.length > typedDigitCap(amountChip(chip)) ? '' : state.typed,
    calcMessage: '',
    tried: false,
  };
}

export function addSheetReducer(state: AddState, action: AddAction): AddState {
  switch (action.type) {
    case 'key':
      return pressKey(state, action.key);
    case 'chip':
      return switchChip(state, action.chip);
    case 'category':
      return { ...state, categoryId: action.categoryId, tried: state.tried };
    case 'account':
      return action.field === 'from'
        ? { ...state, fromId: action.accountId, accountTouched: true }
        : {
            ...state,
            toId: action.accountId,
            accountTouched: true,
            // The label belongs to the Outside destination only.
            outsideLabel: action.accountId === SYSTEM_IDS.outside ? state.outsideLabel : '',
          };
    case 'outsideLabel':
      return state.chip === 'Moved' && state.toId === SYSTEM_IDS.outside
        ? { ...state, outsideLabel: action.label.slice(0, OUTSIDE_LABEL_MAX) }
        : state;
    case 'payee': {
      // G-33: picking a payee fills its usual category when none is chosen (the caller passes it only when the kind matches).
      const fill = state.categoryId === null && state.chip !== 'Moved' && action.usualCategoryId != null;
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
  if (state.chip === 'Moved') {
    return state.fromId !== null && state.fromId === state.toId ? 'self_transfer' : null;
  }
  return state.categoryId === null ? 'category_required' : null;
}

/**
 * G-43: a new entry is dirty when digits other than "0", an expression, a payee or a note were typed. FX-29: an edit
 * is dirty when any field differs from the loaded values. Payee and note compare trimmed, and "0.0" counts as clean
 * (deliberate: the prototype, line 2327, tests raw truthiness; G-43 says "has digits"). `loaded` defaults to the values the sheet opened with.
 */
export function isDirty(state: AddState, loaded: Baseline = state.baseline): boolean {
  if (state.expr !== '') return true;
  const typedChanged =
    state.typed !== loaded.typed &&
    (state.editing ? amount(state) !== (parseAmountInput(loaded.typed) ?? ZERO_MONEY) : /[1-9]/.test(state.typed));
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
    state.essential !== loaded.essential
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
    if (state.toId === SYSTEM_IDS.outside && label !== '') cmd.outsideLabel = label;
  }
  else cmd.categoryId = state.categoryId ?? undefined;
  if (payeeName !== '') cmd.payeeName = payeeName;
  if (note !== '') cmd.note = note;
  if (state.chip === 'Spent' && state.essential !== null) cmd.essential = state.essential;
  return cmd;
}

/** The edit command (D-22), or null outside edit mode or while Save is blocked. */
export function toEditCommand(state: AddState): EditTransactionCommand | null {
  if (state.editing === null || saveBlock(state) !== null) return null;
  const moved = state.chip === 'Moved';
  return {
    expectedUpdatedAt: state.editing.expectedUpdatedAt,
    kind: state.chip === 'Spent' ? 'out' : state.chip === 'Received' ? 'in' : 'move',
    amount: amount(state),
    date: state.date,
    time: state.time,
    categoryId: moved ? null : state.categoryId,
    fromAccountId: state.chip === 'Received' ? null : state.fromId,
    toAccountId: state.chip === 'Spent' ? null : state.toId,
    payeeName: state.payeeName.trim() === '' ? null : state.payeeName.trim(),
    note: state.note.trim() === '' ? null : state.note.trim(),
    essential: state.chip === 'Spent' ? state.essential : null,
  };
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
