import type { Category } from '../../../domain/entities';
import { categoryGroups, categoryRowA11y, categoryRowLabel, committedQuery, hasNarrowing, monthChoices, monthLabel, paymentsLabel } from '../filterModel';

const cat = (id: string, name: string, kind: 'out' | 'in', extra: Partial<Category> = {}): Category =>
  ({ id, name, icon: 'other', kind, essentialDefault: false, repeatingDefault: false, isSystem: false, sortOrder: 0, createdAt: '', updatedAt: '', ...extra }) as Category;

describe('filterModel', () => {
  it('names a month and lists months newest first across a year end, with an older chosen month added last', () => {
    expect(monthLabel('2026-07')).toBe('July 2026');
    const months = monthChoices('2026-02-10', null, 4);
    expect(months.map((m) => m.key)).toEqual(['2026-02', '2026-01', '2025-12', '2025-11']);
    expect(months[2].label).toBe('December 2025');
    expect(monthChoices('2026-02-10', '2020-05', 2).map((m) => m.key)).toEqual(['2026-02', '2026-01', '2020-05']);
  });

  it('searches only from 2 characters, trimmed (doc 17 §1)', () => {
    expect(committedQuery('f')).toBe('');
    expect(committedQuery('  f ')).toBe('');
    expect(committedQuery(' fresh ')).toBe('fresh');
    expect(committedQuery('₹5')).toBe('₹5');
  });

  it('splits categories into spending then money in, each A to Z, without system rows or Not recorded (BD-31, BD-47)', () => {
    const list = [
      cat('b', 'bills', 'out'),
      cat('a', 'Auto', 'out'),
      cat('s', 'Salary', 'in'),
      cat('i', 'Interest', 'in'),
      cat('not_recorded', 'Not recorded', 'out'),
      cat('sys', 'System', 'out', { isSystem: true }),
    ];
    const groups = categoryGroups(list, '');
    expect(groups.spending.map((c) => c.name)).toEqual(['Auto', 'bills']);
    expect(groups.moneyIn.map((c) => c.name)).toEqual(['Interest', 'Salary']);
    expect(categoryGroups(list, ' SAL ').moneyIn.map((c) => c.name)).toEqual(['Salary']);
    expect(categoryGroups(list, 'zzz').moneyIn).toEqual([]);
    expect(categoryGroups(list, 'sal').moneyIn.map((c) => c.name)).toEqual(['Salary']);
  });

  it('lists the system category "Interest & charges" with spending, in its A to Z place (BD-55, PL-6)', () => {
    const list = [
      cat('z', 'Zoo', 'out'),
      cat('interest', 'Interest & charges', 'out', { isSystem: true }),
      cat('a', 'Auto', 'out'),
      cat('not_recorded', 'Not recorded', 'out', { isSystem: true }),
    ];
    const groups = categoryGroups(list, '');
    expect(groups.spending.map((c) => c.name)).toEqual(['Auto', 'Interest & charges', 'Zoo']);
    expect(groups.moneyIn).toEqual([]);
    expect(categoryGroups(list, 'charges').spending.map((c) => c.id)).toEqual(['interest']);
  });

  it('counts search, kind, account, category and payee as narrowing; the period and the archived switch are not', () => {
    expect(hasNarrowing({ period: 'all', includeArchived: true })).toBe(false);
    expect(hasNarrowing({ period: 'this', query: 'x1' })).toBe(true);
    expect(hasNarrowing({ period: 'this', kind: 'back' })).toBe(true);
    expect(hasNarrowing({ period: 'this', payeeId: 'p' })).toBe(true);
  });

  it('words the category row and the payee count', () => {
    expect(categoryRowLabel(undefined)).toBe('All categories');
    expect(categoryRowA11y(undefined)).toBe('Category filter, all categories');
    expect(categoryRowA11y('Transport')).toBe('Category filter, Transport');
    expect(paymentsLabel(1)).toBe('1 payment');
    expect(paymentsLabel(12)).toBe('12 payments');
  });
});
