# Phase 4 close

- **Started:** 2026-12-27

## Carried fixes (worker, sonnet, medium; main thread read the diff)

- TransactionDetail shows the LoadingSkeleton (RED: `Unable to find ... progressbar, name: Loading`).
- Hero cap 1.5 on Accounts, AccountDetail and TransactionDetail (appearance only; phone check).
- New `components/IconGrid.tsx`, shared by the category editor (52 dp tiles) and CreateCategorySheet (48 dp): 4 columns where six would be under 48 dp. RED: `Unable to find ... testID: icon-row` at 320 dp.
- Worktree check exit 0, 2721 passed.

## Quiet perf re-measure (no agents running; desktop proxy, node:sqlite, test renderer; not the reference phone)

| 10k rows | p50 ms | p95 ms | budget (phone) |
|---|---|---|---|
| Home full load (rendered) | 96 | 110 | 150 |
| reports.home() | 37 | 45 | 150 |
| reports.overview() | 57 | 68 | 120 |
| reports.whereItGoes() | 6 | 10 | 120 |
| Home reads after a save | 88 | 102 | 120 |
| transactions.record() | 39 | 47 | 80 (BD-33 trigger) |
| home / overview / whereItGoes +2000 archived | 36 / 56 / 7 | 46 / 66 / 10 | as above |

- `npm run perf` exit 0, 25 passed. The over-budget lines logged during Tasks 24-26 came from machine load (up to 21 node processes).
- `npx expo-doctor`: 20/20 checks passed.

## Whole-phase review (opus, high) and senior review (fable, high)

- Whole-phase: BLOCKERS, one HIGH (Home never re-checks the date: stale "Spent this month" after a month change). M1 drill rows not checked for membership; M2 Settings category totals outside the walk; M3 "Revised" misses category-setting edits (owner, with Awaiting owner 5); M4 TransactionDetail blank (fixed above); M5 PL4-8 not logged (logged in design doc 32). L1 start day 15 and archived; L2 notes.
- Senior: the same HIGH, plus Overview's panel and Split link re-resolve `'this'` at tap time. MEDIUM perf (category() range, 7-month history reads, unvirtualised category list) and LOW items deferred with reasons in the plan.

## Drill-proof hardening (worker, sonnet, high; tests only; main thread read)

- Every drilled row must pass the domain `matchesDrill`; a temporary stray-row test (a `move` in the Spent drill; a relabelled category row) passed total, page sum and count and failed only on "1 stray rows".
- `categoryTotals(m)` equals `category(m, id).spent` for every category; the system "Not recorded" (balance fixes) is asserted absent, as Settings never lists it.
- D-02 with month start day 15 and an emptied, archived UPI wallet.
- 19,649 figures over 95 dataset months, 7 datasets; reportDrills 35.3 s. Worktree check exit 0, 2722 passed. No defect.

## H1 date rollover (worker, sonnet, high) · combined reviewer: APPROVE

- Home uses `useReloadOnFocus` (new `reload.forget()` keeps the "Check a balance" reload on next focus). The hook re-runs its data-or-date check on AppState 'active' while the screen is focused, and removes the subscription on unmount: every screen on the hook rolls over on resume.
- Overview, Where it goes, Home and the Reports hub pass the shown month key (not `'this'`) to `explain` and child routes. Transactions adopted the hook (a focus after a failed load retries; a failed version read alone no longer shows Error; list-read failures still do).
- RED: `Expected number of calls: 2 / Received: 1` (AppState); `Unable to find ... "1 Sep · Sep 2026"` (Home); then 6 failed (keys, Transactions). Worktree check exit 0, 2730 passed.
- Review LOWs (category editor Spent row; Transactions loadMore period) deferred to Phase 5's first task.

## Browser check, Phases 1-4 (Expo web, 360 × 760; agent, sonnet, high)

- 14 scenario groups: first run and reload; setup; add sheet (calculator, expense, received, move, new category, payee, note, past date); edit, delete, Undo, duplicate; list, search, filters; categories; Hide all; private account; card purchase and payment; balance check and fix; money back; Outside; archive; Reports (empty states, four tabs, Home → Overview → category → entry → Back ×3, calendar, panels, Where it goes, Must-pay / Flexible, month columns, Revised, drills and Load more, About, limits). 13 pass, 1 fails.
- Hand sums: 200 + 3,000 + 340 + 340 − 500 = 3,380 (Spent); 61 rows = 3,436; Food 58 rows = 736; Kept 2,000 − 3,380 = −1,380 (−69 %).
- F1 REAL: the day header total counts only loaded rows (a day of 56+ rows reads "Today ₹50" until Load more). Fix dispatched.
- F2 REAL: the Undo toast covers the "+" button, so the next tap undoes the save (prototype overlaps too). BD-67: the toast moves above the button. Fix dispatched with M1 (move "To" not preselected) and M2 ("Duplicate to today" offered on rows that cannot be copied).
- Copy notes, not fixed: the Move "From" picker title "Paid from" (prototype 2611); the "Came back" filter reads "-₹500 spent (net of ₹500 came back)"; merge on an unused category reads "Moves all 0 transactions". Logged for the owner.
- Web-only noise ignored: RN accessibility props, `useNativeDriver`, `AccessibilityInfo.sendAccessibilityEvent`, the dev-plugins websocket.
- Phone only: hardware Back, 200 % text, keyboard over sheet inputs, TalkBack, timings and fps, APK size, device SQLite.

## Browser fixes F2, M1, M2 (worker, sonnet, medium) · combined reviewer: APPROVE

- Toast bottom = FAB bottom offset + FAB size + space[8] (+ inset), shared constants in navigation/TabBarHeight.tsx: 88 → 138 at rest (BD-67). New `domain/validation/editRules.ts` `canDuplicate` (service and screen share it). Move "To" preselects the first active account that is not From (BD-68).
- RED: 9 failed (toast "Expected 138, Received 88", "192/142"; To "Expected bank, Received null"; Duplicate rendered on money-back, start and correction rows). Worktree check exit 0, 2736 passed.
- Review LOWs deferred to Phase 5's first task (archived-account Duplicate; From equal to the preselected To).

## Browser fix F1 (worker, sonnet, high) · combined reviewer: APPROVE

- A page holds 50 rows plus the rest of the 50th row's day (BD-69); `pageOf` reads 51 rows, then 500 per statement only if the day runs on (a 2,000-row day = 5 statements). Serves the Transactions list, search, drill lists and the category screen. No perf pin changed.
- RED on the old source: 4 failed (a 600-row day: expected 600, received 50; screen: expected 56 rows, received 50; two day-group diffs). Worktree check exit 0, 2735 passed.
- Review: no test loosened; about 20 expectations changed because of the whole-day rule (51/101/55 counts; fixtures ending a day at row 50). Main thread restored the mixed time/created_at walk so the first page breaks mid-day (12 a day, pages [60, 60]) and added an upper bound to the deep-cursor test (56/56 pass). Docs 17, 21, the phase-2 brief and BD-64's reason amended per BD-69.

## Browser re-check (HEAD 784b7a7) and sign-off

- F1, F2, M1, M2 all pass: "Today ₹3,436" on the first page (67 rows) with no repeat across pages; toast ends at y621, + starts at y629, tapping + opens the sheet and keeps the entry; Move preselects From Paytm / To Salary bank; balance-fix and money-back rows offer only Edit and Delete.
- `npm run check` exit 0, 2740 passed, perf 25; expo-doctor 20/20.
- **Phase 4 signed off 2026-12-27** under the owner's rule (reviews and checks green, browser check passes). No merge to `main`.
