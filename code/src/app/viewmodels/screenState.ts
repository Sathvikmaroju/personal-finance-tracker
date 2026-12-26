/**
 * The six screen states (doc 25 §7, doc 18 §3; Phase 4 Task 1). `matchState` needs an arm for every kind,
 * so a screen that forgets one does not compile.
 */
import type { InsufficientReason } from '../../domain/reports';

export type ScreenState<T> =
  | { kind: 'loading' }
  | { kind: 'firstUse' }
  | { kind: 'empty' }
  | { kind: 'partial'; data: T; unmet: InsufficientReason }
  | { kind: 'complete'; data: T }
  | { kind: 'error'; retry: () => void };

type Arms<T, R> = { [K in ScreenState<T>['kind']]: (s: Extract<ScreenState<T>, { kind: K }>) => R };

export function matchState<T, R>(s: ScreenState<T>, arms: Arms<T, R>): R {
  // The cast is safe: `s.kind` selects the arm whose parameter is exactly this variant.
  return (arms[s.kind] as (state: ScreenState<T>) => R)(s);
}

/** Doc 18 L67: a skeleton only after 300 ms. */
export const SKELETON_DELAY_MS = 300;
