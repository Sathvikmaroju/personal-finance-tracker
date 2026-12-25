# Build progress (branch `feat/app-build`)

> Resume protocol: follow `docs/build/README.md` before you do anything else.

## Current position

- **Phase:** 2 (Accounts and capture)
- **Task:** Phase 2 planning: router decision (ask owner), then write plans/phase-2.md
- **Status:** [~] Phase 1 signed off by owner 2026-12-25
- **Updated:** 2026-12-25

## Next action

Ask the owner the router question (Expo Router vs React Navigation; no router choice without the owner per CLAUDE.md). Record it in design doc 32, then write plans/phase-2.md: first tasks = the P1-SR high/medium items, then doc 28 Phase 2 scope; ask owner on any G-xx gap it touches.

## Phases

| Phase | Name | Status |
|---|---|---|
| 0 | Spec amendments + workflow | signed off 2026-11-29 |
| 1 | Foundation | signed off 2026-12-25 |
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
- [x] T12 T-86 replay + startup checks (622ab93)
- [x] T13 Money formatter (19 tests; 5319fe3)
- [x] T14 expo-sqlite adapter + developer harness (9d67b49; device smoke test passed 2026-12-25)
- [x] P1-SR (verdict: READY FOR DEVICE TEST; 2 high + 1 medium → Phase 2 first tasks; 3 low fixed + startup decode gap fixed) Senior-engineer review of the whole Phase 1 build (model: fable; expert in RN/Expo SDK 58/TS/SQLite/Jest) — owner request 2026-12-25: run after T12+T14 are committed and BEFORE the Expo device smoke test; fix confirmed findings first

Phase 0 (signed off 2026-11-29): tasks T00-T12, logs in docs/build/tasks/P0-*.md.

## Last verified state

- 2026-12-25: owner device smoke test in Expo Go passed (₹660 → ₹320 → −₹20 after restart).
- 2026-12-25: `npm run check` → exit 0, 543 passed; expo-doctor 20/20.
- 2026-12-25: `npm run check` → exit 0, 528 passed; expo-doctor 20/20 (after T12, T14, BD-24).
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

- Router choice for Phase 2.

## Deferred

- Phase 2: add the BD-25 APK size check (≤25 MB arm64) to the build steps and the add-sheet/save timing gate measured on the BD-26 reference phone profile.
- PHASE 2 FIRST TASKS (from P1-SR fable senior review, 2026-12-25):
  - HIGH: validation context is loaded outside the write slot (transactionService.ts:56-72, accountService.ts:58-103). Load context and validate through `tx` inside the queued write (e.g. a `validate(tx)` hook on WritePlan) before archive/edit exist.
  - HIGH: writer.ts:86-89 and accountService.balance scan every row of touched accounts twice per save; breaks the doc 21 save budget at 10k-100k rows. Assert INV-01 from declared deltas + bounded data-layer sums; never skip the assertion (doc 30).
  - MEDIUM: WritePlan covers inserts only; add updated {before, after}[] and deleted[] checked by ID (replaces the rowid-mark limit noted below).
- Phase 4: add doc 23 requirement 3 metrics (Received, Kept, typical, top-3 share) to the dataset manifests.
- Phase 3 recordMoneyBack: read refundedSoFar inside the queued write (needs a writer hook), not before it.
- Writer: a UNIQUE failure reaches the service with cause "unknown"; check the cause-extraction in writer.ts so constraint names survive (codes only).
- Phase 2 (before edit/delete paths): the writer detects undeclared extra rows by comparing max rowid before/after; an fn that updates or deletes an existing row, or reuses a rowid, can pass. Compare `total_changes()` against the expected change count instead.
- Phase 2 (ask owner): should a card be openable "in credit" (negative amount owed)? Today openingBalanceFor rejects it.
- Phase 2: may an `out` use the system category not_recorded? Spec silent; validator allows it today.
- Phase 2 AccountService: validate the account icon against the icon set (no rule today).
- Phase 2: copy review for the date_in_future message ("Choose today or an earlier date").
- Add acceptance tests (doc 22) for: new card without due day rejected; one-time due-day prompt; masking per D-05c/D-05e; files never masked (D-05d). Do at T12 or in the phase that builds each feature.
