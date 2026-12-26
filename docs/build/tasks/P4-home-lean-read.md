# Phase 4: lean Home read (priority item from P4-T15)

- **Status:** [x]
- **Mode:** dispatch (worker, sonnet, high; worktree) · one combined reviewer; one test and a mutation check by the main thread
- **Started:** 2026-12-27 · **Finished:** 2026-12-27 · **Commit:** see git log

## Files

- code/src/data/repositories/transactionRepository.ts (`figureRows`: kind, amount, date, from and to account; keyset date + rowid; 2,000 rows per statement; shared PL4-9 hide clause), code/src/application/reportService.ts (`home()` uses it inside the canonical_version retry), code/src/domain/reports.ts (`FigureRow`), domain/metrics/{comparison,reliability}.ts (parameter types), perf/addFlow.perf.tsx (re-pin, time-split log), tests

## Evidence

- RED (worker): `figureRows is not a function`; statement count expected 6, received 7 (6 failed, 49 passed).
- Pins (reads/rows/cells): 1k 12/1534/9790 → 11/1518/6200; 10k 21/14872/93184 → 13/14856/59228.
- 10k Home full load p50/p95 (desktop proxy, 8 samples a run): before 143/165, 115/120, 174/186; after 100/120, 95/105, 94/102, 106/134, 133/143, and 245/290 in one run under 4-agent load. Not yet a quiet measurement.
- Review: APPROVE (every Home figure reads only kind, amount, date, from and to; a back's sign comes from its kind; the dropped "no category" throw is covered at write time by `ck_tx_shape` and `back_parent_not_out`).
- Main thread added the equality case on the hand-made August (money-in and owed-less fixes). Mutation check: zeroing correction amounts in `mapFigureRow` only fails 3 equality tests; restored byte for byte.

## Notes

- During the mutation check a `git checkout` reverted the whole repository file and dropped the uncommitted change; it was restored from a copy taken first and compared line by line with the reviewed diff (identical). Mutation checks now restore from a copy, never with `git checkout`.
