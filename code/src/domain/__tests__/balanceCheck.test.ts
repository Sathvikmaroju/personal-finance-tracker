import {
  balanceCheckOutcome,
  buildCorrection,
  checkBalanceCheckLinks,
  differenceAfterEdit,
  lastCheckOf,
  mayPromptToday,
} from '../balanceCheck';
import type { Account, AccountId, BalanceCheck, Category, CategoryId, Transaction, TransactionId } from '../entities';
import { SYSTEM_IDS } from '../entities';
import { paise, type Money } from '../money';
import { validateTransaction, type TransactionValidationContext } from '../validation/transactionValidator';

const AT = '2026-08-16T12:00:00+05:30';
const rs = (rupees: number): Money => paise(rupees * 100);

describe('balanceCheckOutcome (INV-16: the sign comes from the account class)', () => {
  it('T-60 asset, actual below the app: missed spending on the from side', () => {
    expect(balanceCheckOutcome('asset', rs(2150), rs(1900))).toEqual({
      difference: rs(-250),
      direction: 'missedSpending',
      correction: { side: 'from', amount: paise(25000) },
    });
  });

  it('T-61 asset, actual above the app: missed income on the to side', () => {
    expect(balanceCheckOutcome('asset', rs(10000), rs(10300))).toEqual({
      difference: rs(300),
      direction: 'missedIncome',
      correction: { side: 'to', amount: rs(300) },
    });
  });

  it('T-62 card, owes more than the app says: missed spending on the from side', () => {
    expect(balanceCheckOutcome('owed', rs(-3000), rs(-3400))).toEqual({
      difference: rs(-400),
      direction: 'missedSpending',
      correction: { side: 'from', amount: rs(400) },
    });
  });

  it('T-63 card, owes less than the app says: owed less on the to side, never missed income', () => {
    expect(balanceCheckOutcome('owed', rs(-3000), rs(-2600))).toEqual({
      difference: rs(400),
      direction: 'owedLess',
      correction: { side: 'to', amount: rs(400) },
    });
  });

  it('a matching figure needs no correction, for either class', () => {
    const matched = { difference: rs(0), direction: 'matched', correction: null };
    expect(balanceCheckOutcome('asset', rs(500), rs(500))).toEqual(matched);
    expect(balanceCheckOutcome('owed', rs(-500), rs(-500))).toEqual(matched);
  });

  it('works on an overdrawn asset (app -500, reported -800 gives -300)', () => {
    expect(balanceCheckOutcome('asset', rs(-500), rs(-800))).toEqual({
      difference: rs(-300),
      direction: 'missedSpending',
      correction: { side: 'from', amount: rs(300) },
    });
  });

  it('works on a card in credit (app +2,400, reported 0 gives -2,400)', () => {
    expect(balanceCheckOutcome('owed', rs(2400), rs(0))).toEqual({
      difference: rs(-2400),
      direction: 'missedSpending',
      correction: { side: 'from', amount: rs(2400) },
    });
  });
});

describe('buildCorrection (doc 04 §5, PL-2)', () => {
  const BANK = 'acc-bank';
  const account: Account = {
    id: BANK, name: 'Bank', icon: 'wallet', class: 'asset', subtype: 'bank', countsAsAvailable: true, dueDay: null,
    isSystem: false, isArchived: false, isPrivate: false, sortOrder: 0, createdAt: AT, updatedAt: AT,
  };
  const notRecorded: Category = {
    id: SYSTEM_IDS.notRecorded, name: 'Not recorded', icon: 'tag', kind: 'out', essentialDefault: false,
    repeatingDefault: false, isSystem: true, sortOrder: 0, createdAt: AT, updatedAt: AT,
  };
  const ctx: TransactionValidationContext = {
    today: '2026-08-16',
    nowTime: '12:00',
    accounts: new Map<AccountId, Account>([[BANK, account]]),
    categories: new Map<CategoryId, Category>([[notRecorded.id, notRecorded]]),
    backParent: null,
    refundedSoFar: paise(0),
    accountsWithStart: new Set<AccountId>(),
  };
  const build = (side: 'from' | 'to') =>
    buildCorrection({ id: 'tx-1', accountId: BANK, side, amount: rs(250), date: '2026-08-16', time: '12:00', at: AT });

  it.each(['from', 'to'] as const)('sets only the %s side and passes validateTransaction', (side) => {
    const tx = build(side);
    expect(tx).toEqual({
      id: 'tx-1', kind: 'correction', amount: rs(250), date: '2026-08-16', time: '12:00',
      fromAccountId: side === 'from' ? BANK : null, toAccountId: side === 'to' ? BANK : null,
      categoryId: SYSTEM_IDS.notRecorded, payeeId: null, note: null, essential: null, repeating: null,
      backOfId: null, commitmentId: null, groupId: null, outsideLabel: null, excludeFromTypical: false,
      createdAt: AT, updatedAt: AT,
    });
    expect(validateTransaction(tx, ctx)).toEqual({ ok: true, value: tx });
  });
});

