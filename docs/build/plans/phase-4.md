# Phase 4 "Reporting foundation" Implementation Plan

> Draft 2026-12-26 by the planner; revised 2026-12-27 after an adversarial review (items A-O, see "Adversarial pass"). The main thread approves it under the owner's overnight authorisation (PROGRESS "Awaiting owner" (c), (d)): build every task that avoids G-30, G-38 and G-40, and log the open points for the owner. Phase 4 counts as signed off once every task passes `npm run check` and review.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. UI tasks also follow the phased frontend flow in "UI flow" below.

**Goal:** A person can see what they spent this month and where it went, and every figure on screen opens the entries that add up to it. Doc 28 Phase 4 "Done when": every displayed aggregate drills to transactions that sum to it exactly, and no screen renders blank in any state. This phase builds the Reports tab with its hub, the Overview month view (R-01), Where it goes (R-02) with its Must-pay and Flexible pages, the category drill-down (S-32), one drill list, the explanation panel, Spent this month on Home, and About.

**Architecture:** The same four layers under `code/src/` (engineering doc 25 §11). The domain gets the period metrics (M-04 to M-11) with one must-pay predicate, the share rounding, the qualifying-month count and the day-aligned last-month comparison (doc 07 §2-§4, INV-17), the reliability facts behind one seam (G-40), and the revised-period rule (doc 04 §4, doc 15 §5). The data layer gets one lean period read and a drill filter. The application layer gets `ReportService` (doc 25 §6, doc 26 §9): it reads rows once per report, calls domain functions, and attaches a `DrillQuery` or an explanation to every figure. It does no arithmetic of its own, and two new scan rules enforce that. A session `RevisionTracker` watches committed writes. The screens come last, after the main thread approves one copy batch (gate G4).

**Tech Stack:** As Phase 3 (`docs/build/plans/phase-3.md` header): Expo SDK 58, React Native 0.88.2, React 19.3.0, TypeScript ~6.0.3 strict, Jest ~30.5.2 with `jest-expo ~58.0.18`, `@testing-library/react-native ^14.1.0`, `expo-sqlite ~58.0.20`, Node 22 `node:sqlite` in Jest, React Navigation (BD-29), `react-native-svg` 15.16.0 (BD-32). **No new package in Phase 4.** Bars, columns and the calendar are Views or `react-native-svg` shapes. Device testing stays in Expo Go (BD-42).

**Spec:** `docs/engineering/28_Implementation_Plan.md` Phase 4, read with engineering docs 04 (§1-§6), 05 (INV-09, INV-14, INV-15, INV-17), 15 (§4-§7), 17 (§2, §5), 21 (§2-§4), 22 (Groups B, C, E), 23 (D-01, D-02, D-05, D-08, D-09, D-12, generator requirements), 25 (§3, §6, §7, §12), 26 (§8, §9); shared docs 06 (M-01 to M-16), 07 (§2-§4, §11), 08 (§1-§3, §8, §9), 09 (Home, Reports, drill paths), 11 (S-01, S-15 to S-17, S-19 About, S-32), 12 (C-12, C-13, C-28, C-30, C-31, the revised flag at L238-241), 18 (§2-§6); design doc 30 (P0-08, P0-10, P0-15, P1-06, P1-08, P1-10, P1-11, P1-13, P1-14, P1-22, P1-23, P1-43, P1-50, P2-08, P2-09), design doc 31 (G-30, G-38, G-40, G-53, G-54, Q-11 at L154), design doc 32 (D-05c, D-05e, D-15, D-19, D-19a, D-29, Q-1, Q-8/Q-10/Q-11 at L70, P0-15a-c, BD-06, BD-08, BD-18, BD-35, BD-36, BD-38, BD-54, BD-57), design doc 33 (FX-01, FX-04, FX-13, FX-14, FX-15, FX-20, FX-22, FX-23, FX-24, FX-34, FX-35, FX-45), `docs/shared/Requirements_Exceptions.md` (EX-04, EX-06, EX-10), and the prototype `docs/design/prototype/Personal Finance App.dc.html` (cited by line). The scout inventory `docs/build/plans/phase-4-inventory.md` was checked against the code and the prototype; its corrections are in "Adversarial pass".

## Decided

