import { paise } from '../../../domain/money';
import { buildBalanceCheckModel, type BalanceCheckInput } from '../balanceCheckModel';

/** S-14 (Phase 3 Task 19; Phase 3 brief §5.1, prototype `balanceVals` 2962-2991). Money is in paise. */

const input = (over: Partial<BalanceCheckInput> = {}): BalanceCheckInput => ({
  accountName: 'Cash',
  accountClass: 'asset',
  appBalance: paise(300000),
  masked: false,
  typed: '',
  ...over,
});

/** A card stores what is owed as a negative balance. */
const card = (appBalance: number, typed = '') =>
  buildBalanceCheckModel(input({ accountName: 'Card', accountClass: 'owed', appBalance: paise(appBalance), typed }));

const asset = (typed: string, appBalance = 300000) => buildBalanceCheckModel(input({ typed, appBalance: paise(appBalance) }));

describe('the figure and the input', () => {
  it('an asset: title, what the app thinks you have, and the plain amount', () => {
    const model = asset('');
    expect(model.title).toBe('Check Cash');
    expect(model.figureLabel).toBe('App thinks you have');
    expect(model.figure).toBe('₹3,000');
    expect(model.input).toEqual({ label: 'What is actually there', hint: undefined, allowMinus: true });
    expect(model.hidden).toBeNull();
  });

  it('an owed account reads the amount alone: the label already says "owe"', () => {
    const model = card(-1840000);
    expect(model.figureLabel).toBe('App thinks you owe');
    expect(model.figure).toBe('₹18,400');
    expect(model.input).toEqual({ label: 'What you actually owe', hint: undefined, allowMinus: false });
  });

  it('a card in credit: its own label, "in credit", and the hint (NC3-1, NC3-2)', () => {
    const model = card(20000);
    expect(model.figureLabel).toBe('App thinks the card has');
    expect(model.figure).toBe('₹200 in credit');
    expect(model.input?.hint).toBe('If the card still shows credit, close this sheet. A credit amount cannot be entered yet.');
  });

  it('an overdrawn asset shows the minus form', () => {
    expect(asset('', -120000).figure).toBe('−₹1,200');
  });
});

describe('before a figure is typed', () => {
  it.each(['', 'abc', '-', '1.234'])('"%s" gives no status and a disabled first action', (typed) => {
    const model = asset(typed);
    expect(model.status).toBeNull();
    expect(model.primary).toEqual({ label: 'Enter what you counted', report: null });
    expect(model.notNow).toBe(false);
    expect(model.toast).toBeNull();
  });
});

describe('the states', () => {
  it('matched: positive status, "Mark as checked", no "Not now"', () => {
    const model = asset('3,000');
    expect(model.status).toEqual({ tone: 'pos', line: 'That matches exactly', body: 'Your record is keeping up with reality.' });
    expect(model.primary).toEqual({ label: 'Mark as checked', report: paise(300000) });
    expect(model.notNow).toBe(false);
    expect(model.toast).toBe('Cash matched');
  });

  it('an asset with less: spending that was missed', () => {
    const model = asset('2660');
    expect(model.status).toEqual({
      tone: 'att',
      line: '₹340 less than expected',
      body: 'Most likely some spending never got recorded. I can log it as “Not recorded” so your balance is true again — it shows as its own line, never inside a category.',
    });
    expect(model.primary).toEqual({ label: 'Record ₹340 of spending I missed', report: paise(266000) });
    expect(model.notNow).toBe(true);
    expect(model.toast).toBe('Recorded ₹340');
  });

  it('an asset with more: money that was not added', () => {
    const model = asset('3100.50');
    expect(model.status).toEqual({
      tone: 'att',
      line: '₹100.50 more than expected',
      body: 'More money is here than recorded. I can log it as “Not recorded” money in, so your balance is true again.',
    });
    expect(model.primary?.label).toBe('Record ₹100.50 I forgot to add');
    expect(model.toast).toBe('Recorded ₹100.50');
  });

  it('an owed account that owes more: the typed figure is owed, so it is reported negative', () => {
    const model = card(-1840000, '19000');
    expect(model.status?.line).toBe('₹600 more owed than recorded');
    expect(model.status?.body).toContain('Most likely some spending never got recorded.');
    expect(model.primary).toEqual({ label: 'Record ₹600 of spending I missed', report: paise(-1900000) });
  });

  it('an owed account that owes less: not income (D-18a)', () => {
    const model = card(-1840000, '18000');
    expect(model.status).toEqual({
      tone: 'att',
      line: 'You owe ₹400 less than recorded',
      body: 'I can log it as “Not recorded” so what you owe is true again. It does not count as spending or money received.',
    });
    expect(model.primary).toEqual({ label: 'Record ₹400 less owed', report: paise(-1800000) });
  });

  it('a card in credit with an owed amount of 0 records the gap (OQ3-2)', () => {
    expect(card(20000, '0').status?.line).toBe('₹200 more owed than recorded');
  });

  it('a minus is read on an asset (ASCII or U+2212) and refused on an owed account', () => {
    expect(asset('-1200').primary?.report).toBe(paise(-120000));
    expect(asset('−1200').primary?.report).toBe(paise(-120000));
    expect(card(-1840000, '-1200').primary).toEqual({ label: 'Enter what you counted', report: null });
  });
});

describe('a masked account (NC3-7, ND3-9)', () => {
  it('shows no digit, no input, no status and no action, even with text already typed', () => {
    const model = buildBalanceCheckModel(input({ masked: true, typed: '3000' }));
    expect(model).toMatchObject({
      figureLabel: 'App thinks you have',
      figure: '₹•••••',
      figureSpoken: 'Amount hidden',
      hidden: 'This balance is hidden. Turn off private or Hide all to check it.',
      input: null,
      status: null,
      primary: null,
      notNow: false,
      toast: null,
    });
  });

  it('a masked card in credit does not say it is in credit', () => {
    const model = buildBalanceCheckModel(input({ masked: true, accountClass: 'owed', appBalance: paise(20000) }));
    expect(model.figureLabel).toBe('App thinks you owe');
  });
});
