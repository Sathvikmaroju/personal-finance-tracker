# Phase 3 "Financial correctness" Implementation Plan

> Approved by the owner 2026-12-26, with PL-2, PL-3 and the T-64/T-65/T-69 split confirmed.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. UI tasks also follow the phased frontend flow in "UI flow" below.

**Goal:** Every event in doc 04 that P0 keeps is modelled correctly (doc 28 Phase 3, loans removed by EX-07). A person can record money that came back (refunds and reimbursements), move money to and from "Somewhere else" under a label, check an account against reality and fix the gap, use a credit card through its whole life, and archive an account only at zero. "Done when" (doc 28): a ₹3,000 card purchase followed by a ₹3,000 payment shows ₹3,000 of spending, and every scenario in datasets D-06 and D-08 reconciles against its independent manifest (D-07 is deferred with loans).

**Architecture:** The same four layers under `code/src/` (engineering doc 25 §11). The domain gets the balance-check maths (INV-16), the refund date rule (BD-03) and the Outside per-label summary (EX-06). The data layer gets a `balance_checks` repository and a startup link check. The application layer gets `BalanceCheckService` and `TransactionService.recordMoneyBack`, and the correction edit and delete paths keep their balance check in step (EX-05, doc 04 §5). The undo slot learns two things: `balance_checks` rows in change sets, and an "action" entry, so the toast Undo and the persistent "Undo this fix" share one write (BD-58). Then the fixtures load D-06, D-08 and D-10 through the real services, and the screens arrive last, after the owner approves one batch of new copy.

**Tech Stack:** As Phase 2 (`docs/build/plans/phase-2.md` header): Expo SDK 58, React Native 0.88.2, React 19.3.0, TypeScript ~6.0.3 strict, Jest ~30.5.2 with `jest-expo ~58.0.18`, `@testing-library/react-native ^14.1.0`, `expo-sqlite ~58.0.20`, Node 22 `node:sqlite` in Jest, React Navigation (BD-29), `react-native-svg` (BD-32). **No new package in Phase 3.** Device testing stays in Expo Go (BD-42).

**Spec:** `docs/engineering/28_Implementation_Plan.md` Phase 3 and its "Amended 2026-11-15" note, read with engineering docs 03 §9, 04 (§3-§5, §7.1, §8-§11), 05 (INV-03, INV-06, INV-09, INV-11, INV-16), 22 (Groups A, D, F), 23 (D-06, D-08, D-10, generator requirements), 26 (§1, §2, §7); shared docs 02 §7, 10 (F-05 to F-07, F-09, F-10, F-24), 11 (S-14), 12 (C-10, C-34), 18 §6; design doc 30 (P1-32, P1-34, P1-36, P1-43, P2-02), design doc 32 (D-02, D-18, D-18a, D-19a, D-22, D-23, BD-03, BD-31, BD-53 to BD-58), design doc 33, `docs/shared/Requirements_Exceptions.md` (EX-01, EX-05, EX-06), and the prototype `docs/design/prototype/Personal Finance App.dc.html` (cited by line). The scout inventory `docs/build/plans/phase-3-inventory.md` was checked against the code; its errors are listed in "Adversarial pass".

## Decided

| ID | Question | Decision | Used in |
|---|---|---|---|
| BD-55 | "Interest & charges" in the Spent picker (T-12, T-13) | Shown in the full Spent category list (A–Z, BD-47); not renamable or deletable; joins the quick grid only by use. Overrides D-29 here. Owner, 2026-12-26. | Task 8 |
| BD-56 | Outside labels (T-30) | The 3 prototype presets plus a typed label of up to 40 characters. Owner, 2026-12-26. | Tasks 3, 20 |
| BD-57 | Phase 3 test scope | T-83, T-87, T-88, T-92, T-95 move to the phase that builds their feature; T-23…T-27 and T-82 stay deferred (EX-07). Owner, 2026-12-26. | Coverage table |
| BD-58 | Balance-check fix Undo | Both: the toast Undo (until the next action, D-02) and "Undo this fix" on the account screen until the next balance check of that account. Owner, 2026-12-26. | Tasks 1, 7, 22 |
| BD-54 (part) | Phase 2 sign-off | Money-back and correction rows keep their accounts (C-33). The 10k-row phone timing moves to Phase 8. Owner, 2026-12-26. | Tasks 3, 10; Phase close |
| MT-1 | A balance check that matches | Stored as a `balance_checks` row with `difference_paise = 0`, `outcome = 'ignored'`, `resulting_transaction_id = NULL`, and no transaction. The schema allows it: `ck_bc_outcome` checks only the value list and no CHECK couples outcome to the transaction (`code/src/data/schema/v1.ts:271-287`). Main thread, 2026-12-26, open to owner revision. | Task 7 |
| MT-2 | Schema | No schema change and no migration in Phase 3 (`v1.ts` already holds `outside_label`, `back_of_id`, the `correction` shape, the `not_recorded` and `interest` seeds and `balance_checks`). Main thread, 2026-12-26, open to owner revision. | All |
| MT-3 | Correction edit | A correction keeps its kind and its account on edit (D-22, C-33, BD-54). `applyEdit` stops allowing an account swap (`editRules.ts:56-64`). Main thread, 2026-12-26, open to owner revision. | Task 3 |
| MT-4 | New copy | Every new UI line not in the prototype is collected in one Phase 3 brief addendum (Task 4) and approved by the owner in one batch, like BD-51. A spec phrase that differs from a prototype phrase follows the prototype (D-29) unless design doc 32 or 33 or doc 30 §9 says otherwise. Main thread, 2026-12-26, open to owner revision. | Task 4, gate G1 |
| MT-5 | Cross-label "put in" total | Not built anywhere (EX-06, doc 30 P1-34). Main thread, 2026-12-26, open to owner revision. | Tasks 11, 25 |
| MT-6 | Phase close | Carries one EAS build (APK ≤ 25,000,000 bytes, BD-42; the owner runs it) and the Expo Go `[perf]` timing from Phase 2, adds the Phase 3 device check, a senior review before it, and owner sign-off. Main thread, 2026-12-26, open to owner revision. | Phase close |
| PL-1 | How the toast Undo of a balance-check fix works | The toast Undo calls the same `BalanceCheckService.undo` as "Undo this fix" (an "action" entry in the undo slot, Task 1). It deletes the correction and sets `outcome = 'ignored'` and `undone_at`, as T-66 and doc 04 §10 require. An inverted change set would delete the check row instead. Planner, 2026-12-26, open to owner revision. | Tasks 1, 7 |
| PL-2 | Automatic notes | A correction and a money-back row store no note. The prototype writes "Found by a balance check" (line 2993, `base.note`) and "Came back" (line 4566), but its list sub-line already says both (lines 4311-4312) and appends the note again when notes are shown (line 4314). Planner, 2026-12-26; confirmed by the owner 2026-12-26. | Tasks 6, 7 |
| PL-3 | Money-back time | `recordMoneyBack` stores `time = NULL` (doc 26 §1 takes no time). This keeps the D-02 dump hash unchanged when the loader switches to the service, which is a strong regression signal. Planner, 2026-12-26; confirmed by the owner 2026-12-26. | Task 6 |
| PL-4 | Balance-check race | `submit` takes the app figure the user saw (`expectedAppBalance`); a different in-slot figure is `stale_write` (Phase 2 write discipline). An extension of doc 26 §7, not a contradiction. Planner, 2026-12-26. | Task 7 |
| PL-5 | INV-03 | Enforced by `ck_tx_shape` (`v1.ts:195`), validator rule 4 (`shape`) and the chip mapping in `record()`. Phase 3 adds named tests, not a third copy of the rule in the Writer. Planner, 2026-12-26. | Tasks 3, 14 |
| PL-6 | "Interest & charges" elsewhere | It also appears in the Transactions category filter (`filterModel.ts:113`), because rows will carry it. The Settings Categories list keeps hiding system rows. Planner, 2026-12-26, open to owner revision. | Task 8 |

**Owner approvals still needed:**
1. **Gate G1: the Phase 3 copy and design batch** (Task 4 addendum, the BD-51 pattern). UI Tasks 15, 19, 20 and 22-25 start only after it. It includes the Outside label grouping rule (case and spaces ignored, latest spelling shown) and the "card in credit" check input.
2. **T-64, T-65, T-69 partial coverage.** BD-57 did not cover these three. Phase 3 tests what Phase 3 code has: T-64 for Spent and Received (Kept is Phase 4), T-65 as the INV-09 predicate (shares, limits and baselines arrive in Phases 4-6), T-69 as the correction's own detail explanation (the Reports drill panel is Phase 4). The rest is re-run in those phases (Deferred). **Confirmed by the owner 2026-12-26.**
3. **The EAS build at close.** It uploads the project to Expo's build service, counts against the 15 free builds, and asks for `android.package`, a project ID and a keystore, which it writes to `app.json` (PROGRESS Deferred). The owner runs it; the `app.json` change is committed only with approval.

No schema question is open: MT-1 fits schema v1.

## Spec conflicts found while planning

Log each open conflict at the start of the task named, in `docs/shared/Requirements_Exceptions.md` or design doc 32 (main thread). Never fix a conflict with a silent edit to a requirement.