| ID | Question | Decision | Used in |
|---|---|---|---|
| BD-35 | Reports and Plan tabs | Reports arrives in Phase 4, Plan in Phase 5. No placeholder tabs. Owner, 2026-12-25. | Task 25 |
| BD-36 | About | About and its limitations list arrive in Phase 4. Owner, 2026-12-25. | Task 21 |
| BD-38 | Home before Phases 4/5 | Spent this month arrives now; Left to spend waits for Phase 5 (PL4-3). Owner, 2026-12-25. | Task 15 |
| BD-18 | Revised copy | Chip "Revised"; note "This month changed after it ended: money came back or an entry was added later." Owner. | Tasks 7, 11, 17-19 |
| BD-06 | PDF | No PDF button or sheet in P0. Owner. | Tasks 16, 17 |
| BD-08 | "Where it goes" link | On Overview (prototype 3324). The Phase 4 placement is PL4-6. Owner. | Task 17 |
| BD-54 | Archived-only rows in the Transactions list | Stay hidden in the list and its summary (doc 17). Owner, 2026-12-26. | PL4-9 |
| D-29, Q-11 | Spec vs prototype; report layouts | Prototype wins. Q-11 (design doc 31 L154, design doc 32 L70) settles the report layouts G-49 to G-55 by D-29: the category drill-down lists transactions directly with no payee level (G-53), and Must-pay and Flexible are two pages with no stacked bar or toggle (G-54). Owner. | Tasks 18, 19 |
| Q-1 | Daily spending calendar | Ships (month view). Owner. | Task 17 |
| EX-04 | Reliability precedence | Just starting → Some gaps → Reliable. The triggers are G-40 (not decided). Accepted. | Task 4 |
| PL4-1 | Plan hub (S-22) | Phase 5, with commitments, buffer and the Plan tab (BD-35 outranks doc 28 Phase 4's screen list). Planner, open to owner revision. | Out of scope |
| PL4-2 | Limits report (S-18, F-17, M-14, M-15, T-44) | Phase 5. Doc 28 Phase 5 builds limit CRUD; R-03 has nothing to show before it. Planner, open to owner revision. | Out of scope |
| PL4-3 | Left to spend, Promised (M-12, M-13), T-49, T-92 | Phase 5. BD-38 says "Phases 4/5"; doc 28 Phase 5's objective is "making Promised and Left to spend meaningful". Without commitments and a buffer setter, the M-13 fallback would point to "add your bills", a screen that does not exist yet. T-49 and T-92 test estimates, and Phase 4 has none. Planner, open to owner revision. | Task 15; out of scope |
| PL4-4 | Comparison line; typical (M-17 to M-19), T-55, T-56 | Gates come from `BASELINE_MONTHS = 3` (prototype 986; FX-34): below `BASELINE_MONTHS − 1` qualifying months, a "needs N more months" line where N counts the months to the **first** comparison (`BASELINE_MONTHS − 1 − qualifying`, so 2 or 1, never 0); at exactly `BASELINE_MONTHS − 1`, "₹X more/less than last month by day n" (doc 07 §3 fallback, prototype 4580-4581, INV-17); at `BASELINE_MONTHS` or more, **no comparison line**, because the only sourced line there is the typical one (prototype 4582-4584) and M-17/M-18 are not scheduled before Phase 6. Logged as EX-10 (T-55 is P0, doc 22 L72; P0 = Phases 1-5, 7, 8, doc 28 L114). Planner, 2026-12-27; **Awaiting owner 7**. | Tasks 3, 15 |
| PL4-5 | Hub rows | A row arrives with its screen (the BD-36 rule for Settings, applied to the hub). Phase 4: Overview only. Limits and Regular bills arrive in Phase 5; What changed, Drifting categories and Seasons are P1 (Phase 6). The monthly review banner opens What changed (P1), so it is not built. The "Reports fill in as you record" banner shows under its prototype condition (last month has no spending, 3152). The closing note (3166) describes the median comparison, so it waits for Phase 6. Planner, open to owner revision. | Task 16 |
| PL4-6 | Reaching "Where it goes" in Phase 4 | The prototype's only link is a multi-month Overview row (3324), which is G-30 content. FX-15 (doc 33, which outranks the prototype) needs R-02 within 3 taps from Home. Phase 4 adds one row to the Overview month view, under "Every category", that opens R-02 for the same month (ND4, new copy). Home → Spent → this row = 2 taps. It is additive: it can stay or go when G-30 is decided. Planner, open to owner revision. | Tasks 5, 17 |
| PL4-7 | Must-pay classification | One domain predicate `isMustPay(row, categoriesById)` decides it. **Default = the category's flag** (prototype 3288-3289, 4027, 4031 sum by category; a `back` takes its purchase's category). Doc 06 M-08 (by the row's `essential`) is lower precedence, and the prototype contradicts itself (note 4029 "on any transaction"; the edit path keeps a row flag, 2135); doc 31 has no row for it. With the default, a Must-pay page row is a whole category and opens the category screen (4031), and the Must-pay figure drills by its category list. Planner, 2026-12-27; **Awaiting owner 5**. | Tasks 2, 6, 8, 18 |
| PL4-8 | Shares and top-3 | Denominator = `M-04 − corrections`, the sum of every category's net with negative categories included (doc 06 M-10, M-11; T-47; prototype 1736, 3383). Whenever it is above 0, every category gets a signed share and the shown whole percents sum to exactly 100 by largest-remainder rounding (INV-09, FX-45); a negative category shows its negative share and the negative-category note. When it is 0 or below (the D-09 refund month), shares and top-3 are `insufficient 'noCategorised'`. Planner, 2026-12-27; only the ≤ 0 case is **Awaiting owner 6**. | Tasks 2, 8 |
| PL4-9 | Archived accounts in reports | One constant `ARCHIVED_ONLY_ROWS_IN_REPORTS` in `src/domain/reports.ts`. **Default `false`:** reports, their drills and Home hide rows that touch only archived accounts, exactly as the Transactions list does, so design doc 30 P1-14's accept line holds ("list summary spent = Home Spent = R-01 total") and BD-54 is honoured. Doc 18 L112 ("Historical reports continue to include its transactions") is the other reading, one constant away. Planner, 2026-12-27; **Awaiting owner 4**. | Tasks 1, 6, 8, 23 |
| PL4-10 | Drill target | One report-owned drill list screen (`DrillList`) on the stack that opened it (FX-01, FX-14), fed by `ReportService.drillDown` (doc 26 §9). The Transactions filter set is unchanged (G-65), so the drill-only dimensions (`scope: 'received'`, a category list, a one-day range) live in the repository's page filter, not in the filter sheet. Corrections are exempt figures (doc 08 §9): they open the explanation panel (T-69). Planner, open to owner revision. | Tasks 1, 6, 8, 20 |
| PL4-11 | Revised marking | Session state only (doc 15 §5 step 5, INV-14). A committed write marks a closed period revised when, for a row other than `start`, it inserts or deletes a row dated in that period, or edits one and changes its amount, date, kind, category, `essential` flag or accounts (the `before` and `after` periods both count), or records money back whose purchase lies in a closed period (doc 04 §4). A note-only or time-only edit marks nothing. A new services instance (an app restart) starts with none. Planner, 2026-12-27, open to owner revision. | Tasks 7, 8 |
| PL4-12 | Overview period in Phase 4 | Month view only. The route takes a month (`'this'` or `{ month }`); no period chip row is built. Last month's Overview is reachable only by route, not through a chip, until G-30 is decided; past months are viewable in R-02 (month chips) and the category screen (month columns). Planner, open to owner revision. | Task 17 |
| PL4-13 | Copy gate G4 | The main thread approves the Phase 4 copy and layout batch (Task 5, NC4/ND4) under the owner's overnight authorisation, logs it in design doc 32 (next free BD number), and lists the batch under "REVIEW WHEN AWAKE" in PROGRESS.md so the owner reads every line later. It is a main-thread check, not an owner wait. Main thread, 2026-12-26. | Task 5 |

**Awaiting owner (log in design doc 32 and PROGRESS "Awaiting owner"; build around, never pick):**

1. **G-30** (income vs expense trend inside Overview vs a separate "Over time" report R-05). **Built:** the Overview month view (hero, summary, "Every category", "Must-pay and flexible", daily calendar, revised chip), R-02, the split pages, the category screen, the drill list, and the PL4-6 link. **Left out:** the Overview period chips (This Month, Last 3 Months, Last 6 Months, 1 Year, All Time; 989-995), the "Net cash flow" hero and its notes (3302-3310, 3337-3339), the income and expense stat tiles (3351-3355), the "Income vs expense trend" chart and its table **in every view, including the month view's one-point-per-day trend** (3188-3239, 320-381, 3370), the "Period breakdown" rows that open R-02 (3314-3326) and the month strips (3275-3280). **Seam:** `OverviewTimeline` in `src/domain/reports.ts` is `'month'` only, and `OverviewScreen` renders its period slot and its trend slot empty. Adding them later touches that type, `ReportService.overview` and the screen.
2. **G-38** (unusual-spending eligibility, cooldown, "about" wording). **Not in Phase 4 at all.** M-21 is P1 and needs the baseline engine (doc 28 Phase 6). Phase 4 builds no insight card (every prototype insight needs Phase 5, Phase 6, G-38 or G-40; inventory §1 row 26) and keeps the onboarding step-3 banner out (3945). No seam is needed.
3. **G-40** (reliability "gaps" and "Just starting" triggers). **Built:** the facts (history days, days with an entry, elapsed days, days since the last entry, the sum of every correction in the period and the period's Spent; doc 04 §5 note), the EX-04 precedence, the three states' copy (prototype 1839, 1846, 1847), and every surface: the Home line (119), the hub banner with "Check a balance" or the hub note (3151), and the Home "Check a balance" prompt (121) with `balanceChecks.mayPrompt` and a session record of the last prompt (T-68 surface). **Seam:** `RELIABILITY_RULE` in `src/domain/metrics/reliability.ts` is `null`, so `reliabilityState()` returns `null` and no surface renders. Tests inject a stub rule to prove each surface. **Left out:** T-57 and T-83. **For the owner:** the doc 31 G-40 row is stale. The prototype now divides by elapsed days of the period (1842), not 16, and its "starting" rule is under 30 days of history (1851-1852), the same number as doc 07 §11. The open points are the ratio's denominator (elapsed days vs days in the period) and whether drift counts owed-less corrections. Once the owner answers, the change is one file plus T-57 and T-83.
4. **Archived accounts in reports** (PL4-9). Default: hidden like the list (P1-14, BD-54). Alternative: included (doc 18 L112). Switch: `ARCHIVED_ONLY_ROWS_IN_REPORTS`.
5. **Must-pay by category or by row** (PL4-7). Default: the category flag (prototype). Alternative: the row's `essential` flag (doc 06 M-08; prototype note 4029). Switch: `isMustPay`. Choosing rows also needs an `essential` drill field and the purchase's `essential` column in the report read (Task 6), because a category row is then no longer a whole category.
6. **Shares when the categorised total is 0 or below** (PL4-8; D-09's refund month). Default: no shares and no top-3 (`insufficient`). Doc 06 and the prototype (1736 divides only when `real` is non-zero and would show negative or above-100 % shares) give no rule.
7. **Typical in P0** (PL4-4, EX-10). Build M-17 and M-18 in Phase 5 so T-55 stays P0, or keep them in Phase 6 and move T-55 to P1. Until then: no comparison line at three or more qualifying months.

**Needs owner (other points; design around, never decide):**

1. **S-33 payee drill-down.** Q-11 (design doc 31 L154; design doc 32 L70) settles the report layouts by D-29, and the prototype's category drill-down has no payee level (G-53) and no payee screen. Resolved by precedence (Spec conflict 5): S-33 is not built, and T-33 is tested as Spent → category → transactions, plus the Transactions list's category-and-payee filter summing exactly. Confirm, or ask for S-33; it is cheap to add later as a section of the category screen.
2. **`.claude/CLAUDE.md` gap table.** It still lists G-32, G-33, G-35, G-43, G-61 and G-65 as undecided; design doc 32 lines 167-172 record the owner's decisions. The main thread may correct the project file with `claude-md-improver`; this plan does not edit it.

## Spec conflicts found while planning

Log each open conflict at the start of the task named, in `docs/shared/Requirements_Exceptions.md` or design doc 32 (main thread). Never fix a conflict with a silent edit to a requirement.

1. **Plan hub timing.** Doc 28 Phase 4 lists S-22; BD-35 adds the Plan tab in Phase 5; doc 28 Phase 5 says "Plan hub complete". Design doc 32 wins: Phase 5 (PL4-1). Task 25 step 0 logs it.
2. **Limits report timing.** Doc 28 Phase 4 lists F-17, S-18, M-14, M-15 and T-44; doc 28 Phase 5 builds limits. Same source level; resolved by dependency (PL4-2).
3. **Left to spend on Home.** Doc 09 L89 and doc 28 ("Home's four elements") vs BD-38 ("until Phases 4/5"). Design doc 32 wins, with doc 28 Phase 5's objective: Phase 5 (PL4-3). Task 15 step 0 logs it.
4. **Typical in a P0 test, in a P1 phase.** T-55 (P0) needs M-17 (P1, Phase 6); doc 11 S-01 and doc 08 L36 also cite M-19. **Logged as EX-10** (2026-12-27); interim PL4-4; Awaiting owner 7.
5. **S-33 and T-33 vs the prototype.** Q-11 settles the report layouts by D-29; G-53 removes the payee level. The prototype wins. Task 19 step 0 logs it in design doc 32.
6. **R-02 stacked bar and toggle (doc 08 §3) vs the prototype's two split pages (G-54, 3401-3406, 4025-4033).** The prototype wins (Q-11, D-29). The must-pay rows are rows, not a bar.
7. **Must-pay by category flag (prototype 3288-3289, 4027, 4031) vs by row (doc 06 M-08).** The prototype outranks the spec, but contradicts itself (4029, 2135) and doc 31 has no row. Default the prototype behind `isMustPay` (PL4-7); Awaiting owner 5. Task 18 step 0 logs it.
8. **Reliability line when Reliable.** Doc 09 L89 and doc 11 S-01 show it only when not Reliable; the prototype always renders the message (118-123, 4661). The prototype wins (behind the G-40 seam).
9. **"Just starting" copy.** Doc 07 L138 "Keep adding expenses — I'll start spotting patterns soon" vs prototype 1839 "Just starting — after a month of recording I can start comparing". The prototype wins.
10. **"Check a balance" target.** Doc 09 L171 routes to S-14; the prototype opens Accounts (1855). The prototype wins.
11. **Needs-months copy.** Doc 08 L47 and doc 18 §3 "Once you've used this another month, I can compare." vs prototype 4579 "Keep recording — comparisons start after N more complete month(s) of recording", whose N counts to the typical comparison (`monthsToGo` 3123). FX-34 (doc 33, which outranks the prototype) calls that copy wrong, "because a vs-last-month line starts earlier", and asks for gates derived from `BASELINE_MONTHS` with no "0 more" string. Build: N counts the months to the first comparison (PL4-4); the reworded line is new copy in the NC4 batch (Task 5).
12. **Archived accounts.** Doc 18 L112 (reports include them) vs design doc 30 P1-14's accept line (list spent = Home Spent = R-01) with BD-54 (the list hides archived-only rows). Design doc 32 BD-54 and doc 30 outrank doc 18: hide by default behind one constant (PL4-9); Awaiting owner 4. Task 6 step 0 logs it in design doc 32.
13. **Revised copy.** Doc 18 L106 "Past figures updated" vs BD-18. Design doc 32 wins for the reports. The edit-sheet toast "Past figures updated" (doc 11 S-09) has no prototype line and is not built (D-29).
14. **T-59 count.** Doc 22 L74 "30 backdated entries" vs doc 23 L78 "40". The dataset doc defines the data: D-12 has 40; T-59 asserts that every touched closed period is marked revised, so the count does not change the assertion.
15. **Report-total drill.** Doc 17 L84 drills a report total by `{period}` alone, which also lists income and moves; doc 06 L217 requires "exactly the transactions summing to it". The stricter rule wins: every `DrillQuery` carries a scope (`spent` or `received`).
16. **Monthly review card on Home (doc 09 L89) vs the prototype (hub and Overview only).** The prototype wins; it is P1 anyway.
17. **PDF button (prototype 3165, 3375) vs BD-06.** Design doc 32 wins: none.
18. **R-01 budget.** Doc 08 L48 "< 150 ms at 50k" vs doc 21 L36 "250 ms at 50k". Doc 21 is the performance spec; Phase 4 gates read counts at 1k and 10k only (doc 21 L36: 80 and 120 ms) and the full suite is Phase 8.
19. **Kept when negative.** Doc 06 L57 "You spent ₹X more than came in" vs prototype 3346 (signed Kept with "{pct} of what came in", and the money-back line above 100 %). The prototype wins.
20. **Hub closing note** (doc 11 S-15, prototype 3166) describes a median comparison that Phase 4 does not make. Left out until typical is built (PL4-5).
21. **R-02 month chips** are hard-coded in the prototype (3391). Built from the months that hold data (a prototype defect, not a design choice).
22. **The doc 31 G-40 row is stale** (Awaiting owner 3). Not resolved here; reported.

## Global Constraints

- **Design brief wins over task text for UI:** `docs/build/design/phase-2-ui-brief.md`, the Phase 3 addendum, and the Phase 4 addendum `docs/build/design/phase-4-ui-brief.md` (Task 5) once gate G4 passes. Where a task describes a screen differently, build what the brief says.
- **Scope:** doc 28 Phase 4 minus PL4-1 to PL4-4 and the open points (Awaiting owner). No loan or lending copy (EX-07, L-07).
- **Boundaries** (doc 25 §12; `npm run check` enforces B-SQL, B-DOMAIN, B-APP-DATA, B-FORMAT and NET, plus two new Task 1 rules: **SQL-AGG** (no `SUM(`, `TOTAL(` or `AVG(` in a SQL string under `src/`) and **REPORT-ARITH** (no import of `addMoney`, `subtractMoney`, `sumMoney`, `negateMoney` or `absMoney` in `ReportService` and the report view models)): no financial arithmetic outside `domain/`; `ReportService` selects, groups and attaches drills only (doc 25 §6); view models format and never add, subtract or divide money; SQL returns rows, never an aggregate of money (BD-33 is the one sanctioned exception, and Phase 4 adds none) · no SQL outside `data/` · no platform or framework type in `domain/` · `app/` never imports `data/` · no money or percent formatted outside `src/app/format/` · no derived value persisted (revised periods live in memory) · no networking API · every write path re-asserts invariants (Phase 4 adds no write path). Reviewers still read each diff for arithmetic the scan cannot see (an operator on two Money values).
- **One function per figure** (doc 08 §8, FX-04, P1-14): Home's Spent, the hub's Overview line, Overview's hero, the drill total and the Transactions list summary for the same month all reach the same domain function over the same rows, so they cannot disagree (PL4-9 keeps the archived rule the same).
- **Money:** branded integer paise; every operation asserts `Number.isSafeInteger`. A ratio is returned as its two Money parts plus whole percents from one domain rounding function; no float money and no float percent in an intermediate (doc 06 L215).
- **Periods:** every range comes from `periodRange(key, today, monthStartDay)` with the stored `month_start_day` (no control: G-41). A part first period never counts as a complete month (FX-20). Labels follow D-15 (a range when the start day is not 1).
- **Source precedence** (`.claude/CLAUDE.md`): design doc 32 > design doc 33 > design doc 30 §9 > the prototype > the spec. Build the fixed behaviour from doc 33 (FX-04, FX-13, FX-23, FX-34, FX-35), never the defect.
- **Undecided gaps:** G-30, G-38, G-40 as "Awaiting owner". G-41 and G-60 untouched (stored start day; `formatMoneyRow` as the Phase 2 brief §2.7). G-65 untouched (PL4-10). Any other G-xx a task meets: stop, log it under "Awaiting owner", skip the task (the overnight rule) and continue with independent tasks.
- **Not built:** the prototype scaffolding (44-78, 982-983, 1041-1276, 3013-3079; G-67, G-68); the PDF sheets (2708-2721); the insight card; Left to spend and its explain sheet; the Limits report and Plan hub; What changed, Regular bills, Drifting and Seasons screens; the payee screen; the multi-month Overview and every trend chart.
- **Visual tokens and copy:** colours from the prototype CSS blocks through `useTheme()` (the `hatch` token, `app/theme/tokens.ts:49`, for "Not recorded" bars); type tokens as FX-24 (Home hero `display`, report heroes `--type-hero`, stats `--type-stat`; no literal sizes); copy from the prototype unless design docs 32 or 33 or doc 30 §9 change it; every other line from the approved addendum. Decreases are neutral, not green (FX-22). Chart columns and calendar cells are at least 48 dp (FX-23). Column labels never use "k" (FX-13, P2-09).
- **Reload:** every report screen reloads when the `ServicesContext` write tick changes while it is focused, through `useReloadOnWrite` (`app/ServicesContext.tsx:350`), and on focus, as Home does today. No screen keeps a financial value across a write (doc 26 §12).
- **Errors:** reads throw only storage failures; a screen shows its Error state with Retry, never a blank. "Cannot compute" is a `dataState`, never a zero (doc 06 L5, doc 26 §8). No log line holds an amount, payee, note or label (doc 20 §3).
- **Masking** (D-05c, D-05e): rows mask as built (`isMaskedAmount`); totals stay visible. A drill list over private Received rows shows dots on the rows and the exact total in its header.
- **Real data:** the owner's phone holds real data. No schema change, no migration, no erase (MT-2 stands). Phase 4 writes nothing new.
- **Dependencies:** none new. Never `expo-updates`, `expo-dev-client`, `expo-constants`, analytics, crash reporting, ads or a network package. Read the docs of the installed version before any Expo, React Native or React Navigation API.
- **Test data and helpers:** seed `pf-tracker-v1`, anchor `2026-08-16`, `testClock(ANCHOR_TIMESTAMP)`, `seededIdGenerator(...)` (doc 23). Reuse `loadDataset(spec)`, the D-01, D-02, D-06, D-08, D-10 generators, `countingExecutor`, and the Phase 3 helpers (`acceptance.groupA.test.ts`: `rupees()`, `balance()`, `month()`, `invariantsHold()`). Every test that opens `node:sqlite` starts with `/** @jest-environment node */`, or `/// <reference types="node" />` for an RNTL test. Expected figures are literal paise or come from an independent manifest, never from the code under test.
- **UI tests** assert rendered text, roles, accessible labels, state changes, handlers and error states, never pixel values, hex colours or style class strings. They use real services over `openNodeSqliteDatabase(':memory:')` where possible.
- **Shared files owned by the main thread:** `src/domain/errors.ts`, `docs/build/PROGRESS.md`, `src/app/navigation/routes.ts` (Task 1 adds the types), `src/app/navigation/RootNavigator.tsx` (Task 25 registers the screens), `src/application/createServices.ts` (Task 8), `code/scripts/scan.js` (Task 1), and every entry in design doc 32 and `Requirements_Exceptions.md`. Agents never edit these files.
- **Git:** branch `feat/app-build`. Standing approval (docs/build/README.md "Task end", owner 2026-11-29): commit and push once `npm run check` is green and the reviewers approve. Ask the owner first for a package, an unresolved review finding, merging to `main`, the EAS build, or anything irreversible. A G-xx gap is logged and skipped (overnight rule), not asked mid-run. Subagents never commit or push.
- **Tracker** (docs/build/README.md): write ahead (`[~]`) before each step; `[x]` with fresh command output after.
- **Agents:** at most **4 agents run at once (owner, 2026-12-26), reviewers included**; an inline task counts as one. A group's reviews run after its workers return, in task order, in waves that keep the total at 4 or fewer. A dispatched task touches at most 3 source files (tests excluded). Dispatched workers run in their own git worktree (docs/build/README.md "Worktree agents"); the main thread applies each diff in task-number order and runs C1 on the result.
- **Phase 3 first.** Phase 4 starts after the Phase 3 tasks T22, T25 and T26 are committed (the `Outside` route and the account screens are shared with Task 25).

### Close-out steps (referenced by every task as C0-C4)

- **C0 (first step):** copy `docs/build/tasks/_TEMPLATE.md` to `docs/build/tasks/P4-Tnn.md`. Fill Goal, Done when, Files, Mode. Mark it `[~]`. The main thread sets Task, Status `[~]` and Next action in `docs/build/PROGRESS.md`. Before Task 1, the main thread replaces the "Phase 3 tasks" checklist in PROGRESS.md with a "Phase 4 tasks" checklist (the 26 titles below; Phase 3 keeps one summary line).
- **C1:** in `code/`, run `npm run check` (scans, typecheck, tests, perf gate). Expected: exit 0. Quote `Tests: N passed, N total` and the exit code in the task log. A changed read count in the perf gate is re-pinned on purpose, with old and new values in the log.
- **C2:** mark the steps `[x]` in the task log with the evidence. The main thread marks the task `[x]` in PROGRESS.md, adds a "Last verified state" line and sets Next action.
- **C3:** `git add` exactly the task's files plus its task log (the main thread adds PROGRESS.md). Dispatch the reviewers with the diff (risk level in the task header: normal = one combined reviewer, sonnet, high effort; high = a spec reviewer and a quality reviewer as separate agents, sonnet, high effort). Every reviewer checks the boundary rule "no money arithmetic outside `domain/`, none in SQL" by reading the diff. Fix confirmed findings; re-run C1.
- **C4:** on a green C1 and reviewer approval, the main thread runs `git commit -m "<message>" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"` and `git push`, and records the hash in the task log. If any "ask the owner" condition holds, it writes the proposed message under "Awaiting owner" in PROGRESS.md and stops instead.

### UI flow (global rule F9, for Tasks 5, 10, 11, 15-22, 26)

1. **Decide:** Task 5 writes the addendum with the `ui-ux-pro-max` skill (and the `dataviz` skill for the bars, columns and calendar only, as advice under the prototype). The prototype is the aesthetic authority (D-29); the addendum maps it and lists every new line and layout for gate G4.
2. **Build:** each screen task reads all three briefs and uses the `frontend-design` skill. It never re-decides direction.
3. **Polish:** Task 26 reviews every Phase 4 screen with `design-taste-frontend` (app-screen mode).
4. **Verify:** RNTL tests in every task; the owner's phone in Expo Go later. Playwright does not apply (no web build).

Load one design skill per phase. A screen task loads only `frontend-design`.

## Review Focus

1. **Every figure has one source and one drill.** A displayed figure is a `MetricResult` from `ReportService`. It carries a `DrillQuery` whose `drillTotal` equals it to the paise, or it is an exempt figure with an explanation and `drillQuery: null` (corrections, Kept, Kept %, the top-3 share). Pinned in Tasks 1, 8, 24.
2. **Level-2 rows sum to level 1.** "Every category" rows (with "Not recorded" last) sum to Money spent; Must-pay + Flexible + "Balance fixes" = Money spent (prototype 3362-3369); shown whole percents sum to 100 (INV-09, PL4-8). Pinned in Tasks 2, 8, 23, 24.
3. **No arithmetic outside the domain.** SQL-AGG and REPORT-ARITH fail the check; reviewers read the rest. Pinned in Task 1 and every task.
4. **Money back and corrections are classified once.** A `back` counts in its own date's period under its purchase's category and payee (doc 04 §4), whatever period the purchase is in; must-pay follows `isMustPay`. A from-side correction is Spent and "Not recorded"; an asset to-side correction is Received; an owed-less correction is in neither, but counts in the reliability drift and the qualifying-month drift (doc 04 §5; prototype 1597). Pinned in Tasks 2, 3, 4, 6.
5. **Comparisons are day-aligned, gated from one constant, and never fake.** The last-month comparison uses last month's days 1 to d (INV-17); corrections are left out of both sides (D-19a); every gate derives from `BASELINE_MONTHS`; "needs N" is never 0 (FX-34); no line shows at three or more qualifying months (EX-10). Pinned in Tasks 3, 15, 23.
6. **The three gaps stay closed.** No reliability surface renders while `RELIABILITY_RULE` is `null`; no trend, multi-month chip or net hero exists; no insight card exists. Pinned in Tasks 4, 15, 16, 17, 25.
7. **List = Home = R-01.** For every month, the Transactions list summary's Spent, Home's Spent (current month) and Overview's Money spent are equal (P1-14, PL4-9). Pinned in Tasks 8, 23.
8. **No screen is blank.** Each Phase 4 screen renders FirstUse, Empty, Partial, Complete, Loading and Error (doc 25 §7, T-70). Pinned in Tasks 1, 15-22, 25.

## File map

| Path (under `code/`) | Responsibility | Task |
|---|---|---|
| `src/domain/reports.ts` (new), `src/app/viewmodels/screenState.ts` (new), `src/app/navigation/routes.ts`, `scripts/scan.js` | Report contracts, `ARCHIVED_ONLY_ROWS_IN_REPORTS`; the sealed screen state; report route types; SQL-AGG and REPORT-ARITH | 1 |
| `src/domain/metrics/periodMetrics.ts` (new), `src/domain/metrics/shares.ts` (new) | M-04 to M-11, `isMustPay`, corrections lines, category nets, largest-remainder percents | 2 |
| `src/domain/periods.ts`, `src/domain/metrics/comparison.ts` (new) | Elapsed days, complete months; qualifying months, day-aligned last month, gates from `BASELINE_MONTHS` | 3 |
| `src/domain/metrics/reliability.ts` (new) | Reliability facts and the G-40 seam | 4 |
| `docs/build/design/phase-4-ui-brief.md` (new) | Addendum: prototype map, new copy, new layouts | 5 |
| `src/data/repositories/transactionRepository.ts`, `src/data/repositories/balanceCheckRepository.ts` | Lean report read; drill page filter (`scope`, `categoryIds`, range); checks by correction ids | 6 |
| `src/domain/metrics/revision.ts` (new), `src/application/revisionTracker.ts` (new) | Closed-period rule; session tracker over committed writes | 7 |
| `src/application/reportService.ts` (new), `src/application/createServices.ts` | `ReportService`; writer observer; wiring | 8 |
| `src/testfixtures/dataset.ts` | Manifest: Kept, Kept % parts, per-category spend, must-pay, top-3 parts | 9 |
| `src/app/format/percent.ts` (new) | `formatPercent` | 10 |
| `src/app/components/{CategoryBar,ExplanationSheet,RevisedChip}.tsx` (new) | Shared report parts | 11 |
| `src/testfixtures/d05.ts` (new) | D-05 freelancer, 18 months | 12 |
| `src/testfixtures/d09.ts` (new) | D-09 refund-heavy month | 13 |
| `src/testfixtures/d12.ts` (new) | D-12 gap then 40 backdated entries | 14 |
| `src/app/screens/home/HomeScreen.tsx`, `src/app/viewmodels/homeModel.ts`, `code/perf/addFlow.perf.tsx` | Spent this month, comparison, reliability slot, prompt; Home gate re-pin | 15 |
| `src/app/screens/reports/ReportsHubScreen.tsx` (new), `src/app/viewmodels/reportsHubModel.ts` (new) | S-15 | 16 |
| `src/app/screens/reports/OverviewScreen.tsx` (new), `src/app/viewmodels/overviewModel.ts` (new), `src/app/components/SpendCalendar.tsx` (new) | R-01 month view and calendar | 17 |
| `src/app/screens/reports/{WhereItGoesScreen,SplitScreen}.tsx` (new), `src/app/viewmodels/whereItGoesModel.ts` (new) | R-02 and the Must-pay / Flexible pages | 18 |
| `src/app/screens/reports/CategoryReportScreen.tsx` (new), `src/app/viewmodels/categoryReportModel.ts` (new), `src/app/components/MonthColumns.tsx` (new) | S-32 | 19 |
| `src/app/screens/reports/DrillListScreen.tsx` (new), `src/app/viewmodels/drillListModel.ts` (new) | The drill list | 20 |
| `src/app/screens/settings/{AboutScreen,LimitationsScreen}.tsx` (new), `src/app/screens/settings/SettingsScreen.tsx` | About (BD-36) | 21 |
| `src/app/screens/settings/{CategoriesScreen,CategoryEditorScreen}.tsx` | Month figures (3816-3817, 4119-4123) | 22 |
| `src/application/__tests__/acceptance.reports.test.ts` (new), `src/application/__tests__/acceptance.groupC.test.ts` (new), `src/testfixtures/__tests__/t93.test.ts` | T-33 to T-35, T-45 to T-47, T-50 to T-54, T-58, T-59, T-64, T-65, T-69, T-89, T-95, P1-14 | 23 |
| `src/application/__tests__/reportDrills.test.ts` (new), `code/perf/reports.perf.tsx` (new) | The "done when" property over six datasets; report read gate | 24 |
| `src/app/navigation/{RootNavigator,AppTabBar}.tsx`, `src/app/components/Icon.tsx`, `src/app/__tests__/screenStates.test.tsx` (new) | Reports tab and stacks; T-70, T-72, six states | 25 |
| `src/app/__tests__/a11y.test.tsx` | Phase 4 screens | 26 |

Tests live beside the code in `__tests__/` folders (scan tests in `code/scripts/__tests__/`).

## Order and parallel groups

Groups run in letter order. All tasks in one group start together and share no file. A group has at most 3 tasks; an inline task counts as one. High-risk inline tasks get both reviews before the next group starts.

**Gate G4.** UI Tasks 11 and 15-22 start only after the main thread approves the Task 5 addendum (PL4-13). Task 5 runs in Group C, so G4 is a main-thread step before Group E.

| Group | Tasks | Why they can run together (dependencies already met) |
|---|---|---|
| A | 1 (inline, alone) | The shared types and scan rules every later task meets |
| B | 2 ∥ 3 ∥ 4 | Period metrics vs periods and comparison vs reliability facts; all need 1 |
| C | 5 (inline) ∥ 6 ∥ 7 | The addendum (docs) vs repository reads (needs 1) vs revision rule and tracker (needs 1) |
| D | 8 (inline) ∥ 9 ∥ 10 | `ReportService` (needs 2, 3, 4, 6, 7) vs manifest metrics (independent arithmetic) vs the percent formatter |
| E | 11 ∥ 12 ∥ 13 | Shared components (needs 10, G4) vs D-05 vs D-09 (need 9) |
| F | 14 ∥ 15 ∥ 16 | D-12 (needs 9) vs Home vs hub (need 8, 11) |
| G | 17 ∥ 18 ∥ 19 | Overview vs R-02 and split pages vs category screen (all need 8, 11) |
| H | 20 ∥ 21 ∥ 22 | Drill list vs About vs category month figures (all need 8; 21 also needs 5) |
| I | 23 ∥ 24 | Acceptance vs drill property and perf gate (both need 8, 12-14) |
| J | 25 (inline, alone) | Register the tab and stacks once every screen exists (needs 15-22) |
| K | 26 (alone) | Polish and accessibility across Phase 4 screens |

## T-id coverage

| T-id | Task | Note |
|---|---|---|
| T-33 | 23, 24 | Spent → category → transactions sums at each level; the category-and-payee list filter sums exactly (Spec conflict 5, Needs owner 1). |
| T-34 | 23, 24 | Category figure = `drillTotal` = the sum of its drill rows, to the paise, over D-02. |
| T-35 | 23 | D-08 month: "Not recorded" last, no share, shown shares sum to 100 (also the carried D-08 item). |
| T-45, T-58 | 23 | D-05 zero-income months: Kept % `insufficient` with reason `noIncome`; Spent unaffected. |
| T-46 | 23 | D-09 refund month: Spent negative with its note; Kept % > 100 % with its line; shares `insufficient` (PL4-8). |
| T-47 | 2, 23 | Top-3 parts = top-3 sum and Spent − corrections. |
| T-50 to T-54 | 23 | Group C on D-01 and truncated D-02 loads (clock set per case). |
| T-59 | 23 | D-12 backdated entries in a new services instance mark exactly the touched closed periods. |
| T-64 (Kept) | 23 | D-08: from-side corrections lower Kept; the owed-less correction does not. |
| T-65 (shares) | 2, 23 | Corrections in no share. |
| T-69 (panel) | 8, 17, 23 | "Spent but not recorded" opens the panel ("found by a balance check" with each check date), not a list. |
| T-70 | 25 | Every Phase 4 screen non-blank on an empty database (D-01 before its first row). |
| T-72 | 25 | Back from each drill returns to the screen that opened it, not the tab root. |
| T-89 (report) | 23 | D-02: `start` rows in no report figure; Received excludes them. |
| T-95 (vs last month) | 3, 23 | A partial month compares with last month's days 1 to d only (INV-17). |

Not in Phase 4: T-44 (PL4-2); T-49, T-92 (PL4-3); T-55, T-56, the typical half of T-95 (PL4-4, EX-10); T-57, T-83 (G-40).

---

### Task 1: Report contracts, route types and two scan rules — inline (high risk) · Group A

**Files:**
- Create: `code/src/domain/reports.ts`, `code/src/app/viewmodels/screenState.ts`
- Modify: `code/src/app/navigation/routes.ts` (types only; no screen is registered), `code/scripts/scan.js`
- Test: `code/src/domain/__tests__/reports.test.ts`, `code/src/app/viewmodels/__tests__/screenState.test.ts`, `code/scripts/__tests__/scan.test.js`

**Error rules:** none.

**Interfaces:**

```ts
// domain/reports.ts (doc 25 §3 MetricsEngine result, doc 26 §8-§9; no platform type)
export type MonthKey = 'this' | 'last' | { readonly month: string };          // PeriodKey without 'all'
export type OverviewTimeline = 'month';                                        // G-30 seam (Awaiting owner 1)
/** PL4-9 (Awaiting owner 4): false = rows that touch only archived accounts are hidden, as in the Transactions list (P1-14, BD-54). */
export const ARCHIVED_ONLY_ROWS_IN_REPORTS = false;
export type InsufficientReason = 'noIncome' | 'noSpending' | 'noCategorised' | 'needMonths';
export type DataState = { kind: 'ok' } | { kind: 'insufficient'; reason: InsufficientReason } | { kind: 'suppressed' };
export type ExplainId = 'notRecordedOut' | 'notRecordedIn' | 'kept' | 'keptPct' | 'topThree';
export interface DrillQuery {
  range: PeriodRange;                       // inclusive dates: a period, or one day (calendar)
  scope: 'spent' | 'received';              // spent = isSpendRow; received = isIncomeRow (doc 06 L217)
  categoryIds?: readonly CategoryId[];      // the row's own, or the purchase's for a back; one id for a category row, the must-pay list for Must-pay
}
export interface MetricResult<V = Money> {
  value: V | null;                 // null unless dataState is ok: never a substitute (doc 26 §8)
  basis: 'spending' | 'money';
  period: PeriodRange;
  isEstimate: false;               // Phase 4 has no estimate (PL4-3); Phase 5 widens it
  dataState: DataState;
  drillQuery: DrillQuery | null;   // null only with an explain id (doc 08 §9)
  explain: ExplainId | null;
}
export interface Ratio { numerator: Money; denominator: Money; percent: number }   // percent: whole, from shares.ts
/** One row of a period read: only what the metrics need (Task 6 fills it). */
export interface ReportRow {
  id: TransactionId; kind: TransactionKind; amount: Money; date: IsoDate;
  fromAccountId: AccountId | null; toAccountId: AccountId | null;
  categoryId: CategoryId | null; payeeId: PayeeId | null; essential: boolean | null;
  backOfId: TransactionId | null; parentCategoryId: CategoryId | null; parentPayeeId: PayeeId | null;
}
export interface ExplanationPanel { id: ExplainId; period: PeriodRange; lines: { key: string; amount: Money | null; drillQuery: DrillQuery | null; date?: IsoDate }[]; dataState: DataState }
// `key` is a data key (a category id, 'received', 'spent'), never display copy; the view model maps it to copy.
```

```ts
// app/viewmodels/screenState.ts (doc 25 §7: an unhandled state is a compile error)
export type ScreenState<T> =
  | { kind: 'loading' } | { kind: 'firstUse' } | { kind: 'empty' }
  | { kind: 'partial'; data: T; unmet: InsufficientReason } | { kind: 'complete'; data: T }
  | { kind: 'error'; retry: () => void };
export function matchState<T, R>(s: ScreenState<T>, arms: { [K in ScreenState<T>['kind']]: (s: Extract<ScreenState<T>, { kind: K }>) => R }): R;
export const SKELETON_DELAY_MS = 300;   // doc 18 L67: a skeleton only after 300 ms
```

- `routes.ts`: `ReportRoutes = { Overview: { month: MonthKey }; WhereItGoes: { month: MonthKey }; Split: { month: MonthKey; essential: boolean }; CategoryReport: { month: MonthKey; categoryId: string }; DrillList: { query: DrillQuery; title: string }; TransactionDetail: { id: string } }`. `HomeStackParamList` gains the report routes (Home's Spent opens Overview on the Home stack, FX-14). `ReportsStackParamList = { ReportsHub: undefined } & ReportRoutes`. `SettingsStackParamList` gains `About: undefined; Limitations: undefined`. `RootTabParamList` gains `ReportsTab` (registered in Task 25). Every param stays serializable (`PeriodRange` is two strings).
- `scan.js`, two rules, both skipping test files like B-SQL:
  - **SQL-AGG:** a string literal under `src/` that matches `SQL_RE` (`scan.js:6`) and contains `SUM(`, `TOTAL(` or `AVG(` (case-insensitive, optional space before the parenthesis). Today none exists (grep of `code/src` for the three tokens, 2026-12-27: no match); `COUNT(` stays allowed (category usage counts, `categoryRepository.ts:140,160`), and `MIN(`/`MAX(` on dates stay allowed (Task 6).
  - **REPORT-ARITH:** in `src/application/reportService.ts` and `src/app/viewmodels/{homeModel,reportsHubModel,overviewModel,whereItGoesModel,categoryReportModel,drillListModel}.ts`, an import of `addMoney`, `subtractMoney`, `sumMoney`, `negateMoney` or `absMoney`. Today `homeModel.ts` imports only `isZero` (no violation).

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** `matchState` calls exactly the arm of each kind; the builders `okMetric(value, period, drill)` and `insufficientMetric(reason, period)` keep `value` null when not ok; a drill query survives `JSON.parse(JSON.stringify(q))` unchanged (navigation params); `scan.test.js`: a planted `src/data/x.ts` with `'SELECT SUM(amount_paise) FROM transactions'` fails with SQL-AGG; `'SELECT total (amount_paise) FROM t'` fails; `'SELECT COUNT(*) FROM t'` passes; a planted `src/application/reportService.ts` importing `addMoney` fails with REPORT-ARITH; the same import in `src/domain/x.ts` passes; the real tree passes.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest reports screenState scripts/__tests__/scan`. Expected: FAIL (modules and rules do not exist).
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command, then `cd code && npm run check`.
- [ ] **Step 5: C1-C3.** Stage the files and tests.
- [ ] **Step 6: C4.** Message: `Add report contracts, the screen state type, report route types and the SQL-AGG and REPORT-ARITH scan rules (Phase 4 T01, doc 25 §6-§7, doc 26 §8-§9)`.

---

### Task 2: Period metrics M-04 to M-11 and share rounding — dispatch (worker, sonnet, high) · Group B

**Files:**
- Create: `code/src/domain/metrics/periodMetrics.ts`, `code/src/domain/metrics/shares.ts`
- Test: `code/src/domain/metrics/__tests__/periodMetrics.test.ts`, `code/src/domain/metrics/__tests__/shares.test.ts`

**Error rules:** none.

**Interfaces:**

```ts
// periodMetrics.ts: pure; rows are ReportRow of one range; accounts give the class for isIncomeRow.
/** PL4-7 (Awaiting owner 5). Default: the flag of the row's category, or of its purchase's category for a back (prototype 3288-3289, 4027). */
export function isMustPay(row: ReportRow, categoriesById: ReadonlyMap<CategoryId, Category>): boolean;
export interface PeriodFigures {
  spent: Money;                 // M-04: out − back + from-side corrections (may be negative)
  received: Money;              // M-05: in + asset to-side corrections
  kept: Money;                  // M-06: received − spent
  keptPct: Ratio | null;        // M-07: null when received ≤ 0 (caller sets insufficient 'noIncome')
  notRecordedOut: Money;        // from-side corrections ("Spent but not recorded", 3348)
  notRecordedIn: Money;         // asset to-side corrections ("Received but not recorded", 3349)
  mustPay: Money;               // M-08: inCategoryMetrics rows where isMustPay
  flexible: Money;              // M-09: inCategoryMetrics rows where not isMustPay
  categories: CategoryNet[];    // inCategoryMetrics rows by category (own, or the purchase's), amount desc, tiebreak by id
  mustPayCategoryIds: CategoryId[];
  count: number;                // entries, start rows excluded
}
export interface CategoryNet { categoryId: CategoryId; amount: Money; mustPay: boolean }
export function periodFigures(rows: readonly ReportRow[], accounts: readonly Account[], categories: readonly Category[]): PeriodFigures;
export function dailySpent(rows: readonly ReportRow[], range: PeriodRange): { date: IsoDate; spent: Money }[]; // calendar, every day of the range
// shares.ts (PL4-8, INV-09, FX-45)
export interface Share { categoryId: CategoryId; amount: Money; percent: number }   // signed
export function categoryShares(categories: readonly CategoryNet[]): { shares: Share[]; denominator: Money } | null; // null when Σ amount ≤ 0
export function wholePercents(parts: readonly Money[]): number[];         // signed parts with a positive sum; largest remainder; sums to exactly 100
export function topThree(categories: readonly CategoryNet[]): Ratio | null; // top 3 by amount over the same denominator; null when it is ≤ 0
export function ratio(numerator: Money, denominator: Money): Ratio;       // denominator > 0; percent by integer rounding half up
export function widthRatios(amounts: readonly Money[]): number[];         // bar widths relative to the largest positive amount, 0 for ≤ 0 (prototype 4296-4303)
```

- Identities, asserted in tests: `mustPay + flexible + notRecordedOut === spent` and `Σ categories.amount + notRecordedOut === spent` (corrections carry `not_recorded`, which is never in `categories`). The share denominator equals `spent − notRecordedOut` (= M-04 − corrections, T-47).
- `ratio` and `wholePercents` use integer maths only (`numerator * 100` stays safe below ₹9×10¹¹); no float in a stored result. `widthRatios` returns plain numbers for layout, not money.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** a hand-made month: out 4,000 Food (category must-pay), out 1,000 Fun, back 500 of a Fun purchase bought last month (counts under Fun, flexible, doc 04 §4), from-side correction 300, asset to-side correction 200, owed-less correction 100, in 10,000, a move, a start row → spent 4,800, received 10,200, kept 5,400, notRecordedOut 300, notRecordedIn 200, mustPay 4,000, flexible 500, the owed-less row in no figure; both identities; an `out` row with `essential = false` in a must-pay category still counts as must-pay (the default predicate); zero income → `keptPct` null (T-45 shape); refunds above spend → spent negative and `keptPct.percent` > 100 (T-46 shape); T-47: top-3 = (a+b+c) / (spent − corrections); shares of 1/3 each → 34/33/33 summing to 100; a category with net −1,000 next to two of 3,000 → denominator 5,000, shares 60/60/−20 summing to 100; a period whose categories sum to ≤ 0 → `categoryShares` and `topThree` null; T-65: corrections in no share; `widthRatios` gives 0 for a negative amount.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest periodMetrics shares`. Expected: FAIL.
- [ ] **Step 3: Implement.** Use `money.ts` operations only.
- [ ] **Step 4: Run to verify they pass.** Same command.
- [ ] **Step 5: C1-C3.** Stage the files and tests.
- [ ] **Step 6: C4.** Message: `Add period metrics M-04 to M-11, the must-pay predicate and largest-remainder shares (Phase 4 T02, doc 06, INV-09)`.

---

### Task 3: Periods and the comparison line — dispatch (worker, sonnet, high) · Group B

**Files:**
- Modify: `code/src/domain/periods.ts`
- Create: `code/src/domain/metrics/comparison.ts`
- Test: `code/src/domain/__tests__/periods.test.ts`, `code/src/domain/metrics/__tests__/comparison.test.ts`

**Error rules:** none.

**Interfaces:**

```ts
// periods.ts additions (calendar maths only)
export function elapsedDays(range: PeriodRange, today: IsoDate): number;     // 1-based day of today in range; the full length once ended
export function daysInRange(range: PeriodRange): number;
export function completeMonthsBefore(today: IsoDate, monthStartDay: number, count: number, firstEntry: IsoDate | null): { month: string; range: PeriodRange }[];
// newest first; never the current period; never a period that starts before firstEntry's period, and never firstEntry's own period when firstEntry is after its start (FX-20)
export function monthKeyOf(range: PeriodRange): string;                       // 'YYYY-MM' of its start
// comparison.ts (doc 07 §2-§4, prototype 1592-1602, 4577-4584, INV-17, FX-34, PL4-4, EX-10)
export const BASELINE_MONTHS = 3;                                              // prototype 986, P1-30
export const LAST_MONTH_FROM = BASELINE_MONTHS - 1;                            // the first comparison needs this many qualifying months
export interface MonthQuality { entries: number; spent: Money; correctionTotal: Money }
// spent = M-04 of the month with corrections included (prototype spent(r), 1598); correctionTotal = every correction, owed-less included (1597)
export function isQualifyingMonth(q: MonthQuality): boolean;
// entries ≥ 10 AND spent > 0 AND correctionTotal × 100 ≤ spent × 15 (doc 07 §2; "no check" never disqualifies).
// A month with Spent ≤ 0 does not qualify (the prototype's `spent(r) || 1` would let it through; doc 07 §2 rationale: such a month is not a picture of behaviour).
export function baselineSpend(rows: readonly ReportRow[], start: IsoDate, end: IsoDate): Money; // out and back only (no corrections, D-19a; prototype 1564-1570)
export function dayAlignedEnd(range: PeriodRange, day: number): IsoDate;      // start + day − 1, clamped to the range end (prototype windowEnd 1571-1575)
export type SpendComparison =
  | { kind: 'needMonths'; monthsToGo: number }                               // LAST_MONTH_FROM − qualifying: 2 or 1, never 0
  | { kind: 'lastMonth'; difference: Money; day: number }                    // this month to day d − last month to day d
  | { kind: 'none' };                                                        // qualifying ≥ BASELINE_MONTHS: no sourced line until typical is built (EX-10)
export function spendComparison(i: { qualifying: number; thisToDate: Money; lastToSameDay: Money; day: number }): SpendComparison;
```

- The prototype also tests `canCompare()` (30 days of history, the G-40 "starting" trigger, 4578). It is left out on purpose: `LAST_MONTH_FROM` qualifying months are complete periods after a part first period (FX-20), so history is already over 30 days when the count reaches it, and the result is the same (Adversarial pass 3).
- Every gate reads `BASELINE_MONTHS` or `LAST_MONTH_FROM`; no literal 2 or 3 (FX-34).

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** `elapsedDays` on day 1, mid-period, after the end, and with start day 25 (D-15); `completeMonthsBefore` skips the current and the part first period (FX-20) and honours start day 25; `isQualifyingMonth` at 9 and 10 entries, at 15 % and 15.01 % drift, with an owed-less correction counted in the drift, and false for Spent 0 and for Spent −4,000 with 12 entries; `dayAlignedEnd` for day 31 in a 30-day month and February; T-95: this month to day 16 vs last month to day 16, never the full month; `spendComparison` for 0 qualifying (`monthsToGo` 2), 1 (`monthsToGo` 1), 2 (`lastMonth`), 3 and 6 (`none`); a test that changes `BASELINE_MONTHS` through a parameterised helper shows every gate moves with it.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest periods comparison`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command.
- [ ] **Step 5: C1-C3.** Stage the files and tests.
- [ ] **Step 6: C4.** Message: `Add qualifying months and the day-aligned last-month comparison with gates from BASELINE_MONTHS (Phase 4 T03, doc 07, INV-17, FX-34, EX-10)`.

---

### Task 4: Reliability facts behind the G-40 seam — dispatch (worker, sonnet, medium) · Group B

**Files:**
- Create: `code/src/domain/metrics/reliability.ts`
- Test: `code/src/domain/metrics/__tests__/reliability.test.ts`

**Error rules:** none.

**Interfaces:**

```ts
// reliability.ts (doc 07 §11, EX-04; G-40 seam)
export interface ReliabilityFacts { historyDays: number; recordedDays: number; elapsedDays: number; daysSinceLastEntry: number | null; correctionTotal: Money; periodSpent: Money }
export function reliabilityFacts(rows: readonly ReportRow[], firstEntry: IsoDate | null, lastEntry: IsoDate | null, range: PeriodRange, today: IsoDate): ReliabilityFacts;
export type ReliabilityState = 'starting' | 'gaps' | 'ok';
export interface ReliabilityRule { isStarting(f: ReliabilityFacts): boolean; hasGaps(f: ReliabilityFacts): boolean }
/** G-40 is undecided (design doc 31 G-40; Awaiting owner 3). Null: no reliability surface renders. */
export const RELIABILITY_RULE: ReliabilityRule | null = null;
export function reliabilityState(f: ReliabilityFacts, rule: ReliabilityRule | null = RELIABILITY_RULE): ReliabilityState | null; // EX-04 order
```

- `correctionTotal` sums **every** correction in the period, from, to and owed-less (doc 04 §5 note; prototype 1845). `historyDays` counts from the first non-start entry, inclusive (prototype 1850). `elapsedDays` comes from Task 3's `elapsedDays` only if Task 3 is merged first; otherwise the worker computes it from `range` and `today` with `time.ts` helpers and the main thread replaces it after both merge (they run in the same group).
- `reliabilityState` never invents thresholds: with a `null` rule it returns `null`.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** facts over a hand-made period (owed-less correction included in `correctionTotal`; start rows not counted in `recordedDays`; `daysSinceLastEntry` null with no entry); `reliabilityState` returns null with the default rule; with a stub rule whose both predicates are true it returns `starting` (EX-04 order), with only gaps `gaps`, with neither `ok`.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest reliability`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command.
- [ ] **Step 5: C1-C3.** Stage the files and tests.
- [ ] **Step 6: C4.** Message: `Add the reliability facts behind the G-40 seam (Phase 4 T04, doc 07 §11, EX-04)`.

---

### Task 5: Phase 4 UI brief addendum (decide phase) — inline · Group C

**Files:**
- Create: `docs/build/design/phase-4-ui-brief.md`

**Content (use the `ui-ux-pro-max` skill; `dataviz` as advice for bars, columns and the calendar; the prototype decides, the addendum maps):** the Phase 3 addendum's sections (method, rules, components and glyphs, routes and entry points, screens, conflicts, gaps, new copy, new design, not built, main-thread batch), for Phase 4 screens only. Every line cites a prototype line or a decision ID.
- **Rules Phase 4 adds:** money in heroes, rows and bars with `formatMoneyRow(x, 'none')`; percents with `formatPercent` (prototype `pct` 1317); "Not recorded" bars hatched with the `hatch` token, never empty (doc 31 screenshot 9 defect); decreases neutral (FX-22); bar widths from `widthRatios` (4296-4303); "So far" fill visible (FX-35); column and calendar targets ≥ 48 dp (FX-23); no "k" labels (FX-13, P2-09); every chart has a caption and a table alternative (doc 12 C-13, P1-22); the six states per screen (copy table below); every report screen reloads on the write tick.
- **Home** (102-170, 4655-4693): "Spent this month" block (137-146) opening Overview (4686); comparison lines: the reworded needs-months line (**NC4**, FX-34: it names the months to the first comparison, e.g. "Keep recording — a comparison with last month starts after 2 more complete months of recording"; never "0 more") and the last-month line (4580-4581); no line at 3+ qualifying months (EX-10); the reliability line (119) and the "Check a balance" prompt (121) behind the G-40 seam, copy from 1839, 1846, 1847; first use (163-168) with the Spent block showing its zero (inferred from the template; confirm the prototype renders it); FX-28 (no accounts: no Spent block either). No Left to spend (PL4-3), no insight (G-38).
- **Reports tab** glyph from the prototype tab bar; tab order Home, Transactions, Reports, Settings (doc 09; Plan joins in Phase 5).
- **Hub** (3144-3166, PL4-5): intro (3149); reliability banner or note (3151, seam); "Reports fill in as you record" banner when last month has no spending (3152); one "Reports" row "Overview" with "{amt} spent so far" (3137, no typical suffix); no PDF (BD-06), no closing note.
- **Overview month view** (3282-3379, PL4-12): hero "Spent so far in {Mon YYYY}" / "Spent in {Mon YYYY}" (3334-3336) with the comparison note in its last-month form (NC4, since 3335's note is the typical form) and no note at 3+ qualifying months; revised chip and note (BD-18; placement ND4); summary "The month so far" (3342-3350) with "Money received", "Money spent", "Kept" (subtitles 3346), "Spent but not recorded" and "Received but not recorded" (3348-3349; tap opens the panel, ND4); "Every category" bars (3358-3361) with "to day {n}", "{pct} of spending" (signed), hatched "Not recorded", the negative-category note (NC4), and the D-09 case with no shares (NC4: one line saying why); the PL4-6 row to "Where it goes" (NC4, ND4); "Must-pay and flexible" rows (3362-3369) opening the split pages; "Daily spending" calendar (3240-3273, 3371-3373, P1-23, Monday first, future days disabled). Left out (G-30): 3302-3326, 3329-3333, 3337-3339, 3351-3355, 3370 (the trend, also in the month view), 3275-3280. Empty (3357).
- **Where it goes** (3381-3410): chips from months with data (fixes 3391); hero "Top three categories in {Mon YYYY}" and its notes (3397), or "—" when top-3 is insufficient (3397 uses "—" for no categorised total); empty banner (3399); bars (3400) to the category screen; must-pay rows (3401-3406); footer note (3407).
- **Split pages** (4025-4033, PL4-7 default): hero, note, category bars "{pct} of all spending" opening the category screen (4031).
- **Category screen** (3533-3557, G-53): hero "{Category} in {Mon YYYY}"; no typical note (PL4-4; ND4); 6-month columns that change the period (labels without "k"); no limit section (PL4-2); "{n} transaction(s)" rows; empty copy (NC4, the prototype has none).
- **Drill list** (ND4): header with the scope sentence, the total and the count, composed like the list summary line (`transactionListModel.ts:174`, prototype 4339-4395); rows as `TransactionRow`; empty state.
- **Explanation panel C-30** (pattern 577-590, 2467-2482): definition, inputs, period, data state. Panels: "Spent but not recorded" (doc 08 §9 "₹700 was spent but not recorded — found on 12 March"; T-69), "Received but not recorded", "Kept", "Kept %", "Top three". All copy is NC4.
- **About and "What this cannot do"** (3909-3918, 4269-4280): seven rows (the loan row hidden, D-03c); row 7 in the D-05a wording of doc 11 S-19, not the prototype's (4278); row 5 with the count of complete months left (prototype `seasonsToGo`); the version line (NC4: the prototype's "Data format 3" does not match schema v1).
- **Category month figures** (3816-3817, 4119-4123): the list row amount and the editor's "This month" Spent row opening the category screen; no "A typical month" row (PL4-4).
- **States table:** for each screen, the copy of FirstUse, Empty, Partial, Error (doc 18 §2-§5 and prototype) and the Loading skeleton rule.
- **PC table** (prototype vs spec): Spec conflicts 6-11, 13, 16, 17, 19-21. **ND table:** PL4-6 row, panel layouts, drill list, revised chip placement, category screen without the typical note.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the addendum.** Number new copy NC4-1… and new layouts ND4-1….
- [ ] **Step 2: Review.** A reviewer subagent (sonnet, high) greps every cited line against the prototype and checks that nothing re-decides direction or touches G-30, G-38 or G-40, and that the needs-months line meets FX-34.
- [ ] **Step 3: Gate G4 (main thread, PL4-13).** The main thread reads the NC4/ND4 list and approves it under the owner's overnight authorisation, logs it in design doc 32 (next free BD number), lists every NC4 and ND4 item under "REVIEW WHEN AWAKE" in PROGRESS.md, and marks G4 passed.
- [ ] **Step 4: C1-C4.** No code: C1 is `npm run check` unchanged. Message: `Add the Phase 4 UI brief addendum (Phase 4 T05)`.

---

### Task 6: Lean report read and the drill filter — dispatch (worker, sonnet, high) · Group C

**Files:**
- Modify: `code/src/data/repositories/transactionRepository.ts`, `code/src/data/repositories/balanceCheckRepository.ts`
- Test: `code/src/data/repositories/__tests__/repositories.test.ts`, `code/src/data/repositories/__tests__/reportRead.test.ts` (new)

**Error rules:** none.

**Interfaces:**
- `reportRows(start: IsoDate, end: IsoDate, hideAccountIds: readonly AccountId[]): Promise<ReportRow[]>`: one statement per 500-row keyset chunk over `idx_tx_date`; `start` rows excluded; `hideAccountIds` uses the same clause as `buildPageQuery` (the caller passes the archived accounts when `ARCHIVED_ONLY_ROWS_IN_REPORTS` is false, PL4-9); columns `id, kind, amount_paise, date, from_account_id, to_account_id, category_id, payee_id, essential, back_of_id` plus the purchase's `category_id, payee_id` through `LEFT JOIN transactions p ON p.id = t.back_of_id`. Every amount through `paise()`; a bad row throws `RowDecodeError`. **No aggregate, no arithmetic in SQL** (SQL-AGG).
- `firstAndLastEntry(): Promise<{ first: IsoDate | null; last: IsoDate | null }>`: `MIN(date)`, `MAX(date)` over non-start rows (dates, not money).
- `TransactionPageFilter` gains `scope?: 'spent' | 'received'` and `categoryIds?: readonly CategoryId[]`. `scope: 'spent'` is the existing spend mirror (the `kind: 'out'` clause, `transactionRepository.ts:193`); `scope: 'received'` is the SQL mirror of `isIncomeRow`: `t.kind = 'in' OR (t.kind = 'correction' AND t.to_account_id IN (SELECT id FROM accounts WHERE class = 'asset'))`. `categoryIds` matches `t.category_id IN (…) OR p.category_id IN (…)` with bound placeholders. The Transactions screen never sets either (G-65).
- `balanceCheckRepository.findByResultingTransactions(ids: readonly TransactionId[]): Promise<BalanceCheck[]>` (chunked by 500), for the corrections panel.

- [ ] **Step 0: C0.** Main thread logs Spec conflict 12 (PL4-9) in design doc 32.
- [ ] **Step 1: Write the failing tests:** `reportRows` returns a back's purchase category and payee when the purchase is in an earlier month; rows that touch only a hidden account are left out and a move between a hidden and a listed account stays; start rows are not returned; a 1,200-row range reads in 3 statements; `scope: 'received'` lists `in` rows and an asset to-side correction but not an owed-less one; `scope: 'spent'` equals `kind: 'out'`; `categoryIds: [food, rent]` lists both categories' rows and the back of a Food purchase; `findByResultingTransactions` round-trip; the plan test: `reportRows` uses `idx_tx_date` (`EXPLAIN QUERY PLAN`).
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest repositories reportRead`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command, then `cd code && npm run check` (the add-flow perf pins must not change).
- [ ] **Step 5: C1-C3.** Stage the files and tests.
- [ ] **Step 6: C4.** Message: `Add the lean report read and drill scopes in the page filter (Phase 4 T06, doc 17 §5, PL4-9)`.

---

### Task 7: Revised periods: the rule and the session tracker — dispatch (worker, sonnet, medium) · Group C

**Files:**
- Create: `code/src/domain/metrics/revision.ts`, `code/src/application/revisionTracker.ts`
- Test: `code/src/domain/metrics/__tests__/revision.test.ts`, `code/src/application/__tests__/revisionTracker.test.ts`

**Error rules:** none.

**Interfaces:**

```ts
// domain/metrics/revision.ts (doc 04 §4, doc 15 §5 step 5, PL4-11)
export function closedPeriodStarts(dates: readonly IsoDate[], today: IsoDate, monthStartDay: number): IsoDate[]; // starts of the closed periods holding these dates, unique
/** The dates a committed plan revises: start rows never; an edit only when amount, date, kind, category, essential or an account changed. */
export function revisingDates(plan: { inserted: readonly Transaction[]; updated: readonly { before: Transaction; after: Transaction }[]; deleted: readonly Transaction[] }): IsoDate[];
// application/revisionTracker.ts
export interface RevisionTracker {
  observe(plan: WritePlan): Promise<void>;          // after commit; adds purchase dates for backs through the repository
  isRevised(range: PeriodRange): boolean;
}
export function createRevisionTracker(deps: { db: SqlExecutor; clock: Clock; monthStartDay: () => Promise<number> }): RevisionTracker;
export function observingWriter(writer: Writer, onCommit: (plan: WritePlan) => Promise<void>): Writer; // wraps every committing entry point; calls onCommit only after a commit
```

- Dates observed: from `revisingDates`, plus, for a `back` row among them, its purchase's date (doc 04 §4). Memory only; a new tracker starts empty (PL4-11, INV-14).
- The worker reads `data/writer.ts` and `application/undoService.ts` first and lists every committing entry point (run, the change-set apply that undo uses, any other) in the task log; `observingWriter` must cover each one (Adversarial pass 6).

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** `closedPeriodStarts` ignores the current period, groups two dates of one closed month, honours start day 25; `revisingDates`: a note-only edit and a time-only edit give none, an amount edit gives its date, a category edit gives its date, a date edit gives both dates, a deleted `start` row gives none; tracker: a back dated today on a purchase from last month marks last month only; an edit moving a row from June to July (both closed) marks both; a **note-only edit of a June row marks nothing**; a delete marks its month; **deleting an account whose only row is a June `start` row marks nothing**; an undo of an amount edit marks the same month; a write in the current period marks nothing; a failed write (validation error) marks nothing; a new tracker over the same database reports nothing revised.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest revision revisionTracker`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command.
- [ ] **Step 5: C1-C3.** Stage the files and tests.
- [ ] **Step 6: C4.** Message: `Mark closed periods revised for the session after each committed write (Phase 4 T07, doc 04 §4, doc 15 §5, BD-18)`.

---

### Task 8: `ReportService` — inline (high risk) · Group D

**Files:**
- Create: `code/src/application/reportService.ts`
- Modify: `code/src/application/createServices.ts` (wiring and `observingWriter`; main thread)
- Test: `code/src/application/__tests__/reports.test.ts`

**Error rules:** none.

**Interfaces:**

```ts
export interface HomeReport { spent: MetricResult; comparison: SpendComparison; reliability: ReliabilityState | null; promptCheck: boolean; period: PeriodRange }
export interface HubReport { overviewSpent: MetricResult; reliability: ReliabilityState | null; lastMonthHasSpending: boolean }
export interface CategoryRowView { categoryId: CategoryId; amount: MetricResult; share: number | null; widthRatio: number; mustPay: boolean }
export interface OverviewReport {
  period: PeriodRange; isCurrent: boolean; day: number; revised: boolean;
  spent: MetricResult; received: MetricResult; kept: MetricResult; keptPct: MetricResult<Ratio>;
  notRecordedOut: MetricResult; notRecordedIn: MetricResult;               // drillQuery null, explain set (doc 08 §9)
  comparison: SpendComparison | null;                                      // current period only
  categories: CategoryRowView[]; sharesState: DataState;                   // insufficient 'noCategorised' when the denominator is ≤ 0
  mustPay: MetricResult; flexible: MetricResult;                           // drill { scope 'spent', categoryIds }
  daily: { date: IsoDate; spent: MetricResult }[];
}
export interface WhereItGoesReport { period: PeriodRange; revised: boolean; topThree: MetricResult<Ratio>; topThreeIds: CategoryId[]; categories: CategoryRowView[]; mustPay: MetricResult; flexible: MetricResult; notRecordedOut: MetricResult; spent: MetricResult }
export interface SplitReport { period: PeriodRange; mustPay: boolean; total: MetricResult; categories: CategoryRowView[] }   // rows open CategoryReport (4031)
export interface CategoryReport { period: PeriodRange; revised: boolean; categoryId: CategoryId; spent: MetricResult; months: { month: string; spent: MetricResult }[]; rows: TransactionPage }
export interface ReportService {
  home(): Promise<HomeReport>;
  hub(): Promise<HubReport>;
  overview(month: MonthKey): Promise<OverviewReport>;
  whereItGoes(month: MonthKey): Promise<WhereItGoesReport>;
  split(month: MonthKey, mustPay: boolean): Promise<SplitReport>;
  category(month: MonthKey, categoryId: CategoryId): Promise<CategoryReport | null>;
  categoryTotals(month: MonthKey): Promise<ReadonlyMap<CategoryId, Money>>;   // Task 22
  monthsWithData(): Promise<string[]>;                                        // R-02 chips, newest first
  completeMonths(): Promise<number>;                                          // About row 5
  explain(id: ExplainId, month: MonthKey): Promise<ExplanationPanel>;
  drillDown(query: DrillQuery, cursor?: TransactionCursor): Promise<TransactionPage>;
  drillTotal(query: DrillQuery): Promise<MetricResult>;
  noteHomePrompt(accountIds: readonly AccountId[]): void;                     // session record for T-68
}
```

- **One read per report.** Each method reads `reportRows` once for the widest range it needs (Home: the start of the sixth complete month before today to today, for the current month, last month to day d and the qualifying count), with `hideAccountIds` = the archived accounts unless `ARCHIVED_ONLY_ROWS_IN_REPORTS` (PL4-9), then slices by range in the domain. `drillDown` uses `queryPage` with `{ start, end, scope, categoryIds, hideAccountIds }` (the same archived rule); `drillTotal` scans the same filter and calls `periodFigures` (spent or received by scope).
- **No arithmetic here** (doc 25 §6; REPORT-ARITH): every number comes from Task 2, 3 or 4 functions. The service only picks ranges, builds `DrillQuery` objects, and sets `dataState` (`insufficient 'noIncome'` when `keptPct` is null; `'noSpending'` when there are no spend rows; `'noCategorised'` for shares and top-3 when the denominator is ≤ 0, PL4-8).
- **Must-pay** (PL4-7): `mustPay.drillQuery = { scope: 'spent', categoryIds: mustPayCategoryIds }`; `flexible` drills by the other categories with spending. Split rows are whole categories and open `CategoryReport`.
- **Exempt figures:** `notRecordedOut` and `notRecordedIn` carry `explain` and `drillQuery: null` (T-69); `kept`, `keptPct` and `topThree` carry `explain`, and each panel line carries its own drill. The corrections panel lists every correction of the period with its check's `checkedAt` date (`findByResultingTransactions`); a correction whose check was reverted shows no date.
- **Revised:** `revised = tracker.isRevised(period)` for past periods only.
- **Reliability (G-40 seam):** `home()` and `hub()` compute `reliabilityFacts` and call `reliabilityState(facts)`; with the default rule the result is `null`. `promptCheck` is true only when the state is `gaps` **and** at least one active asset account passes `balanceChecks.mayPrompt(id, lastPromptOn)` with the session record that `noteHomePrompt` keeps (T-68 surface). `createReportService(deps, { reliabilityRule? })` lets a test inject a stub rule; production passes none.
- `createServices`: wraps the writer with `observingWriter(writer, tracker.observe)` **outside** any injected writer (the T-86 wrapper keeps working), and adds `AppServices.reports`.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests** (`open(clock)`-style helpers, literal paise):
  - Overview of a hand-made month equals the Task 2 identities; `categories` rows plus `notRecordedOut` sum to `spent`; for every `MetricResult` with a `drillQuery`, `drillTotal(q).value` equals it and the sum of every `drillDown` page's rows (through `periodFigures`) equals it;
  - a back in August of a July purchase counts in August's Food, and in August's must-pay when Food is a must-pay category;
  - **P1-14:** with an archived account that spent in August and later moved its remainder and archived, `transactionQuery.summary({ period: { month: '2026-08' } }).spent` = `overview({ month: '2026-08' }).spent.value` = `drillTotal(spent drill).value`; with `ARCHIVED_ONLY_ROWS_IN_REPORTS` flipped through the test seam, the report and the drill include the row and still agree with each other;
  - `notRecordedOut` has `drillQuery` null and `explain 'notRecordedOut'`; its panel names the check date (T-69);
  - zero income → `keptPct.dataState` `insufficient 'noIncome'`, `value` null (T-45 shape); a month whose categories net ≤ 0 → `sharesState` `insufficient 'noCategorised'` and `topThree` insufficient;
  - `home().comparison`: `needMonths` with `monthsToGo` 2 on a fresh database; `lastMonth` with two qualifying months, day-aligned (T-95 shape); `none` with three;
  - reliability: `home().reliability` null with the default rule; with an injected rule returning gaps, `promptCheck` true, then false after `noteHomePrompt` for every account the same day, true again the next day;
  - revised: a back recorded today on a July purchase → `overview({ month: '2026-07' }).revised` true; a new services instance → false;
  - `whereItGoes` top-3 parts equal Task 2 `topThree`; `split(m, true)` rows sum to `mustPay` and each is a whole category;
  - `category(m, food).spent` equals the Overview Food row; `months` holds six entries ending with `m`.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest application/__tests__/reports`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command, then `cd code && npm run check`.
- [ ] **Step 5: C1-C3.** Stage the files and test.
- [ ] **Step 6: C4.** Message: `Add ReportService: one read per report, a drill or an explanation on every figure (Phase 4 T08, doc 25 §6, doc 26 §9)`.

---

### Task 9: Manifest metrics (doc 23 requirement 3) — dispatch (worker, sonnet, medium) · Group D

**Files:**
- Modify: `code/src/testfixtures/dataset.ts`
- Test: `code/src/testfixtures/__tests__/manifest.test.ts` (new); every existing dataset test unchanged

**Error rules:** none.

**Interfaces:**
- `Manifest` gains, per calendar month, from the generated rows only (its own integer sums; no import from `domain/metrics`): `keptByMonth`, `keptPctPartsByMonth` (`{ received, kept }`; the test divides), `spentByCategoryByMonth` (category name → net, backs under the purchase's category), `mustPayByMonth`, `flexibleByMonth` (by each category's default flag from the spec's category list, BD-20, matching the PL4-7 default), `topThreeByMonth` (`{ topThree, denominator }` with the PL4-8 denominator, `null` when it is ≤ 0). Typical is not published until M-17 is built (EX-10; stated in the file header).

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** a hand-made spec of 8 rows gives the literal figures; for D-02, D-06, D-08 and D-10: `Σ spentByCategoryByMonth[m] + notRecordedByMonth[m] = spentByMonth[m]` and `mustPay + flexible + notRecorded = spent` per month; dump hashes unchanged (`t93`).
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest manifest`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Run: `cd code && npx jest testfixtures`. Every `*_DUMP_SHA256` unchanged.
- [ ] **Step 5: C1-C3.** Stage the files and tests.
- [ ] **Step 6: C4.** Message: `Publish Kept, Kept %, category, must-pay and top-3 figures in dataset manifests (Phase 4 T09, doc 23 requirement 3)`.

---

### Task 10: Percent formatter — dispatch (worker, sonnet, low) · Group D

**Files:**
- Create: `code/src/app/format/percent.ts`
- Test: `code/src/app/format/__tests__/percent.test.ts`

**Interfaces:**
- `formatPercent(p: number): string` → "34%", "−20%" (U+2212 minus, as the money formatter's sign convention; the worker checks `app/format/money.ts`), "100%". It accepts whole numbers only and throws on a non-integer (the domain rounds). The only place a percent sign is added; reviewers reject a `%` in any other app file.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** 0, 34, 100, 137 (T-46 shape), −20, and a throw for 33.5.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest percent`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command.
- [ ] **Step 5: C1-C3.** Stage the files and tests.
- [ ] **Step 6: C4.** Message: `Add the percent formatter (Phase 4 T10, doc 25 §7)`.

---

### Task 11: Shared report components — dispatch (worker, sonnet, high) · Group E · gate G4

**Files:**
- Create: `code/src/app/components/CategoryBar.tsx`, `code/src/app/components/ExplanationSheet.tsx`, `code/src/app/components/RevisedChip.tsx`
- Test: `code/src/app/components/__tests__/reportParts.test.tsx`

**Interfaces:**
- `<CategoryBar name sub amountText widthRatio hatched onPress? accessibilityLabel />`: the bar row of 283-301 and 4296-4303; `widthRatio` comes from the report (`widthRatios`, never computed in the component); hatched variant for "Not recorded" (brief); a row with `onPress` has role `button`; without it, plain text (P2-08).
- `<ExplanationSheet visible panel onClose onDrill />` on `BottomSheet`: title, definition, input lines (each with a drill when it has one), period, data state (C-30, 577-590).
- `<RevisedChip onPress />`: the chip "Revised" (BD-18); pressing it shows the note in an `InlineAlert`.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** a bar announces name, amount and share; a hatched bar's label says "found by a balance check" (brief copy); a bar without `onPress` exposes no button; the sheet renders each line and calls `onDrill` with its query; the chip reveals the BD-18 note.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest reportParts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command.
- [ ] **Step 5: C1-C3.** Stage the files and tests.
- [ ] **Step 6: C4.** Message: `Add the category bar, explanation sheet and revised chip (Phase 4 T11, C-13, C-30, BD-18)`.

---

### Task 12: D-05 freelancer, 18 months — dispatch (worker, sonnet, medium) · Group E

**Files:**
- Create: `code/src/testfixtures/d05.ts`
- Test: `code/src/testfixtures/__tests__/d05.test.ts`

**Interfaces:**
- `buildD05(seed = DATASET_SEED): DatasetSpec`, written like `d02.ts`. Accounts Bank and Cash. 18 months ending 2026-07 (dates ≤ the anchor). Income 1-3 times a month at ₹0-₹2,40,000 with a coefficient of variation above 0.5, and exactly two months with no income (doc 23 D-05); steady spending.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** shape (18 months; two zero-income months named in the manifest; CV > 0.5 over the monthly income, computed in the test from the manifest); reconciliation: per month, `reports.overview` Spent and Received equal the manifest; T-86 form; two builds give identical dumps.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest d05`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command. Record the dump hash in the task log (Task 23 pins it).
- [ ] **Step 5: C1-C3.** Stage the files.
- [ ] **Step 6: C4.** Message: `Add the D-05 irregular-income dataset (Phase 4 T12, doc 23 D-05)`.

---

### Task 13: D-09 refund-heavy month — dispatch (worker, sonnet, medium) · Group E

**Files:**
- Create: `code/src/testfixtures/d09.ts`
- Test: `code/src/testfixtures/__tests__/d09.test.ts`

**Interfaces:**
- `buildD09(seed = DATASET_SEED): DatasetSpec` starts from `buildD02(seed)` and changes **only 2026-07** (doc 23 D-09: "D-02 plus one month with ₹42,000 of refunds against ₹38,000 of spending"). D-02 spends about ₹58,000 a month (doc 23 L20), so the month is rebuilt:
  - drop every D-02 row dated in 2026-07 of kind `out` or `back`, and every `back` row anywhere that names a dropped purchase;
  - add July purchases totalling exactly ₹38,000 from a second PRNG stream (`rngFromSeed(seed + ':d09')`), so D-02's own rows, IDs and `D02_DUMP_SHA256` are untouched (`buildD02` itself is not edited);
  - add July money back totalling exactly ₹42,000. Each refund is at most what is left on its purchase (INV-11), and July's purchases cap their refunds at ₹38,000, so **at least ₹4,000 of the refunds hang on purchases from earlier months** (June or before, dated on or after their purchase, BD-03; D-23 accounts);
  - July keeps D-02's income and moves; no correction in July.
  The result: July Spent = 38,000 − 42,000 = −₹4,000 (doc 23 "Spent is negative for that month").

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** July `out` rows sum to 3,800,000 paise and July `back` rows to 4,200,000; the July backs on earlier purchases sum to at least 400,000; every purchase's refunds stay within its amount (INV-11); July Spent = −400,000 in the manifest and in `reports.overview({ month: '2026-07' })`; Kept % > 100 % from the manifest parts; July shares `insufficient` (PL4-8); every other month equals D-02's manifest; `D02_DUMP_SHA256` unchanged; T-86 form; identical D-09 dumps on two builds.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest d09`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command. Record the dump hash.
- [ ] **Step 5: C1-C3.** Stage the files.
- [ ] **Step 6: C4.** Message: `Add the D-09 refund-heavy dataset (Phase 4 T13, doc 23 D-09)`.

---

### Task 14: D-12 gap then 40 backdated entries — dispatch (worker, sonnet, medium) · Group F

**Files:**
- Create: `code/src/testfixtures/d12.ts`
- Test: `code/src/testfixtures/__tests__/d12.test.ts`

**Interfaces:**
- `buildD12(seed = DATASET_SEED): { base: DatasetSpec; backdated: GeneratedTransaction[] }`. `base` = D-02 with no entries from 2026-06-20 to 2026-07-10 (a 3-week gap). `backdated` = 40 entries dated inside the gap and earlier closed months, written on 2026-08-16 (doc 23 D-12; Spec conflict 14). The loader writes `base`; the test writes `backdated` through the services in a **new** services instance (a new session).

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** the gap holds no base entry; the 40 entries land in the gap and in at least two closed months; after writing them, the manifest Spent of each touched month equals `reports.overview` Spent; T-86 form; identical dumps of `base` on two builds.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest d12`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command. Record the dump hash of `base`.
- [ ] **Step 5: C1-C3.** Stage the files.
- [ ] **Step 6: C4.** Message: `Add the D-12 gap-and-catch-up dataset (Phase 4 T14, doc 23 D-12)`.

---

### Task 15: Home: Spent this month, comparison, reliability slot, prompt — dispatch (worker, sonnet, high) · Group F · gate G4

**Files:**
- Modify: `code/src/app/screens/home/HomeScreen.tsx`, `code/src/app/viewmodels/homeModel.ts`, `code/perf/addFlow.perf.tsx` (the Home gate re-pin only)
- Test: `code/src/app/screens/home/__tests__/HomeScreen.test.tsx`, `code/src/app/viewmodels/__tests__/homeModel.test.ts`

**Interfaces:**
- `HomeInput` gains `report: HomeReport`. The model adds `spentLine`, `spentLabel` ("Spent this month, ₹X. Opens the month."), `comparisonLine: string | null` (the needs-months line from NC4, the last-month line, or null for `none`), `reliabilityLine: string | null` and `showCheckPrompt: boolean` (both null/false while `RELIABILITY_RULE` is null).
- The Spent block (137-146) opens `Overview { month: 'this' }` on the Home stack (FX-14). The prompt (121) opens Accounts (1855) and calls `reports.noteHomePrompt` for the accounts it covered. No Left to spend (PL4-3), no insight (G-38).
- States: no accounts (FX-28: no Spent block), first use (the brief), ready. Loading and Error through `ScreenState`. Home keeps its focus and `useReloadOnWrite` reloads and adds `reports.home()` to them.
- The Home perf gate (`addFlow.perf.tsx:283-290`) now also counts the `reportRows` read: re-pin statements, rows and cells at 1k and 10k on purpose, with old and new values in the log, and keep "exactly one balance-input read".

- [ ] **Step 0: C0.** Main thread logs Spec conflict 3 in design doc 32.
- [ ] **Step 1: Write the failing tests:** Spent shows the month's figure and opens Overview; on a fresh database the comparison is the NC4 needs-months line with "2 more complete months" (FX-34: never "3", never "0"); with one qualifying month it says "1 more complete month"; with two qualifying months (D-02 truncated) the last-month line; with three or more, no comparison line (EX-10); no reliability text and no "Check a balance" with the production rule; with a services instance built with a stub rule (gaps): the line "A few things may be missing — check your balance?" and the prompt show, pressing it opens Accounts, and the prompt is gone on the next load the same day; no accounts → no Spent block; Money available stays one accessible label (S-01); a save from the add sheet updates Spent without leaving Home (write tick).
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest HomeScreen homeModel`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command, then `cd code && npm run check`.
- [ ] **Step 5: C1-C3.** Stage the files and tests.
- [ ] **Step 6: C4.** Message: `Show Spent this month with its comparison on Home; reliability behind the G-40 seam (Phase 4 T15, S-01, BD-38, FX-34, EX-10)`.

---

### Task 16: Reports hub (S-15) — dispatch (worker, sonnet, medium) · Group F · gate G4

**Files:**
- Create: `code/src/app/screens/reports/ReportsHubScreen.tsx`, `code/src/app/viewmodels/reportsHubModel.ts`
- Test: `code/src/app/screens/reports/__tests__/ReportsHub.test.tsx`

**Interfaces:**
- Layout per PL4-5 and the brief: intro (3149); reliability banner with "Check a balance" (gaps) or the note (other states), nothing while the state is null; "Reports fill in as you record" banner when `lastMonthHasSpending` is false (3152); section "Reports" with one row "Overview", subtitle "{amt} spent so far" (3137), opening `Overview { month: 'this' }`. Rows are never disabled (C-31).
- Reloads on focus and on the write tick (`useReloadOnWrite`).
- States: first use (doc 18 §2 "Add a few expenses to get started." or the brief's prototype line), Loading, Error.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** intro and the Overview row with the month's Spent; the banner shows on a database with no last-month spending and not on D-02; no reliability text with the production rule; with a stub rule: banner for gaps, note for ok; no PDF button; the row opens Overview; a write while the hub is focused updates the subtitle.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest ReportsHub`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command.
- [ ] **Step 5: C1-C3.** Stage the files and test.
- [ ] **Step 6: C4.** Message: `Add the Reports hub with the Overview row (Phase 4 T16, S-15, C-31, PL4-5)`.

---

### Task 17: Overview month view (R-01) and the daily calendar — dispatch (worker, sonnet, high) · Group G · gate G4

**Files:**
- Create: `code/src/app/screens/reports/OverviewScreen.tsx`, `code/src/app/viewmodels/overviewModel.ts`, `code/src/app/components/SpendCalendar.tsx`
- Test: `code/src/app/screens/reports/__tests__/Overview.test.tsx`, `code/src/app/viewmodels/__tests__/overviewModel.test.ts`

**Interfaces:**
- Route `Overview { month }` (PL4-12). The model maps `OverviewReport` to strings and drill targets only. Sections in prototype order (brief): hero and comparison note (none at 3+ qualifying months); revised chip (past month); summary rows ("Money received" → `DrillList` scope received; "Money spent" → `DrillList` scope spent; "Kept" → panel; the two "not recorded" rows → panel); "Every category" (bars to `CategoryReport`, signed shares, "Not recorded" last and hatched → panel; negative-category note; the no-shares line when `sharesState` is insufficient); the PL4-6 row to `WhereItGoes { month }`; "Must-pay and flexible" rows → `Split`; "Daily spending" (`SpendCalendar`: Monday first, future days disabled, each day a ≥ 48 dp target with its accessible label "{d Mon}: {amt} spent" / "nothing spent"; a day with spending opens `DrillList` for that day; a "View as table" alternative, C-13).
- **G-30 seam:** no period chip row and no trend; the screen keeps empty `OverviewTimelineSlot` and `OverviewTrendSlot`, and the model accepts `OverviewTimeline = 'month'` only.
- Reloads on focus and on the write tick (`useReloadOnWrite`).
- States: first use, Empty (3357, "Record something"), Partial (no income: Kept % line per the brief), Complete, Loading, Error.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** on D-02 July: hero, summary rows and category rows match `reports.overview`; category row amounts and "Not recorded" sum to Money spent (through the model's raw values); "Spent but not recorded" opens the panel, not a list (T-69); "Money spent" navigates to `DrillList` with scope spent; the PL4-6 row navigates to Where it goes; the calendar disables future days and a day opens its drill; no element offers "Last 3 Months", "1 Year", "All Time", "Income vs expense trend" or "Each point is one day" (G-30, prototype 3370); a revised past month shows the chip; a negative category shows its note and a negative share; on D-09 July the category section shows the no-shares line; a write while focused reloads; each state renders non-blank.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest Overview overviewModel`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command.
- [ ] **Step 5: C1-C3.** Stage the files and tests.
- [ ] **Step 6: C4.** Message: `Add the Overview month view with drills, panels and the daily calendar (Phase 4 T17, R-01, Q-1, T-69; G-30 seam)`.

---

### Task 18: Where it goes (R-02) and the Must-pay / Flexible pages — dispatch (worker, sonnet, high) · Group G · gate G4

**Files:**
- Create: `code/src/app/screens/reports/WhereItGoesScreen.tsx`, `code/src/app/screens/reports/SplitScreen.tsx`, `code/src/app/viewmodels/whereItGoesModel.ts`
- Test: `code/src/app/screens/reports/__tests__/WhereItGoes.test.tsx`

**Interfaces:**
- R-02 (3381-3410): month chips from `monthsWithData` (fixes 3391); hero "Top three categories in {Mon YYYY}" with the top-3 percent and its note (3397), or "—" when insufficient → panel `topThree`; empty banner (3399); "Every category" bars → `CategoryReport`; must-pay rows → `Split`; footer note (3407); revised chip.
- Split page (4025-4033, PL4-7 default): hero "Must-pay in {Mon}" / "Flexible in {Mon}" and note; category bars "{pct} of all spending" (share of categorised spending); a row opens `CategoryReport` (4031).
- Both reload on focus and on the write tick (`useReloadOnWrite`).

- [ ] **Step 0: C0.** Main thread logs Spec conflict 7 in design doc 32.
- [ ] **Step 1: Write the failing tests:** on D-02: chips list months with data, newest first, and switch the report; the hero percent equals the Task 2 top-3 percent; the panel lists the three categories, each with its drill; split rows sum to the must-pay figure and each opens the category screen; on D-09 July the hero shows "—"; a month with no spending shows the empty banner; no stacked bar and no toggle (G-54).
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest WhereItGoes`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command.
- [ ] **Step 5: C1-C3.** Stage the files and test.
- [ ] **Step 6: C4.** Message: `Add Where it goes and the Must-pay and Flexible pages (Phase 4 T18, R-02, G-54, PL4-7)`.

---

### Task 19: Category drill-down (S-32) — dispatch (worker, sonnet, medium) · Group G · gate G4

**Files:**
- Create: `code/src/app/screens/reports/CategoryReportScreen.tsx`, `code/src/app/viewmodels/categoryReportModel.ts`, `code/src/app/components/MonthColumns.tsx`
- Test: `code/src/app/screens/reports/__tests__/CategoryReport.test.tsx`

**Interfaces:**
- Prototype 3533-3557 (G-53, Q-11): hero "{Category} in {Mon YYYY}" (no typical note, PL4-4); revised chip; `MonthColumns` (six months, ≥ 48 dp, labels are month names, amounts in the accessible label and a table alternative; FX-13, FX-23); tapping a column replaces the route params with that month (`navigation.setParams`, so Back still returns to the origin, T-72); "{n} transaction(s)" rows from `CategoryReport.rows` with "Load more" through `drillDown` and its cursor; a row opens `TransactionDetail`. No limit section (PL4-2), no payee level (G-53).
- Reloads on focus and on the write tick (`useReloadOnWrite`).

- [ ] **Step 0: C0.** Main thread logs Spec conflict 5 in design doc 32.
- [ ] **Step 1: Write the failing tests:** T-34 shape on D-02: the hero equals the sum of every listed row (all pages); a back of a June purchase listed in July appears under its purchase's category; a column tap shows that month without pushing a screen; the empty state for a month with no rows; no "k" in any label.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest CategoryReport`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command.
- [ ] **Step 5: C1-C3.** Stage the files and test.
- [ ] **Step 6: C4.** Message: `Add the category drill-down with month columns and its transactions (Phase 4 T19, S-32, G-53, T-34)`.

---

### Task 20: The drill list — dispatch (worker, sonnet, medium) · Group H · gate G4

**Files:**
- Create: `code/src/app/screens/reports/DrillListScreen.tsx`, `code/src/app/viewmodels/drillListModel.ts`
- Test: `code/src/app/screens/reports/__tests__/DrillList.test.tsx`

**Interfaces:**
- Route `DrillList { query, title }` (PL4-10). Header: title, the scope sentence and "{n} transactions · ₹X" from `drillTotal` (brief), then pages from `drillDown` with `TransactionRow` and `buildRowModel` (masking as built), "Load more", empty state. A row opens `TransactionDetail` on the same stack.
- The page-append merge keeps `payeeNames`, `parentOf` and `refunds` (the Phase 3 Group C deferral, `TransactionsScreen.tsx` ~190).
- Reloads on focus and on the write tick (`useReloadOnWrite`); a reload restarts at page 1.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** the header total equals `drillTotal`; 120 rows load in three pages and their sum (through `periodFigures`) equals the header; a private account's Received rows show dots while the header total stays exact (D-05e); a back row titles by its purchase (Phase 3 T24 behaviour); deleting a listed row from its detail and coming back shows the new total; empty state.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest DrillList`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command.
- [ ] **Step 5: C1-C3.** Stage the files and test.
- [ ] **Step 6: C4.** Message: `Add the report drill list (Phase 4 T20, doc 08 §9, FX-01, PL4-10)`.

---

### Task 21: About and "What this cannot do" — dispatch (worker, sonnet, medium) · Group H · gate G4

**Files:**
- Create: `code/src/app/screens/settings/AboutScreen.tsx`, `code/src/app/screens/settings/LimitationsScreen.tsx`
- Modify: `code/src/app/screens/settings/SettingsScreen.tsx` (one row; mechanical)
- Test: `code/src/app/screens/settings/__tests__/About.test.tsx`

**Interfaces:**
- About (3909-3918): intro, "Principles" rows, "What this cannot do" button, the version line (brief NC4). Limitations (4269-4280, doc 11 S-19): seven rows (loan row hidden, D-03c); row 5 "No seasons or year-on-year yet" only while `reports.completeMonths()` < 24, with "N to go"; row 7 in the doc 11 S-19 (D-05a) wording.
- Settings gains the "About" row in the App group (BD-36). The main thread registers `About` and `Limitations` in Task 25.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** the About row opens About; the button opens the list; seven rows, no loan row; row 5 shows "22 to go" with 2 complete months and is absent at 24; row 7 has the D-05a text.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest About`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command.
- [ ] **Step 5: C1-C3.** Stage the files and test.
- [ ] **Step 6: C4.** Message: `Add About and the known-limitations list (Phase 4 T21, BD-36, S-19)`.

---

### Task 22: Category month figures in Settings — dispatch (worker, sonnet, medium) · Group H · gate G4

**Files:**
- Modify: `code/src/app/screens/settings/CategoriesScreen.tsx`, `code/src/app/screens/settings/CategoryEditorScreen.tsx` (the worker confirms the exact file names in `src/app/screens/settings/` first)
- Test: their existing tests

**Interfaces:**
- Categories list (3816-3817): a spending category row's right side shows this month's spent from `reports.categoryTotals('this')` instead of the usage count (Phase 2 brief :594 deferred this); income rows show nothing (prototype `amount: ''`).
- Category editor (4119-4123): a "This month" section with "Spent" and its amount, opening `CategoryReport { month: 'this' }`. No "A typical month" row (PL4-4).
- Both reload on the write tick, as they do for their other data.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** a brownfield flip: the current test that expects "N transactions" now expects the month's amount for a spending row and nothing for an income row; the editor shows "Spent" with the amount and opens the category screen.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest Categories CategoryEditor`. Expected: FAIL on the flipped assertions.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command.
- [ ] **Step 5: C1-C3.** Stage the files and tests.
- [ ] **Step 6: C4.** Message: `Show each category's month figure in Settings (Phase 4 T22, prototype 3816, 4121)`.

---

### Task 23: Reports acceptance and Group C — dispatch (worker, sonnet, high) · Group I

**Files:**
- Create: `code/src/application/__tests__/acceptance.reports.test.ts`, `code/src/application/__tests__/acceptance.groupC.test.ts`
- Modify: `code/src/testfixtures/__tests__/t93.test.ts` (pins for D-05, D-09, D-12 base)

**Interfaces:**
- Expected values from manifests (Task 9) or literal paise; never from the code under test.
- **Reports:** T-33 (D-02: Overview Spent = Σ category rows + Not recorded; each category = Σ its `CategoryReport` rows; for three category-payee pairs, `transactionQuery.summary({ categoryId, payeeId, kind: 'out', period })` equals the domain sum of those rows); T-34; T-35 (D-08 month: "Not recorded" last, no share, shown percents sum to 100); T-45 and T-58 (D-05 zero-income months); T-46 (D-09: Spent −₹4,000, Kept % > 100 %, shares `insufficient`); T-47 (D-02 manifest parts); T-64 Kept (D-08); T-65 shares (D-08); T-69 (D-08 panel); T-89 (D-02 `start` rows in no figure); T-95 (D-02 day 16 vs last month's day 16); **P1-14** (for every D-02 month: the Transactions list summary Spent = Overview Money spent, and for the current month = Home Spent).
- **Group C** (each loads a truncated D-02 or D-01 and sets the clock; the truncation helper keeps rows with `date ≤ cut` and is stated as a test-data choice): T-50 day 1 (balances exact, Spent exact, `needMonths` 2), T-51 five days (categories present, no projection field exists), T-52 two weeks (month to date only), T-53 one month (level only: `needMonths`, no typical), T-54 two months (`lastMonth`), T-58 (D-05), T-59 (D-12: a new services instance writes `backdated`; exactly the touched closed months report `revised`, and each month's Spent equals its manifest).
- `t93`: `D05_DUMP_SHA256`, `D09_DUMP_SHA256`, `D12_BASE_DUMP_SHA256`, pinned after reading each dump (row counts per table in the comment), two builds each.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the tests;** run them. Run: `cd code && npx jest acceptance.reports acceptance.groupC t93`. Expected: PASS after Tasks 8 and 12-14. A failure is a defect to report, not a test to loosen (C7). Read each dump before pinning.
- [ ] **Step 2: C1-C3.** Stage the files.
- [ ] **Step 3: C4.** Message: `Add reports acceptance and Group C cases; pin D-05, D-09 and D-12 (Phase 4 T23, T-33 to T-35, T-45 to T-47, T-50 to T-59)`.

---

### Task 24: "Done when": every figure drills exactly; report read gate — dispatch (worker, sonnet, high) · Group I

**Files:**
- Create: `code/src/application/__tests__/reportDrills.test.ts`, `code/perf/reports.perf.tsx`

**Interfaces:**
- `reportDrills.test.ts`: for D-02, D-05, D-06, D-08, D-09 and D-10, for every month with data: walk every `MetricResult` in `overview`, `whereItGoes`, `split(m, true)`, `split(m, false)`, `category(m, c)` for each category, `home()` (current month) and every panel line; for each figure with a `drillQuery`, assert `drillTotal(q).value` equals it and the sum over every `drillDown` page equals it; assert every figure without one has an `explain` id or a non-ok `dataState`; assert level-2 rows sum to level 1 (Review Focus 2). Report the number of figures checked in the task log.
- `reports.perf.tsx` (pattern of `addFlow.perf.tsx`): on D-14 at 1k and 10k, pin statements, rows and cells for `reports.home()`, `reports.overview('this')` and `reports.whereItGoes('this')`; print a wall-clock table under "desktop proxy (node:sqlite, test renderer); not the reference phone" (doc 21 L36: 80 and 120 ms are the phone budgets; the numbers never fail the check).

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the tests;** run them. Run: `cd code && npx jest reportDrills && npm run perf`. Expected: PASS. A mismatch is a defect in Task 2, 6 or 8 to report, never a tolerance to add.
- [ ] **Step 2: C1-C3.** Stage the files.
- [ ] **Step 3: C4.** Message: `Prove every report figure drills to rows that sum to it; gate report reads (Phase 4 T24, doc 28 done-when)`.

---

### Task 25: Reports tab, stacks and the screen-state sweep — inline · Group J

**Files:**
- Modify: `code/src/app/navigation/RootNavigator.tsx`, `code/src/app/navigation/AppTabBar.tsx`, `code/src/app/components/Icon.tsx` (the tab glyph from the prototype; mechanical), `code/src/app/navigation/__tests__/RootNavigator.test.tsx`
- Create: `code/src/app/__tests__/screenStates.test.tsx`

**Interfaces:**
- Tabs: Home, Transactions, Reports, Settings (BD-35; doc 09 order). Reports stack: `ReportsHub`, the report routes, `TransactionDetail`. Home stack gains the report routes (Home's Spent drill stays on Home, FX-14). Settings stack gains `About`, `Limitations`. Tab re-tap behaviour as the other tabs.
- `screenStates.test.tsx`: T-70: every Phase 4 screen on an empty database renders non-blank text (no screen returns null); each screen's Loading (fake timers: nothing before 300 ms, a skeleton after), Error (a failing service shows its message and Retry) and Complete states; T-72: Home → Overview → Category → transaction → Back ×3 lands on Overview, then Home; Reports → Overview → drill list → Back lands on Overview, not the hub.

- [ ] **Step 0: C0.** Main thread logs Spec conflict 1 in design doc 32.
- [ ] **Step 1: Write the failing tests:** flip the three-tab assertion (`RootNavigator.test.tsx:104-106`) to four tabs with Reports third and no Plan; the sweep above.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest RootNavigator screenStates`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command, then `cd code && npm run check`.
- [ ] **Step 5: C1-C3.** Stage the files and tests.
- [ ] **Step 6: C4.** Message: `Add the Reports tab and report stacks; every Phase 4 screen renders all six states (Phase 4 T25, BD-35, T-70, T-72)`.

---

### Task 26: Polish and accessibility review — dispatch (reviewer, sonnet, high), fixes inline or by a worker · Group K

**Files:**
- Modify: `code/src/app/__tests__/a11y.test.tsx` (add the Phase 4 screens); only the screens a confirmed finding names (each fix its own small commit)

**Interfaces:**
- `a11y.test.tsx` adds: Home's Spent block, the hub, Overview (bars, calendar cells, panels), Where it goes, the split pages, the category screen (columns), the drill list, About and the limitations list. Same assertions as Phase 2: roles, labels, signed or worded money labels, headers, no literal font sizes; every chart has a caption and a table alternative (C-13, P1-22); calendar cells and columns have labels (P1-23).
- The reviewer uses `design-taste-frontend` (app-screen mode) with the three briefs: layout at 360 × 640, 320 dp and 200 % text (D-11, BD-15: names wrap, amounts never truncate), touch targets ≥ 48 dp (FX-23), decreases neutral (FX-22), copy against the approved addendum.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Extend and run the a11y test.** Run: `cd code && npx jest src/app/__tests__/a11y`. Fix gaps until it passes.
- [ ] **Step 2: Dispatch the reviewer.** Fix confirmed findings; list checks that need the phone.
- [ ] **Step 3: C1-C4.** Message: `Polish and accessibility fixes for Phase 4 screens (Phase 4 T26)`.

---

## Phase close (docs/build/README.md "Phase end")

1. **Whole-phase review.** A reviewer subagent (architect tier, high effort; reason: Phase 4 introduces the figure-to-drill contract that every later report builds on) reviews the phase against this plan and doc 28 Phase 4 "Done when": the Task 24 property over six datasets, and the T-70 sweep (Task 25). It checks that each T-id in the coverage table maps to a passing test, that SQL-AGG and REPORT-ARITH hold and no other money arithmetic exists outside `domain/` (a manual read), that no surface of G-30, G-38 or G-40 renders, that the four default switches (PL4-4, PL4-7, PL4-8, PL4-9) sit where the plan says, and that every Deferred item tagged Phase 4 landed or is re-deferred below with a reason.
2. **Checks.** `cd code && npm run check && npx expo-doctor`. Quote the output, the test count and every re-pinned read count.
3. **Senior review** (owner request at Phases 1-3 close). One agent briefed as a senior engineer expert in Expo SDK 58, React Native, SQLite and strict TypeScript, model `fable`, high effort (reason: the owner asked for it at every close). It reviews the Phase 4 diff (`git diff <Phase 3 close commit>..HEAD -- code/`) for correctness of the period maths and the drill filters, the report read cost at 10k rows on a modest phone, and re-render cost of the calendar and bars. HIGH findings are fixed (with tests) before sign-off; others go to Deferred.
4. **Sign-off.** Under the owner's authorisation (PROGRESS "Awaiting owner" (d)), Phase 4 counts as signed off once every task passes check and review. Record it in PROGRESS.md, with the seven "Awaiting owner" items and the NC4/ND4 batch under "REVIEW WHEN AWAKE". **No merge to `main`.**
5. **Later, with the owner:** the device check in Expo Go and one EAS build (APK ≤ 25,000,000 bytes, BD-25, BD-42; the owner runs it; it uploads the project and counts against the 15 free builds). Device check items: Home → Spent → Overview → a category → a transaction → Back to Home; the "Where it goes" row; a calendar day; "Spent but not recorded" opens the panel; Reports tab re-tap; 200 % text on Overview and the calendar at 360 dp; scroll frame rate on Overview with 12 categories (BD-27); the Home refresh time after a save on the owner's own data (the 10k timing is Phase 8, BD-54).
6. Then write `plans/phase-5.md` (owner authorisation (e)): it picks up PL4-1 to PL4-3, the owner's answers to Awaiting owner 4-7, and the Phase 4 Deferred list.

## Deliberately out of scope

Every loan and lending behaviour (D-03c, EX-07) · the Plan tab and hub, Left to spend, Promised, the buffer, the Left to spend explain sheet, the card due-day hint, T-49, T-92 (PL4-1, PL4-3; Phase 5) · the Limits report, limit rows, M-14, M-15, T-44, the Plan and Overview limit sections (PL4-2; Phase 5) · typical, M-17 to M-19, T-55, T-56, the typical half of T-95, "A typical month" rows, the hub closing note, any comparison line at three or more qualifying months (PL4-4, EX-10) · unusual spending, every insight card, the onboarding step-3 banner (G-38; Phase 6) · the reliability triggers, T-57, T-83 (G-40) · the multi-month Overview and every trend chart, net cash flow, period breakdown rows, month strips (G-30) · the payee drill-down S-33 (Q-11, G-53; Needs owner 1) · What changed, Monthly review, Regular bills, Drifting categories, Seasons (P1 or Phase 5-6) · PDF (BD-06) · the edit-sheet toast "Past figures updated" (no prototype line) · the rollup cache and the full benchmark suite (Phase 8) · a month-start control (G-41) and a paise preference (G-60) · a schema change of any kind.

## Deferred (one line each; move to the phase that owns them)
- (Phase 4 browser-fix review, LOW) Phase 5 first task: TransactionDetail still offers "Duplicate to today" on a row whose account is archived (refused with `archive_account_selected`); hide it once the screen carries the account state.
- (Phase 4 browser-fix review, LOW) Phase 5 first task: picking From equal to the preselected To blocks Save until To changes; re-run the To default while the user has not picked To (flag + test).
- (Phase 4 close H1 review, LOW) Phase 5 first task: CategoryEditorScreen.tsx:289 passes `'this'` to the Spent row's CategoryReport; capture the month key with `spent` at load and pass it. Matters only if the app stays in the foreground past a month end.
- (Phase 4 close H1 review, LOW, pre-existing) Phase 5 first task: TransactionsScreen `loadMore` re-resolves period `'this'` per call; foreground past a month end, an August cursor with September bounds ends the list early. Resolve the period to the loaded month key once per load.
- (Phase 4 senior review M2) Phase 5 (first task) or Phase 8: `category()` reads every category's rows from the older of the shown month and the column window to today (opening the oldest month reads the whole ledger: 10k rows, 21 statements; synthetic 47 ms vs 9 ms with a category filter). Add a category filter to `reportRows`, read an out-of-window shown month separately, and pin `category()` (oldest month) in reports.perf. Doc 21 has no S-32 budget line: ask whether 120 ms applies.
- (Phase 4 senior review M3) Phase 8 (perf) unless the phone check fails earlier: Overview and Home read 7 months although 3 qualifying months settle `spendComparison`; Overview reads history in the wide JOIN shape (63,001 cells). Same results with `reportRows` for the shown month, `figureRows` for history, newest first, stop at 3 qualifying (about 2,600 rows, not 4,800). Desktop Overview p95 68 ms is at risk on a phone more than 1.8x slower.
- (Phase 4 senior review M4) Phase 5 polish: CategoryReportScreen maps rows in a ScrollView (50 per page, all kept mounted); move to a FlatList with the hero and columns as the header (DrillList's settings).
- (Phase 4 senior review L5-L7) Phase 5 polish: the category editor reloads twice per change (explicit `reload()` plus the write tick; reload explicitly only on failure); Where it goes re-reads `monthsWithData()` on every chip tap (cache by dataVersion and today); opening a panel re-renders all of Overview (inline `onOpen`, unmemoised SpendCalendar).
- (Phase 4 senior review L8) Separate work, any phase: turn on `noUncheckedIndexedAccess` in tsconfig.json (no hidden bug found in the Phase 4 diff).
- (Phase 4 whole-phase review M3) Awaiting owner 5 (with it): "Revised" is row-based, so a category's Must-pay flag edit (PL4-7) moves every closed month's Must-pay and Flexible without marking them, and a purchase-category edit does not mark later closed periods that hold its money-back rows.
- (Phase 4 senior review L9) Owner question: with exactly 2 qualifying months the comparison uses last month even when last month is empty or did not qualify (matches the prototype's `compareLine`).
- (Phase 4 whole-phase review L2) Task 17's comparisonLine dedupe landed as exports from homeModel.ts (done). The G-40 copy is duplicated in homeModel.ts:24 and reportsHubModel.ts:23: merge when G-40 is decided.
- (Phase 4 whole-phase review) "Typical" in the dataset manifests: re-deferred to Phase 5 or 6 with EX-10.
- (Task 26 layout) Hero figures without the 1.5 font cap remain in Accounts, AccountDetail and TransactionDetail; screens/add/CreateCategorySheet.tsx has the same 6-column icon grid (likely under 48 dp at 320 dp). Fix in the Phase 4 close sweep or the next polish pass. **Done at the Phase 4 close** (IconGrid shared by the editor and the add sheet).
- (Task 26 skeleton review) Phase 4 close: TransactionDetailScreen.tsx:108 is still blank while loading and opens from the drill lists; add the LoadingSkeleton with a test. **Done at the Phase 4 close** (IconGrid shared by the editor and the add sheet).
- (Task 26 skeleton review, optional) The older report screens (ReportsHub, DrillList, CategoryReport, Home, Overview) keep their own skeleton markup; moving them to LoadingSkeleton is a cleanup for a later polish pass (A4).
- (Task 26 skeleton review, NIT) No test covers a failed version read at load time on the drill list (the hook test covers focus only).
- (Task 26 polish review) Split pages show no Revised chip for past months (brief silent; SplitReport has no `revised`): owner question for Phase 5 or later.
- (Task 25 review) Task 26: these Phase 2/3 screens are still blank while loading (no 300 ms skeleton): SettingsScreen.tsx:56, AccountSetupScreen.tsx:69, AccountEditorScreen.tsx:292, AccountDetailScreen.tsx:149, OutsideScreen.tsx:63; the last three are now reachable from the Reports tab. Add the HomeScreen skeleton pattern with a test each.
- (Task 22) Task 25: register `CategoryReport` and `TransactionDetail` on the Settings stack and add them to `SettingsStackParamList` (the category editor's "Spent" row opens the month's CategoryReport); then drop the editor's local route type. Register `Split` with a header title from params ("Must-pay" / "Flexible", Task 18).
- (Task 17 review) Main thread after Tasks 15 and 17 land: one `comparisonLine` in `src/app/viewmodels/comparisonLine.ts` (add it to REPORT_ARITH_FILES in scripts/scan.js) and `rangeLabel`/`periodLabel` in `src/app/format/period.ts`; drop the copies in homeModel.ts and overviewModel.ts.
- (Task 17 review) Tasks 16, 18, 19, 20 (by Task 26 at the latest): adopt the shared `useReloadOnFocus` hook (skip focus reloads when dataVersion and today are unchanged), replacing per-screen focus logic.
- (Task 15) Done 2026-12-27 (lean Home read, `figureRows`): 10k Home load 21 → 13 reads, 93k → 59k cells; p95 102-143 ms in 5 of 6 runs, 290 ms once under 4-agent load. Re-measure quietly at the Phase 4 close (Task 24) and record against 150 ms.
- (Task 15 review) Done with the lean Home read above (2,000 rows per statement; no parent JOIN, no categories read). The balance summary (all rows on every Home load) is now the largest cost; the Phase 8 rollup cache addresses it.
- (Task 15 review) Task 24: Home open has no wall-clock budget check; doc 21 sets Home metrics at 150 ms and the post-save refresh at 120 ms (10k). Record both and compare; D-14 has no archived accounts, so add one when measuring `firstAndLastEntry(hide)`.
- (Task 16 review) Task 25: register `Accounts` on the Reports stack with its children `AccountDetail`, `AccountEditor` and `Outside`, and add them to `ReportsStackParamList`; then drop the hub's local route type (the G-40 "Check a balance" button needs them).
- (Task 16 review) Tasks 17/18: move the hub's local `Banner` (title, body, action) to `app/components/Banner.tsx` when the first empty banner lands; reuse it.
- (Task 16 review, LOW) First visit to the lazy Reports tab may load `hub()` twice (mount and focus); newest wins, one extra read. Accepted; revisit in Task 26 if the read gate flags it.
- (Task 8 quality review) Tasks 15-22: every view model catches a rejected `reports.*` call into the Error/Retry state; the typed unstable-read error means "retry", any other rejection is a defect (still shown as Error, never a crash).
- (Task 8 quality review) Tasks 15-22: refresh a report on the write's result (after the revision observer ran), not on a `dataVersion` poll, so "Revised" is never missed for a just-saved edit.
- (Task 8 quality review, LOW) `firstAndLastEntry(hide)` walks hidden rows at the range ends on every report; cost grows with archived history. Re-measure in the Phase 4 perf pass.
- (Task 8 spec review) Tasks 15-22: a screen's reload must never let an older in-flight report load overwrite a newer one (useReloadOnWrite has no guard); add a sequence guard and a test where the first load resolves last.
- (Task 6 review) Task 8: the chunked report read is not one snapshot (the write queue serialises writes, not reads); read `canonical_version` before and after the report read and reload when it moved, and never let an older in-flight load overwrite a newer one.
- (Task 6 review) Task 8: `firstAndLastEntry` includes archived-only rows; a month holding only hidden rows must not count as a qualifying month in `completeMonthsBefore` (PL4-9).
- (Task 2 review) Task 6/8: `categoryIds: []` in a drill query matches no rows (a ₹0 Must-pay must not drill to all spending); test it. Task 6: a back whose purchase is on an archived account or in an earlier month still joins its purchase's category; test it.
- (Task 2 review) Phase 8: `paise(part * 100)` in shares.ts caps report amounts near ₹9×10^11; there is no amount cap at entry, so one mistyped huge amount would break every report. Consider an entry cap.
- (G4 notes, brief §7.5) Task 8: add a row count and a came-back sum for the drill and category headers to the service results (MT4-1); add domain `widthRatios` to `OverviewReport.daily` and `CategoryReport.months` (MT4-2); the six month columns end at the current month and skip months before the first entry (MT4-7, prototype 3541, 1347).
- (G4 notes) Tasks 15-22: `formatMoneyRow(x, 'none')` drops the minus of a negative value; pass the sign for negatives (MT4-3). Task 17: a day tap selects, the selected-day line opens the drill, spoken label uses a comma (MT4-4). Task 19: a month-column tap pushes a screen (MT4-8). Task 15: the equal case uses NC4-2. Cite 1848 for the ok reliability line (MT4-5).
- (Task 3 review) Phase 5/6: `baselineSpend` does not yet apply prototype 1565-1566 (non-monthly bills, doc 07 §2, T-40) nor one-offs or manual month exclusion; ReportRow has no such fields. The owned-less correction exclusion is asserted where MonthQuality is built (Task 8).

- Phase 5: Left to spend on Home with the card due-day hint "Counted in Left to spend on this day each month" (phase-2 brief :298, :540); FX-07 vs BD-09 card-paid copy (both design doc 32; pick one when the explain sheet is built); T-49 and T-92; the hub Limits and Regular bills rows; the buffer default (schema 0 vs prototype sample ₹2,000, G-34).
- Phase 5: `isEstimate` widens from `false` to `boolean` in `MetricResult` when Promised arrives.
- Phase 5 or 6 (owner answer to EX-10): M-17 and M-18, the typical forms of the comparison line, the Overview hero note, the hub subtitle and the category note; T-55, T-56; the hub closing note (3166); the qualifying-month manual exclusion and one-offs in `baselineSpend`.
- Phase 8: the rollup cache (`monthly_rollups`) with the cache-equivalence test, if the Task 24 gate or the phone shows report reads over budget at 10k.
- When G-30 is decided: the multi-month Overview and the trend (seam `OverviewTimeline`), and whether the PL4-6 row stays.
- When G-40 is decided: one `ReliabilityRule` in `reliability.ts`, T-57 (needs a D-11 generator) and T-83.
- When the owner answers Awaiting owner 4-6: flip `ARCHIVED_ONLY_ROWS_IN_REPORTS`, `isMustPay` (with an `essential` drill field and the purchase's `essential` column), or the ≤ 0 share rule; each is one switch plus its tests.
- When the owner answers Needs owner 1: S-33 as a section of the category screen, if wanted.

## Adversarial pass

One deliberate attempt to break this plan (2026-12-26), then a second, independent adversarial review (2026-12-27, items A-O). What each found and what changed:

1. **The drill total could disagree with the figure through archived accounts.** `transactionQuery.summary` hides rows that touch only archived accounts by default (`transactionQueryService.ts:188-189`). The first draft made reports include them (doc 18 L112) and drills read every account. **Review item C:** that breaks design doc 30 P1-14's accept line (list spent = Home Spent = R-01) and ignores BD-54, both above doc 18. **Changed:** PL4-9 now hides archived-only rows everywhere behind one constant, `ARCHIVED_ONLY_ROWS_IN_REPORTS = false`; Task 8 and Task 23 test list = Home = R-01; Awaiting owner 4.
2. **"Money received" could not drill exactly.** The list's `kind: 'in'` matches the stored kind only (`transactionRepository.ts:193-196`), so an asset to-side correction is in M-05 but not in the list. **Changed:** Task 6 adds `scope: 'received'`, the SQL mirror of `isIncomeRow`, as a drill-only field, so the Transactions filter set (G-65) stays as decided.
3. **The comparison gate looked tied to G-40.** The prototype's line tests `canCompare()` (30 days of history, 4578), the "Just starting" trigger. Two qualifying months are complete periods after a part first period (FX-20), so history is already above 30 days; the term never changes the result. **Changed:** Task 3 drops it and states why.
4. **The needs-months copy repeated a known defect (review item A, blocking).** The first draft counted N to the typical comparison (prototype `monthsToGo` 3123), the copy FX-34 calls wrong. **Changed:** gates derive from `BASELINE_MONTHS` (`LAST_MONTH_FROM = BASELINE_MONTHS − 1`); N counts to the first comparison (2 − qualifying); the Task 15 test expects "2 more complete months" on a fresh database; the reworded line is NC4 in Task 5.
5. **The last-month line at three months had no source (review item G).** The first draft kept "vs last month" where the prototype switches to typical (4582-4584). **Changed:** `SpendComparison` gains `none`; no line at three or more qualifying months; the doc 28 vs T-55 conflict is EX-10 in `Requirements_Exceptions.md` and Awaiting owner 7.
6. **D-09 could not reach −₹4,000 (review item B, blocking).** Adding ₹42,000 of refunds to D-02's ~₹58,000 month gives about +₹16,000, and INV-11 caps each refund at its purchase. **Changed:** Task 13 rebuilds July's spend at exactly ₹38,000 from a second PRNG stream (D-02's hash untouched) and hangs at least ₹4,000 of the refunds on earlier purchases.
7. **Must-pay was decided by the planner (review item D).** The first draft summed by row flag against the prototype's code (3288-3289, 4027, 4031). The prototype outranks doc 06 M-08, but contradicts itself (4029, 2135) and doc 31 has no row, so it is the owner's call. **Changed:** one predicate `isMustPay`, defaulting to the category flag; split rows open the category screen (4031); the `essential` drill filter and the purchase's `essential` column are dropped; Must-pay drills by its category list; Awaiting owner 5.
8. **Shares used an invented denominator (review item E).** The first draft divided by the positive categories only. **Changed:** PL4-8 uses the specified `M-04 − corrections` (doc 06, T-47, prototype 1736, 3383) whenever it is above 0, with signed shares; only the ≤ 0 case (D-09) is `insufficient` and goes to the owner (Awaiting owner 6).
9. **"No arithmetic in SQL or ReportService" was review-only (review item F).** `npm run check` cannot see either. **Changed:** Task 1 adds SQL-AGG and REPORT-ARITH with RED tests in `scripts/__tests__/scan.test.js`; a grep on 2026-12-27 found no `SUM(`, `TOTAL(` or `AVG(` in `code/src`.
10. **Revised marking was too eager (review item H).** A note-only edit or an account delete that removes a `start` row would have marked a closed month. **Changed:** PL4-11 and `revisingDates` skip `start` rows and edits that change none of amount, date, kind, category, `essential` or accounts; Task 7 tests both cases.
11. **Two dispatched tasks exceeded 3 source files (review item I).** The components task carried the formatter, and the comparison task carried reliability. **Changed:** Task 10 (formatter) and Task 4 (reliability) are their own tasks; 26 tasks in 11 groups; the file map, groups and T-id table are renumbered.
12. **The qualifying-month drift was underspecified (review item J).** **Changed:** Task 3 pins the 15 % denominator to the month's Spent with corrections included (prototype `spent(r)`, 1598) and states that a month with Spent ≤ 0 does not qualify.
13. **The S-33 citation was too broad (review item K).** **Changed:** Q-11 (design doc 31 L154, design doc 32 L70) is the decision that settles the report layouts; S-33 stays under Needs owner.
14. **The G-30 list missed the month view's trend (review item L).** The prototype draws the trend in the month view too (3370, "Each point is one day"). **Changed:** Awaiting owner 1 and Task 17 leave it out and test that it is absent.
15. **Report screens could show stale figures (review item M).** **Changed:** a Global Constraint and each screen task reload on the `ServicesContext` write tick through `useReloadOnWrite` (`app/ServicesContext.tsx:350`), with a test per screen.
16. **The copy gate's owner trail was thin (review item N).** **Changed:** PL4-13 and Task 5 step 3 list every NC4 and ND4 item under "REVIEW WHEN AWAKE".
17. **The revised marker could miss an Undo.** **Changed:** Task 7 makes the worker list every committing Writer entry point and test an undo.
18. **"Where it goes" would be unreachable.** BD-08's link lives only on multi-month rows (3324), G-30 content. **Changed:** PL4-6 adds one additive row in the month view (FX-15).
19. **Home could slow past its budget.** **Changed:** one `reportRows` read per report (Task 8), a re-pin on purpose in Task 15, and a new gate in Task 24; the rollup cache stays Phase 8 unless a breach shows.
20. **The reliability seam could leak.** **Changed:** `RELIABILITY_RULE = null` yields `null`, and every surface renders nothing for it; tests inject a stub rule (Tasks 4, 8, 15, 16).
21. **Phase 4 scope listed screens with nothing to show.** **Changed:** PL4-1 to PL4-3 move S-18, S-22 and Left to spend to Phase 5, each logged as a spec conflict.
22. **The `.claude/CLAUDE.md` gap table is stale.** **Changed:** Needs owner 2 reports it; design doc 32 is the record; G-65 is touched in no case.

Inventory claims checked and found wrong or incomplete: "Reports hub has no Where it goes row" (correct, and the only link is G-30 content: item 18); doc 31 G-40 "prototype hard-codes 16 days" (stale: the prototype now uses elapsed days, 1842); "Payee drill typical amount" (no source defines it; S-33 is not built); doc 31 G-38 "needs only 4 non-zero months within up to 6" (partly stale: the prototype now also needs six qualifying months, `canDetect` 1853 with `UNUSUAL_MONTHS = 6` at 987; reported for the owner's G-38 answer, Phase 6). Its other claims (no SQL `SUM` in the repository, `summary` hides archived-only rows, `in` matches the stored kind, `monthly_rollups` unused, the Home perf pin, three tabs asserted in `RootNavigator.test.tsx`) match the code.
