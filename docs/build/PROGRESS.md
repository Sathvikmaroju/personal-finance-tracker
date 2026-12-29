# Build progress (branch `feat/app-build`)

> Resume protocol: follow `docs/build/README.md` before you do anything else.

## Current position

- **Phase:** 8 (Accessibility, security, performance), next. Phase 6 waits for owner answers (G-30, G-38, G-40).
- **Task:** Phase 8 Group A (Tasks 1-4). Plan docs/build/plans/phase-8.md (approved 2026-12-30). Groups A-J need no owner answer; K-P wait for the EXPLICIT owner questions.
- **Status:** [x] Phase 7 signed off 2026-12-30 at ce80aa4 (check exit 0: 5333 tests + perf 41; expo-doctor 20/20; browser 29/30 with F1 fixed). Close log: docs/build/tasks/P7-close.md
- **Updated:** 2026-12-30

## Next action

- **Awaiting owner, Phase 8 (EXPLICIT answers needed; never taken by default; plan phase-8.md "Owner questions"):** OQ8-1 build app lock with expo-local-authentication ~58.0.3 (recommend yes). OQ8-2 expo-screen-capture ~58.0.6, blank app switcher; also blocks screenshots while lock is on (recommend yes, only while lock is on). OQ8-3 approve the G8 copy batch in docs/build/design/phase-8-ui-brief.md once Task 5 writes it. OQ8-4 rollup cache (recommend no-go for P0). OQ8-5 minimal S-45 Diagnostics screen (recommend yes). OQ8-6 keypad haptics, needs VIBRATE (recommend no). OQ8-7 eslint (recommend not in Phase 8). OQ8-12 (if OQ8-1 yes) a restore keeps this phone's lock settings; lock on with no phone screen lock opens, turns the lock off and says so once (recommend yes to both).

- **Phase 7 close (REVIEW WHEN AWAKE, 2026-12-30):** (a) OQ7-5 erase payees: default keep, counters reset (ND7-13). (b) Main-thread decisions ND7-11 (restore button arms after 600 ms), ND7-12 (VACUUM after erase), ND7-13. (c) Erase keeps the buffer, so Left to spend can be negative right after an erase: keep or reset? (d) Senior-review M1 needs owner wording for a "backup too large" refusal (Phase 8). (e) OQ7-10 saved-copy slot. (f) Six reused-message wording fixes (T16 x2, T17 x4). (g) Phone checks: docs/build/tasks/P7-close.md. (h) Delete F:/Applications/Git/green.log and %TEMP%/types.py.

