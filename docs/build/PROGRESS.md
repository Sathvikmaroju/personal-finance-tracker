# Build progress (branch `feat/app-build`)

> Resume protocol: follow `docs/build/README.md` before you do anything else.

## Current position

- **Phase:** 1 (Foundation)
- **Task:** P1-T12 (next) and P1-T14 (running, worker)
- **Status:** [~] T14 worker running; T12 starting
- **Updated:** 2026-12-25

## Next action

Wait for the T12 fix worker (it must keep T14's `clock` in createServices.ts). Then: commit T12; run `npx expo install --fix` (BD-24) + expo-doctor + npm run check; review + commit T14; then P1-SR (fable senior review); then owner phone test.

## Phases

| Phase | Name | Status |
|---|---|---|
| 0 | Spec amendments + workflow | signed off 2026-11-29 |
| 1 | Foundation | in progress |
| 2 | Accounts and capture | not started |
| 3 | Financial correctness (no loans: EX-07) | not started |
| 4 | Reporting foundation | not started |
| 5 | Planning | not started |
| 7 | Data portability | not started |
| 8 | Accessibility, security, performance | not started |

Out of scope for now: phases 6, 9, 10. Plan: `docs/build/plans/phase-0.md`.

## Phase 1 tasks (plan: docs/build/plans/phase-1.md)

- [x] T01 Schema v1 DDL in node:sqlite (85 schema tests; e03368d)
- [x] T02 `npm run check` scans (15 tests; 9fe367e)
- [x] T03 Money + T-94 (12 tests; 7e54d24)
- [x] T04 Entities, Result, DomainError, time ports, default categories (5715750)
- [x] T05 TransactionValidator, account rules, EX-08 start (f07b3c5)
- [x] T06 BalanceCalculator + InvariantAsserter (52dcc97)
- [x] T07 SqlDatabase port, node adapter, bootstrap (7d04d87)
- [x] T08 Repositories + canonical dump (0332c5c)
- [x] T09 Single writer, atomic write, post-write INV-01 (3f7ec40)
- [x] T10 Application services (06b6ee4)
- [x] T11 Generators D-01/D-02 + T-93 (802c684)
- [~] T12 T-86 replay + startup checks
- [x] T13 Money formatter (19 tests; 5319fe3)
- [~] T14 expo-sqlite adapter + developer harness
- [ ] P1-SR Senior-engineer review of the whole Phase 1 build (model: fable; expert in RN/Expo SDK 58/TS/SQLite/Jest) — owner request 2026-12-25: run after T12+T14 are committed and BEFORE the Expo device smoke test; fix confirmed findings first

Phase 0 (signed off 2026-11-29): tasks T00-T12, logs in docs/build/tasks/P0-*.md.

## Last verified state

- 2026-12-25: `npm run check` → exit 0, 484 passed (after T11, T13).
- 2026-11-29: `npm run check` → exit 0, 448 passed (after T10).
- 2026-11-29: `npm run check` → exit 0, 398 passed (after T09).
- 2026-11-29: `npm run check` → exit 0, 380 passed (after T08).
- 2026-11-29: `npm run check` → exit 0, 346 passed (after T07).
- 2026-11-29: `npm run check` → exit 0, 334 passed (after T06).
- 2026-11-29: `npm run check` → exit 0, 295 passed (after T05).
- 2026-11-29: `npm run check` → exit 0, 162 passed (after T04).
- 2026-11-29: `npm run check` → exit 0, 113 tests passed.
- 2026-11-29: `npm run check` → exit 0, 101 tests passed; planted violations → exit 1.
- 2026-11-29: `npx jest src/data/schema` → 85 passed; `npm test` → 86 passed; `npm run typecheck` → exit 0.
- 2026-11-10: `git branch --show-current` → `feat/app-build`.
- 2026-11-10: hook command exits 0 and prints this file; settings.json parses. Task log: tasks/P0-T00-T03.md.
- 2026-11-15: SessionStart hook fired on resume (owner session) and injected this file: confirmed.
- 2026-11-29: `npm test` → 1 test passed; `npm run typecheck` → exit 0.

## Awaiting owner

- (none)

## Deferred

- Give the repository flag-decode failure a typed error (accountRepository boolFromInt) so startupChecks need not match message text.
- Phase 4: add doc 23 requirement 3 metrics (Received, Kept, typical, top-3 share) to the dataset manifests.
- Phase 3 recordMoneyBack: read refundedSoFar inside the queued write (needs a writer hook), not before it.
- Writer: a UNIQUE failure reaches the service with cause "unknown"; check the cause-extraction in writer.ts so constraint names survive (codes only).
- Phase 2 (before edit/delete paths): the writer detects undeclared extra rows by comparing max rowid before/after; an fn that updates or deletes an existing row, or reuses a rowid, can pass. Compare `total_changes()` against the expected change count instead.
- Phase 2 (ask owner): should a card be openable "in credit" (negative amount owed)? Today openingBalanceFor rejects it.
- Phase 2: may an `out` use the system category not_recorded? Spec silent; validator allows it today.
- Phase 2 AccountService: validate the account icon against the icon set (no rule today).
- Phase 2: copy review for the date_in_future message ("Choose today or an earlier date").
- Add acceptance tests (doc 22) for: new card without due day rejected; one-time due-day prompt; masking per D-05c/D-05e; files never masked (D-05d). Do at T12 or in the phase that builds each feature.
