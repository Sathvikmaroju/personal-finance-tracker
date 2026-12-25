/**
 * Dev-only timing marks (phase-2 Task 41; BD-28, BD-43). Each mark prints one line, `[perf] <label>=<whole ms>`, to the
 * Metro console. A mark holds a label and a number of milliseconds and nothing else: no amount, payee or note (doc 20 section 3).
 * In a release build (`__DEV__` false) every call does nothing. Under Jest the line goes nowhere unless a test sets a sink.
 * Expo Go runs a development build, so the numbers are upper bounds; they are not the release-build gate (Phase 8).
 */
import { useEffect, useRef } from 'react';

export type PerfLabel = 'add_sheet_open_ms' | 'save_ms';
type Sink = (line: string) => void;

const consoleSink: Sink = (line) => {
  // `process.env.NODE_ENV` is "test" under Jest, so the suites stay quiet; Metro sets "development" in a dev build.
  if (process.env.NODE_ENV !== 'test') console.log(line);
};
let sink: Sink = consoleSink;

/** Test hook: route marks to `fn`, or back to the console with `null`. */
export function setPerfSink(fn: Sink | null): void {
  sink = fn ?? consoleSink;
}

function emit(label: PerfLabel, startedAt: number): void {
  sink(`[perf] ${label}=${Math.round(performance.now() - startedAt)}`);
}

/** Times an async call and marks it. The result (or the throw) passes through unchanged. */
export async function timedMark<T>(label: PerfLabel, fn: () => Promise<T>): Promise<T> {
  if (!__DEV__) return fn();
  const startedAt = performance.now();
  try {
    return await fn();
  } finally {
    emit(label, startedAt);
  }
}

/**
 * Marks the add sheet's open: from the render that sees a new `sessionId` to the first commit with the sheet visible.
 * It covers JavaScript and React commit work, not native layout or paint.
 */
export function useOpenMark(sessionId: number, visible: boolean): void {
  const open = useRef<{ sessionId: number; startedAt: number; done: boolean } | null>(null);
  if (__DEV__ && (open.current === null || open.current.sessionId !== sessionId)) {
    open.current = { sessionId, startedAt: performance.now(), done: false };
  }
  useEffect(() => {
    const o = open.current;
    if (!__DEV__ || !visible || o === null || o.done) return;
    o.done = true;
    emit('add_sheet_open_ms', o.startedAt);
    // Only a new session or a change of visibility can complete a mark; a reopen of the same session adds none.
  }, [sessionId, visible]);
}
