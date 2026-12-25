import type { AccountSummary } from '../../../application/accountService';
import { paise } from '../../../domain/money';
import { buildHomeModel } from '../homeModel';

const summary: AccountSummary = { available: paise(4450000), owed: paise(0), inCredit: paise(0), whatYouHave: paise(5450000) };
const base = { summary, accountCount: 2, entryCount: 3, today: '2026-08-16', monthStartDay: 1 } as const;

describe('buildHomeModel (S-01)', () => {
  it('formats the hero and owed lines with their separate labels', () => {
    const m = buildHomeModel({ ...base, summary: { ...summary, owed: paise(1840000) } });
    expect(m.hero).toBe('₹44,500');
    expect(m.heroLabel).toBe('Money available, ₹44,500. Opens your accounts.');
    expect(m.owedLine).toBe('You owe ₹18,400');
    expect(m.owedLabel).toBe('Separately, you owe ₹18,400. Opens your accounts.');
    expect(m.dateLine).toBe('16 Aug · Aug 2026');
  });
  it('states "You owe nothing" at zero', () => {
    const m = buildHomeModel(base);
    expect([m.owedLine, m.owedLabel]).toEqual(['You owe nothing', 'You owe nothing.']);
  });
  it('shows the period range when the month does not start on the 1st (D-15)', () => {
    expect(buildHomeModel({ ...base, monthStartDay: 5 }).dateLine).toBe('16 Aug · 5 Aug – 4 Sep');
  });
  it('picks the state from the counts', () => {
    expect(buildHomeModel({ ...base, accountCount: 0, entryCount: 0 }).state).toBe('noAccounts');
    expect(buildHomeModel({ ...base, entryCount: 0 }).state).toBe('firstUse');
    expect(buildHomeModel(base).state).toBe('ready');
  });
});