- **Phase order (main thread, 2026-12-28):** Phase 6 (advanced analytics) rests on three undecided gaps: G-38 (unusual spending), G-30 (Over time vs the Overview trend) and G-40 (reliability triggers). The project rules say to stop and ask for these. Phase 7 depends only on Phase 3 (doc 28 graph) and is part of the P0 release, so it is built first. Phase 6 starts when the owner answers.
- **Phase 7 owner defaults taken (REVIEW WHEN AWAKE, plan "Owner questions"):** OQ7-1 add expo-file-system (no sharing, no document picker); OQ7-2 amount cap = keypad caps (₹99,99,99,999.99; ₹9,99,99,99,99,999.99 for moves and balances), copy "That amount is too large."; OQ7-3 fixed UUIDs for the 14 default categories in new installs; OQ7-4 CSV time column (EX-12); OQ7-5 erase keeps payees (spec) behind ERASE_REMOVES_PAYEES, planner recommends erasing them: your call; OQ7-6 (G-41) restore copies the month start day with no warning; OQ7-7 main thread approves the Phase 7 copy batch (G7); OQ7-8 EX-13 (no native module: an interrupted backup can leave a named partial that inspect refuses); OQ7-9 one EAS build at the close only if you ask.
- **Added at the Phase 5 close (REVIEW WHEN AWAKE):** (7) G-34: the planner set the buffer default to ₹0 with presets (PL5-13); doc 31 still says "Decide". Please confirm. (8) Browser notes: a search for "900" also finds ₹649 (paise digits); deleting an account that a bill uses says "nothing is lost", then refuses. (9) Perf on the desktop proxy: "Home reads after a save" p95 is 120-125 ms and limits.overview() 105-125 ms, against 120 ms. Levers: Task 28b T7 and the doc-15 rollup cache (your call; decide before Phase 6 adds history reads). A phone measurement decides. (10) A category merge now pins the bills' automatic matches (BD-79 line). After a merge, an open card-paid date may take the merged category's payment, which lowers the card amount due; the reviewer judged this correct.
- **Owner instruction (2026-12-28, replaces the holds):** the UI/UX redesign is ON HOLD (analysis kept in docs/build/design/redesign/; 30-design-plan.md awaits a later owner decision; do not build it). Continue the initial plan: Phase 5 Group F onward to the current prototype look, then sign off each phase after its reviews, green checks and browser check, and build on through Phase 10. Owner away about 12 hours from 2026-12-28 morning. Task 11 (a5a7676) and Task 14 (979679f) are committed.
- **Owner rule (2026-12-28, final):** per-task commits need green `npm run check` + an approving review. The browser check (all groups in docs/build/browser-scenarios.md) runs once per phase, at the phase close, not per commit.
- **Awaiting owner (REVIEW WHEN AWAKE, 2026-12-28):** (1) BD-76 as revised: an unrecorded card-paid charge counts once, in the first card statement after its date; a charge on or before the previous statement is not counted again even if that statement was never paid (an unpaid earlier statement is open, not built); a card that a move bill pays holds its charges inside the move bill. (2) A card with no due day lists every unrecorded card-paid charge as its own item until it is linked or skipped, so the list grows if charges are never recorded. (3) Redesign plan docs/build/design/redesign/30-design-plan.md (on hold). (4) Copy questions: NC5-42 skip line for a due-now date; non-bill preset silent close (G-43).
- **Added 2026-12-28 (REVIEW WHEN AWAKE):** (5) Task 28b, bounded bill-state reads: the Task 28 gate found Home reading 21,720 rows and every transaction detail 11,566 rows at 10k, because the bill logic reads all history. Design docs/build/tasks/P5-T28b-design.md; results stay identical. Going below the balance-read floor (about 10,000 rows on Home at 10k) needs the doc-15 rollup cache: owner decision. (6) Decisions logged in design doc 32: BD-77 (bill year line compares with the price before the last recorded change), BD-78 (limit sheet refuses an empty amount; D-29 exception), BD-79 (an automatic match survives an amount or date edit; a payee or category change releases it).
- **Owner answers 2026-12-28:** BD-76: an unpaid card-paid bill from an earlier period counts in Promised until recorded or skipped (fix task P5-T14b, test first, before Group F screens use the figure). BD-75 (6) price-history restart on a cadence change: confirmed.
- **Owner instruction (2026-12-27, replaces the same day's "stop before Phase 5"):** every phase close adds a browser check (Expo web via Playwright) after the reviews and green checks; if the app works as intended, sign off and build the next phase, through Phase 10. A failure is fixed with a test, re-reviewed and re-checked; ask only for an owner decision or after two failed attempts. Web is a test tool only: fix only what would also be wrong on Android. The senior review at each close uses Opus (replaces fable). No merge to `main`.

Phase 4 Task 1 inline (high risk: both reviews), then Groups B-K per docs/build/plans/phase-4.md. Gate G4 is a main-thread copy approval in Task 5 (flagged REVIEW WHEN AWAKE).
- Home full load at 10k rows: 242/300 ms (p50/p95) after T15; after the lean Home read 93/100 ms in the full check (two agents running) vs doc 21's 150 ms. A quiet re-measure is due at the Phase 4 close.
- Phase 4 phone checks (Task 26 polish review; Jest does no layout): see docs/build/tasks/P4-T26.md "Phone checks" and the column-chart check. Please run them on the phone with the next build.
- Phase 4 close decisions for review: BD-66 (Plan tab in Phase 5), PL4-8 (no shares when the categorised total is 0 or below), BD-67 (Undo toast above the + button), BD-68 (Move "To" preselects another account; Duplicate hidden where refused), BD-69 (pages of 50 rows plus the rest of the 50th row's day). Copy notes from the browser test: Move "From" picker titled "Paid from"; the "Came back" filter reads "-₹500 spent (net of ₹500 came back)"; merge on an unused category reads "Moves all 0 transactions". Owner questions: "Revised" misses category-setting edits (with Awaiting owner 5); the 2-month comparison against an empty last month; the Split pages' Revised chip; whether a 120 ms budget applies to the category report.
- BD-63 ("Left to spend" on Home moves to Phase 5), BD-64 (date headers on the category drill-down), BD-65 (categories speak "repeats"; no "This month" for Money-in) and PL4-7 (must-pay by category flag, Spec conflict 7) logged by me in design doc 32. Please review.
- Phase 4 gate G4: I approved the copy batch (docs/build/design/phase-4-ui-brief.md §8: NC4-1..32, ND4-1..11) and every OQ4 default, incl. whole percents with "under 1%" (departs from prototype 1317 / doc 13 §9 so shares add to 100), report totals unsigned except Kept and negatives, visible chart captions, and the version line "Version 1.0 · Built for Android". Please review.
- Phase 4 plan approved by me under (c) after an adversarial review (docs/build/plans/phase-4.md "Decided" and "Adversarial pass"). Your calls, each built behind one switch with a default: (1) G-30 Overview trend/multi-month left out (`OverviewTimeline = 'month'`); (3) G-40 reliability surfaces built but off (`RELIABILITY_RULE = null`; the doc 31 G-40 row is stale); (4) archived-only rows hidden in reports, so list = Home = R-01 (PL4-9, P1-14 over doc 18 L112); (5) Must-pay by category flag (PL4-7, prototype) vs by row (doc 06 M-08); (6) shares when categorised spending is 0 or less shown as insufficient (PL4-8); (7) EX-10 BLOCKING: T-55 (P0) needs Typical M-17/M-18, scheduled in Phase 6 — build them in Phase 5? Interim: no comparison line at 3+ months.
- Phase 4 also: S-33 payee drill-down dropped per Q-11 / D-29 (confirm); Plan hub, Limits report, Left to spend, T-44, T-49, T-92 moved to Phase 5 (BD-35, BD-38, BD-57). The CLAUDE.md gap table is stale: design doc 32 decided G-32, G-33, G-35, G-43, G-61, G-65 on 2026-12-25 (I can update the project CLAUDE.md if you want).

## Phases

| Phase | Name | Status |
|---|---|---|
| 0 | Spec amendments + workflow | signed off 2026-11-29 |
| 1 | Foundation | signed off 2026-12-25 |
| 2 | Accounts and capture | signed off 2026-12-26 |
| 3 | Financial correctness (no loans: EX-07) | signed off 2026-12-27 (owner pre-approval; phone check, EAS build and fable senior review pending) |
| 4 | Reporting foundation | signed off 2026-12-27 |
| 5 | Planning | signed off 2026-12-28 (docs/build/tasks/P5-close.md; phone checks pending) |
| 6 | Advanced analytics | waiting for owner answers (G-30, G-38, G-40) |
| 7 | Data portability | signed off 2026-12-30 (docs/build/tasks/P7-close.md; phone checks pending) |
| 8 | Accessibility, security, performance | in progress |

Phases 9 and 10 follow Phase 8 (owner instruction 2026-12-28: build through Phase 10; no merge to `main`). Plan: `docs/build/plans/phase-0.md`.

## Phase 8 tasks (plan: docs/build/plans/phase-8.md, Revision 1, approved 2026-12-30 by the main thread after two adversarial reviews and their re-checks; gated tasks wait for the owner questions below)

- [ ] T1 Phase 8 scan rules
- [ ] T2 Benchmark suite and the before table
- [ ] T3 Diagnostics guard and retention
- [ ] T4 Cache-equivalence harness (T-128)
- [ ] T5 Phase 8 UI brief and gate G8
- [ ] T6a Ledger checks take a structural row type
- [ ] T6b Startup ledger check reads lean rows
- [ ] T7 Portability inserts in batches and WAL truncate (M3, L5)
- [ ] T8 Toasts announce themselves
- [ ] T9 Comparison history reads three qualifying months (Phase 4 M3)
- [ ] T10a Restore compares in chunks (Phase 7 M2, data half)
- [ ] T10b Backup and CSV memory (Phase 7 M2, service half)
- [ ] T11 BottomSheet: keyboard and one Close
- [ ] T12 Wrapped button labels keep their padding
- [ ] T13 Batched reads by ID in merge and the Writer
- [ ] T14 Recovery facts order and chunked read (L4, L6)
- [ ] T15 Hardware-keyboard amount entry
- [ ] T16a-16f Focus returns to the opener
- [ ] T17 Reduce motion
- [ ] T18a-18b Errors carry a glyph and are tied to their field
- [ ] T19 Sanitisation sweep (T-129)
- [ ] T20 Archive-move preset masks the amount
- [ ] T21 A no-change edit is a no-op
- [ ] T22 Touch-target audit and the date grid
- [ ] T23 APK permission audit script
- [ ] T24 Text-scale audit (T-130)
- [ ] T25 Group K labelled checks (T-132, T-133, T-135)
- [ ] T26 F-03 by screen reader (T-134)
- [ ] T27 Parameterised-SQL scan rule
- [ ] T28 Block the network and storage permissions
- [ ] T29 Benchmark after-table and Group L
- [ ] T30 Bill-state re-anchor
- [ ] TR1-R4 The rollup cache
- [ ] T31a Lock preferences and ports
- [ ] T31c Lock settings stay on the phone across a restore
- [ ] T32 Release timing ring
- [ ] T33 DiagnosticsService
- [ ] T34 Backup and export size refusal (M1)
- [ ] T31b App-lock policy and service
- [ ] T35 Lock and screen-guard adapters
- [ ] T37 Copy-only fixes
- [ ] T38a-38d Interactive boundary token and the extended contrast audit
- [ ] T41a Service members, route types and the lock context
- [ ] T36 Lock gate, lock screen and sheets hidden while locked
- [ ] T39 App lock settings, turn-on flow and the Settings rows
- [ ] T40 Diagnostics screen and export
- [ ] T41 Wiring
- [ ] T42 Screen-state sweep and startup with the lock
- [ ] T43 Polish and accessibility review
- [ ] T44 Spec amendments and logs

Phase 7 tasks T01-T32 (37 with the splits): all committed; close log docs/build/tasks/P7-close.md.

Phase 5 tasks T01-T33, T14b and T28b: all committed; close log docs/build/tasks/P5-close.md.

## Phase 4 tasks (plan: docs/build/plans/phase-4.md, approved 2026-12-27 by the main thread under owner authorisation (c), after an adversarial review)

Groups (max 4 agents at once, reviewers included): A 1 · B 2/3/4 · C 5/6/7 · D 8/9/10 · E 11/12/13 · F 14/15/16 · G 17/18/19 · H 20/21/22 · I 23/24 · J 25 · K 26. Gate G4 (main thread approves the Task 5 copy batch) before UI tasks 11 and 15-22.

- [x] T01 Report contracts, route types and two scan rules
- [x] T02 Period metrics M-04 to M-11 and share rounding
- [x] T03 Periods and the comparison line
- [x] T04 Reliability facts behind the G-40 seam
- [x] T05 Phase 4 UI brief addendum (decide phase)
- [x] T06 Lean report read and the drill filter
- [x] T07 Revised periods: the rule and the session tracker
- [x] T08 ReportService
- [x] T09 Manifest metrics (doc 23 requirement 3)
- [x] T10 Percent formatter
- [x] T11 Shared report components
- [x] T12 D-05 freelancer, 18 months
- [x] T13 D-09 refund-heavy month
- [x] T14 D-12 gap then 40 backdated entries
- [x] T15 Home: Spent this month, comparison, reliability slot, prompt
- [x] T16 Reports hub (S-15)
- [x] T17 Overview month view (R-01) and the daily calendar
- [x] T18 Where it goes (R-02) and the Must-pay / Flexible pages
- [x] T19 Category drill-down (S-32)
- [x] T20 The drill list
- [x] T21 About and "What this cannot do"
- [x] T22 Category month figures in Settings
- [x] T23 Reports acceptance and Group C
- [x] T24 "Done when": every figure drills exactly; report read gate
- [x] T25 Reports tab, stacks and the screen-state sweep
- [x] T26 Polish and accessibility review

## Phase 3 tasks (plan: docs/build/plans/phase-3.md, approved by owner 2026-12-26)

Groups (max 4 agents at once, reviewers included): A 1/2/3 · B 4/5/6 · C 7/8/9 · D 10/11/12 · E 13/14/15 · F 16/17/18 · G 19/20/21 · H 22/23/24 · I 25 · J 26. Gate G1 (owner approves the T04 copy batch) before UI tasks 15, 19, 20, 22-25.

- [x] T01 Undo and snapshots learn balance_checks; action entries in the undo slot (4c1062d)
- [x] T02 Balance-check domain: INV-16, correction row, check state, link check, signed input (e88a54e)
- [x] T03 Refund date rule, correction keeps its account, Outside per-label summary (2a716d5)
- [x] T04 Phase 3 UI brief addendum (decide phase) (e6186d9)
- [x] T05 balance_checks repository, startup link check, account delete with checks (6c7d02e)
- [x] T06 recordMoneyBack; the loader writes backs through it (495def3)
- [x] T07 BalanceCheckService (aa6df41)
- [x] T08 "Interest & charges" in the Spent pickers; INV-09 predicate (1612216)
- [x] T09 Money-back rows in the list: parent payee and category, category filter, refund totals
- [x] T10 Correction edit and delete keep the balance check in step
- [x] T11 Outside read side
- [x] T12 Archive guided move (EX-01, P1-32, T-81)
- [x] T13 Fixtures: balance-check and Outside steps
- [x] T14 Group A acceptance and T-86 over suite A
- [x] T15 Refund sheet (C-34) and "Mark money came back"
- [x] T16 D-06 credit-card user, 12 months
- [x] T17 D-08 cash-heavy user, 12 months; T-84
- [x] T18 D-10 multi-account complexity; T-85
- [x] T19 Balance-check sheet (S-14)
- [x] T20 Outside as a Moved source; typed label
- [x] T21 Group D/F acceptance and dataset pins
- [x] T22 Account detail check, hero note, "Undo this fix"; accounts "checked" date
- [x] T23 Settings "Balance check" row; start_locked link
- [x] T24 Money-back and correction rows in the list and detail; T-69
- [x] T25 "Somewhere else" screen and Accounts row
- [x] T26 Polish and accessibility review

Phase 2 (signed off 2026-12-26): T01-T44 + senior-review fixes; logs in docs/build/tasks/P2-*.md; last code commit 93bc641.
Phase 1 (signed off 2026-12-25): T01-T14 + P1-SR + device test; logs in docs/build/tasks/P1-*.md; last commit 2b7248d.

Phase 0 (signed off 2026-11-29): tasks T00-T12, logs in docs/build/tasks/P0-*.md.

## Last verified state

- 2026-12-26 Phase 3 Group A: `npm run check` exit 0, "Tests: 1770 passed, 1770 total", perf 19 passed. Jest testTimeout raised to 20 s (cb before T01) after 5 s timeouts under 4-agent load.

- 2026-12-26: `npm run check` → exit 0, 1691 passed + perf 19 (account-names perf fix 93bc641; Phase 2 ready for the owner's device check).
- 2026-12-26: `npm run check` → exit 0, 1683 passed + perf 13 (senior-review HIGH fixed: ecadc9b).
- 2026-12-26: `npm run check` → exit 0, 1671 passed + perf 13 passed (all 44 Phase 2 tasks committed).
- 2026-12-26: `npm run check` → exit 0, 1525 passed (groups M, N done; only Onboarding is still a placeholder route). Note: commit 8872e42 (Settings route) was pushed while one test was red (filtersNavigation still expected the Settings placeholder); fixed forward in the next commit.
- 2026-12-25: `npm run check` → exit 0, 1399 passed (group L done).
- 2026-12-25: `npm run check` → exit 0, 1331 passed (group K done; routes 8d24361).
- 2026-12-25: `npm run check` → exit 0, 1230 passed (group J done; routes registered fc0ba5d).
- 2026-12-25: `npm run check` → exit 0, 1164 passed (after T23, T24, T25; group I done).
- 2026-12-25: `npm run check` → exit 0, 1068 passed; expo-doctor 20/20 (after T21, T22; group H done).
- 2026-12-25: `npm run check` → exit 0, 997 passed (after T18, T20; group G done).
- 2026-12-25: `npm run check` → exit 0, 991 passed (after T19; T18 staged, T20 in tree).
- 2026-12-25: `npm run check` → exit 0, 904 passed; new SRC-CHARS scan rule (planted BOM file → scan exit 1, names SRC-CHARS U+FEFF).
- 2026-12-25: `npm run check` → exit 0, 896 passed (after T15; group F done).
- 2026-12-25: `npm run check` → exit 0, 891 passed (after T16, T17; T15 staged, D-02 re-pinned 6d6bea48…).
- 2026-12-25: `npm run check` → exit 0, 789 passed (after T13; T14 in tree).
- 2026-12-27: `npm run check` → exit 0, 3054 passed, perf 25 (after P5-T09).
- 2026-12-27: `npm run check` → exit 0, 3020 passed, perf 25 (after P5-T05).
- 2026-12-27: `npm run check` → exit 0, 2938 passed, perf 25 (after P5-T10 / G5).
- 2026-12-27: `npm run check` → exit 0, 2938 passed, perf 25 (after P5-T08).
- 2026-12-27: `npm run check` → exit 0, 2915 passed, perf 25 (after P5-T07).
- 2026-12-27: `npm run check` → exit 0, 2896 passed, perf 25 (after P5-T04).
- 2026-12-27: `npm run check` → exit 0, 2839 passed, perf 25 (after P5-T06; BD-33 trigger line under load: save p95 166 ms, quiet re-measure due at the close).
- 2026-12-27: `npm run check` → exit 0, 2804 passed, perf 25 (after P5-T02).
- 2026-12-27: `npm run check` → exit 0, 2752 passed, perf 25 (after P5-T03).
- 2026-12-27: `npm run check` → exit 0, 2746 passed, perf 25 (after P5-T01).
- 2026-12-27: `npm run check` → exit 0, 2740 passed, perf 25 (Phase 4 close, after the browser fixes). Phase 4 signed off: whole-phase review (opus) and senior review (fable) resolved; browser check of Phases 1-4 on Expo web passes. Quiet 10k desktop proxy: Home full load 96/110 ms, Home reads after a save 88/102, save 39/47, Overview 57/68 (all within budget).
- 2026-12-27: `npm run check` → exit 0, 2718 passed, perf 25 (after P4-T26 layout fixes).
- 2026-12-27: `npm run check` → exit 0, 2707 passed, perf 25 (after P4-T26 a11y extension).
- 2026-12-27: `npm run check` → exit 0, 2672 passed, perf 25 (after P4-T26 skeletons and focus hook).
- 2026-12-27: `npm run check` → exit 0, 2664 passed, perf 25 (after P4-T25).
- 2026-12-27: `npm run check` → exit 0, 2601 passed, perf 25 (after P4-T24; the perf gate grew from 19 to 25).
- 2026-12-27: `npm run check` → exit 0, 2595 passed, perf 19 (after P4-T23).
- 2026-12-27: `npm run check` → exit 0, 2561 passed, perf 19 (after P4-T22).
- 2026-12-27: `npm run check` → exit 0, 2546 passed, perf 19 (after P4-T18).
- 2026-12-27: `npm run check` → exit 0, 2513 passed, perf 19 (after the lean Home read; 10k Home full load p50 93 ms, p95 100 ms, two agents running).
- 2026-12-27: `npm run check` → exit 0, 2504 passed, perf 19 (after P4-T17).
- 2026-12-27: `npm run check` → exit 0, 2452 passed, perf 19 (after P4-T19).
- 2026-12-27: `npm run check` → exit 0, 2429 passed, perf 19 (after P4-T20).
- 2026-12-27: `npm run check` → exit 0, 2407 passed, perf 19 (after P4-T15).
- 2026-12-27: `npm run check` → exit 0, 2387 passed, perf 19 (after P4-T14).
- 2026-12-27: `npm run check` → exit 0, 2376 passed, perf 19 (after P4-T21).
- 2026-12-27: `npm run check` → exit 0, 2364 passed, perf 19 (after P4-T16).
- 2026-12-27: `npm run check` → exit 0, 2348 passed, perf 19 (after P4-T08).
- 2026-12-27: `npm run check` → exit 0, 2298 passed, perf 19 (after P4-T11).
- 2026-12-27: `npm run check` → exit 0, 2276 passed, perf 19 (after P4-T12, T13).
- 2026-12-27: `npm run check` → exit 0, 2257 passed, perf 19 (after P4-T06).
- 2026-12-27: `npm run check` → exit 0, 2241 passed, perf 19 (after P4-T07, T09, T10).
- 2026-12-27: `npm run check` → exit 0, 2194 passed, perf 19 (after P4-T02, T03, T04, T05).
- 2026-12-27: `npm run check` → exit 0, 2120 passed, perf 19 (after P4-T01).
- 2026-12-26: `npm run check` → exit 0, 2054 passed, perf 19 (after T25, T26); expo-doctor 20/20.
- 2026-12-26: `npm run check` → exit 0, 2030 passed, perf 19 (after T22, T23, T24).
- 2026-12-26: `npm run check` → exit 0, 2000 passed, perf 19 (after T20, T21).
- 2026-12-26: `npm run check` → exit 0, 1982 passed, perf 19 (after T19).
- 2026-12-26: `npm run check` → exit 0, 1948 passed, perf 19 (after T16, T17, T18). Seen twice under 4-agent load: one 20 s timeout in AccountEditor.test.tsx; passes alone and on re-run.
- 2026-12-26: `npm run check` → exit 0, 1912 passed, perf 19 (after T15).
- 2026-12-26: `npm run check` → exit 0, 1881 passed, perf 19 (after T13, T14).
- 2026-12-26: `npm run check` → exit 0, 1852 passed, perf 19 (after T11).
- 2026-12-26: `npm run check` → exit 0, 1847 passed, perf 19 (after T10).
- 2026-12-26: `npm run check` → exit 0, 1838 passed, perf 19 (after T09, T12 with review fixes).
- 2026-12-26: `npm run check` → exit 0, 1822 passed, perf 19 (T05-T08 in tree, after T07 review fixes).
- 2026-12-25: `npm run check` → exit 0, 743 passed (after T12; T11 in tree, D-02 re-pinned d8fe6bbc…).
- 2026-12-25: `npm run check` → exit 0, 709 passed (after T07; group C done).
- 2026-12-25: `npm run check` → exit 0, 697 passed (T07 in tree; after T08, T09).
- 2026-12-25: `npm run check` → exit 0, 634 passed (after T04; group B done).
- 2026-12-25: `npm run check` → exit 0, 634 passed (T04 in tree, after T06).
- 2026-12-25: `npm run check` → exit 0, 625 passed (after T05; T06 in tree).
- 2026-12-25: `npm run check` → exit 0, 609 passed (T01-T03 in tree).
- 2026-12-25: owner device smoke test in Expo Go passed (₹660 → ₹320 → −₹20 after restart).
- 2026-12-26: owner skimmed the Phase 2 device check in Expo Go (after clearing storage): everything looked OK. Phase 2 signed off. Not measured: save_ms, add_sheet_open_ms, APK size; carried to Phase 3 close.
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

- OWNER AUTHORISATION (2026-12-26, overnight): (a) Phase 3 copy batch approved in advance: gate G1 passed, owner reviews docs/build/design/phase-3-ui-brief.md later; (b) Phase 3 sign-off pre-approved once every task passes `npm run check` + review, phone check and EAS build later; (c) Phase 4: main thread approves its plan and builds every task that avoids G-30, G-38, G-40; those are logged here. Extended 2026-12-26: (d) Phase 4 counts as signed off once every task passes check + review; (e) Phase 5: main thread approves its plan and builds every task that avoids G-45, G-46, G-47; those are logged here. Stop after Phase 5; no merge to main.

- (none) Phase 2 questions settled 2026-12-26: all accepted as built (design doc 32 BD-54).
- REVIEW WHEN AWAKE (Phase 3 brief, BD-60): docs/build/design/phase-3-ui-brief.md section 8 "Owner batch" lists all new copy (NC3), layouts (ND3) and 4 defaults built (OQ3-1 label grouping ignores case and spaces, unlike the prototype's exact match; OQ3-2 card in credit typed as 0 or more; OQ3-3 hidden balances cannot be checked; OQ3-4 new parent_after_back wording). Change any line; it is cheap.
- Phase 3 signed off 2026-12-27 under your pre-approval (b): all 26 tasks passed check and review; whole-phase review PHASE OK (no HIGH); check exit 0, 2055 passed, perf 19; expo-doctor 20/20; quiet perf 10k save p95 55 ms. Still yours: fable senior review (close step 3), EAS build (step 4), phone check (step 5).
- Phase 3 phone check (T26 review): 320×568 and 360×640 at 200 % text (detail rows, account rows, add-sheet fields, section asides); keyboard over sheet actions; minus key on the asset check keyboard; TalkBack toast and status-box announcements; Settings chooser → check sheet Modal swap; disabled refund dates under TalkBack.
- Phase 3 T20: editing a "Somewhere else → Bank" move into Received sets Into to the default account (e.g. Cash), not Bank; the change note names only "what for, To account". Should Received keep the old To account? (Not changed; owner call.)
- Phase 3 T15 refund sheet: on the phone, check the keyboard does not cover the sheet (no KeyboardAvoidingView yet); review the "Choose an account" wording.
- EX-09 (Phase 3 T14): doc 22 T-17 "Moved ₹5,000 A→B, total owed unchanged" read as a balance transfer (stored B→A). The literal reading gives owed 10,000 and 5,000 in credit under M-03. Both readings are pinned in tests. Confirm or correct.
- (overnight rule) (owner, 2026-12-25): a task that needs an owner decision is skipped and its question logged here; continue with independent tasks.

## Deferred

- Phase 8 (from the Phase 2 senior review): cold start decodes every transaction in startupChecks listAll (267 ms for 10k on desktop vs doc 21 §4 150 ms) — Phase 1 code; category merge and its Undo read one row at a time (~3N reads, writer.ts) — batch reads by ID; timestamps are whole seconds, so a no-change edit in the same second as the last write logs plan_mismatch instead of a no-op (systemClock.ts, writer.ts sameRow); add eslint-plugin-react-hooks.
- PHASE CLOSE device check additions (senior review): clear Expo Go storage first (schema v1 was amended in place, BD-34 — an old database fails startup); Android back closes only the top sheet (picker over add sheet, then the discard prompt); no double gap above the navigation bar in sheets; list scroll frame rate while pages append; Home Money available updates after a save without leaving Home.
- EAS build note (senior review): app.json has no android.package and no EAS projectId — the first `eas build` asks for both and a keystore and writes app.json; the owner runs it interactively and the change is committed after.
- PHASE CLOSE device check (from P2-T44 review, "needs the phone"): category tile labels at 360 dp ("Subscriptions", "Entertainment" mid-word breaks, FX-38); add sheet at 200 % text on 360×640 (footer crowding the body); keyboard over sheet inputs (no KeyboardAvoidingView); Home hero digits at 200 %; row amounts at 200 %; native-stack transitions with Remove animations on; toast appears instantly (brief wants a 200 ms fade).
- PHASE CLOSE device check (owner, Expo Go; BD-28/BD-43): load D-14 at 10k rows, save on the largest account and read `[perf] save_ms` in the Metro console — desktop proxy p95 is 47-51 ms (lean INV-01 read scans the account, O(rows), BD-33); a 3-4 GB phone may be 150-400 ms. Over the 80 ms budget → switch the Writer assertion to the SQL total (BD-33) and re-pin reads. Phase 3 note: under 4-agent load the desktop proxy printed the BD-33 TRIGGER at p95 201-221 ms (quiet runs were 37-51 ms); re-measure on a quiet machine before deciding. Quiet re-measure 2026-12-26 after T26: 10k-row save p50 39 ms, p95 55 ms (under 80 ms, no TRIGGER); add sheet open p95 64 ms. Also read `[perf] add_sheet_open_ms` (RN Modal unmounts content between opens) and the Perf Monitor frame rate (BD-27).
- P2-T44: Settings "1 accounts" (prototype 3682 always pluralises) — singular for 1 needs an owner nod (copy).
- (done P2-T44b a1953c2) Phase 1 harness deleted.
- (done P2-T44a 4ca4241) Home first-use count is one EXISTS read.
- When loans return (EX-07): restore the outside-label sheet's last sentence "Lending to someone? Track it under Accounts → Money lent instead…" (prototype 2763), dropped in P2-T32 because no lending copy ships in P0.
- (done in P2-T33) filter variant of the category picker.
- P2-T41: measure add-sheet open against the 100 ms budget; React Native Modal unmounts its content between opens, so the keypad is not kept in memory (doc 21 §3). If over budget, keep the sheet mounted outside Modal.
- P2-T38/T35: the add sheet "More" label says "date, time" (brief) before those fields exist.
- P2-T44 exit check: no screen throws a service failure (there is no error boundary after startup); every screen renders an inline error state with Retry (found in the P2-T27 review). Consider one app-level error boundary as a last resort.
- Phase 5 (limits): T-109 — a merge may move a limit onto a repeating category; enforce "no limit on a repeating category" when limits are built (P2-T23).
- (done P2-T44b a1953c2) settingsParts moved to components/ScreenParts.
- (done P2-T44b a1953c2) PendingScreen removed; grep empty.
- Tab re-tap (PC-2): second re-tap should reset only when the screen is at the top (prototype 1954-1956); first re-tap scroll-to-top on child screens (list tasks).
- Doc 09 §7: persist navigation state across Android process death ("restored on app resume").
- Writer: compare each declared otherRows `before` with the stored row before fn (extra defence; today canonical_version guards undo since every data write goes through writer.run). Any restore/import that lowers canonical_version must call undo.clear() (P2-T18 reviews).
- (done P3-T10 24bb9af) Phase 3 (balance checks): deleting a correction must revert its balance check to `ignored` (doc 04 §5); today only the FK SET NULL runs (P2-T15 review).
- Default categories have no stable seed id (bootstrap generates UUIDs), so the quick-grid top-up recognises them by name + icon + kind; a renamed default stops counting as a default. Consider stable seed ids (P2-T16).
- Copy review: merge_kind_mismatch, merge_into_system, start_locked, class_change are plan-authored (no prototype/spec source). start_locked points to the balance check, which ships in Phase 3; until then it names a screen the user cannot reach (P2-T13/T14). (start_locked link landed P3-T23 afde419.)
- Amend doc 13 §9 and Requirements v1.1 line 62 to the BD-11 owed wording "owed ₹X" (P2-T12).
- T04 review lows: balanceOf could delegate to balancesFromInputs; move the D-02 balance test from domain/ to data/ and drop the duplicate D-02 load (~3 s); remove listTouching or keep it as a test oracle; placeholder count 2×ids (fine below 499 accounts).
- Remove writer.write() once fixtures use run(); make the services.test "probe ID + 2" test independent of how many IDs create draws (P2-T01 review).
- Copy review: back_parent_not_out reused for a kind change on a parent with backs ("Money back must link to spending"; P2-T08).
- Copy review: stale_write message "This changed while you were looking at it. Nothing was saved. Try again." (no spec copy exists; written in P2-T01).
- Phase 2: add the BD-25 APK size check (≤25 MB arm64) to the build steps and the add-sheet/save timing gate measured on the BD-26 reference phone profile.
- PHASE 2 FIRST TASKS (from P1-SR fable senior review, 2026-12-25):
  - HIGH: validation context is loaded outside the write slot (transactionService.ts:56-72, accountService.ts:58-103). Load context and validate through `tx` inside the queued write (e.g. a `validate(tx)` hook on WritePlan) before archive/edit exist.
  - HIGH: writer.ts:86-89 and accountService.balance scan every row of touched accounts twice per save; breaks the doc 21 save budget at 10k-100k rows. Assert INV-01 from declared deltas + bounded data-layer sums; never skip the assertion (doc 30).
  - MEDIUM: WritePlan covers inserts only; add updated {before, after}[] and deleted[] checked by ID (replaces the rowid-mark limit noted below).
- Phase 4: add doc 23 requirement 3 metrics (Received, Kept, typical, top-3 share) to the dataset manifests.
- (done P3-T06 495def3) Phase 3 recordMoneyBack: read refundedSoFar inside the queued write (needs a writer hook), not before it.
- Phase 2 AccountService: validate the account icon against the icon set (no rule today).
- Add acceptance tests (doc 22) for: new card without due day rejected; one-time due-day prompt; masking per D-05c/D-05e; files never masked (D-05d). Do at T12 or in the phase that builds each feature.
