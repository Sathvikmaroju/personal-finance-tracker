# P1-PLAN: write the Phase 1 (Foundation) plan

- **Status:** [x]
- **Mode:** dispatch (architect, opus, high) → main-thread self-review (writing-plans checklist) → owner approval
- **Started:** 2026-11-29

## Brief (decisions the plan must carry)

- Scope: engineering doc 28 Phase 1, minus loans (D-03c, EX-07).
- Task 1 is a spike: run doc 03 schema v1 DDL in Node 22 `node:sqlite` under Jest; prove every CHECK/FK/index executes.
- DB port `SqlDatabase`; adapters: expo-sqlite (device, SDK 58 docs checked first) and node:sqlite (tests, `@jest-environment node`).
- `npm run check` = boundary scan + no-networking scan + typecheck + tests, a Node script, no new dependency.
- Generators: mulberry32, seed `pf-tracker-v1`, anchor 2026-08-16, seeded IDs and clock, hash of a canonical logical dump.
- Tests: T-86 (Phase 1 form), T-91, T-93, T-94, generator determinism, Money unit tests.
- Developer harness screen only; no router (router choice is asked at Phase 2).
- Every task: failing test first; tracker update per step; staged + owner commit approval (C3).

## Steps

- [x] 1. Architect drafted (14 tasks, 1,053 lines; 449 lines in code blocks) docs/build/plans/phase-1.md
- [x] 2. Main-thread self-review: header/constraints/review focus/close-out OK; owner gates resolved as BD-20..BD-22; interest system row flag set to essential=1 in doc 03 §14 and plan Task 1
- [x] 3. Owner approved 2026-11-29 (execution: mixed per task, as marked) + execution mode