function check(patch: Partial<BalanceCheck> = {}): BalanceCheck {
  return {
    id: 'bc-1', accountId: 'acc-cash', checkedAt: AT, userReported: rs(1900), appBalance: rs(2150),
    difference: rs(-250), outcome: 'corrected', resultingTransactionId: 'tx-1', undoneAt: null, ...patch,
  };
}

describe('lastCheckOf', () => {
  it('is null when the account was never checked', () => {
    expect(lastCheckOf(null)).toBeNull();
  });

  it('is matched with no undo when the difference is 0', () => {
    const c = check({ difference: rs(0), userReported: rs(2150), outcome: 'ignored', resultingTransactionId: null });
    expect(lastCheckOf(c)).toEqual({ checkId: 'bc-1', checkedAt: AT, difference: rs(0), state: 'matched', canUndo: false });
  });

  it('is fixed and can be undone when the check was corrected', () => {
    expect(lastCheckOf(check())).toEqual({ checkId: 'bc-1', checkedAt: AT, difference: rs(-250), state: 'fixed', canUndo: true });
  });

  it('T-66 is notFixed once undone, with no second undo', () => {
    const c = check({ outcome: 'ignored', resultingTransactionId: null, undoneAt: AT });
    expect(lastCheckOf(c)).toEqual({ checkId: 'bc-1', checkedAt: AT, difference: rs(-250), state: 'notFixed', canUndo: false });
  });

  it('is notFixed when its fix was deleted', () => {
    expect(lastCheckOf(check({ outcome: 'ignored', resultingTransactionId: null }))?.state).toBe('notFixed');
  });
});

describe('differenceAfterEdit (EX-05)', () => {
  it('keeps the sign of the old difference and takes the new size', () => {
    expect(differenceAfterEdit(rs(-250), rs(400))).toBe(rs(-400));
    expect(differenceAfterEdit(rs(300), rs(120))).toBe(rs(120));
  });
});

describe('mayPromptToday (T-68: at most one prompt per account per day)', () => {
  it('allows a prompt when the account was never checked or prompted', () => {
    expect(mayPromptToday(null, null, '2026-08-16')).toBe(true);
  });

  it('refuses when the account was checked today', () => {
    expect(mayPromptToday('2026-08-16', null, '2026-08-16')).toBe(false);
  });

  it('refuses when the account was prompted today', () => {
    expect(mayPromptToday(null, '2026-08-16', '2026-08-16')).toBe(false);
  });

  it('allows again on the next day', () => {
    expect(mayPromptToday('2026-08-15', '2026-08-15', '2026-08-16')).toBe(true);
  });
});

describe('checkBalanceCheckLinks (EX-05 divergence, doc 02 §7)', () => {
  const correction = (patch: Partial<Transaction> = {}): Transaction => ({
    ...buildCorrection({ id: 'tx-1', accountId: 'acc-cash', side: 'from', amount: rs(250), date: '2026-08-16', time: '12:00', at: AT }),
    ...patch,
  });
  const run = (c: BalanceCheck, ...txs: Transaction[]) =>
    checkBalanceCheckLinks([c], new Map<TransactionId, Transaction>(txs.map((t) => [t.id, t])));

  it('passes a corrected check whose correction agrees, on either side', () => {
    expect(run(check(), correction())).toEqual([]);
    expect(run(check({ difference: rs(250) }), correction({ fromAccountId: null, toAccountId: 'acc-cash' }))).toEqual([]);
  });

  it('passes an ignored check with no transaction (matched, undone or deleted fix)', () => {
    expect(run(check({ outcome: 'ignored', resultingTransactionId: null }))).toEqual([]);
    expect(run(check({ outcome: 'ignored', resultingTransactionId: null, difference: rs(0) }))).toEqual([]);
  });

  it.each([
    ['corrected with a null transaction ID', check({ resultingTransactionId: null }), [correction()]],
    ['corrected with a missing transaction', check(), []],
    ['a transaction that is not a correction', check(), [correction({ kind: 'out' })]],
    ['a correction on another account', check(), [correction({ fromAccountId: 'acc-bank' })]],
    ['a correction of another size', check(), [correction({ amount: rs(200) })]],
    ['a to side for a negative difference', check(), [correction({ fromAccountId: null, toAccountId: 'acc-cash' })]],
    ['a from side for a positive difference', check({ difference: rs(250) }), [correction()]],
    ['corrected with a zero difference', check({ difference: rs(0) }), [correction({ fromAccountId: null, toAccountId: 'acc-cash', amount: rs(0) })]],
    ['a correction with both sides set', check(), [correction({ toAccountId: 'acc-bank' })]],
    ['ignored but still naming a transaction', check({ outcome: 'ignored' }), [correction()]],
  ])('flags %s', (_name, c, txs) => {
    expect(run(c, ...txs)).toEqual(['bc-1']);
  });

  it('returns only the IDs of the broken checks', () => {
    const checks = [check(), check({ id: 'bc-2', resultingTransactionId: 'gone' })];
    expect(checkBalanceCheckLinks(checks, new Map([['tx-1', correction()]]))).toEqual(['bc-2']);
  });
});
