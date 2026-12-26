# Phase 4 inventory (scouts, read-only, 2026-12-26)

Scope: doc 28 Phase 4 "Reporting foundation" (F-15…F-19, M-01…M-16, `ReportService`, Answer / Explanation / Detail, drill-down as a filter specification, Home's four elements, the reliability sentence, the six screen states; screens S-01, S-15…S-18, S-22, S-32, S-33; tests T-33…T-35, T-44…T-47, T-49, T-70, T-72, Group C), plus the items Phase 3 carried here.
Repo state read: branch `feat/app-build`, HEAD `afde419` (Phase 3 T23 and T24 committed; T22 in the working tree, T25 and T26 not started). Paths are relative to the repo root; `code/src` is shortened to `src/`.
Four scouts read the prototype, the spec docs, the design docs and the code. The planner re-checked the load-bearing lines (prototype 984-988, 1547-1576, 1592-1602, 1837-1856, 3123-3124, 3324, 3346-3350, 3370, 3816-3818, 3909-3918, 4025-4033, 4119-4123, 4269-4280, 4577-4585; `src/domain/periods.ts`, `src/domain/listing.ts`, `src/domain/metrics/accountTotals.ts`, `src/application/transactionQueryService.ts:1-146`, `src/data/repositories/transactionRepository.ts:110-240`, `src/data/writer.ts:38-57`, `src/application/createServices.ts`, `src/app/navigation/routes.ts`; doc 07 §2-§4 and §11; doc 25 §3-§12; doc 26 §8-§9; design doc 32 lines 36-43, 56, 63, 78-95, 144-205; doc 31 rows G-30, G-38, G-40, G-41, G-53, G-54).
"(inferred)" = a reading, not a quoted source. Prototype = `docs/design/prototype/Personal Finance App.dc.html` (bare numbers are its lines).

---

## 1. Scope items

Status key: BUILT / PARTIAL / MISSING (code under `src/`).

| # | Item | Spec sources | Decisions | Prototype | Status in code |
|---|---|---|---|---|---|
| 1 | **M-01…M-03** balance, Money available, Owed | doc 06 L9-31 | D-05c, D-05e, BD-23 | 1436-1451 | BUILT: `domain/metrics/accountTotals.ts:23,32,39,50`; `accountService.summary()` (`application/accountService.ts:69,405`) |
| 2 | **M-04 Spent, M-05 Received** | doc 06 L33-53; doc 04 §1-§6 | D-18a, D-19a, P0-08 | `spent` 1547, `received` 1553, `isSpendRow`/`isIncomeRow` 1550-1551 | PARTIAL: `domain/listing.ts:13,18,41` (`summarize` gives spent, cameBack, received over any row set). No metric result, no period report |
| 3 | **M-06 Kept, M-07 Kept %** | doc 06 L55-66 | P0-10 | 3345-3346 | MISSING. No ratio or percent operation in `domain/money.ts`; no percent formatter |
| 4 | **M-08 Must-pay, M-09 Flexible** | doc 06 L68-75 | BD-20 (default flags) | Overview 3362-3369; split 4025-4033 (by the **category** flag) | MISSING. Plan PL4-7: one predicate `isMustPay`, default = the category flag (prototype); by-row (M-08) is Awaiting owner 5 |
| 5 | **M-10 shares, M-11 top-3** | doc 06 L77-86; INV-09 | D-19a, FX-45 | 1733-1739, 3397, 3400, 3407 | MISSING. `inCategoryMetrics` exists (`listing.ts:28`) |
| 6 | **M-12 Promised, M-13 Left to spend** | doc 06 L88-116 | D-20, P1-12a, FX-07, BD-09, FX-28 | 126-135, 1795-1823, `explain:left` 2467-2482 | MISSING. No commitments repository; `buffer_paise` exists (`data/schema/v1.ts:297`) but `Preferences` does not read it |
| 7 | **M-14, M-15** limit progress and pace | doc 06 L118-129; doc 07 §10 | Q-7 | 1824-1836, 3419-3439 | MISSING. `spending_limits` table only (`v1.ts:255`); no repository or service |
| 8 | **M-16 reliability** | doc 06 L131-134; doc 07 §11 | EX-04 (precedence) | 1837-1856 (ratio = days with an entry ÷ elapsed days, 1842; "starting" = under 30 days of history, 1851-1852) | MISSING. **G-40 undecided** |
| 9 | **M-17…M-19** typical, day-aligned typical, vs typical (P1) | doc 06 L136-161; doc 07 §2-§4 | D-19, P0-15a/b/c, FX-04, FX-05 | 1561-1602, 1729-1753, 4577-4585 | MISSING. Doc 28 puts the baseline engine in Phase 6 |
| 10 | **Comparison line** (needs months / vs last month / vs typical) | doc 07 §3 fallback ("2 months → vs last month"), INV-17 | FX-34, P0-15 | 4577-4585; `BASELINE_MONTHS = 3` 986; `qualMonths` 1592-1601; `monthsToGo` 3123 | MISSING |
| 11 | **ReportService, MetricResult, DrillQuery** | doc 25 §3, §6; doc 26 §8-§9; doc 17 §5 | — | — | MISSING. No `DrillQuery` type in any doc (doc 17 §5 gives shapes only) |
| 12 | **Six screen states** | doc 25 §7; doc 18 | P1-11, P1-50 | — | PARTIAL: ad hoc per screen (`app/components/ScreenParts.tsx` `LOAD_FAILED`, `EmptyState.tsx`). No sealed state type |
| 13 | **Home** four elements, reliability, prompt | doc 11 S-01; doc 09 L89 | BD-38, D-05e, FX-24, FX-28 | 102-170, `homeVals` 4655-4693 | PARTIAL: Money available, Owed, first use, no-accounts (`app/screens/home/HomeScreen.tsx`, `app/viewmodels/homeModel.ts:48`). Spent, comparison, reliability, prompt, Left to spend, insight: not built (comment `HomeScreen.tsx:28-33`) |
| 14 | **Reports tab and hub (S-15)** | doc 11 S-15; doc 12 C-31; doc 09 L93-107 | BD-35, BD-06, D-29, Q-11 | 3144-3169, `hubLines` 3125-3143 | MISSING. Three tabs only (`app/navigation/RootNavigator.tsx:153-155`); a test asserts no Reports tab (`app/navigation/__tests__/RootNavigator.test.tsx:104-106`) |
| 15 | **Overview / This month (R-01, S-16)** | doc 08 §2; doc 11 S-16 | BD-08, Q-1, BD-18, P0-08 | 3282-3379 | MISSING |
| 16 | **Where it goes (R-02, S-17)** | doc 08 §3 | BD-08, P1-08a, FX-15 | 3381-3410 | MISSING |
| 17 | **Must-pay / Flexible pages** | — (prototype only) | Q-11 settles G-54 by D-29 | `scr_split` 4025-4033 | MISSING |
| 18 | **Limits (R-03, S-18)** | doc 08 §4 | Q-7 | 3419-3439 | MISSING (needs limits) |
| 19 | **Plan hub (S-22)** | doc 11 S-22 | BD-35, D-20, FX-07 | 3559-3584 | MISSING |
| 20 | **Category drill-down (S-32)** | doc 11 S-32 | Q-11 (doc 31 L154, doc 32 L70) settles G-53 by D-29, FX-13, P2-09 | 3533-3557 (no payee level, 6-month columns, transactions listed directly) | MISSING |
| 21 | **Payee drill-down (S-33)** | doc 11 S-33 | Q-11 (doc 31 L154, doc 32 L70) settles G-53 by D-29 | **none** (payee filter sheet only, 2741-2744) | MISSING |
| 22 | **Explanation panel (C-30)** | doc 12 C-30; doc 08 §9 | — | `explain` sheet 2467-2482, template 577-590 (available and left only) | MISSING (a correction has only its detail rows, Phase 3 T24) |
| 23 | **"Revised" chip and note; negative category** | doc 04 §4; doc 15 §7; doc 12 L238-241 | BD-18 | none | MISSING |
| 24 | **Daily spending calendar** | doc 08 §2 | Q-1 (ships) | `spendCalendar` 3240-3273 | MISSING |
| 25 | **Income vs expense trend, multi-month Overview** | doc 08 §6 (R-05) | — | 3188-3239, 3302-3326, 3337-3339, 3351-3355, 3370 | MISSING. **G-30 undecided** |
| 26 | **Insight card** | doc 12 C-15 | Q-13 | `pickInsight` 4589-4645 (unusual, price, gaps, pace, credit, positive) | MISSING. Every candidate needs Phase 5, Phase 6, G-38 or G-40 |
| 27 | **About and "What this cannot do"** | doc 11 S-19 About | BD-36 ("About in Phase 4"), D-05a, D-03c | 3909-3918, 4269-4280 | MISSING |
| 28 | **Category month figures** | doc 11 S-20/S-21 | — | Categories list 3816-3817; category editor "This month" 4119-4123 | MISSING (Phase 2 brief :594, :602 deferred them here) |

---

## 2. Tests

"Tagged" = a test title or comment names the id. Doc 22 lines: Group B 50-70, Group C 72-74, Group E 80-82.

| ID | Meaning (doc 22) | Dataset (doc 23) | Code today | Phase 4? |
|---|---|---|---|---|
| T-33 | Drill Spent → category → payee → transactions: sums reconcile at every level | D-02 (inferred) | missing | yes, adapted (G-53: no payee level) |
| T-34 | Category total vs its list: identical to the paise | D-02 (inferred) | missing | yes |
| T-35 | Period with a correction: `Not recorded` own row, out of shares, shares sum to 100 % | D-08 (inferred) | missing | yes |
| T-44 | Limit on day 3: progress only | — | missing | no: needs limits (Phase 5) |
| T-45 | Zero-income month: Kept % suppressed, "no income recorded" | D-05 | missing; **D-05 missing** | yes |
| T-46 | Refunds exceed spending: Kept % > 100 %, explained | D-09 | missing; **D-09 missing** | yes |
| T-47 | Top-3 share = top-3 sum ÷ (Spent − corrections) | — | missing | yes |
| T-49 | Estimate labelled, never summed with actuals | — | missing | no: the only estimates are Promised and Left to spend (Phase 5) |
| T-50…T-54 | Day 1, five days, two weeks, one month, two months | D-01 (T-50, T-51); others unnamed | missing | yes |
| T-55 | Three qualifying months: typical unlocks | — | missing | no: M-17 is P1 (Phase 6); conflict logged as EX-10 (2026-12-27), Awaiting owner 7 |
| T-56 | Month with 8 entries excluded from baselines | D-04 | missing | no: doc 28 also lists it in Phase 6 |
| T-57 | 14 days without entries: reliability prompt | D-11 | missing | blocked: **G-40** |
| T-58 | No-income month: spending-only reporting | D-05 | missing | yes |
| T-59 | Backdated entries recompute and mark revised | D-12 (doc 22 says 30 entries, doc 23 says 40) | missing; **D-12 missing** | yes |
| T-64 | Correction in Spent and Kept (not T-63) | D-08 | Spent and Received tagged (`application/__tests__/acceptance.groupDF.test.ts:5`) | Kept part |
| T-65 | Correction out of shares, limits, baselines | D-08 | predicate tagged (Phase 3 T08) | shares part |
| T-69 | Correction opens an explanation panel, not a list | D-08 | detail rows (Phase 3 T24) | Reports panel |
| T-70 | Every screen has a non-blank first-use state | D-01 | missing | yes |
| T-72 | Back from a drill-down returns to origin | — | missing | yes |
| T-83 | Day 20, ratio 0.4: "Just starting" (EX-04) | constructed | missing | blocked: **G-40** (BD-57 moved it here) |
| T-89 | `start` in no report; Income 0 | D-02 | list side tagged (Phase 3 T21) | report side |
| T-92 | Actual and estimate never one unlabelled figure | D-02 | missing | no: Phase 5 (no estimate exists before Left to spend) |
| T-95 | Partial vs full month: always day-aligned (INV-17) | D-02 | missing | vs-last-month part; the typical part is Phase 6 |

Published expected figures are few: D-02 Kept ≈ 38 %, typical ≈ ₹58,000 (doc 23 L20); D-05 two zero-income months; D-09 Spent negative in its refund month. No exact paise exist for T-33…T-47, so the tests compare service figures with independently computed manifests and with the drill totals.

---

## 3. Datasets

| Dataset | Doc 23 | In code? | What Phase 4 needs |
|---|---|---|---|
| D-01 | L10-14 | yes (`testfixtures/d01.ts`) | T-50, T-51, T-70 |
| D-02 | L16-20 | yes | T-33, T-34, T-47, T-89, T-95, Group C (truncated) |
| D-05 | L33-37: 18 months, income 1-3 times a month at ₹0-₹2,40,000, two zero-income months | **no** | T-45, T-58 |
| D-06, D-08, D-10 | Phase 3 | yes | drill-sum property; T-35, T-64, T-65, T-69 (D-08) |
| D-09 | L59-63: D-02 plus one month with ₹42,000 refunds against ₹38,000 spend | **no** | T-46 |
| D-12 | L77-81: D-02 with a 3-week gap, then 40 backdated entries on one day | **no** | T-59 |
| D-14 | perf only (`loadD14(size, seed)`, no manifest) | yes | report perf gate |
| D-04, D-11 | T-56 (Phase 6), T-57 (G-40) | no | not Phase 4 |

**Manifest** (`testfixtures/dataset.ts:49`): `spentByMonth`, `receivedByMonth`, `notRecordedByMonth`, `purchasesByMonth`, `chargesByMonth`, `refundsByMonth`, `balancesByAccount`, counts. Calendar months only (`date.slice(0, 7)`). **Lacks doc 23 requirement 3** (L111): Kept, Kept %, typical, top-3 share. PROGRESS Deferred ("Phase 4: add doc 23 requirement 3 metrics") and phase-2 plan line 1236 carry it here. Typical needs M-17 (Phase 6).

---

## 4. Code that Phase 4 reuses

- **Domain:** `periods.ts` (`periodRange(key, today, monthStartDay)`, `PeriodKey = 'this' | 'last' | 'all' | { month }`; no elapsed-days, days-in-period or previous-N-months helper); `time.ts` (`daysInMonth` :20); `listing.ts` (`isSpendRow` :13, `isIncomeRow` :18, `inCategoryMetrics` :28, `summarize` :41, `groupByDay` :67, `addDays` :94); `linked.ts` (`refundSummary` :43); `balanceCheck.ts` (`mayPromptToday` :89); `masking.ts` (`isMaskedAmount` :8); `money.ts` (Money ops :27-66).
- **Application:** `transactionQueryService.ts` (`list`, `summary` scans in 500-row chunks and calls `summarize`, no SQL sum, :244; rows that touch only archived accounts are hidden by default, :188); `accountService.summary()`; `balanceCheckService.lastChecks()` :187, `mayPrompt()` :192; `createServices.ts` (`AppServices` :18-32; `writer` may be injected, :44, :56).
- **Data:** `transactionRepository.buildPageQuery` (:177; `kind: 'out'` is the SQL mirror of `isSpendRow`; any other kind matches the stored kind only, so `in` misses asset corrections; category and payee match the parent's for a `back`); `balanceInputs` (:312, the lean-read pattern). Indexes `idx_tx_date`, `idx_tx_category_date`, `idx_tx_kind_date` and others (`v1.ts:391-399`). `monthly_rollups` (`v1.ts:343`) has no repository (Phase 8 cache).
- **App:** routes `TransactionListFilter` (`app/navigation/routes.ts:10-16`); `TransactionsScreen` reads its filter param at mount only (`TransactionsScreen.tsx:85`); view-model helpers `summaryLine`, `buildRowModel` (`transactionListModel.ts:72,174`), `periodLabel` (`homeModel.ts:42`), `monthLabel`, `monthChoices` (`filterModel.ts:49,60`); formatters `formatMoneyRow`, `formatBalance`, `formatDate` (`app/format/`); components `RowGroup`, `ScreenParts`, `EmptyState`, `InlineAlert`, `ChipGroup`, `TransactionRow`, `BottomSheet`, `Icon` (the only `react-native-svg` user). **No bar, column, calendar or chart component; no percent formatter.**
- **Fixtures and perf:** `loadDataset(spec)` (`testfixtures/load.ts:16`), `countingExecutor`, `code/perf/addFlow.perf.tsx` (Home gate: exactly one balance-input read, :283-290; a new gate is a new `*.perf.tsx` under `code/perf/`). `npm run check` = scans, `tsc`, jest, perf (`code/scripts/check.js`).
- **Boundary scan** (`code/scripts/scan.js`): enforces B-DOMAIN, B-APP-DATA, B-SQL, B-FORMAT, NET and SRC-CHARS. **It does not detect SQL arithmetic**; "no arithmetic in SQL or view models" is a review rule (doc 25 §3, §12; BD-33 the one exception).
- **Writer** (`data/writer.ts:38-57`): `WritePlan` declares inserted, updated `{before, after}` and deleted transactions; `WriteOutcome` returns the change set.

---

## 5. Undecided gaps and OPEN lines

Method: the 14-row table in `.claude/CLAUDE.md`, the doc 31 rows, and every `> OPEN:` line in `docs/shared` and `docs/engineering`.

| Gap | Touched by | Quote and status |
|---|---|---|
| **G-30** | Overview multi-month chips, net hero, trend, period breakdown rows (the only prototype link to R-02, 3324), month strips | doc 31 L73; OPEN at doc 09 L106, doc 11 L106, doc 12 L199. Undecided. Owner authorised building around it |
| **G-38** | Unusual-spending insight (`unusual` 1916-1932), onboarding step-3 banner (3945) | doc 31 L81; OPEN at doc 06 L176, doc 07 L118. Undecided; content is Phase 6 (M-21 P1) |
| **G-40** | Reliability states on Home (119-121), hub banner (3151), gaps insight, T-57, T-83 | doc 31 L83. Undecided. **The row is stale:** it says the prototype divides by 16 days; the prototype now divides by elapsed days (1842) and derives "starting" from under 30 days of history (1851-1852), which matches doc 07 §11's 30 days |
| G-41 | Month start day (periods) | Not touched: reports read the stored `month_start_day` through `periodRange`; no control is built |
| G-60 | "Show paise" | Not touched: amounts go through `formatMoneyRow` as the Phase 2 brief §2.7 says, which that brief records as not a G-60 decision (phase-2 brief :669) |
| G-47 | Limit suggestions | Not touched (limits are Phase 5) |
| G-65 | Transactions filter set | Not touched if the drill lists are report screens and the Transactions filter keeps its set |

**`.claude/CLAUDE.md` gap table is stale:** design doc 32 records owner decisions for G-32, G-33, G-35, G-43, G-61 and G-65 (lines 167-172). Still undecided: G-30, G-38, G-40, G-41, G-45, G-46, G-47, G-60. G-53 and G-54 have no row of their own in doc 32; Q-11 (doc 31 L154, doc 32 L70) settles the report layouts G-49 to G-55 by D-29.

"Settle when built" lines: only doc 12 L46 (calculator digit cap), not Phase 4.

---

## 6. Conflicts found by the scouts

Precedence: design doc 32 > doc 33 > doc 30 §9 > prototype > spec. The plan's "Spec conflicts" section holds the resolutions; this list is the raw input.

1. Plan hub S-22 in doc 28 Phase 4 vs BD-35 (Plan tab in Phase 5).
2. Limits report F-17, S-18, M-14, M-15, T-44 in doc 28 Phase 4 vs doc 28 Phase 5 (limit CRUD).
3. Left to spend on Home (doc 09 L89, doc 28 "Home's four elements") vs BD-38 ("until Phases 4/5") and doc 28 Phase 5 objective.
4. M-19 on Home, R-01 and the hub (doc 11 S-01, doc 08 L36) vs doc 28 "M-01…M-16" and doc 06 "M-17…M-19 P1"; T-55 is P0 but needs M-17. Logged as EX-10; plan PL4-4 shows no comparison line at 3+ qualifying months until the owner decides.
5. S-33 and T-33 (payee level) vs prototype G-53 (Q-11, D-29).
6. R-02 stacked bar and toggle (doc 08 §3) vs prototype split pages (G-54, D-29).
7. Must-pay by row (`essential`, doc 06 M-08; prototype note "on any transaction", 4029) vs prototype code by category flag (3288-3289, 4027, 4031); the prototype keeps a row flag too (2135). Plan: default the category flag behind `isMustPay`; Awaiting owner 5.
8. Reliability on Home only when not Reliable (doc 09 L89, doc 11 S-01) vs prototype always (118-123, 4661).
9. "Just starting" copy: doc 07 L138 vs prototype 1839.
10. "Check a balance" target: S-14 (doc 09 L171) vs Accounts (prototype 1855).
11. Partial copy: doc 08 L47 "Once you've used this another month, I can compare." vs prototype 4579 "Keep recording — comparisons start after N more…".
12. Archived accounts: doc 18 L112 (reports include them) vs doc 17 L45 (Transactions list excludes them by default), design doc 30 P1-14 accept line (list spent = Home Spent = R-01, L393) and BD-54 (doc 32 L198). Plan PL4-9: hide like the list behind `ARCHIVED_ONLY_ROWS_IN_REPORTS`; Awaiting owner 4.
13. Revised copy: doc 18 L106 "Past figures updated" vs BD-18 chip and note.
14. T-59 backdated count: doc 22 L74 (30) vs doc 23 L78 (40).
15. Report-total drill `{period}` (doc 17 L84) vs "returns exactly the transactions summing to it" (doc 06 L217).
16. Monthly review card on Home (doc 09 L89) vs prototype (hub and Overview only, 3152, 3341).
17. PDF button (prototype 3165, 3375) vs BD-06.
18. R-01 budget: doc 08 L48 (< 150 ms at 50k) vs doc 21 L36 (250 ms at 50k).
19. Kept % negative copy: doc 06 L57 vs prototype 3346.
20. Hub closing note (doc 11 S-15, prototype 3166) describes the median comparison, which Phase 4 does not have.
21. Hard-coded R-02 month chips (prototype 3391, a prototype defect).
22. Spec holes: shares when the denominator (M-04 − corrections) is ≤ 0 (plan PL4-8: `insufficient`, Awaiting owner 6; a negative category alone keeps its signed share); an account-filtered Spent with money back into another account (D-23); whether `days_elapsed` includes today (M-15, Phase 5).

---

## 7. Schema impact

**None.** Every column the reports read exists in schema v1: `transactions.essential`, `category_id`, `payee_id`, `back_of_id`, the `correction` shape and `balance_checks`. `monthly_rollups` stays unused (Phase 8 cache, doc 15 L102: optional up to 10k rows). `buffer_paise` and the commitment and limit tables wait for Phase 5. Revised periods are session state, never stored (doc 15 §5 step 5, INV-14).

---

## 8. Items carried into Phase 4

From `docs/build/plans/phase-3.md` (lines 39, 60, 871, 887), `docs/build/PROGRESS.md` and `docs/build/plans/phase-2.md` (lines 1230-1237):
1. T-64 Kept part; T-69 Reports explanation panel; T-65 shares part; T-89 report side.
2. D-08 "category shares still sum to 100 %".
3. Reliability counts every correction (doc 04 §5 note; prototype 1845 sums all corrections in the period).
4. Home "Check a balance" prompt through `balanceChecks.mayPrompt` with a session record of the last prompt (T-68 surface).
5. "Revised" period chip and the negative-category note (P1-43, BD-18).
6. Overview "Spent but not recorded" / "Received but not recorded" lines (prototype 3348-3349).
7. `inCategoryMetrics` predicate for shares (T-65).
8. Doc 23 requirement 3 metrics in the manifests (PROGRESS Deferred).
9. About and "What this cannot do" (BD-36).
10. Category month figures in Settings (phase-2 brief :594, :602).
11. Not carried (stays later): the onboarding step-3 banner (G-38), the card due-day hint "Counted in Left to spend on this day each month" (Left to spend, Phase 5), BD-57's T-83 (G-40).
