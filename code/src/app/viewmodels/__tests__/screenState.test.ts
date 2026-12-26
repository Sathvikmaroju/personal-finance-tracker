import { matchState, SKELETON_DELAY_MS, type ScreenState } from '../screenState';

const retry = () => {};
const states: ScreenState<number>[] = [
  { kind: 'loading' },
  { kind: 'firstUse' },
  { kind: 'empty' },
  { kind: 'partial', data: 1, unmet: 'needMonths' },
  { kind: 'complete', data: 2 },
  { kind: 'error', retry },
];

describe('ScreenState (Phase 4 Task 1; doc 25 §7)', () => {
  it.each(states.map((s) => [s.kind, s] as const))('matchState calls exactly the %s arm', (kind, s) => {
    const called: string[] = [];
    const arm = (name: string) => () => {
      called.push(name);
      return name;
    };
    const out = matchState(s, {
      loading: arm('loading'),
      firstUse: arm('firstUse'),
      empty: arm('empty'),
      partial: arm('partial'),
      complete: arm('complete'),
      error: arm('error'),
    });
    expect(out).toBe(kind);
    expect(called).toEqual([kind]);
  });

  it('passes the narrowed state to its arm', () => {
    const s: ScreenState<number> = { kind: 'partial', data: 7, unmet: 'noIncome' };
    expect(matchState(s, {
      loading: () => '',
      firstUse: () => '',
      empty: () => '',
      partial: (p) => `${p.data}:${p.unmet}`,
      complete: (c) => String(c.data),
      error: () => '',
    })).toBe('7:noIncome');
  });

  it('does not compile without an arm for every kind (doc 25 §7; checked by npm run typecheck)', () => {
    const s: ScreenState<number> = { kind: 'empty' };
    const missingError = () =>
      // @ts-expect-error: the 'error' arm is missing, so this must not type-check.
      matchState(s, { loading: () => 0, firstUse: () => 0, empty: () => 1, partial: () => 0, complete: () => 0 });
    expect(missingError()).toBe(1);
  });

  it('shows a skeleton only after 300 ms (doc 18 L67)', () => {
    expect(SKELETON_DELAY_MS).toBe(300);
  });
});