1. **Matched check storage (C8).** Doc 26 §7: "`Matched` writes no record". Doc 18 §6 ("Checked on 12 Mar — matched"), the prototype hero note (line 3803) and BD-58 ("until the next balance check") need a stored check. Decided by MT-1. Task 7 step 0 logs it in design doc 32.
2. **Owed-less wording (C7).** The prototype writes an income-side correction with income copy (lines 2975, 2987). D-18a and doc 04 §5 write a `to`-side correction counted nowhere; doc 30 P1-36 asks for "owe less than recorded" wording. Doc 32 and doc 30 §9 win; Task 4 proposes the copy.
3. **"Great — mark as checked" (C13).** Prototype line 2973 vs doc 30 P1-36 ("free of 'Great'"). Doc 30 §9 wins: "Mark as checked".
4. **Refund account and date (C9).** Prototype `recordBack` (lines 4565-4568) always credits the parent's account, dated today. D-23 and BD-03 win: account changeable, date from the purchase date to today.
5. **Cross-label total (C4).** Prototype lines 3702 and 3956 sum all labels. EX-06 and doc 30 P1-34 forbid any aggregate (MT-5).
6. **Outside as a source (C6).** The prototype excludes system accounts from the "from" picker (line 2608). Doc 30 P1-34 adds Outside as `from` for Moved only. Doc 30 §9 wins.
7. **Confirmation copy (C3).** Spec "Paid ₹X toward your card" (doc 10 F-05, T-04) and "Took out ₹5,000 cash" (T-19) vs the prototype toast "Moved ₹X from A to B" (lines 2180-2182), as built (`AddSheet.tsx:318-330`). The prototype wins (D-29); T-04 and T-19 assert numbers.
8. **T-07, T-08 and T-32 copy (C10).** "fully refunded", "₹0 left to refund" and "This also deletes 1 refund" vs the prototype ("Came back in full", line 4422; the action hidden once nothing remains, line 4436; the built delete sheet). The prototype wins; the tests assert the rules (`back_exceeds_parent`, the hidden action, the cascade).
9. **Archive guided flow (T-81, F-24).** Doc 22 T-81 text "Move the remaining ₹5,000 to…" and F-24 "completes the archive afterwards" vs the prototype banner "Move the remaining ₹X first" with "Move it somewhere" and no automatic archive (line 4090). The prototype wins (D-29), with doc 30 P1-32's direction fix (already built, `AccountEditorScreen.tsx:437-441`). Task 12 logs it in design doc 32.
10. **Correction edit scope (C12).** Doc 04 §5 "Amount only" vs D-22 ("everything editable; links always preserved") and C-33. D-22 wins for amount, date, time and note; MT-3 keeps the account.
11. **Closing timing (BD-54 vs the Phase 2 carry-over).** PROGRESS Deferred carries "load D-14 at 10k rows" to Phase 3 close; BD-54 (newer) moves the 10k-row phone timing to Phase 8. Phase 3 close reads the `[perf]` lines on the owner's own data only.
12. **D-06 cash advance.** Doc 23 D-06 lists "Bank + 2 cards" and "one cash advance"; doc 04 §7.1 records a cash advance as Card → Cash. The generator keeps the account list and records the advance as Card → Bank: the same `move` semantics (owed rises, Spent 0). Test-data choice (the assistant's call), stated in `d06.ts`. T-14 itself runs with Cash in Task 14.
13. **Refund side effects in P1-43.** Doc 30 P1-43 also asks for the "Revised" period flag and a negative-category explanation. Both live in the monthly review and the reports (doc 28 Phase 4). Deferred to Phase 4; Phase 3 builds the date, the account and the refunded badge.

## Global Constraints

- **Design brief wins over task text for UI:** `docs/build/design/phase-2-ui-brief.md` plus the Phase 3 addendum `docs/build/design/phase-3-ui-brief.md` (Task 4), once the owner approves it (gate G1). Where a task describes a screen differently, build what the brief says.
- **Scope:** doc 28 Phase 3 minus every loan behaviour (D-03c, EX-07: F-10 loan model, loan accounts, interest split and `group_id`, loan balance-check drift, D-07) and minus the BD-57 tests. The Loan subtype stays hidden (G-35). No lending copy (L-07 is for later).
- **Boundaries** (doc 25 §12, enforced by `npm run check` and at review): no financial arithmetic outside `domain/` (view models call domain functions; SQL holds no money sum, doc 30 line 13; BD-33 is the one sanctioned assertion-only fallback) · no SQL outside `data/` · no platform or framework type in `domain/` · `app/` never imports `data/` and calls services only · no money formatted outside `src/app/format/` · no derived value persisted except `monthly_rollups` · no networking API · every write path re-asserts invariants before commit.
- **Write discipline:** every service write goes through `writer.run(prepare)`. `prepare(tx)` reads every precondition through `tx`, then returns the plan and its statements. A precondition that differs from what the caller saw returns `ConstraintViolation('stale_write')` with no `diagnostics_log` row. **New in Phase 3:** a write that changes a `balance_checks` row declares it in `otherRows`. Its statements insert a check row **after** the correction it names, and update a check row (clearing `resulting_transaction_id`) **before** deleting that correction, so the `ON DELETE SET NULL` action never fires and `total_changes()` equals the declared count (`writer.ts:224-240`; P2-T07 measured that FK actions count).
- **Money:** branded integer paise; every operation asserts `Number.isSafeInteger`. Typed input goes through `domain/calculator.ts`. No `parseFloat` on a money path (the prototype's `parseFloat` at lines 2967 and 4543 is not copied).
- **Source precedence** (`.claude/CLAUDE.md`): design doc 32 > design doc 33 > design doc 30 §9 > the prototype > the spec. Build the fixed behaviour from doc 33, never the defect.
- **Undecided gaps:** Phase 3 touches none. G-40 stays closed: no reliability sentence, no "Just starting", no Home "Check a balance" prompt (Phase 4, BD-57). G-60 and G-41 as Phase 2 (no Preferences screen). Any G-xx a task meets: stop and ask.
- **Not built:** the prototype's "Jump to a screen" panel, Tweaks and sample datasets (G-67, G-68); loans and lending, including the "Money lent" section (prototype line 3701) and the label sheet's lending sentence (line 2763); PDF (BD-06).
- **Visual tokens and copy:** colours from the prototype CSS blocks (lines 14-29) through `useTheme()`; type, spacing and radius tokens as Phase 2 (FX-24: no literal sizes); copy from the prototype unless design docs 32 or 33 or doc 30 §9 change it; every other line from the approved addendum.
- **Errors:** every mutating service returns `Result<T, DomainError>` and never throws for an expected failure (doc 26). No message, log line or `diagnostics_log` row holds an amount, a payee, a note or a label (doc 20 §3). A screen composes amounts with the formatter.
- **Undo** (D-02, C-21, BD-53, BD-58): no timer; valid until the next action; opening a sheet clears it (FX-03). Phase 3 adds Undo to "money came back" and to a balance-check **fix** (a matched check offers none, prototype line 3005). A service registers its undo after the write commits. "Undo this fix" (account screen) is not the undo slot: it is `BalanceCheckService.undo`, valid while the check is the account's latest.
- **Real data:** the owner's phone holds real data. No schema change, no migration, no erase. A code path that reads old rows must accept Phase 2 rows (no `balance_checks` rows exist yet). The device check works on a throwaway test account and removes it afterwards.
- **Dependencies:** none new. Never `expo-updates`, `expo-dev-client`, analytics, crash reporting, ads or a network package. Read the docs of the installed version before any Expo, React Native or React Navigation API. Do not rely on memory.
- **Test data and helpers:** seed `pf-tracker-v1`, anchor `2026-08-16`, `testClock(ANCHOR_TIMESTAMP)` (with `clock.set`), `seededIdGenerator(...)` (doc 23). Reuse the Phase 2 helpers (`writer.test.ts`: `db`, `writer`, `tx()`, `account()`, `spend()`, `backOf()`, `planFor()`, `insert()`; `services.test.ts`: `open(clock)`, `s`, `newAccount()`, `category()`, `storedRows()`, `version()`, `unwrap()`; `acceptance.groupA.test.ts`: `rupees()`, `balance()`, `month()`, `invariantsHold()`). Every test that opens `node:sqlite` starts with `/** @jest-environment node */`, or `/// <reference types="node" />` for an RNTL test.
- **UI tests** assert rendered text, roles, accessible labels, state changes, handlers and error states, never pixel values, hex colours or style class strings. They use real services over `openNodeSqliteDatabase(':memory:')` where possible.
- **Shared files owned by the main thread:** `src/domain/errors.ts`, `docs/build/PROGRESS.md`, route registration in `src/app/navigation/routes.ts` and `RootNavigator.tsx`, and every entry in design doc 32 and `Requirements_Exceptions.md`. Before a group starts, the main thread adds every error rule the group's tasks list under "Error rules", in one commit. Agents never edit these files.
- **Git:** branch `feat/app-build`. Standing approval (docs/build/README.md "Task end", owner 2026-11-29): commit and push once `npm run check` is green and the reviewers approve. Ask the owner first for a G-xx gap, a package, a source conflict, an unresolved review finding, phase sign-off, merging to `main`, the EAS build, or anything irreversible. Subagents never commit or push.
- **Tracker** (docs/build/README.md): write ahead (`[~]`) before each step; `[x]` with fresh command output after.
- **Agents:** at most **4 agents run at once (owner, 2026-12-26), reviewers included**; an inline task counts as one. A group's reviews run after its workers return, in task order, in waves that keep the total at 4 or fewer.

### Close-out steps (referenced by every task as C0-C4)

- **C0 (first step):** copy `docs/build/tasks/_TEMPLATE.md` to `docs/build/tasks/P3-Tnn.md`. Fill Goal, Done when, Files, Mode. Mark it `[~]`. The main thread sets Task, Status `[~]` and Next action in `docs/build/PROGRESS.md`. Before Task 1, the main thread replaces the "Phase 2 tasks" checklist in PROGRESS.md with a "Phase 3 tasks" checklist (the 26 titles below; Phase 2 keeps one summary line).
- **C1:** in `code/`, run `npm run check` (scans, typecheck, tests, perf gate). Expected: exit 0. Quote `Tests: N passed, N total` and the exit code in the task log. A changed read count in the perf gate is re-pinned on purpose, with old and new values in the log.
- **C2:** mark the steps `[x]` in the task log with the evidence. The main thread marks the task `[x]` in PROGRESS.md, adds a "Last verified state" line and sets Next action.
- **C3:** `git add` exactly the task's files plus its task log (the main thread adds PROGRESS.md). Dispatch the reviewers with the diff (risk level in the task header: normal = one combined reviewer; high = a spec reviewer and a quality reviewer as separate agents). Fix confirmed findings; re-run C1.
- **C4:** on a green C1 and reviewer approval, the main thread runs `git commit -m "<message>" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"` and `git push`, and records the hash in the task log. If any "ask the owner" condition holds, it writes the proposed message under "Awaiting owner" in PROGRESS.md and stops instead.

### UI flow (global rule F9, for Tasks 4, 15, 19, 20, 22-26)

1. **Decide:** Task 4 writes the addendum with the `ui-ux-pro-max` skill. The prototype is the aesthetic authority (D-29); the addendum maps it and lists every new line and layout for one owner approval (gate G1).
2. **Build:** each screen task reads both briefs and uses the `frontend-design` skill. It never re-decides direction.
3. **Polish:** Task 26 reviews every Phase 3 screen with `design-taste-frontend` (app-screen mode).
4. **Verify:** RNTL tests in every task; the owner's phone in Expo Go at close. Playwright does not apply (no web build).

Load one design skill per phase. A screen task loads only `frontend-design`.

## Review Focus

1. **A balance check is one atomic write:** the check row and its correction together, or the check row alone when it matches (MT-1). The direction comes from the account class (INV-16). The owed-less correction counts in no total (D-18a). Pinned in Tasks 2, 7.
2. **Both Undo paths restore the same state** (BD-58, T-66): the correction is gone, the check is `ignored` with `undone_at`, the balance is back. Only the account's latest check can be undone. The toast Undo is refused after any other write. Pinned in Tasks 1, 7, 22.
3. **Foreign-key order and declared rows:** the check row is written after its correction and cleared before its correction is deleted; account delete declares the account's checks; `total_changes()` always equals the declared count. Pinned in Tasks 1, 5, 7, 10.
4. **EX-05:** a correction's amount edit updates `difference_paise` in the same write; a correction's delete reverts its check to `ignored`; the startup link check finds no divergence. Pinned in Tasks 2, 5, 10, 17.
5. **Refunds:** the refunded-so-far total is read inside the write slot; the date runs from the purchase date to today (BD-03); any active account may receive it (D-23); a parent cannot be moved after its refunds or below them. Pinned in Tasks 3, 6.
6. **Spending stays exact:** a refund nets in the parent's category in its own period; a card payment, a cash advance, a card-to-card move and any Outside move are never spending; D-06, D-08 and D-10 reconcile to independent manifests. Pinned in Tasks 9, 14, 16-18.
7. **Outside:** no aggregate anywhere; a label whose net is ≤ 0 shows "fully withdrawn" and no amount; Outside is a Moved source or destination, never Received. Pinned in Tasks 3, 11, 20, 25.

## File map

| Path (under `code/`) | Responsibility | Task |
|---|---|---|
| `src/domain/changeSet.ts`, `src/data/repositories/rowSnapshotRepository.ts`, `src/application/undoService.ts` | `balance_checks` in change sets; action entries in the undo slot | 1 |
| `src/domain/balanceCheck.ts` (new), `src/domain/entities.ts`, `src/domain/calculator.ts` | INV-16 maths, correction builder, check state, link check, signed input | 2 |
| `src/domain/validation/{transactionValidator,editRules}.ts`, `src/domain/outside.ts` (new) | BD-03 rule, correction keeps its account, parent date rule, per-label summary | 3 |
| `docs/build/design/phase-3-ui-brief.md` (new) | Addendum: prototype map, new copy, new layouts | 4 |
| `src/data/repositories/balanceCheckRepository.ts` (new), `src/data/startupChecks.ts`, `src/application/accountService.ts` | Check rows, startup link check, account delete with checks | 5 |
| `src/application/transactionService.ts`, `src/testfixtures/load.ts` | `recordMoneyBack`; loader backs through it | 6 |
| `src/application/balanceCheckService.ts` (new), `src/application/createServices.ts` | `prepare`, `submit`, `undo`, `lastChecks`, `mayPrompt` | 7 |
| `src/domain/listing.ts`, `src/app/screens/add/CategoryPickerSheet.tsx`, `src/app/viewmodels/filterModel.ts` | BD-55, INV-09 predicate | 8 |
| `src/data/repositories/transactionRepository.ts`, `src/application/transactionQueryService.ts` | Money-back rows: parent payee and category, category filter, refund totals; Outside rows | 9, 11 |
| `src/application/transactionService.ts` | Correction edit and delete keep the check in step | 10 |
| `src/app/screens/accounts/AccountEditorScreen.tsx` | Archive guided move | 12, 23 |
| `src/testfixtures/{dataset,load}.ts`, `src/testfixtures/{d06,d08,d10}.ts` (new) | Check and label steps; three generators | 13, 16-18 |
| `src/application/__tests__/acceptance.groupA.test.ts`, `acceptance.groupDF.test.ts` (new), `src/testfixtures/__tests__/t93.test.ts` | Acceptance suites, dump pins | 14, 21 |
| `src/app/screens/transactions/MoneyBackSheet.tsx` (new), `src/app/viewmodels/moneyBackModel.ts` (new), `src/app/screens/add/DateSheet.tsx` | Refund sheet (C-34) | 15 |
| `src/app/screens/accounts/BalanceCheckSheet.tsx` (new), `src/app/viewmodels/balanceCheckModel.ts` (new) | S-14 sheet | 19 |
| `src/app/viewmodels/addSheetModel.ts`, `src/app/screens/add/{OutsideLabelSheet,AddSheet}.tsx` | Outside as a source; typed label | 20 |
| `src/app/screens/accounts/{AccountDetailScreen,AccountsScreen}.tsx`, `src/app/viewmodels/{accountDetailModel,accountsModel}.ts` | Hero note, Check button, "Undo this fix", "checked" date | 22 |
| `src/app/screens/settings/{SettingsScreen,BalanceCheckChooserSheet}.tsx` | Settings "Balance check" row (S-19, P2-02) | 23 |
| `src/app/viewmodels/{transactionListModel,transactionDetailModel}.ts`, `src/app/components/TransactionRow.tsx` | Money-back titles, refunded badge, correction explanation | 24 |
| `src/app/screens/accounts/OutsideScreen.tsx` (new), `src/app/viewmodels/outsideModel.ts` (new) | "Somewhere else" screen | 25 |

Tests live beside the code in `__tests__/` folders.

## Order and parallel groups

Groups run in letter order. All tasks in one group start together and share no file. A group has at most 3 tasks; an inline task counts as one. Each dispatched agent runs in its own git worktree (Agent `isolation: "worktree"`, docs/build/README.md "Worktree agents"); the main thread applies each diff in task-number order and runs C1 on the result. High-risk inline tasks get both reviews before the next group starts.

**Gate G1.** UI Tasks 15, 19, 20 and 22-25 need the owner's approval of the Task 4 addendum. If G1 is not passed when their group starts, the group runs without them and they move to the next group that has room (the overnight rule in PROGRESS.md).

| Group | Tasks | Why they can run together (dependencies already met) |
|---|---|---|
| A | 1 (inline) ∥ 2 ∥ 3 | Undo and snapshots vs balance-check domain vs validator, edit rules and Outside summary |
| B | 4 (inline) ∥ 5 ∥ 6 | Addendum (docs) vs check repository, startup check, account delete (needs 1, 2) vs `recordMoneyBack` and loader (needs 1, 3) |
| C | 7 (inline) ∥ 8 ∥ 9 | `BalanceCheckService` (needs 1, 2, 5) vs BD-55 pickers vs money-back read side |
| D | 10 ∥ 11 ∥ 12 | Correction sync in `transactionService.ts` (needs 5, 7) vs Outside read side (needs 3, 9) vs archive move |
| E | 13 ∥ 14 ∥ 15 | Fixture steps (needs 6, 7) vs Group A acceptance (needs 6, 8, 9, 11) vs refund sheet (needs 6, G1) |
| F | 16 ∥ 17 ∥ 18 | D-06 vs D-08 (needs 10) vs D-10 (needs 11); all need 13 |
| G | 19 ∥ 20 ∥ 21 | Check sheet (needs 7, G1) vs Outside in the add sheet (needs G1) vs Group D/F acceptance and dump pins (needs 16-18) |
| H | 22 ∥ 23 ∥ 24 | Account screens (needs 19) vs Settings row and `start_locked` link (needs 19, 12) vs list and detail rows (needs 5, 9) |
| I | 25 (alone) | "Somewhere else" screen (needs 11; `AccountsScreen.tsx` after 22) |
| J | 26 (alone) | Polish and accessibility across Phase 3 screens |

## T-id coverage (46 in scope after BD-57)

| T-id | Task | Note |
|---|---|---|
| T-01, T-02, T-19, T-20, T-21, T-22 | 14 | Exist (`acceptance.groupA.test.ts:55-115`); re-run under the T-86 writer wrapper. T-19 copy per conflict 7. |
| T-03, T-04, T-05, T-09, T-10, T-11, T-14, T-17, T-18 | 14 | Card moves; Available unchanged; T-18 "₹2,400 in credit" via `summary().inCredit` and `formatBalance` (the P1 signal is Phase 6). |
| T-06, T-07, T-08, T-31, T-32 | 14 | Through `recordMoneyBack` and `delete`; T-31 through the category filter (Task 9). |
| T-12, T-13 | 14 | `out` from the card in `interest` (BD-55). |
| T-15 | 14 | Exists (`services.test.ts:295`); re-run. |
| T-16 | 14 | Exists (`AccountEditor.test.tsx:169`); re-run, no change. |
| T-28, T-29, T-30 | 14 | Moves and the per-label summary (Task 11). |
| T-60, T-61, T-62, T-63, T-66, T-67, T-68 | 7 | Service level; T-68 as the pure rule plus `mayPrompt` (the prompt surface is Phase 4). |
| T-64 | 21 | Spent and Received; Kept is Phase 4 (owner approval 2). |
| T-65 | 8 | INV-09 predicate; shares, limits, baselines in Phases 4-6 (owner approval 2). |
| T-69 | 24 | The correction's detail explanation; the Reports panel is Phase 4 (owner approval 2). |
| T-81 | 12 | Service (`accounts.test.ts:336-350`, tagged) and the editor flow. |
| T-84 | 17 | Over D-08, as doc 22 names. |
| T-85 | 18 | Over D-10, as doc 22 names. |
| T-86 | 14 | Every suite A write checked by a wrapping writer (doc 22: "extends to suite A in Phase 3"). |
| T-89 | 21 | `start` in no list summary; Income 0. Report side is Phase 4. |
| T-90, T-91, T-94 | 21 | Exist (`transactionValidator.test.ts:183`, `v1.test.ts:326`, `money.test.ts`); re-verified. |
| T-93 | 21 | Pins for D-06, D-08 and D-10 next to D-02 in `t93.test.ts`. |

Not in Phase 3: T-83, T-87, T-88, T-92, T-95 (BD-57); T-23…T-27, T-82 (EX-07).

---

### Task 1: Undo and snapshots learn `balance_checks`; action entries in the undo slot — inline (high risk) · Group A

`balance_checks` is not a `SnapshotTable` (`changeSet.ts:4-10`, `rowSnapshotRepository.ts:9-16`), so no write can declare a check row. Its rows reference `transactions`, so the generic apply order (other-row inserts first, deletes last, `changeSet.ts:85-97`) would break the foreign key and fire `ON DELETE SET NULL`.

**Files:**
- Modify: `code/src/domain/changeSet.ts`, `code/src/data/repositories/rowSnapshotRepository.ts`, `code/src/application/undoService.ts`
- Test: `code/src/domain/__tests__/changeSet.test.ts`, `code/src/data/repositories/__tests__/rowSnapshotRepository.test.ts`, `code/src/application/__tests__/undo.test.ts`

**Error rules:** none.

**Interfaces:**
- `SnapshotTable` gains `'balance_checks'`; `SNAPSHOT_TABLES` and `INSERT_RANK` list it.
- `applyOrder`: `balance_checks` is **transaction-dependent**. Its inserts run after the transaction inserts; its deletes run before the transaction deletes; its updates keep step 4 (after transaction inserts and updates, before transaction deletes). Every other table keeps its Phase 2 place.
- `UndoLabel` gains `'moneyBack' | 'balanceCheck'`.
- `UndoService.registerAction(label: UndoLabel, canonicalVersion: number, apply: (expectedVersion: number) => Promise<Result<void>>): void`. The same "a later registration wins" guard as `register` (`undoService.ts:73-79`). `apply()` empties the slot first; for an action it returns `apply(canonicalVersion)` unchanged (the action checks the version inside its own `prepare`). `current()` and `clear()` treat both kinds alike.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:**
  - `changeSet.test.ts`: the inverse of `{ inserted: [correction C], otherRows: [insert check K naming C] }` orders `deleteRow K` before `deleteTransaction C`; the forward set orders `insertTransaction C` before `insertRow K`; a set with a check update and a deleted correction orders `updateRow` before `deleteTransaction`; payee and account orders are unchanged (the Phase 2 cases still pass).
  - `rowSnapshotRepository.test.ts`: `get('balance_checks', id)` returns every column; `restore` inserts, updates and deletes a check row; a check row insert that names a missing transaction throws (FK on).
  - `undo.test.ts`: `registerAction` then `apply()` calls the action once with the registered version and returns its result; a second `apply()` is `undo_empty`; a later `register` replaces an action and the reverse; an action registered with a lower version than the slot's is ignored.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest changeSet rowSnapshotRepository undo`. Expected: FAIL (`'balance_checks'` is not assignable to `SnapshotTable`; `registerAction` does not exist).
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command, then `cd code && npm run check`.
- [ ] **Step 5: C1-C3.** Stage the three files and tests.
- [ ] **Step 6: C4.** Message: `Let change sets and the undo slot carry balance checks; add action undo entries (Phase 3 T01, BD-58)`.

---

### Task 2: Balance-check domain: INV-16, correction row, check state, link check, signed input — dispatch (worker, sonnet, high) · Group A

**Files:**
- Create: `code/src/domain/balanceCheck.ts`
- Modify: `code/src/domain/entities.ts` (the `BalanceCheck` type; mechanical), `code/src/domain/calculator.ts` (`parseSignedAmountInput`)
- Test: `code/src/domain/__tests__/balanceCheck.test.ts`, `code/src/domain/__tests__/calculator.test.ts`

**Error rules:** none (the functions return data).

**Interfaces:**

```ts
// entities.ts (doc 03 §9; amounts signed as the derived balance, negative = owed)
export interface BalanceCheck {
  id: string; accountId: AccountId; checkedAt: IsoTimestamp;
  userReported: Money; appBalance: Money; difference: Money;
  outcome: 'corrected' | 'ignored'; resultingTransactionId: TransactionId | null; undoneAt: IsoTimestamp | null;
}
// balanceCheck.ts
export type CheckDirection = 'missedSpending' | 'missedIncome' | 'owedLess' | 'matched';
export interface CheckOutcome { difference: Money; direction: CheckDirection; correction: { side: 'from' | 'to'; amount: Money } | null }
export function balanceCheckOutcome(cls: AccountClass, appBalance: Money, reported: Money): CheckOutcome;
export function buildCorrection(i: { id: TransactionId; accountId: AccountId; side: 'from' | 'to'; amount: Money; date: IsoDate; time: HhMm; at: IsoTimestamp }): Transaction;
export type LastCheckState = 'matched' | 'fixed' | 'notFixed';
export interface LastCheck { checkId: string; checkedAt: IsoTimestamp; difference: Money; state: LastCheckState; canUndo: boolean }
export function lastCheckOf(latest: BalanceCheck | null): LastCheck | null;
export function differenceAfterEdit(previous: Money, newAmount: Money): Money;     // EX-05
export function mayPromptToday(lastCheckedOn: IsoDate | null, lastPromptOn: IsoDate | null, today: IsoDate): boolean; // T-68
export function checkBalanceCheckLinks(checks: readonly BalanceCheck[], txById: ReadonlyMap<TransactionId, Transaction>): string[];
// calculator.ts (doc 30 P1-36: a leading minus on asset accounts)
export function parseSignedAmountInput(text: string, allowNegative: boolean): Money | null;
```

- `difference` is stored per doc 03 §9 and doc 04 §10: for an asset, reported − app; for an owed account, the app's owed amount minus the reported owed amount, which in signed balances is also reported − app. Negative → `missedSpending`, correction on the **from** side. Positive → `missedIncome` for an asset, `owedLess` for an owed account, correction on the **to** side. Zero → `matched`, no correction. The class names the direction; never compare raw figures elsewhere.
- `buildCorrection`: kind `correction`, category `not_recorded`, the one side set, `note`, `payeeId`, `essential`, `repeating`, `backOfId`, `groupId`, `commitmentId`, `outsideLabel` all null (PL-2).
- `lastCheckOf`: `matched` when `difference = 0`; `fixed` when `outcome = 'corrected'`; otherwise `notFixed` (undone, or its fix deleted). `canUndo` = `fixed`. The caller passes only the account's latest check, so "until the next check" holds by construction.
- `differenceAfterEdit(previous, newAmount)`: the sign of `previous`, the size of `newAmount`.
- `mayPromptToday`: false when the account was checked today or prompted today; user-initiated checks never call it.
- `checkBalanceCheckLinks` returns the IDs of checks that break: `corrected` with a missing, non-correction, other-account or wrong-size transaction, or a side that disagrees with the sign; `ignored` with a non-null `resultingTransactionId` (doc 02 §7 forbidden state; EX-05 "a validation task flags divergence").
- `parseSignedAmountInput('-1200', true)` = −120000; `'-1200'` with `false` → null; `'−1200'` (U+2212) as `-`; otherwise the rules of `parseAmountInput`.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** T-60 (Cash app 2,150, reported 1,900 → −250, `missedSpending`, from side 25,000 paise); T-61 (Bank app 10,000, reported 10,300 → +300, `missedIncome`, to side); T-62 (card app −3,000, reported owed 3,400 = −3,400 → −400, `missedSpending`, from side); T-63 (card app −3,000, reported −2,600 → +400, `owedLess`, to side); matched → no correction; an overdrawn asset (app −500, reported −800) → −300; a card in credit (app +2,400, reported 0) → −2,400; `buildCorrection` passes `validateTransaction` for both sides; `lastCheckOf` for each state; `differenceAfterEdit(−25000, 40000)` = −40000; `mayPromptToday` across the day line; each `checkBalanceCheckLinks` failure; the signed parser cases.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest balanceCheck calculator`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command.
- [ ] **Step 5: C1-C3.** Stage the files and tests.
- [ ] **Step 6: C4.** Message: `Add balance-check maths by account class and the check link rule (Phase 3 T02, INV-16, D-18a, EX-05)`.

---

### Task 3: Refund date rule, correction keeps its account, Outside per-label summary — dispatch (worker, sonnet, high) · Group A

**Files:**
- Modify: `code/src/domain/validation/transactionValidator.ts`, `code/src/domain/validation/editRules.ts`
- Create: `code/src/domain/outside.ts`
- Test: `code/src/domain/validation/__tests__/transactionValidator.test.ts`, `code/src/domain/validation/__tests__/editRules.test.ts`, `code/src/domain/__tests__/outside.test.ts`

**Error rules (main thread adds first):** `back_before_parent`: "Money back cannot be dated before the purchase"; `parent_after_back`: "The date cannot be later than money that already came back". Both queued for the Task 4 copy batch.

**Interfaces:**
- Validator rule 12 (`backRules`, `transactionValidator.ts:157-165`) adds, after the parent checks: `tx.date < parent.date` → `ValidationError('date', 'back_before_parent')` (BD-03). It runs for a new back and for an edited back.
- `editRules.ts`: the `correction` case (`:56-64`) keeps both account sides of `original`; an edit that names a different account on either side → `ValidationError('kind', 'shape')` (MT-3). New `checkDateAgainstBacks(date, backs)` → `ValidationError('date', 'parent_after_back')` when `date` is after the earliest back's date (equal passes). The Task 10 and Task 6 service paths call it.
- `outside.ts`:

```ts
export interface OutsideLabelSummary {
  key: string;                 // grouping key: trimmed, case-folded, inner spaces collapsed
  label: string;               // the spelling of the newest row; 'Untitled' when no label (prototype 1862)
  putIn: Money | null;         // Σ in − Σ out when > 0; null when ≤ 0 (EX-06: no amount shown)
  withdrawn: boolean;          // Σ in − Σ out ≤ 0
  rows: Transaction[];         // newest first (prototype 1868)
}
export function outsideLabelKey(label: string | null): string;
export function outsideLabelSummaries(rows: readonly Transaction[]): OutsideLabelSummary[]; // sorted: putIn desc, withdrawn last
```

"In" is a `move` to `outside`; "out" is a `move` from `outside`. No total across labels is returned (MT-5). The grouping rule goes to the owner in Task 4.
- INV-03 named tests (PL-5): `out` or `in` with both account sides set is rejected (`shape`); a Moved row to a card stays `move`.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** a back dated the purchase day passes (BD-03); one day earlier → `back_before_parent`; an edited back moved before its parent → `back_before_parent`; a correction edit that changes its account → `shape`; amount, date and note edits on a correction pass; `checkDateAgainstBacks` boundaries; Outside: T-28 then T-29 shapes (20,000 in, 50,000 out → withdrawn, `putIn` null); "Mutual fund" and " mutual  FUND " group together with the newest spelling; no label → "Untitled"; the INV-03 tests.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest transactionValidator editRules outside`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command.
- [ ] **Step 5: C1-C3.** Stage the files and tests.
- [ ] **Step 6: C4.** Message: `Add the refund date rule, fixed correction accounts and the Outside label summary (Phase 3 T03, BD-03, D-22, EX-06)`.

---

### Task 4: Phase 3 UI brief addendum (decide phase) — inline · Group B

**Files:**
- Create: `docs/build/design/phase-3-ui-brief.md`

**Content (use the `ui-ux-pro-max` skill; the prototype decides, the addendum maps):** the same sections as the Phase 2 brief, for Phase 3 screens only. Every line cites a prototype line or a decision ID.
- **S-14 balance-check sheet** (template 745-770; `balanceVals` 2962-2991; `recordCheck` 2992-3010): title "Check <account>"; labels "App thinks you have" / "App thinks you owe", "What is actually there" / "What you actually owe", placeholder "Count it and type the amount", input label "Actual amount counted"; diff lines; asset bodies (prototype); **new**: owed-less diff line, body and action (C7, P1-36 "owe less than recorded"); "Mark as checked" (C13); asset input accepts a leading minus (P1-36); a card in credit (the figure shows "₹X in credit"; the reported owed amount is 0 or more); toasts "<Account> matched" (no Undo) and "Recorded ₹X" (Undo).
- **Account detail** (3799-3811): hero notes "Last checked <date> — it matched." / "— a gap of ₹X was recorded." / "You have never checked this account against reality." (3803); **new** note for a fix that was undone or deleted; "Check this balance" (3805); "Undo this fix" (doc 30 P1-36) and its toast (new).
- **Accounts list** (3691): asset sub "· checked <date>" / "· never checked"; owed rows keep the subtype (3700). "Somewhere else" row: "Money put somewhere untracked", "Investments, savings elsewhere" (3702), **no amount** (MT-5).
- **"Somewhere else" screen** (3953-3967): no hero figure; **new** heading and note in place of "this figure joins no total"; per label: aside "₹X put in" or "fully withdrawn"; rows "Put in" / "Taken back out", sub "<date> · <account>"; button "Put money somewhere untracked"; note "Money sent here is never spending and never income. Taking it back out is not income either."
- **Outside label sheet** (2761-2765, BD-56): the 3 presets plus a typed label (new field label and placeholder, 40 characters); the grouping rule (Task 3); Outside in the "From" picker for Moved (P1-34).
- **Refund sheet C-34** (4539-4569): prototype copy; **new**: the account row (picker title "Into which account?" from 2611) and date row (the add sheet's date sheet, earliest day = purchase date); result line uses the chosen account and the period of the chosen date; toast "₹X came back from <payee or category>" (4568).
- **Transaction rows and detail**: money-back title = parent's payee, else its category (prototype copies them, 4567); **new** refunded badge text for full and part (C-10, P1-43); **new** correction explanation rows on its detail (T-69): check date, app figure and counted figure.
- **Settings** (S-19, P2-02, doc 09:136): "Balance check" row; **new** account chooser sheet title.
- **Account editor**: `start_locked` message gains a "Check this balance" action (doc 11 S-13).
- **Archive**: banner and button unchanged (4090-4091); the counter account default (Task 12).
- **New error messages** from Tasks 3 and 7, and the Phase 2 plan-authored messages still queued (`start_locked`, `stale_write`).
- **PC table** (prototype vs spec): conflicts 2, 3, 7, 8, 9 above.
- **ND table** (layouts the prototype lacks): typed-label field, chooser sheet, hero without a figure, badge placement; built from existing patterns (BD-52).

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the addendum.** Number new copy NC3-1… and new layouts ND3-1….
- [ ] **Step 2: Review.** A reviewer subagent checks every cited line against the prototype (grep) and that nothing is re-decided.
- [ ] **Step 3: Owner batch.** Write the NC3/ND3 list and the grouping rule under "Awaiting owner" in PROGRESS.md. On approval, the main thread logs it in design doc 32 (next BD number) and marks gate G1 passed.
- [ ] **Step 4: C1-C4.** No code: C1 is `npm run check` unchanged. Message: `Add the Phase 3 UI brief addendum (Phase 3 T04)`.

---

### Task 5: `balance_checks` repository, startup link check, account delete with checks — dispatch (worker, sonnet, high) · Group B

`accountService.delete` (`accountService.ts:362-384`) deletes an account that has only a `start` row. If that account has a check row (a matched check needs no transaction), `ON DELETE CASCADE` deletes it as an undeclared change, so the Writer refuses the delete with `plan_mismatch` and logs a diagnostics row.

**Files:**
- Create: `code/src/data/repositories/balanceCheckRepository.ts`
- Modify: `code/src/data/startupChecks.ts`, `code/src/application/accountService.ts` (`delete` only)
- Test: `code/src/data/repositories/__tests__/repositories.test.ts`, `code/src/data/__tests__/startupChecks.test.ts`, `code/src/application/__tests__/accounts.test.ts`

**Error rules:** none.

**Interfaces:**

```ts
export interface BalanceCheckRepository {
  insert(c: BalanceCheck): Promise<void>;
  update(c: BalanceCheck): Promise<void>;               // every column but id
  getById(id: string): Promise<BalanceCheck | null>;
  latestForAccount(accountId: AccountId): Promise<BalanceCheck | null>; // ORDER BY checked_at DESC, rowid DESC (timestamps are whole seconds)
  latestPerAccount(): Promise<BalanceCheck[]>;          // one statement, one row per account
  findByResultingTransaction(id: TransactionId): Promise<BalanceCheck | null>;
  listForAccount(accountId: AccountId): Promise<BalanceCheck[]>;
  listAll(): Promise<BalanceCheck[]>;
}
export function balanceCheckSnapshot(c: BalanceCheck): RowSnapshot;   // column-keyed, as payeeSnapshot
```

Every amount passes `paise()`; a bad row throws `RowDecodeError`. `latestForAccount` and `latestPerAccount` use `idx_bc_account_time`.
- `startupChecks.ts`: after the ledger check, run `checkBalanceCheckLinks` (Task 2) over `listAll()` and every transaction by ID; failures report as check `'balance_check_link'` (added to `StartupCheckId`) with the check IDs, logged like the others.
- `accountService.delete`: `prepare` reads `listForAccount(id)`; `run` deletes those rows **before** the account (so the cascade has nothing to do); each goes in `otherRows` with `after: null`.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** repository round-trip; `latestForAccount` picks the later of two checks in the same second by insertion order; `latestPerAccount` returns one per account; startup: a `corrected` check whose correction was deleted with foreign keys off → `balance_check_link`; a clean D-02 load still passes; `accounts.delete` of an account with a `start` row and a stored matched check → ok, both rows gone, no `diagnostics_log` row (fails today with `invariant_failure`).
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest repositories startupChecks accounts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command, then `cd code && npm run check`.
- [ ] **Step 5: C1-C3.** Stage the files and tests.
- [ ] **Step 6: C4.** Message: `Add the balance-check repository, the startup link check and account delete with checks (Phase 3 T05)`.

---

### Task 6: `recordMoneyBack`; the loader writes backs through it — dispatch (worker, sonnet, high) · Group B

`loadContext` hard-codes `backParent: null, refundedSoFar: ZERO_MONEY` (`transactionService.ts:207-208`); the loader writes `back` rows through `writer.write` directly (`load.ts:86-136`). PROGRESS Deferred: read the refunded-so-far total inside the queued write.

**Files:**
- Modify: `code/src/application/transactionService.ts`, `code/src/testfixtures/load.ts`
- Test: `code/src/application/__tests__/moneyBack.test.ts` (new), `code/src/testfixtures/__tests__/t93.test.ts` (unchanged pin must pass), `code/src/testfixtures/__tests__/t86.test.ts` (unchanged)

**Error rules:** none new (`back_parent_missing`, `back_parent_not_out`, `back_exceeds_parent`, `back_before_parent` exist by then).

**Interfaces:**
- `TransactionService.recordMoneyBack(parentId: TransactionId, amount: Money, date: IsoDate, accountId: AccountId): Promise<Result<TransactionId>>` (doc 26 §1 order). `prepare` reads, through `tx`: the parent (`notFound` when missing), its backs (`listBacksOf`) for `refundedSoFar`, and the validation context. Row: kind `back`, `toAccountId = accountId`, `backOfId = parentId`, `time = NULL` (PL-3), no payee, no note (PL-2), `createdAt = updatedAt = now`. `validateTransaction` with `backParent` and `refundedSoFar` covers kind, exceed, BD-03, future dates, archived and system accounts. Plan: `insertedTransactions: [row]`, touched `[accountId]`. Undo: `register('moneyBack', …)` after commit.
- The loader's `writeBack` becomes one `services.transactions.recordMoneyBack(...)` call. The loader no longer calls `writer.write`.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests** (`moneyBack.test.ts`): T-06 shape at service level (card purchase 3,000, back 1,000 to the card → owed 2,000); to another account (D-23) → that balance rises; parent `in` → `back_parent_not_out`; missing parent → `not_found`; date before the parent → `back_before_parent`; date after today → `date_in_future`; an archived account → `archive_account_selected`; `outside` → `system_account`; **two not-awaited calls of 60 % each → one ok and one `back_exceeds_parent`** (the in-slot read); Undo removes the back and restores the balance; a failed call registers nothing.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest moneyBack`. Expected: FAIL (`recordMoneyBack` is not a function).
- [ ] **Step 3: Implement**, then switch the loader.
- [ ] **Step 4: Run to verify they pass.** Run: `cd code && npx jest moneyBack t93 t86 d02 && npm run check`. **`D02_DUMP_SHA256` must stay unchanged** (same IDs, timestamps, `time`, note and order). If it changes, stop and report the diff of the dumps; do not re-pin without the main thread.
- [ ] **Step 5: C1-C3.** Stage the files and tests.
- [ ] **Step 6: C4.** Message: `Add recordMoneyBack with in-slot refund totals; load fixture backs through it (Phase 3 T06, F-06, D-23, BD-03)`.

---

### Task 7: `BalanceCheckService` — inline (high risk) · Group C

**Files:**
- Create: `code/src/application/balanceCheckService.ts`
- Modify: `code/src/application/createServices.ts` (wiring; mechanical)
- Test: `code/src/application/__tests__/balanceChecks.test.ts`

**Error rules (main thread adds first):** `check_superseded`: "A newer balance check replaced this one, so this fix cannot be undone". Queued for the Task 4 copy batch.

**Interfaces:**

```ts
export interface BalanceCheckPrompt { accountId: AccountId; accountClass: AccountClass; appBalance: Money; last: LastCheck | null }
export interface BalanceCheckResult { checkId: string; difference: Money; direction: CheckDirection; createdTransactionId: TransactionId | null }
export interface BalanceCheckService {
  prepare(accountId: AccountId): Promise<Result<BalanceCheckPrompt>>;
  submit(accountId: AccountId, reportedBalance: Money, expectedAppBalance: Money): Promise<Result<BalanceCheckResult>>;
  undo(checkId: string, opts?: { expectedVersion?: number }): Promise<Result<void>>;
  lastChecks(): Promise<ReadonlyMap<AccountId, LastCheck>>;
  mayPrompt(accountId: AccountId, lastPromptOn: IsoDate | null): Promise<boolean>;
}
```

- `prepare` (a read): the account (`not_found`; system → `system_account`; archived → `account_archived`), its balance from one lean read, `lastCheckOf(latestForAccount)`. Writes nothing (T-67).
- `submit` (`writer.run`): `prepare(tx)` re-reads the account rules and the balance; a balance other than `expectedAppBalance` → `stale_write` (PL-4). `balanceCheckOutcome` gives the direction. A difference of 0 → one `otherRows` insert of the check (`outcome 'ignored'`, MT-1) and no transaction; no undo registered (prototype 3005). Otherwise `buildCorrection` (date today, time now), validated, plus a check row `outcome 'corrected'` naming it. Plan: `insertedTransactions: [correction]`, `otherRows: [check insert]`; `run` inserts the correction, then the check. After commit: `undo.registerAction('balanceCheck', version, (v) => this.undo(checkId, { expectedVersion: v }))` (PL-1).
- `undo` (`writer.run`): `prepare` reads the check (`not_found`), the account's latest check (another one → `check_superseded`), `outcome` (not `corrected` → `undo_empty`), `canonical_version` when `expectedVersion` is given (different → `stale_write`), and the correction (missing → `not_found`). Plan: `deletedTransactions: [correction]`, `otherRows: [check update to outcome 'ignored', resulting null, undoneAt now]`; `run` updates the check, then deletes the correction. Registers no undo.
- `lastChecks`: `latestPerAccount` through `lastCheckOf`. `mayPrompt`: `mayPromptToday` with the latest check's date.
- `AppServices.balanceChecks`.

- [ ] **Step 0: C0.** Main thread logs MT-1 and conflict 1 in design doc 32.
- [ ] **Step 1: Write the failing tests** (`open(clock)`-style helpers):
  - T-60, T-61, T-62, T-63 with doc 22 directions: balances after the fix equal the reported figure; the correction's side and amount; `transactionQuery.summary` Spent and Received move for T-60, T-61, T-62 and **not** for T-63;
  - matched: one check row, no transaction, `lastChecks` says `matched`, `undo.current()` unchanged;
  - T-66 (toast): after a fix, `undo.apply()` → the correction is gone, the check is `ignored` with `undoneAt`, the balance is back, `startupChecks` ok;
  - T-66 ("Undo this fix"): `balanceChecks.undo(checkId)` the next day (clock moved, other writes in between) → same result;
  - a second check on the account → `undo(firstId)` is `check_superseded`; the toast Undo after any other write → `stale_write`, nothing changes;
  - T-67: `prepare` and a skipped sheet leave `canonicalDump` unchanged;
  - T-68: checked today → `mayPrompt` false; prompted today → false; tomorrow → true; `submit` twice in one day both succeed (user-initiated is never limited);
  - `submit` with a stale `expectedAppBalance` → `stale_write`, no diagnostics row; Outside → `system_account`; archived → `account_archived`;
  - after every write: `checkBalanceCheckLinks` empty and INV-01 holds.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest balanceChecks`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command, then `cd code && npm run check`.
- [ ] **Step 5: C1-C3.** Stage the files and test.
- [ ] **Step 6: C4.** Message: `Add BalanceCheckService with class-derived corrections and both undo paths (Phase 3 T07, T-60 to T-63, T-66 to T-68, BD-58)`.

---

### Task 8: "Interest & charges" in the Spent pickers; INV-09 predicate — dispatch (worker, sonnet, medium) · Group C

**Files:**
- Modify: `code/src/domain/listing.ts`, `code/src/app/screens/add/CategoryPickerSheet.tsx` (one filter; mechanical), `code/src/app/viewmodels/filterModel.ts` (one filter; mechanical)
- Test: `code/src/domain/__tests__/listing.test.ts`, `code/src/app/screens/add/__tests__/categoryPicker.test.tsx`, `code/src/app/viewmodels/__tests__/filterModel.test.ts`

**Error rules:** none.

**Interfaces:**
- `isPickableCategory(c: Category, kind: CategoryKind): boolean`: `c.kind === kind` and (`!c.isSystem` or `c.id === SYSTEM_IDS.interest`); never `not_recorded` (BD-31, BD-55).
- `rankQuickCategories` (`listing.ts:96-133`): ranks every pickable category by use, but tops up only with non-system ones, so "Interest & charges" joins the grid only by use (BD-55).
- `inCategoryMetrics(row: Transaction): boolean`: true for `out` and `back` (a back counts under its parent's category, doc 04 §4); false for `correction` (INV-09, D-19a), `move`, `in`, `start`. Phase 4-6 engines use it (T-65).
- `CategoryPickerSheet.tsx:46` and `filterModel.ts:113` use `isPickableCategory` (PL-6). The Settings Categories list is unchanged.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** the full Spent picker lists "Interest & charges" in its A–Z place and never "Not recorded"; the Received picker lists neither; the quick grid shows it after one recent use and not before; the filter's category list includes it; T-65: `inCategoryMetrics` false for both correction sides, true for `out` and `back`.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest listing categoryPicker filterModel`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command.
- [ ] **Step 5: C1-C3.** Stage the files and tests.
- [ ] **Step 6: C4.** Message: `Show Interest & charges in the Spent pickers; add the INV-09 metrics predicate (Phase 3 T08, BD-55, T-65)`.

---

### Task 9: Money-back rows in the list: parent payee and category, category filter, refund totals — dispatch (worker, sonnet, high) · Group C

A `back` row stores `category_id = NULL` (`ck_tx_shape`, `v1.ts:195-204`). Today its list title falls through to "Transaction" (`transactionListModel.ts:76`), a category filter ignores it, and search cannot find it by the purchase's payee. T-31 ("category nets 2,000") needs the filter to count it.

**Files:**
- Modify: `code/src/data/repositories/transactionRepository.ts`, `code/src/application/transactionQueryService.ts`
- Test: `code/src/application/__tests__/transactionQuery.test.ts`, `code/src/data/repositories/__tests__/repositories.test.ts`

**Error rules:** none.

**Interfaces:**
- `queryPage` joins the parent: `LEFT JOIN transactions p ON p.id = t.back_of_id LEFT JOIN payees pp ON pp.id = p.payee_id`. `TransactionListEntry` gains `parentCategoryId: CategoryId | null` and `parentPayeeName: string | null`. The `categoryId` filter matches `t.category_id = ? OR p.category_id = ?`. No money arithmetic in SQL.
- `backAmountsFor(parentIds: readonly TransactionId[]): Promise<{ parentId: TransactionId; amount: Money }[]>` (chunked by 500).
- `TransactionPage` gains `parentOf: Record<TransactionId, { categoryId: CategoryId | null; payeeName: string | null }>` (back rows) and `refunds: Record<TransactionId, RefundSummary>` (page `out` rows that have backs; `refundSummary` from `domain/linked.ts:43`). Search matches a back by its parent's payee and category.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** T-31 shape: Spent 4,000 Eating Out, back 2,000 → `summary({ period: 'this', categoryId: eatingOut }).spent` = 200,000 paise and `received` = 0; the back row's `parentOf` names the parent's category and payee; search "Udupi" finds the back of an Udupi purchase; `refunds[parentId]` = `{ cameBack: 200000, inFull: false, … }`; a parent outside the page's period still resolves.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest transactionQuery repositories`. Expected: FAIL.
- [ ] **Step 3: Implement.** If the perf gate's Transactions read counts change, re-pin on purpose (C1).
- [ ] **Step 4: Run to verify they pass.** Same command, then `cd code && npm run check`.
- [ ] **Step 5: C1-C3.** Stage the files and tests.
- [ ] **Step 6: C4.** Message: `List money-back rows under their purchase's category and payee, with refund totals (Phase 3 T09, doc 04 §4)`.

---

### Task 10: Correction edit and delete keep the balance check in step — dispatch (worker, sonnet, high) · Group D

PROGRESS Deferred (P2-T15): deleting a correction must revert its check to `ignored` (doc 04 §5); today only the FK action would run, as an undeclared change.

**Files:**
- Modify: `code/src/application/transactionService.ts`
- Test: `code/src/application/__tests__/correctionSync.test.ts` (new)

**Error rules:** none.

**Interfaces:**
- `edit`: for a stored `correction`, `prepare` reads `findByResultingTransaction(id)`. When the amount changes and a check exists, the plan adds `otherRows: [check update with difference = differenceAfterEdit(old, newAmount)]` (EX-05, T-84) in the same write. Date, time or note edits leave the check alone. An account change is refused by `applyEdit` (Task 3). For any row with backs, `checkDateAgainstBacks` runs on a date change (Task 3).
- `delete`: for each deleted `correction` with a check, `otherRows` adds the check update (`outcome 'ignored'`, `resultingTransactionId null`, `undoneAt` unchanged). `run` writes these updates **before** deleting the rows (Global Constraints, write discipline).
- Generic Undo of either write restores the check row (Task 1 order).

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests** (corrections made through `balanceChecks.submit`): amount edit 250 → 400 on a from-side correction → `difference_paise` −40,000 in the same write (`canonical_version` +1 once); owed-less edit keeps the positive sign; a note edit leaves the check unchanged; an account change → `shape`; delete → check `ignored` with a null transaction, no `plan_mismatch`, no diagnostics row; Undo of the delete → correction back and check `corrected` naming it; Undo of the edit → old difference; a parent date moved after its back → `parent_after_back`; startup checks ok after each step.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest correctionSync`. Expected: FAIL (delete reports `invariant_failure`; difference unchanged).
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command, then `cd code && npm run check`.
- [ ] **Step 5: C1-C3.** Stage the file and test.
- [ ] **Step 6: C4.** Message: `Keep a correction's balance check in step on edit and delete (Phase 3 T10, EX-05, doc 04 §5)`.

---

### Task 11: Outside read side — dispatch (worker, sonnet, medium) · Group D

**Files:**
- Modify: `code/src/data/repositories/transactionRepository.ts` (`listOutside`), `code/src/application/transactionQueryService.ts` (`outsideLabels`)
- Test: `code/src/application/__tests__/transactionQuery.test.ts`

**Error rules:** none.

**Interfaces:**
- `listOutside(): Promise<Transaction[]>`: rows with `from_account_id = 'outside'` or `to_account_id = 'outside'`, through `idx_tx_account_date` and `idx_tx_to_account_date`.
- `TransactionQueryService.outsideLabels(): Promise<OutsideLabelSummary[]>` = `outsideLabelSummaries(listOutside())` (Task 3). No method returns a cross-label total (MT-5).

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** T-28 then T-29 rows → one "Mutual fund" summary, `withdrawn` true, `putIn` null; a label with 5,000 in and 2,000 out → `putIn` 300,000; rows newest first; an Outside move from an archived account still appears.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest transactionQuery`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command.
- [ ] **Step 5: C1-C3.** Stage the files and test.
- [ ] **Step 6: C4.** Message: `Read Outside moves per label with no cross-label total (Phase 3 T11, EX-06)`.

---

### Task 12: Archive guided move (EX-01, P1-32, T-81) — dispatch (worker, sonnet, medium) · Group D

`moveIt` (`AccountEditorScreen.tsx:437-442`) presets one side only. For a negative balance it sets `toId`, so `fromId` takes the Moved default, which can be the account itself (then `self_transfer`).

**Files:**
- Modify: `code/src/app/screens/accounts/AccountEditorScreen.tsx`
- Test: `code/src/app/screens/accounts/__tests__/AccountEditor.test.tsx`, `code/src/application/__tests__/accounts.test.ts` (tag only)

**Error rules:** none.

**Interfaces:**
- The Moved preset sets **both** sides and the amount: positive asset → from the account to the counter account; negative or owed → from the counter account to the account (P1-32). The counter account is the first other active, non-system asset account in display order (the BD-41 fallback). With none, the preset keeps one side and the user picks.
- No automatic archive after the move (conflict 9). After the add sheet saves, the editor reloads (the Phase 2 refresh) and "Archive this account" becomes active at zero.

- [ ] **Step 0: C0.** Main thread logs conflict 9 in design doc 32.
- [ ] **Step 1: Write the failing tests:** T-81 (service, tag the existing `accounts.test.ts:336-350` case): ₹5,000 → `requiresBalanceMove` 500,000; editor: a card owing ₹3,350 shows "Move the remaining ₹3,350 first"; "Move it somewhere" opens Moved Bank → Card ₹3,350; save → balance 0 → "Archive this account" enabled → archive succeeds; a positive Cash ₹500 → Cash → Bank; an account with no other asset → one side preset.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest AccountEditor accounts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command.
- [ ] **Step 5: C1-C3.** Stage the files and tests.
- [ ] **Step 6: C4.** Message: `Preset both sides of the archive move by balance sign (Phase 3 T12, EX-01, P1-32, T-81)`.

---

### Task 13: Fixtures: balance-check and Outside steps — dispatch (worker, sonnet, high) · Group E

**Files:**
- Modify: `code/src/testfixtures/dataset.ts`, `code/src/testfixtures/load.ts`
- Test: `code/src/testfixtures/__tests__/load.test.ts` (new), `code/src/testfixtures/__tests__/d02-spec.test.ts` (unchanged)

**Error rules:** none.

**Interfaces:**
- `DatasetId = 'D-01' | 'D-02' | 'D-06' | 'D-08' | 'D-10'` (replaces the `'D-01' | 'D-02'` literals, `dataset.ts:30,38,47`).
- `GeneratedTransaction.kind` adds `'check'`: `from` names the account, `reported: Money` is the signed balance the user reports. `outsideLabel?: string` on moves. The literal `OUTSIDE = '@outside'` names the Outside account.
- `buildManifest` (still independent of app code): a check sets the account's oracle balance to `reported`, counts a `correction` when the difference is non-zero, and adds the size to `spentByMonth` (from side) or `receivedByMonth` (asset to side); an owed-less correction goes in neither. New fields `receivedByMonth`, `notRecordedByMonth` (from-side corrections); `balancesByAccount` leaves out `@outside`.
- Loader: categories by name with `includeSystem: true` (so `Interest & charges` resolves); a check sets `clock.set(\`${date}T21:00:00+05:30\`)`, calls `prepare` then `submit(account, reported, prompt.appBalance)`, then resets the clock to `ANCHOR_TIMESTAMP`; moves pass `outsideLabel`; `@outside` maps to `SYSTEM_IDS.outside`.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests** (`load.test.ts`, a hand-made spec of 6 rows): a check with drift −300 on Cash writes one correction dated the check date and the manifest balance equals the service balance; a matched check writes no correction; a labelled Outside move stores the label; an `out` in `Interest & charges` loads; D-01 and D-02 manifests are unchanged.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest testfixtures`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command; `D02_DUMP_SHA256` unchanged.
- [ ] **Step 5: C1-C3.** Stage the files and tests.
- [ ] **Step 6: C4.** Message: `Let fixtures load balance checks and Outside labels through the services (Phase 3 T13)`.

---

### Task 14: Group A acceptance and T-86 over suite A — dispatch (worker, sonnet, medium) · Group E

**Files:**
- Modify: `code/src/application/__tests__/acceptance.groupA.test.ts`

**Error rules:** none.

**Interfaces:**
- `beforeEach` passes a wrapping `Writer` to `createServices` (as `load.ts` does) that runs `runStartupChecks` after every committed write and records any failure; `afterEach` expects none (T-86 over every suite A write).
- Literal doc 22 figures in paise; nothing read back from the code. Spent and Received from `transactionQuery.summary`; Available, owed and in-credit from `accounts.summary()`.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the tests** (they fail only where a behaviour is missing; record which, if any, fail first): T-03 (Available unchanged), T-04 (tag the F-07 case), T-05, T-06 ("Income 0"), T-07 (`refundSummary.inFull`), T-08 (`back_exceeds_parent`, no change), T-09 (Bank B), T-10 (Cash), T-11, T-12 and T-13 (`SYSTEM_IDS.interest`), T-14 (Card → Cash, Spent 0), T-17 (total owed unchanged), T-18 (`inCredit` 240,000 and `formatBalance` "₹2,400 in credit"), T-28, T-29 (`outsideLabels` withdrawn), T-30 (label "Loan to Ravi", Spent 0; test data only, no UI copy), T-31 (category filter nets 2,000), T-32 (cascade delete, no orphan); existing T-01, T-02, T-15, T-19 to T-22 run unchanged under the wrapper.
- [ ] **Step 2: Run.** Run: `cd code && npx jest acceptance.groupA`. Expected: PASS once Tasks 6, 8, 9 and 11 are in. A failure is a defect to report, not a test to loosen (C7).
- [ ] **Step 3: C1-C3.** Stage the test.
- [ ] **Step 4: C4.** Message: `Add doc 22 Group A card, refund and Outside cases with T-86 after every write (Phase 3 T14)`.

---

### Task 15: Refund sheet (C-34) and "Mark money came back" — dispatch (worker, sonnet, high) · Group E · gate G1

**Files:**
- Create: `code/src/app/screens/transactions/MoneyBackSheet.tsx`, `code/src/app/viewmodels/moneyBackModel.ts`
- Modify: `code/src/app/screens/transactions/TransactionDetailScreen.tsx` (the action and sheet mount; mechanical), `code/src/app/screens/add/DateSheet.tsx` (`minDate?: IsoDate`)
- Test: `code/src/app/screens/transactions/__tests__/MoneyBack.test.tsx`, `code/src/app/viewmodels/__tests__/moneyBackModel.test.ts`

**Error rules:** none new.

**Interfaces:**
- Detail action (prototype 4436): on an `out` row with money left, "Mark money came back" or, after a first back, "More of it came back"; hidden when nothing is left (T-08 per conflict 8).
- Sheet (C-18 order, prototype 4539-4564, addendum NC3): figure "Original amount" / "Left on this purchase, after ₹X already back"; amount input through `parseAmountInput`; account row (default the parent's account when active, else the first active asset; `AccountPickerSheet` with `field 'to'`); date row (default today; `DateSheet` with `minDate` = purchase date, BD-03); result line and body from the model, composed with the formatter; "Record ₹X came back" and "All of it — ₹X". Over the remainder: "That is more than the purchase" and the C-34 body, Save blocked. The model calls domain functions only (remaining = `refundSummary`).
- Save calls `recordMoneyBack`; toast "₹X came back from <payee or category>" with Undo; the detail reloads (now "Came back in part" or "in full").

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** the action label for each state; the sheet's figure, input error and blocked Save over the remainder; a past date before the purchase is not selectable; changing the account; "All of it" records the remainder; the toast and Undo; the detail shows "Came back in part" after; a `stale` or refused write shows its message and keeps the sheet open.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest MoneyBack moneyBackModel`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command, then `cd code && npm run check`.
- [ ] **Step 5: C1-C3.** Stage the files and tests.
- [ ] **Step 6: C4.** Message: `Add the money-came-back sheet with account and date (Phase 3 T15, C-34, D-23, BD-03)`.

---

### Task 16: D-06 credit-card user, 12 months — dispatch (worker, sonnet, high) · Group F

**Files:**
- Create: `code/src/testfixtures/d06.ts`
- Test: `code/src/testfixtures/__tests__/d06.test.ts`

**Interfaces:**
- `buildD06(seed = DATASET_SEED): DatasetSpec`, written like `d02.ts` (seeded `rngFromSeed`, integer arithmetic only, `uniformInt`). Accounts: Bank, Card A (due day 5), Card B (due day 12) (doc 23 requirement 6). Months 2025-08 to 2026-07, every date ≤ the anchor. Reading of doc 23 D-06 (the assistant's call, stated in the file header): each month a salary into Bank, 20-30 card purchases across both cards, one full bill payment per card, 3 refunds through `back` (on or after the purchase, one each quarter into Bank, D-23); over the year: a partial payment every third month, one annual fee per card and two interest charges in `Interest & charges`, one cash advance (Card → Bank, conflict 12), one overpayment month leaving a card in credit.
- The manifest adds the published D-06 assertion inputs: `purchasesByMonth`, `chargesByMonth` (fees and interest), `refundsByMonth`, all from the generated rows only.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** shape (counts per month in range; due days 5 and 12; every back after its parent; one card in credit at the end of the overpayment month); **reconciliation**: for every month and in total, `summary({ period: { month } }).spent` = purchases + charges − refunds (doc 23), payments contribute 0; every account balance and `accounts.summary().owed` and `inCredit` equal the manifest; T-86 form (every outcome ok, asserted accounts equal the row's sides, `canonical_version` counts every write, `checkLedger` empty, no `invariant_failure` row); two builds give identical dumps.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest d06`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command. Record the dump hash in the task log (Task 21 pins it).
- [ ] **Step 5: C1-C3.** Stage the files.
- [ ] **Step 6: C4.** Message: `Add the D-06 credit-card dataset with its spending reconciliation (Phase 3 T16, doc 23 D-06)`.

---

### Task 17: D-08 cash-heavy user, 12 months; T-84 — dispatch (worker, sonnet, high) · Group F

**Files:**
- Create: `code/src/testfixtures/d08.ts`
- Test: `code/src/testfixtures/__tests__/d08.test.ts`

**Interfaces:**
- `buildD08(seed = DATASET_SEED): DatasetSpec`. Accounts: Bank, Cash. Months 2025-08 to 2026-07. Weekly ATM withdrawals (Bank → Cash), about 60 % of spending from Cash, a monthly salary, and a monthly Cash check on the last day with a drift drawn from −₹200 to −₹1,400 (`reported` = the oracle balance + drift). Bank is checked every third month with drift 0 (a matched check).
- Manifest: `notRecordedByMonth` and the Spent of each month including the corrections (D-19a: M-04 keeps them as their own line).

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** shape (12 Cash corrections, 4 matched Bank checks, drift range); reconciliation: per month, Spent equals the manifest; a `kind: 'correction'` filter shows exactly one row per month (a visible line every month); every category filter's total excludes corrections (never folded into a category); balances equal the manifest; `checkBalanceCheckLinks` empty; **T-84**: edit one correction's amount through `transactions.edit` → its check's `difference_paise` changes in that write (`canonical_version` +1) and the link check stays empty; T-86 form; identical dumps on two builds.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest d08`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command. Record the dump hash.
- [ ] **Step 5: C1-C3.** Stage the files.
- [ ] **Step 6: C4.** Message: `Add the D-08 cash-heavy dataset with monthly balance checks; T-84 (Phase 3 T17, doc 23 D-08, EX-05)`.

---

### Task 18: D-10 multi-account complexity; T-85 — dispatch (worker, sonnet, medium) · Group F

**Files:**
- Create: `code/src/testfixtures/d10.ts`
- Test: `code/src/testfixtures/__tests__/d10.test.ts`

**Interfaces:**
- `buildD10(opts?: { withoutMoves?: boolean }): DatasetSpec`. Nine accounts (3 bank, cash, 2 UPI wallets, savings, 2 cards with due days 5 and 12), six months to 2026-07 (the assistant's call), frequent moves including card to card, and Outside moves under three labels: "Mutual fund" (net put in), "Savings elsewhere" (put in, then all taken out: net 0) and a typed label "Gold scheme" (more taken out than put in: net < 0).
- `withoutMoves` drops every `move`; nothing else changes (same PRNG draws).

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** doc 23 assertion: per month, Spent of the full load equals Spent of the `withoutMoves` load; T-17 (card-to-card leaves total owed unchanged at each such row in the oracle); **T-85**: `outsideLabels()` gives "Savings elsewhere" and "Gold scheme" `withdrawn: true` with `putIn` null, and "Mutual fund" its manifest amount; balances equal the manifest; T-86 form.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest d10`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command. Record the dump hash.
- [ ] **Step 5: C1-C3.** Stage the files.
- [ ] **Step 6: C4.** Message: `Add the D-10 multi-account dataset; moves never change spending; T-85 (Phase 3 T18, EX-06)`.

---

### Task 19: Balance-check sheet (S-14) — dispatch (worker, sonnet, high) · Group G · gate G1

**Files:**
- Create: `code/src/app/screens/accounts/BalanceCheckSheet.tsx`, `code/src/app/viewmodels/balanceCheckModel.ts`
- Test: `code/src/app/screens/accounts/__tests__/BalanceCheck.test.tsx`, `code/src/app/viewmodels/__tests__/balanceCheckModel.test.ts`

**Interfaces:**
- `<BalanceCheckSheet visible accountId onClose onDone />`: on open it calls `balanceChecks.prepare`. Layout per prototype 745-770 and the addendum: sunken figure box, input (min height 52 dp, `parseSignedAmountInput` with `allowNegative` for assets only), a status box (`role="status"`, live polite) with the diff line and body, then the actions. The model takes `prepare` output and the typed text, calls `balanceCheckOutcome` (domain) and returns labels and actions; it holds no arithmetic of its own.
- Actions: matched → "Mark as checked" → `submit` → toast "<Account> matched" (no Undo); a difference → "Record ₹X of spending I missed", the asset "I forgot to add" action, or the owed-less action (addendum), plus "Not now — I will look for it" (closes, writes nothing, T-67); toast "Recorded ₹X" with Undo. `stale_write` shows its message and re-prepares.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** asset, owed, owed-less and matched copy; "-1200" accepted on Cash and refused on a card; "Not now" leaves `canonical_version` unchanged; a fix then the toast Undo restores the balance; the status box announces the diff line; the input has its accessible label; a changed balance between open and save shows the `stale_write` message.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest BalanceCheck balanceCheckModel`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command.
- [ ] **Step 5: C1-C3.** Stage the files and tests.
- [ ] **Step 6: C4.** Message: `Add the balance-check sheet (Phase 3 T19, S-14, P1-36, D-18a)`.

---

### Task 20: Outside as a Moved source; typed label — dispatch (worker, sonnet, high) · Group G · gate G1

**Files:**
- Modify: `code/src/app/viewmodels/addSheetModel.ts`, `code/src/app/screens/add/OutsideLabelSheet.tsx`, `code/src/app/screens/add/AddSheet.tsx` (`allowOutside` and the "What for" row condition; mechanical)
- Test: `code/src/app/viewmodels/__tests__/addSheetModel.test.ts`, `code/src/app/screens/add/__tests__/AddSheet.test.tsx`

**Interfaces:**
- `AddSheet.tsx:633`: `allowOutside` for Moved on **both** fields; the other field's list never offers Outside when one side already is Outside. Received never lists it (P1-34).
- The model keeps `outsideLabel` when either side is Outside (`addSheetModel.ts:316-321, 418-419, 449-457`); trimmed; blank → none; 40 characters at most.
- `OutsideLabelSheet`: the 3 presets (`OutsideLabelSheet.tsx:7`) plus a text field for a typed label (BD-56; addendum copy); choosing a preset or confirming the field sets the label and closes.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** T-29 path: Moved, From "Somewhere else (not tracked)", To Bank, label "Mutual fund" → the stored row's `from_account_id = 'outside'` and its label; a typed label of 41 characters keeps 40; a blank typed label stores none; Received's picker has no Outside; an edit of an Outside-source row keeps its label; picking Outside on both sides is impossible.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest addSheetModel AddSheet`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command.
- [ ] **Step 5: C1-C3.** Stage the files and tests.
- [ ] **Step 6: C4.** Message: `Allow Outside as a Moved source and a typed Outside label (Phase 3 T20, P1-34, BD-56)`.

---

### Task 21: Group D/F acceptance and dataset pins — dispatch (worker, sonnet, medium) · Group G

**Files:**
- Create: `code/src/application/__tests__/acceptance.groupDF.test.ts`
- Modify: `code/src/testfixtures/__tests__/t93.test.ts`

**Interfaces:**
- T-64: a from-side correction is in Spent; an asset to-side correction is in Received; the owed-less correction is in neither (`summary`); Kept is Phase 4.
- T-89: an account with a `start` row: the list summary excludes it (`count` 0, Received 0).
- T-90, T-91, T-94: confirm the existing tagged tests still run (no new code; list them in the task log).
- T-93: `D06_DUMP_SHA256`, `D08_DUMP_SHA256`, `D10_DUMP_SHA256` pinned after reading each dump (row counts per table in the comment), two builds each, like D-02.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the tests;** run them. Run: `cd code && npx jest acceptance.groupDF t93`. Expected: PASS after Tasks 7, 16-18. Read each dump before pinning (C7: no pin from an unread dump).
- [ ] **Step 2: C1-C3.** Stage the files.
- [ ] **Step 3: C4.** Message: `Add Group D and F acceptance cases and pin the D-06, D-08 and D-10 dumps (Phase 3 T21, T-64, T-89, T-93)`.

---

### Task 22: Account detail check, hero note, "Undo this fix"; accounts "checked" date — dispatch (worker, sonnet, high) · Group H · gate G1

**Files:**
- Modify: `code/src/app/screens/accounts/AccountDetailScreen.tsx`, `code/src/app/viewmodels/accountDetailModel.ts`, `code/src/app/viewmodels/accountsModel.ts`, `code/src/app/screens/accounts/AccountsScreen.tsx` (pass `lastChecks`; mechanical)
- Test: `code/src/app/screens/accounts/__tests__/AccountDetail.test.tsx`, `code/src/app/viewmodels/__tests__/accountDetailModel.test.ts`, `code/src/app/screens/accounts/__tests__/AccountsScreen.test.tsx`

**Interfaces:**
- Account detail (prototype 3803-3805): hero note from `prepare().last` (matched, fixed, not fixed, never); "Check this balance" opens `BalanceCheckSheet`; when `last.canUndo`, an "Undo this fix" action calls `balanceChecks.undo(last.checkId)` and reloads (BD-58). Archived accounts show no Check button (BD-48). The screen reloads after the sheet's write and after Undo.
- Accounts list (prototype 3691): asset rows add "· checked <date>" or "· never checked" from `lastChecks()` (formatter for the date); owed rows keep the subtype (3700). Closes the comment at `accountsModel.ts:40`.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** each hero note; "Check this balance" opens the sheet; after a fix, "Undo this fix" shows, also after the clock moves a day and another entry is recorded; pressing it restores the balance and hides it; after a second check it is gone; a matched check shows no Undo; Accounts rows show the checked date or "never checked"; an archived account has no Check button.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest AccountDetail accountDetailModel AccountsScreen`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command.
- [ ] **Step 5: C1-C3.** Stage the files and tests.
- [ ] **Step 6: C4.** Message: `Add the account check, its hero note and Undo this fix; show checked dates (Phase 3 T22, S-12, BD-58)`.

---

### Task 23: Settings "Balance check" row; `start_locked` link — dispatch (worker, sonnet, medium) · Group H · gate G1

**Files:**
- Create: `code/src/app/screens/settings/BalanceCheckChooserSheet.tsx`
- Modify: `code/src/app/screens/settings/SettingsScreen.tsx` (one row; mechanical), `code/src/app/screens/accounts/AccountEditorScreen.tsx` (the link; mechanical)
- Test: `code/src/app/screens/settings/__tests__/Settings.test.tsx`, `code/src/app/screens/accounts/__tests__/AccountEditor.test.tsx`

**Interfaces:**
- Settings (S-19, doc 09:136, P2-02, BD-36: the row arrives with its phase): a "Balance check" row opens a chooser sheet of active user accounts (`accounts.listUser(false)`); picking one opens `BalanceCheckSheet` for it.
- Account editor: when a save returns `start_locked`, the message shows with a "Check this balance" action that opens the sheet (doc 11 S-13; closes the PROGRESS copy-review item).

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** the row exists and opens the chooser; the chooser lists active accounts only; picking one opens the check sheet titled for it; the `start_locked` path shows the action and it opens the sheet.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest Settings AccountEditor`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command.
- [ ] **Step 5: C1-C3.** Stage the files and tests.
- [ ] **Step 6: C4.** Message: `Add the Settings balance-check row and the start_locked link (Phase 3 T23, S-19, P2-02)`.

---

### Task 24: Money-back and correction rows in the list and detail; T-69 — dispatch (worker, sonnet, medium) · Group H · gate G1

**Files:**
- Modify: `code/src/app/viewmodels/transactionListModel.ts`, `code/src/app/components/TransactionRow.tsx`, `code/src/app/viewmodels/transactionDetailModel.ts`, `code/src/application/transactionQueryService.ts` (`getDetail` adds `balanceCheck: BalanceCheck | null` for a correction; mechanical)
- Test: `code/src/app/viewmodels/__tests__/transactionListModel.test.ts`, `code/src/app/screens/transactions/__tests__/TransactionDetail.test.tsx`

**Interfaces:**
- A `back` row (Task 9 `parentOf`): title = the parent's payee, else its category; sub "Came back · <category> · <account>" (prototype 4311); icon unchanged.
- A refunded `out` row (Task 9 `refunds`): the badge per the addendum (C-10, P1-43), also in the spoken label.
- Correction detail (T-69): explanation rows from `balanceCheck` (date of the check, the app figure and the counted figure, addendum NC3), never a list of rows.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** a back of a "Udupi Cafe" purchase titles "Udupi Cafe"; one with no payee titles its category; full and part badges and their labels; a correction's detail shows its check rows; a correction whose check was reverted shows none.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest transactionListModel TransactionDetail`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command.
- [ ] **Step 5: C1-C3.** Stage the files and tests.
- [ ] **Step 6: C4.** Message: `Title money-back rows by their purchase, badge refunds, explain corrections (Phase 3 T24, C-10, T-69)`.

---

### Task 25: "Somewhere else" screen and Accounts row — dispatch (worker, sonnet, medium) · Group I · gate G1

**Files:**
- Create: `code/src/app/screens/accounts/OutsideScreen.tsx`, `code/src/app/viewmodels/outsideModel.ts`
- Modify: `code/src/app/screens/accounts/AccountsScreen.tsx` (the row; mechanical)
- Test: `code/src/app/screens/accounts/__tests__/OutsideScreen.test.tsx`
- Main thread after the agent returns: route `Outside` in `HomeStackParamList` and `RootNavigator.tsx`.

**Interfaces:**
- Screen (prototype 3953-3967, addendum): no total figure (MT-5); one section per `outsideLabels()` entry with aside "₹X put in" or "fully withdrawn" (no amount when withdrawn, T-85); rows "Put in" / "Taken back out", sub "<date> · <account>", opening the detail; "Put money somewhere untracked" opens Moved to Outside; the closing note. Empty state per the addendum.
- Accounts row "Money put somewhere untracked" / "Investments, savings elsewhere", no amount, opens the screen.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** no element shows a cross-label sum; a withdrawn label shows "fully withdrawn" and no amount; row titles and subs; the button opens the add sheet on Moved with To = Outside; the Accounts row navigates.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest OutsideScreen`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command, then `npm run check` after the main thread's route.
- [ ] **Step 5: C1-C3.** Stage the files and test.
- [ ] **Step 6: C4.** Message: `Add the Somewhere else screen per label with no total (Phase 3 T25, EX-06, P1-34)`.

---

### Task 26: Polish and accessibility review — dispatch (reviewer, sonnet, high), fixes inline or by a worker · Group J

**Files:**
- Modify: `code/src/app/__tests__/a11y.test.tsx` (add the Phase 3 screens and sheets); only the screens a confirmed finding names (each fix its own small commit)

**Interfaces:**
- `a11y.test.tsx` adds: the balance-check sheet, the refund sheet, the chooser, the Outside screen, the label sheet with its text field, and the account detail with "Undo this fix". Same assertions as Phase 2 (roles, labels, signed or worded money labels, headers, no literal font sizes).
- The reviewer uses `design-taste-frontend` (app-screen mode) with both briefs: layout at 360 × 640, 320 dp and 200 % text, touch targets ≥ 48 dp, the status box announcement, copy against the approved addendum.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Extend and run the a11y test.** Run: `cd code && npx jest src/app/__tests__/a11y`. Fix gaps until it passes.
- [ ] **Step 2: Dispatch the reviewer.** Fix confirmed findings; list checks that need the phone.
- [ ] **Step 3: C1-C4.** Message: `Polish and accessibility fixes for Phase 3 screens (Phase 3 T26)`.

---

## Phase close (docs/build/README.md "Phase end")

1. **Whole-phase review.** A reviewer subagent (architect tier, high effort; reason: Phase 3 changes every money write path) reviews the phase against this plan and doc 28 Phase 3 "Done when": the F-07 case (₹3,000 purchase, ₹3,000 payment → Spent ₹3,000, `acceptance.groupA.test.ts` F-07 and T-04) and every D-06 and D-08 reconciliation (Tasks 16, 17). It checks that each T-id in the coverage table maps to a passing test, and that every Deferred item tagged Phase 3 landed or is re-deferred below with a reason.
2. **Checks.** `cd code && npm run check && npx expo-doctor`. Quote the output, the test count and any re-pinned read counts.
3. **Senior review** (owner request at Phase 1 and 2 close). One agent briefed as a senior engineer expert in Expo SDK 58, React Native, SQLite and strict TypeScript, model `fable`, high effort (reason: the owner asked for it, and the phase rewires undo and every correction path on a phone that holds real data). It reviews the Phase 3 diff (`git diff a1b9ad1..HEAD -- code/`) for correctness, data safety on existing rows, foreign-key and `total_changes()` behaviour on expo-sqlite, and performance of the new reads. HIGH findings are fixed (with tests) before step 5; others go to Deferred with the owner's nod.
4. **APK size (BD-25, BD-42).** The owner runs one EAS build: `cd code && npx eas-cli build -p android --profile preview` (uploads the project; counts against the 15 free builds; asks for `android.package`, a project ID and a keystore). Download the APK, run `npm run apk:size -- <apk>`, and record the size and the build count in PROGRESS.md. Commit the `app.json` change only with approval.
5. **Device check on the owner's phone in Expo Go** (owner-observed evidence, not automated; the phone holds real data, so everything happens on a test account that is removed at the end):
   - add a Cash account "Test cash" ₹1,000; Spent ₹200 on Food; Check this balance: type 700 → "₹100 less than expected" → record the fix → toast Undo → balance back to ₹800; check again → fix → leave and reopen the account → "Undo this fix" is there → press it;
   - check again with 800 → "That matches exactly" → "Mark as checked" (no Undo); the Accounts row shows "· checked <today>";
   - on a test card (due day 5): Spent ₹500 on Shopping; "Mark money came back" ₹200 into Test cash dated yesterday → owed ₹300, Test cash +₹200, Spent ₹300; Spent ₹150 in "Interest & charges" from the full picker;
   - Moved ₹300 Test cash → Somewhere else with the typed label "Test fund"; Moved ₹300 back from Somewhere else with the same label → the screen shows "fully withdrawn", no total anywhere;
   - Settings → Balance check → choose Test cash → the sheet opens;
   - delete the test entries (the correction's delete reverts its check), bring both test accounts to zero with "Move it somewhere", archive or delete them;
   - kill the app and reopen: every real balance is unchanged; startup passes;
   - read the `[perf]` lines in Metro for 5 sheet opens and 5 saves on the owner's own data (the 10k-row timing is Phase 8, BD-54); note the Perf Monitor fps during sheet open;
   - the PROGRESS "PHASE CLOSE device check" items carried from Phase 2 (back closes the top sheet only, keyboard over sheet inputs, 200 % text, 360 dp tile labels).
6. **Owner sign-off.** Record it in PROGRESS.md. Then write `plans/phase-4.md`; ask G-40 when Phase 4 starts (BD-57).

## Deliberately out of scope

Every loan and lending behaviour, D-07, T-23…T-27, T-82 (D-03c, EX-07) · T-83, T-87, T-88, T-92, T-95 (BD-57) · reliability, "Just starting", the Home "Check a balance" prompt and its "gaps" trigger (Phase 4, G-40) · the "Revised" period chip, the monthly-review note and the negative-category explanation (Phase 4; conflict 13) · Overview "Spent but not recorded" lines (prototype 3347-3349, Phase 4) · category shares, limits, baselines and anomaly exclusion of corrections (Phases 4-6) · the card-in-credit signal (P1, Phase 6) · any cross-label Outside total (MT-5) · split (P2) · Preferences (G-60) · payees list (P1) · removing `writer.write()` (Writer tests still use it) · a schema change of any kind (MT-2).

## Deferred (one line each; move to the phase that owns them)
- (Whole-phase review) Phase 7/8: balanceCheckRepository.ts:78 picks the latest check by `checked_at DESC, rowid DESC`; a clock moved back or a restore that re-orders rowids can make an older check look latest. Order by an insertion sequence.
- (Whole-phase review) Phase 8: a flag-only balance_check_link failure writes up to 50 diagnostics_log rows per launch and nothing prunes the table; a balance_checks decode failure is a blocking integrity_check (only an integer above 2^53 reaches it).
- (Whole-phase review) Phase 4: scan.js does not check money arithmetic outside domain/ (review-only today); the Phase 4 plan adds a scan rule.
- (Whole-phase review) Log in design doc 32: d06.ts reads doc 23's "every month: … one annual fee, two interest charges, one cash advance" as once a year (plan Task 16).
- (Whole-phase review) T-16 tag landed at close (was deferred from Task 14 to Task 26 and missed).
- (Task 26 review) Phase 8: shared row amount (RowGroup.tsx:109, TransactionRow.tsx:78) should stack under the sub above font scale 1.3; at 320 dp / 200 % the title gets ~0 dp.
- (Task 26 review) Phase 8: no KeyboardAvoidingView in BottomSheet.tsx although phase-3 brief §1 adopts it; check the RN 0.88 docs and the phone (HIGH if the keyboard covers sheet actions).
- (Task 26 review) Phase 8: ToastHost mounts a new live region per toast; announce with AccessibilityInfo.announceForAccessibility in show().
- (Task 26 review) Phase 8: returnFocusTo for the Settings chooser and the AccountEditor check sheet (shared Row has no ref); Button has no vertical padding for wrapped labels (Button.tsx:89, TransactionDetailScreen.tsx:321).
- (Task 26 review) Brief amendment: disabled ink n600 (code) vs n500 (phase-3 brief line 44) — keep n600 for contrast; AccountPickerSheet uses the wallet icon for Somewhere else, brief line 60 says move.

- (Group A review, owner-scope) Task 20: lock the add sheet's account row when editing a correction or a money-back row (BD-54; `applyEdit` now refuses another account, AddSheet.tsx ~446-465 still offers it).
- (Group C review) Task 24: on next-page append, merge `parentOf` and `refunds` as well as `payeeNames` (TransactionsScreen.tsx ~190; AccountDetailScreen.tsx ~61 must pass both maps).
- (Group D review) Phase 8: the archive move preset shows its amount unmasked in the add sheet for a private or Hide-all account (pre-existing).
- (Group D review) Undo from the add-sheet toast after the archive move does not reload the editor (archive re-checks; no data risk).
- (Group G review) Tasks 22/23: mount BalanceCheckSheet with a new `key` per opening (its state resets in an effect).
- (Group G review) Phase 8: the balance-check sheet also needs the shared BottomSheet KeyboardAvoidingView; on-phone check of the Android minus key. `accountFormParts.tsx:38 parseBalance` still duplicates parseSignedAmountInput (refactor when that form is next touched).
- (Group E review) Task 19: add `balanceChecks.submit` and `balanceChecks.undo` to ServicesContext WRITE_SCOPES (every successful write bumps the tick).
- (Group E review) Phase 8: the refund sheet lacks the brief §1 KeyboardAvoidingView (shared BottomSheet change); QuickAccountSheet copy "then it saves" is wrong when opened from the refund sheet.
- (Group B review) Task 15: `recordMoneyBack` takes no expected version (doc 26 §1), so the refund sheet must block a second Save while the first is pending (a double tap of ≤ half the remainder would store two refunds).
- (Group B review) Startup `balance_check_link` flags and logs but does not block opening (FLAG_ONLY in startupChecks.ts; EX-05 "flags divergence"; no recovery screen until Phase 8). Task 10 still keeps checks in step.
- (Group A review) Task 19: `parseBalance` in `accountFormParts.tsx:38-44` duplicates `parseSignedAmountInput`; reuse it. For an owed account the sheet negates the typed owed figure before `balanceCheckOutcome`.

- Phase 4: T-64 Kept part; T-69 Reports explanation panel (doc 08 §9); D-08 "category shares still sum to 100 %"; reliability counts every correction (doc 04 §5 note); Home prompt uses `balanceChecks.mayPrompt` with a session record of the last prompt (T-68 surface); "Revised" chip and negative-category note (P1-43, BD-18).
- Phase 5: T-65 limits ignore corrections (use `inCategoryMetrics`).
- Phase 6: T-65 baselines and unusual spending ignore corrections; doc 28 Phase 6 "D-08's corrections stay out of baselines".
- Writer: compare each declared `otherRows` `before` with the stored row before `fn` (now also `balance_checks`; services read them in `prepare`, so only a bug reaches it).
- Remove `writer.write()` once the Writer tests move to `run()` (the loader no longer uses it after Task 6).
- When loans return (EX-07): the loan branch of `BalanceCheckService.submit` (doc 26 §7) and the loan owed-less question (design doc 34).

## Adversarial pass

One deliberate attempt to break this plan, and what changed:

1. **Undo of a check through the inverse change set fails, and would be wrong.** The inventory proposed adding `balance_checks` to `INSERT_RANK` only. Its rows reference `transactions`, so the generic order (other-row deletes last, `changeSet.ts:94-97`) deletes the correction first; `ON DELETE SET NULL` then changes the check row as an undeclared change and the Writer refuses the undo (`writer.ts:240`). Even if it ran, it would delete the check row, while T-66 and doc 04 §10 want `outcome = 'ignored'`. **Changed:** Task 1 makes `balance_checks` transaction-dependent in `applyOrder` and adds action entries; the toast and "Undo this fix" both call `BalanceCheckService.undo`, a forward write that updates the check before deleting the correction (PL-1).
2. **The correction delete would count two changes on one declared row.** Updating the check's outcome and letting the FK action null its transaction column is two changes against one `otherRows` entry. **Changed:** the write-discipline rule (Global Constraints) and Task 10 update the check, including `resulting_transaction_id = NULL`, before the delete.
3. **Account delete was a hidden failure.** A matched check needs no transaction, so an account with only a `start` row and a check is deletable by rule, and the cascade breaks the Writer's count. The inventory missed it. **Changed:** Task 5 deletes and declares the account's checks first; the device check exercises it.
4. **T-31 could not pass at list level.** A `back` row has no category, so the category filter and the list title ignore it (`transactionListModel.ts:76`). **Changed:** Task 9 joins the parent; Task 24 uses it.
5. **A parent could move after its refund.** BD-03 guards the back's date, but an edit of the purchase date could still pass it. **Changed:** Task 3 adds `parent_after_back`; Task 10 calls it.
6. **The loader would date D-08 corrections at the anchor.** `submit` dates a correction today, and the loader's clock sits at the anchor. **Changed:** Task 13 sets the clock to each check's date and resets it.
7. **Parallel tasks would collide on `t93.test.ts`.** Three dataset tasks each pinning a hash in one file in Group F. **Changed:** Tasks 16-18 record their hashes; Task 21 pins all three.
8. **Two checks in one second.** Timestamps are whole seconds (PROGRESS Deferred), so "latest check" could tie. **Changed:** Task 5 orders by `checked_at DESC, rowid DESC`.
9. **The archive preset could make a self-transfer.** A negative balance presets `toId` only; the default `fromId` may be the same account. **Changed:** Task 12 presets both sides.
10. **The close-out carried a superseded item.** The inventory and PROGRESS carry the 10k-row phone timing to Phase 3; BD-54 moved it to Phase 8. **Changed:** Phase close step 5 reads `[perf]` on the owner's data only (conflict 11).
11. **Missed spec items.** P1-36 requires a leading minus for asset balances (Task 2, 19); `filterModel.ts:113` also hides system categories (Task 8, PL-6); a card in credit cannot report credit through an owed-amount input (Task 4 asks the owner).
12. **Hash drift as a silent regression.** Switching the loader to `recordMoneyBack` could change the D-02 dump unnoticed if it were re-pinned. **Changed:** Task 6 requires the D-02 pin to stay unchanged (PL-3, PL-2) and stops on any difference.

Inventory claims checked and found wrong or incomplete: "add `balance_checks` to `INSERT_RANK`" (incomplete, item 1); "declare the SET NULL row" for a correction delete (incomplete, item 2); the account-delete cascade (missed, item 3); money-back rows lacking a category in the list (missed, item 4); the 10k-row timing at Phase 3 close (superseded by BD-54, item 10); `filterModel.ts:113` (missed, item 11). Its other claims (no schema change needed, `transactionService.ts:207-208`, `AddSheet.tsx:633`, `OutsideLabelSheet.tsx:7`, `accountsModel.ts:40`, `acceptance.groupA.test.ts:120-145`) match the code.
