# Build progress (branch `feat/app-build`)

> Resume protocol: follow `docs/build/README.md` before you do anything else.

## Current position

- **Phase:** 0 (spec amendments and workflow set-up)
- **Task:** P0-T09, group C amendments (data model, preferences)
- **Status:** [~] step 5: T09 staged; waiting for owner commit approval
- **Updated:** 2026-11-15

## Next action

On approval, commit + push T09, then start T10 (group D: docs 09-13, 17-20, onboarding; plus doc 11 rows 29/33/35 and the group D items listed in tasks/P0-T09.md Decisions).

## Phases

| Phase | Name | Status |
|---|---|---|
| 0 | Spec amendments + workflow | in progress |
| 1 | Foundation | not started |
| 2 | Accounts and capture | not started |
| 3 | Financial correctness (no loans: EX-07) | not started |
| 4 | Reporting foundation | not started |
| 5 | Planning | not started |
| 7 | Data portability | not started |
| 8 | Accessibility, security, performance | not started |

Out of scope for now: phases 6, 9, 10. Plan: `docs/build/plans/phase-0.md`.

## Phase 0 tasks

- [x] T00 Create branch `feat/app-build` from `main`
- [x] T01 Create `docs/build/` (README, PROGRESS, task template, phase-0 plan)
- [x] T02 Pointers in `.claude/CLAUDE.md`, `code/AGENTS.md`, root `AGENTS.md`; branch-rule amendment
- [x] T03 SessionStart hook in `.claude/settings.json`
- [x] T04 Owner approved; committed d617438 and pushed to origin/feat/app-build
- [x] T05 Amendment inventory: docs/build/tasks/P0-T05-inventory.md (94 rows, 31/31 doc-30 rows); follow-ups D-18a, D-19a, P-01, L-08, L-09 logged in design doc 32 (design doc 30 §9 + doc 32 → spec sections, groups A-D)
- [x] T06 Lending Q&A: L-01..L-07 logged in design doc 32 (uncommitted)
- [x] T07 (committed 8c8dec4) Group A: owner deferred ALL loans to post-polish (D-03c, EX-07). Draft + 12 open questions parked in design doc 34; docs 02/04/05 restored to 10178d7
- [x] T08 Group B metrics + D-18a + reviewer fixes; Q-3a logged (committed 4feeec4)
- [~] T09 Amendments group C: data model and preferences (doc 03)
- [ ] T10 Amendments group D: UX, IA, design (docs 09-13, 17-20, onboarding)
- [ ] T11 Update `.claude/CLAUDE.md` source precedence
- [ ] T12 Phase 0 review, owner sign-off, write `plans/phase-1.md`

## Last verified state

- 2026-11-10: `git branch --show-current` → `feat/app-build`.
- 2026-11-10: hook command exits 0 and prints this file; settings.json parses. Task log: tasks/P0-T00-T03.md.
- 2026-11-15: SessionStart hook fired on resume (owner session) and injected this file: confirmed.
- 2026-11-15: `npm test` → 1 suite, 1 test passed; `npm run typecheck` → exit 0.

## Awaiting owner

- Commit T09. Proposed message: "Amend data model, preferences and masking specs (Phase 0 T09)".

## Deferred

- Add acceptance tests (doc 22) for: new card without due day rejected; one-time due-day prompt; masking per D-05c/D-05e; files never masked (D-05d). Do at T12 or in the phase that builds each feature.
