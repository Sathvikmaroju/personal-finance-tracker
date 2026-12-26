import type { Account, Transaction } from '../../../domain/entities';
import { paise } from '../../../domain/money';
import { buildMoneyBackModel, defaultBackAccount, moneyBackAction, moneyBackToast, type MoneyBackInput } from '../moneyBackModel';

/** C-34 (Phase 3 Task 15; brief §5.6, prototype `refundVals` 4539-4564). Money is in paise. */

const parent = { kind: 'out' as const, amount: paise(100000), date: '2026-08-10' };
const back = (amount: number) => ({ amount: paise(amount) }) as Transaction;

const input = (over: Partial<MoneyBackInput> = {}): MoneyBackInput => ({
  parent,
  backs: [],
  typed: '',
  accountName: 'Bank',
  categoryName: 'Eating Out',
  date: '2026-08-16',
  today: '2026-08-16',
  monthStartDay: 1,
  ...over,
});

describe('moneyBackAction', () => {
  it('offers the first back, then more of it, and nothing once all of it is back', () => {
    expect(moneyBackAction(parent, [])).toBe('Mark money came back');
    expect(moneyBackAction(parent, [back(30000)])).toBe('More of it came back');
    expect(moneyBackAction(parent, [back(30000), back(70000)])).toBeNull();
  });

  it('is offered on a Spent row only', () => {
    expect(moneyBackAction({ ...parent, kind: 'in' }, [])).toBeNull();
    expect(moneyBackAction({ ...parent, kind: 'move' }, [])).toBeNull();
  });
});

describe('defaultBackAccount', () => {
  const account = (id: string, cls: 'asset' | 'owed') => ({ id, class: cls }) as Account;
  const open = [account('card', 'owed'), account('bank', 'asset'), account('cash', 'asset')];

  it("takes the purchase's account when it is open, a card included", () => {
    expect(defaultBackAccount({ fromAccountId: 'cash' }, open)).toBe('cash');
    expect(defaultBackAccount({ fromAccountId: 'card' }, open)).toBe('card');
  });

  it('takes the first open asset account when the purchase account is archived, and null with none', () => {
    expect(defaultBackAccount({ fromAccountId: 'gone' }, open)).toBe('bank');
    expect(defaultBackAccount({ fromAccountId: 'gone' }, [account('card', 'owed')])).toBeNull();
    expect(defaultBackAccount({ fromAccountId: 'gone' }, [])).toBeNull();
  });
});

describe('buildMoneyBackModel', () => {
  it('starts with the original amount, no status and a blocked first action', () => {
    const model = buildMoneyBackModel(input());
    expect(model).toMatchObject({
      figureLabel: 'Original amount',
      figure: '₹1,000',
      status: null,
      recordLabel: 'Enter an amount',
      record: null,
      allLabel: 'All of it — ₹1,000',
      all: paise(100000),
    });
  });

  it('shows what is left after money already back', () => {
    const model = buildMoneyBackModel(input({ backs: [back(30000)] }));
    expect(model.figureLabel).toBe('Left on this purchase, after ₹300 already back');
    expect(model.figure).toBe('₹700');
    expect(model.allLabel).toBe('All of it — ₹700');
    expect(model.all).toBe(70000);
  });

  it('for a part, says what stays as spending', () => {
    const model = buildMoneyBackModel(input({ typed: '400' }));
    expect(model.status).toEqual({
      tone: 'pos',
      line: '₹400 back into Bank',
      body: 'Part of it. ₹600 stays as Eating Out spending, and you can record more coming back later.',
    });
    expect(model.recordLabel).toBe('Record ₹400 came back');
    expect(model.record).toBe(40000);
  });

  it('for the whole remainder, names the period of the chosen date', () => {
    expect(buildMoneyBackModel(input({ typed: '1,000' })).status?.body).toBe(
      'This reduces Eating Out spending in Aug 2026. It is never counted as income.',
    );
    expect(buildMoneyBackModel(input({ typed: '1000', monthStartDay: 25 })).status?.body).toBe(
      'This reduces Eating Out spending in 25 Jul – 24 Aug. It is never counted as income.',
    );
    // The period of the chosen date, not of today.
    expect(buildMoneyBackModel(input({ typed: '1000', date: '2026-08-12', today: '2026-09-03' })).status?.body).toBe(
      'This reduces Eating Out spending in Aug 2026. It is never counted as income.',
    );
  });

  it('over the remainder, says so and blocks the first action', () => {
    const model = buildMoneyBackModel(input({ typed: '701', backs: [back(30000)] }));
    expect(model.status).toEqual({
      tone: 'crit',
      line: 'That is more than the purchase',
      body: 'Money coming back can never exceed ₹700. Record the rest as money received instead.',
    });
    expect(model.record).toBeNull();
    expect(model.recordLabel).toBe('Enter an amount');
  });

  it.each(['0', '.', '1.234', 'abc', ''])('%j is not an amount: no status, no first action', (typed) => {
    const model = buildMoneyBackModel(input({ typed }));
    expect(model.status).toBeNull();
    expect(model.record).toBeNull();
    expect(model.recordLabel).toBe('Enter an amount');
  });

  it('with no account, asks for one and records nothing', () => {
    const model = buildMoneyBackModel(input({ typed: '400', accountName: null }));
    expect(model.recordLabel).toBe('Choose an account');
    expect(model.record).toBeNull();
    expect(model.allLabel).toBeNull();
    expect(model.status).toBeNull();
  });

  it('words the date like the other date rows', () => {
    expect(buildMoneyBackModel(input()).dateLabel).toBe('Today');
    expect(buildMoneyBackModel(input({ date: '2026-08-15' })).dateLabel).toBe('Yesterday');
    expect(buildMoneyBackModel(input({ date: '2026-08-12' })).dateLabel).toBe('12 Aug');
  });
});

describe('moneyBackToast', () => {
  it('names the payee, else the category', () => {
    expect(moneyBackToast(paise(40000), 'Cafe', 'Eating Out')).toBe('₹400 came back from Cafe');
    expect(moneyBackToast(paise(40050), undefined, 'Eating Out')).toBe('₹400.50 came back from Eating Out');
  });
});
