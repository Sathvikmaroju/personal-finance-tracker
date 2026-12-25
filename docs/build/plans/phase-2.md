# Phase 2 "Accounts and capture" Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. UI tasks also follow the phased frontend flow in "UI flow" below.

**Goal:** A person can track cash and bank money accurately for a week, in three taps per entry (doc 28 Phase 2 "Done when"). They create accounts, record Spent, Received and Moved entries, see exact balances, and list, open, edit, duplicate, delete and undo entries. They also manage accounts and categories.

**Architecture:** The same four layers under `code/src/` (engineering doc 25 §11). The Phase 1 Writer gets the senior-review fixes first (Tasks 1, 4, 7): every write now reads its preconditions and builds its plan inside its own queued write slot (`prepare(tx)`). Next come the services that Phase 2 needs. After that, the presentation layer lands under `src/app/`: theme tokens, the one formatter, React Navigation (BD-29), a small UI kit, then the screens. Screens hold no financial logic (doc 25 §7). View models call services only (boundary 4).

**Tech Stack:** Expo SDK 58 (`expo ~58.1.5`), React Native 0.88.2, React 19.3.0, TypeScript ~6.0.3 strict, Jest ~30.5.2 with `jest-expo ~58.0.18`, `@testing-library/react-native ^14.1.0` (`render` and `fireEvent` are async), `expo-sqlite ~58.0.20`, `expo-crypto ~58.0.9`, Node 22.16.0 `node:sqlite` in Jest. New in Phase 2: React Navigation and its peers (BD-29) and `react-native-svg` (BD-32), each installed with `npx expo install`. Device testing stays in Expo Go (BD-42).

**Spec:** `docs/engineering/28_Implementation_Plan.md` Phase 2, read with engineering docs 04 (§1-6, §11, §12), 05, 14, 17, 21, 22, 23, 25, 26, 30; shared docs 06 (M-02, M-03), 09, 10 (F-01 to F-07), 11 (S-01 to S-13, S-19 to S-21, S-31, S-47), 12, 13, 18, 19; design doc 32 (BD-24 to BD-43, G-32, G-33, G-35, G-43, G-61, G-65), design doc 33 (FX list), and the prototype `docs/design/prototype/Personal Finance App.dc.html` (cited by line). `.claude/CLAUDE.md` sets source precedence.

## Decided (owner, 2026-12-25; design doc 32)

| ID | Question | Decision | Used in |
|---|---|---|---|
| BD-32 | Icon package (A1) | `react-native-svg` approved: draws the prototype's own icon paths (lines 1354-1380) unchanged; offline; in Expo Go. | Task 22 |
| BD-33 | INV-01 check speed (Q1) | A lean read (amount and the two account columns) summed in `domain/` first. If too slow, fall back to a SQL total used **only inside the Writer assertion**, never for a user-visible figure, so doc 30 line 13 is not breached and no exception is needed. | Tasks 4, 41 |
| BD-34 | Schema fixes (Q2) | Amend schema v1 in place (no released data): category names up to 40 characters (BD-15) and `preferences.onboarding_done`. The owner's dev-phone database is erased once. | Task 11 |
| BD-35 | Tabs (Q3) | Three tabs now: Home, Transactions, Settings. Reports and Plan arrive in Phases 4 and 5. No placeholder tabs. | Task 22 |
| BD-36 | Settings rows (Q4) | Only working rows: Account set-up, Categories, Getting started. Each later row arrives with its phase. About in Phase 4. | Tasks 40, 42 |
| BD-37 | Onboarding (Q5) | Three steps as the prototype. Step 2 (bills) shows its intro, an empty list and Skip. "Add a bill" arrives in Phase 5. | Task 42 |
| BD-38 | Home (Q6) | Omit Left to spend (M-13) and Spent this month (M-04) until Phases 4 and 5. Home shows Money available, the Owed line, the first-use prompt, the "Add an account" state and the FAB. | Task 39 |
| BD-39 | Calculator result (Q7) | Cap a result like typed input: 9 rupee digits for Spent and Received, 12 for Moved. Divide-by-0 copy: "Can't divide by 0. That step was skipped." | Tasks 3, 19 |
| BD-40 | Period filter (Q8) | This month, Last month, All time, Choose month; single select, as the prototype. | Tasks 16, 33 |
| BD-41 | Default account (Q9) | Last used (the account of the most recent entry of that chip), else the first asset account in display order. No new storage. | Tasks 19, 24 |
| BD-42 | Builds (Q10a) | No local Android toolchain for now. Day-to-day device testing stays in Expo Go. The BD-25 APK size check uses a local release build only if a toolchain already exists (none does today); otherwise **one EAS cloud build** at Phase 2 close. No `expo-dev-client`. | Task 41, close-out |
| BD-43 | Owner's device (Q10b) | The owner's phone is the reference phone: 3-4 GB RAM class, Android 14 or later. Older Android (BD-26 floor: Android 10) is not device-tested. | Close-out |

**Owner approvals still needed:** none for packages. The one EAS build at close-out uploads the project to Expo's build service; the owner runs it (BD-42).

**Open owner question (conditional):** Task 9 needs the glyph for a Savings account. If the prototype draws none, ask the owner before Task 9 finishes.

## Spec conflicts found while planning

Log each open conflict at the start of the task named, in `docs/shared/Requirements_Exceptions.md` or design doc 32. Never fix a conflict with a silent edit to a requirement.

1. **BD-15 vs doc 03 §2 and schema v1** (category name 40 vs 30 characters). Decided by BD-34. Task 11 amends doc 03 §2 with the line `> Amended 2026-12-25 per BD-15, BD-34.`
2. **Doc 26 §3 vs Q-14 and doc 12 C-21.** Doc 26 says category merge is "Not undoable; the UI must say so first". Q-14 and C-21 give merge an Undo. Design doc 32 wins: merge has Undo. Task 23 logs the conflict in Requirements_Exceptions.
3. **Doc 30 line 13 vs P1-SR finding 2** (money sums in SQL). Decided by BD-33: no exception is needed.
4. **Doc 28 Phase 2 vs Phase 3 scope.** Phase 2 lists F-01 to F-07, "all six transaction kinds" and doc 04 §1-6. Phase 3 lists refunds via `back` (F-06), corrections, `Outside` labels and archive-at-zero. This plan builds: create for `out`, `in`, `move` and `start`; list, detail, edit and delete for all six kinds (D-02 holds `back` rows); the archive-at-zero rule, because T-98 needs archive. Refund entry (F-06, `recordMoneyBack`), corrections (S-14) and the guided "move the remainder first" flow stay in Phase 3. The `Outside` account is a Moved destination with an optional label, because S-03 is a Phase 2 screen and `record()` already supports it. The per-label "Somewhere else" screen stays in Phase 3.
5. **Spec items that the prototype lacks, not built per D-29** (the prototype wins): the add-sheet first-use hint (S-02 "shown twice then retired"); "Moving your own money isn't spending" (F-05); reorder of accounts and categories (S-11, S-20); transaction sort alternatives (doc 17 §3); the "Past figures updated" toast (S-09; the prototype toast reads "Updated to ₹X …", line 2181).
6. **Doc 12 C-05 vs prototype:** typed input cap "9 digits" vs the prototype's 12 for Moved (line 2030). The prototype wins (D-29), and BD-39 uses the same caps.

## Global Constraints

- **Design brief wins over task text for UI** (2026-12-25): `docs/build/design/phase-2-ui-brief.md` maps the prototype line by line. Where a task below describes a screen differently (e.g. Task 29 grouped picker → BD-47 one A–Z list; Task 37 archive placement → prototype 3808/4091, S-13), build what the brief says.

- **Scope:** doc 28 Phase 2 as narrowed by "Spec conflicts" item 4, minus every loan behaviour (D-03c, EX-07). The Loan subtype is hidden (G-35). No lending copy (L-07 is for later).
- **Boundaries** (doc 25 §12, enforced by `npm run check` and at review): no financial arithmetic outside `domain/` (this includes view models, components and SQL, doc 30 line 13; BD-33 is the one sanctioned assertion-only fallback) · no SQL outside `data/` · no platform or framework type in `domain/` · `app/` never imports `data/` and calls services only · no money formatted outside `src/app/format/` · no derived value persisted except `monthly_rollups` · no networking API · every write path re-asserts invariants before commit.
- **Write discipline (Task 1 on):** every service write goes through `writer.run(prepare)`. `prepare(tx)` runs inside the queued transaction. It reads every precondition through `tx`, then returns the plan and the statements to run. A precondition that differs from what the caller saw (the row's `updatedAt`, or the undo's `canonical_version`) returns `ConstraintViolation('stale_write')` with no `diagnostics_log` row. `plan_mismatch` is reserved for a Writer-detected bug.
- **Money:** branded integer paise; every operation asserts `Number.isSafeInteger` (doc 30 §4). The calculator works in exact integers (Task 3). No `parseFloat` on a money path.
- **Source precedence** (`.claude/CLAUDE.md`): design doc 32 > design doc 33 > design doc 30 §9 > the prototype > the spec. Build the fixed behaviour from doc 33, never the defect.
- **Undecided gaps:** G-60 is not decided. Phase 2 builds no Preferences screen (S-30), no "Show paise" switch and no "follow system" theme. The formatter keeps 2 decimals; list rows drop a trailing `.00` (doc 13 §9, prototype line 1293), which is not the G-60 switch. The theme is the stored `preferences.theme` and `preferences.palette` (defaults `light`, `sage`) with no control. G-41 is not decided: periods read `preferences.month_start_day` (default 1) with no control. Any other G-xx a task meets: stop and ask.
- **Not built:** the prototype's "Jump to a screen" panel, Tweaks and sample datasets (G-67, G-68); loans and lending; PDF (BD-06).
- **Visual tokens and copy:** colours from the prototype CSS blocks (lines 14-29); type, spacing and radius from doc 13 §1-§4; UI copy from the prototype unless design docs 32 or 33 change it.
- **Errors:** every mutating service returns `Result<T, DomainError>` and never throws for an expected failure (doc 26). No message, log line or `diagnostics_log` row holds an amount, a payee or a note (doc 20 §3). A screen that needs an amount in a message composes it with the formatter.
- **Undo** (D-02, C-21): no timer; valid until the next action; every save, edit, delete, duplicate and merge offers it. A service registers its undo **after** the write commits, from `WriteOutcome.changeSet` and `WriteOutcome.canonicalVersion`. Opening a sheet or dialog clears it (FX-03).
- **Dependencies:** only React Navigation and its peers (BD-29) and `react-native-svg` (BD-32). Always `npx expo install <pkg>`, then `npx expo-doctor`. Never `expo-updates`, `expo-dev-client` (BD-42), analytics, crash reporting, ads or a network package. Read the docs of the installed version before any Expo, React Native or React Navigation API (https://docs.expo.dev/versions/v58.0.0/ and https://reactnavigation.org/docs/getting-started for the installed major). Do not rely on memory.
- **Test data and helpers:** seed `pf-tracker-v1`, anchor `2026-08-16`, `testClock(ANCHOR_TIMESTAMP)`, `seededIdGenerator(...)` (doc 23). Reuse the existing helpers: in `writer.test.ts` the `beforeEach` `db` and `writer`, `tx()`, `account()`, `spend()`, `backOf()`, `planFor()`, `insert()`, `BANK`, `CASH`; in `services.test.ts` `open(clock)`, `s`, `newAccount()`, `category()`, `storedRows()`, `version()`, `unwrap()`. Every test that opens `node:sqlite` starts with `/** @jest-environment node */`, or with `/// <reference types="node" />` for a React Native Testing Library (RNTL) test, as `HarnessScreen.test.tsx` does.
- **UI tests** assert rendered text, roles, accessible labels, state changes, handlers and error states. They never assert pixel values, hex colours or style class strings. UI tests use real services over `openNodeSqliteDatabase(':memory:')` where possible.
- **Shared files owned by the main thread:** `src/domain/errors.ts` and `docs/build/PROGRESS.md`. Before a group starts, the main thread adds every error rule and message that the group's tasks list under "Error rules", in one commit. Agents never edit these two files.
- **Git:** branch `feat/app-build`. Standing approval (docs/build/README.md "Task end", owner 2026-11-29): commit and push once `npm run check` is green and a reviewer subagent approves. Ask the owner first for a G-xx gap, a package not listed here, a source conflict, an unresolved review finding, phase sign-off, merging to `main`, or anything irreversible. Subagents never commit or push.
- **Tracker** (docs/build/README.md): write ahead (`[~]`) before each step; `[x]` with fresh command output after.
- **Agents:** the owner allows up to 3 agents in parallel. "Order and parallel groups" sets the groups; each task header names its group.

### Close-out steps (referenced by every task as C0-C4)

- **C0 (first step):** copy `docs/build/tasks/_TEMPLATE.md` to `docs/build/tasks/P2-Tnn.md`. Fill Goal, Done when, Files, Mode. Mark it `[~]`. The main thread sets Task, Status `[~]` and Next action in `docs/build/PROGRESS.md`. Before Task 1, the main thread replaces the "Phase 1 tasks" checklist in PROGRESS.md with a "Phase 2 tasks" checklist (the 44 titles below; Phase 1 keeps one summary line).
- **C1:** in `code/`, run `npm run check` (scans, typecheck, tests; from Task 41 on, also the perf gate). Expected: exit 0. Quote `Tests: N passed, N total` and the exit code in the task log. After a package change, also run `npx expo-doctor` and quote its result.
- **C2:** mark the steps `[x]` in the task log with the evidence. The main thread marks the task `[x]` in PROGRESS.md, adds a "Last verified state" line and sets Next action.
- **C3:** `git add` exactly the task's files plus its task log (the main thread adds PROGRESS.md). Dispatch a reviewer subagent with the diff (risk level in the task header: normal = one combined reviewer; high = spec reviewer and quality reviewer as separate agents). Fix confirmed findings; re-run C1.
- **C4:** on a green C1 and reviewer approval, the main thread runs `git commit -m "<message>" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"` and `git push`, and records the hash in the task log. If any "ask the owner" condition holds, it writes the proposed message under "Awaiting owner" in PROGRESS.md and stops instead.

### UI flow (global rule F9, for Tasks 10 and 19-44)

1. **Decide:** Task 10 writes the design brief with the `ui-ux-pro-max` skill. The prototype is the aesthetic authority (D-29), so the brief maps the prototype onto React Native; it does not choose a new direction.
2. **Build:** each screen task reads the brief and uses the `frontend-design` skill. It never re-decides direction.
3. **Polish:** Task 44 reviews every screen with the `design-taste-frontend` skill (app-screen mode) against the brief.
4. **Verify:** RNTL tests in every task; the owner's phone in Expo Go at close-out. Playwright does not apply: the app has no web build, and adding one needs a package.

Load one design skill per phase. A screen task loads only `frontend-design`.

## Review Focus

1. **Every read a write depends on happens inside its slot.** Two `create` calls with one name, fired without awaiting, give one account and one `name_taken`. An edit whose row changed since the user opened it returns `stale_write`. Archive, delete and merge preconditions are read in `prepare`. Pinned in Tasks 1, 15, 17, 21, 23.
2. **Undo after another action** returns `stale_write` and changes nothing. Undo is registered only after commit, so a failed write never leaves an undo behind. Undo of a merge restores exactly the reassigned rows, the payees' usual category, commitments and limits. Pinned in Tasks 6, 18, 23.
3. **INV-06 holds on every edit:** an edit that lowers a parent below what already came back fails in the Writer, even if a service forgot the check. Pinned in Task 7.
4. **Masking never leaks** (D-05c, D-05e): a masked Received amount never matches a search, never shows in an accessible label ("Amount hidden"), and every total stays exact and visible. Pinned in Tasks 16, 12, 30, 27.
5. **Calculator exactness:** `0.1 + 0.2` is ₹0.30; `100 ÷ 3` is ₹33.33; `340 + 120 × 2` is ₹580; a result never overflows its cap and never becomes a float. Pinned in Task 3.
6. **Edit keeps every link** (D-22): `back_of_id`, `group_id`, `commitment_id` and `exclude_from_typical` survive; a kind change nulls the forbidden fields (T-77); an old row on an archived account stays editable (FX-50). Pinned in Tasks 8, 15, 43.
7. **Add-flow cost is bounded and measured:** the add sheet opens with zero SQL reads (pre-warm, doc 21 §3); a save reads a pinned number of rows and columns. Pinned in Tasks 4 and 41.
8. **Signs and owed display** (D-13, BD-11, BD-12): every money row has `+` or `−`, except an owed balance ("owed") and a Moved row with no account in view. Colour is never the only signal. Pinned in Task 12.

## File map

| Path (under `code/`) | Responsibility | Task |
|---|---|---|
| `src/data/writer.ts` | `run(prepare)`, lean INV-01, update, delete and other-row plans, `total_changes()`, INV-06 ledger | 1, 4, 7 |
| `src/data/repositories/transactionRepository.ts` | Balance inputs, update, delete, list queries | 4, 7, 15, 24 |
| `src/domain/balance.ts`, `src/domain/changeSet.ts` | Balance from lean inputs, plan deltas; change sets, inversion, apply order | 4, 6, 7 |
| `src/domain/validation/{transactionValidator,accountRules,editRules,categoryRules}.ts`, `src/domain/linked.ts`, `src/domain/icons.ts` | Rules | 5, 8, 9, 14, 21 |
| `src/data/schema/v1.ts`, `src/data/repositories/{preferencesRepository,payeeRepository,rowSnapshotRepository}.ts`, `src/domain/payees.ts` | Schema amendment, preferences, payees, row snapshots | 11, 13, 18 |
| `src/application/{preferencesService,payeeService,undoService,transactionQueryService}.ts` | New services | 11, 13, 18, 24 |
| `src/domain/{periods,listing,masking,calculator}.ts`, `src/domain/metrics/accountTotals.ts` | Pure logic for screens | 3, 16, 17 |
| `src/app/theme/*`, `src/app/format/*` | Tokens, WCAG audit, formatter | 2, 12 |
| `src/app/navigation/*`, `src/app/ServicesContext.tsx`, `App.tsx` | React Navigation shell, pre-warm cache | 22, 26 |
| `src/app/components/*` | Bottom sheet, toast, FAB, keypad, chips, grids, rows | 20, 25, 30, 27, 36 |
| `src/app/viewmodels/*` | Screen state, no arithmetic | 19, 27-43 |
| `src/app/screens/**` | Screens | 26-43 |
| `perf/`, `jest.perf.config.js`, `scripts/apk-size.js`, `eas.json` | Read-count gate, wall-clock record, APK size check | 41 |
| `docs/build/design/phase-2-ui-brief.md` | Design brief | 10 |

Tests live beside the code in `__tests__/` folders, except the perf gate in `code/perf/`.

## Order and parallel groups

Groups run in letter order. All tasks in one group start together and share no file. A group has at most 3 tasks; an inline task counts as one, because the main thread runs it. The app stays runnable after every group: until Task 39 replaces it, the Home tab shows the Phase 1 harness screen.

**Isolation.** Each dispatched agent in a group runs in its own git worktree (Agent `isolation: "worktree"`), so its test runs never see another agent's half-done edits. Agents stage but never commit. The main thread applies each worktree diff to `feat/app-build` in task-number order, then runs C1 on the result.

**Shared-file rule.** `errors.ts` and PROGRESS.md belong to the main thread (Global Constraints). Registering a new screen route in `RootNavigator.tsx` is a one-line edit that the main thread makes after the agent returns, unless the file is in that task's own list. The main thread holds the integration view (global rule D2).

| Group | Tasks | Why they can run together (dependencies already met) |
|---|---|---|
| A | 1 (inline) ∥ 2 ∥ 3 | Writer and two services vs theme files vs calculator |
| B | 4 (inline) ∥ 5 ∥ 6 | Writer, repository, `balance.ts`, `accountService.ts` vs validator vs `changeSet.ts` |
| C | 7 (inline) ∥ 8 ∥ 9 | Writer, repository, `balance.ts`, `accountService.ts` (declaration only) vs edit rules vs icons, seed and `accountRules.ts` |
| D | 10 (inline) ∥ 11 ∥ 12 | Design brief (docs) vs schema, preferences and `createServices.ts` vs formatter |
| E | 13 ∥ 14 | Payees and `createServices.ts` vs account update (`accountService.ts`, `accountRepository.ts`, `accountRules.ts`) |
| F | 15 (inline) ∥ 16 ∥ 17 | Transaction service, repository and D-02 vs periods, listing and masking (needs Task 13) vs archive and totals |
| G | 18 (inline) ∥ 19 ∥ 20 | Undo, row snapshots and `createServices.ts` vs add-sheet model vs add-sheet components |
| H | 21 ∥ 22 (inline) | Category CRUD and `createServices.ts` vs navigation shell and packages |
| I | 23 ∥ 24 ∥ 25 | Category merge vs query service and `createServices.ts` vs UI kit |
| J | 26 ∥ 27 ∥ 28 | Add sheet and pre-warm (`ServicesContext.tsx`, FAB mount in `RootNavigator.tsx`) vs accounts list vs categories screens |
| K | 29 ∥ 30 ∥ 31 | Category picker (with `AddSheet.tsx`) vs transactions list vs account editor |
| L | 32 ∥ 33 ∥ 34 | Account picker (with `AddSheet.tsx`) vs filters (with `TransactionsScreen.tsx`) vs merge and delete UI (with `CategoryEditorScreen.tsx`) |
| M | 35 ∥ 36 ∥ 37 | Payee and note (with `AddSheet.tsx`) vs transaction detail vs account detail (needs Tasks 30, 33) |
| N | 38 ∥ 39 ∥ 40 | Date and time sheets (with `AddSheet.tsx`, `domain/time.ts`) vs Home (the main thread swaps the Home route and deletes the harness) vs Settings |
| O | 41 ∥ 42 | Timing gate (mark calls in `AddSheet.tsx`, `check.js`, `package.json`) vs onboarding (`preferencesService.ts`, `SettingsScreen.tsx` row) |
| P | 43 (alone) | Edit mode (`AddSheet.tsx`, `addSheetModel.ts`, `TransactionDetailScreen.tsx`) |
| Q | 44 (alone) | Polish review across every screen |

High-risk inline tasks (1, 4, 7, 15, 18) get their full two-reviewer review (C3) before the next group starts.

---

### Task 1: Writer `run(prepare)`: preconditions and plans built inside the write slot — inline (high risk) · Group A

P1-SR finding 1 (HIGH): `transactionService.ts:56-72` and `accountService.ts:58-103` load the validation context outside the queued write, so another write can change the data between the check and the write.

**Files:**
- Modify: `code/src/data/writer.ts`, `code/src/application/transactionService.ts`, `code/src/application/accountService.ts`
- Test: `code/src/data/__tests__/writer.test.ts`, `code/src/application/__tests__/services.test.ts`

**Error rules (main thread adds first):** `stale_write`: "This changed while you were looking at it. Nothing was saved. Try again."

**Interfaces:**
- Consumes: `createWriter`, `WritePlan`, `validateTransaction`, `validateNewAccount`, repositories (Phase 1).
- Produces:

```ts
export interface PreparedWrite<T> {
  plan: WritePlan;
  run: (tx: SqlExecutor) => Promise<T>;
}
export interface Writer {
  /** Every service write. `prepare` runs first, inside the queued transaction, and reads through `tx`. */
  run<T>(prepare: (tx: SqlExecutor) => Promise<Result<PreparedWrite<T>>>): Promise<Result<WriteOutcome<T>>>;
  /** Phase 1 form, kept for fixtures and Writer tests: `run(async () => ok({ plan, run: fn }))`. */
  write<T>(plan: WritePlan, fn: (tx: SqlExecutor) => Promise<T>): Promise<Result<WriteOutcome<T>>>;
}
```

- An `err` from `prepare` rolls back, writes **no** `diagnostics_log` row and returns that `DomainError` unchanged. `record()` and `accounts.create()` move every context read (`accounts`, `categories`, `accountsWithStart`, `activeNames`) and the row building into `prepare`. The name re-check after `write_failed` in `create()` is removed: the in-slot check makes it unnecessary.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests** (with the existing helpers):

```ts
// writer.test.ts
test('a prepare err rolls back with no diagnostics row and no version bump', async () => {
  const r = await writer.run(async () => err(constraintViolation('stale_write')));
  expect(r).toEqual(err(constraintViolation('stale_write')));
  expect(await db.all('SELECT * FROM diagnostics_log')).toEqual([]);
  expect(await metaRepository(db).canonicalVersion()).toBe(0);
});

test('prepare reads through tx and sees the slot queued before it', async () => {
  const first = spend(1, 100);
  const a = writer.write(planFor(first), insert(first));          // not awaited
  const b = writer.run(async (ex) => {
    const seen = await transactionRepository(ex).getById(first.id);
    return seen === null ? err(notFound('transaction', first.id)) : ok({ plan: { touchedAccountIds: [], insertedTransactions: [] }, run: async () => 'saw it' });
  });
  expect((await a).ok).toBe(true);
  expect(await b).toMatchObject({ ok: true, value: { value: 'saw it' } });
});

// services.test.ts
test('two creates with one name, not awaited: one account and one name_taken', async () => {
  const [a, b] = await Promise.all([
    s.accounts.create({ name: 'Wallet', subtype: 'cash', openingBalance: paise(0) }),
    s.accounts.create({ name: 'wallet', subtype: 'cash', openingBalance: paise(0) }),
  ]);
  expect([a.ok, b.ok].sort()).toEqual([false, true]);
  expect((a.ok ? b : a).error.rule).toBe('name_taken');
});

test('record into an account created by the write queued just before it succeeds', async () => {
  // Fire accounts.create and transactions.record (into the id the counter will give that account) without
  // awaiting the create. An outside-the-slot read would return not_found; the in-slot read succeeds.
});
```

These tests use no `otherRowChanges` or `otherRows`: those arrive in Task 7.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest src/data/__tests__/writer.test.ts src/application/__tests__/services.test.ts`. Expected: FAIL (`writer.run` does not exist; the two-create test gets two successes or `write_failed`).
- [ ] **Step 3: Implement** `run`, make `write` delegate to it, and move both services' reads into `prepare`.
- [ ] **Step 4: Run to verify they pass.** Same command, then `cd code && npm run check`.
- [ ] **Step 5: C1-C3.** Stage the three files and both tests.
- [ ] **Step 6: C4.** Message: `Build write plans inside the write slot with Writer.run(prepare) (Phase 2 T01, P1-SR finding 1)`.

---

### Task 2: Theme tokens, WCAG audit (D-04), theme provider — dispatch (worker, sonnet, medium) · Group A

**Files:**
- Create: `code/src/app/theme/tokens.ts`, `code/src/app/theme/contrast.ts`, `code/src/app/theme/ThemeProvider.tsx`
- Test: `code/src/app/theme/__tests__/tokens.test.ts`, `code/src/app/theme/__tests__/ThemeProvider.test.tsx`

**Interfaces:**
- Produces: `PALETTES = ['sage','warm','sophisticated','emerald','midnight','berry','ink','slate'] as const` (schema names; display names per BD-14); `colorTokens: Record<Palette, Record<'light' | 'dark', ColorTokens>>` with every custom property of prototype lines 14-29 (`n0` … `hatch`); `typeTokens` (doc 13 §1, including `display 40`, `hero 36`, `stat 19`), `space`, `radius`. FX-35: no token named `n300`; the "so far" fill uses `n200`. FX-02: a `toastAction` token chosen to pass 4.5:1 on the toast surface (`n900`) in all 16 pairs. `contrastRatio(a, b)` (WCAG 2.x relative luminance). `ThemeProvider({ palette, theme })` exposes `useTheme()`; Task 22 feeds it from `preferences`.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:**
  - `tokens.test.ts` reads the prototype file, parses the 16 blocks on lines 14-29 and expects `colorTokens` to equal them property by property. The test holds no colour literal: the prototype is the oracle.
  - The doc 13 §8 audit over all 16 pairs: `n900`, `n800`, `n600`, `n500` on `bg` and `surface` ≥ 4.5; `onAccent` on `acc600` ≥ 4.5; `onCrit` on `crit` ≥ 4.5; `toastAction` and `n0` on `n900` ≥ 4.5; `acc600` text on `surface` ≥ 4.5; `pos`, `att`, `crit` on `surface` and on their `*Bg` ≥ 4.5; the disabled date-day text ≥ 3.0.
  - `ThemeProvider` gives a child the `sage` light tokens by default and the `emerald` dark tokens when asked.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest src/app/theme`. Expected: FAIL.
- [ ] **Step 3: Implement.** If any audit pair fails with the prototype's values, **stop**: do not change a prototype colour. List the failing pairs and ratios in the task log and ask the owner (D-04 requires all 16 to pass; P1-19a shows the owner decides accent changes).
- [ ] **Step 4: Run to verify they pass.** Same command. Paste the 16-pair audit table into the task log (doc 13 §8 asks for it).
- [ ] **Step 5: C1-C3.** Stage the three files and tests.
- [ ] **Step 6: C4.** Message: `Add prototype colour tokens with the 16-pair WCAG audit (Phase 2 T02, D-04)`.

---

### Task 3: Calculator in exact integers (Q-5, Q-5a, FX-30, BD-39) — dispatch (worker, sonnet, medium) · Group A

**Files:**
- Create: `code/src/domain/calculator.ts`
- Test: `code/src/domain/__tests__/calculator.test.ts`

**Interfaces:**
- Produces: `parseAmountInput(text: string): Money | null` (digits with at most one dot and 2 decimals → paise, by string slicing; `''` → null). `evaluateExpression(text: string, capRupeeDigits: 9 | 12): CalcResult` where `CalcResult = { ok: true; amount: Money } | { ok: false; reason: 'below_zero' | 'divide_by_zero' | 'over_cap' | 'empty' }`. × and ÷ before + and −, no brackets (Q-5, Q-5a). Exact rational arithmetic on `bigint` (numerator and denominator); the final value rounds half-up to the paisa (prototype `Math.round(v * 100) / 100`, line 2050). A trailing operator is dropped (line 2038). A divide by 0 skips that step and reports `divide_by_zero` (FX-30 b; the UI shows the BD-39 copy). `typedDigitCap(chip)`: 9 for Spent and Received, 12 for Moved (line 2030; BD-39 uses the same cap for results).

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** `340+120×2` = 58000 paise (not 92000); `0.1+0.2` = 30; `100÷3` = 3333; `2÷3` = 67 (half-up); `10−20` → `below_zero`; `100÷0` → `divide_by_zero`; `99999999×99999999` with cap 9 → `over_cap` (FX-30 c); `999999999×1` with cap 9 is ok and `9999999999×1` is not; `340+` = 34000; `34.` parses to 3400; `34.567` → null; a scan-style test reads `calculator.ts` and rejects `parseFloat` and `/ 100`.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest calculator`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command.
- [ ] **Step 5: C1-C3.** Stage the file and test.
- [ ] **Step 6: C4.** Message: `Add the exact-integer amount calculator (Phase 2 T03, Q-5, FX-30, BD-39)`.

---

### Task 4: INV-01 from a lean read; read counts pinned — inline (high risk) · Group B

P1-SR finding 2 (HIGH): `writer.ts:86-89` and `accountService.balance` decode every full row of the touched accounts, twice per save. The assertion must never be skipped (doc 30; doc 21 §3 "Never optimise by skipping the post-write balance assertion"). BD-33 sets the approach.

**Files:**
- Modify: `code/src/data/repositories/transactionRepository.ts`, `code/src/domain/balance.ts`, `code/src/data/writer.ts`, `code/src/application/accountService.ts` (one call in `balance`; mechanical)
- Create (test-only): `code/src/testfixtures/countingExecutor.ts`
- Test: `code/src/domain/__tests__/balance.test.ts`, `code/src/data/__tests__/writer.test.ts`

**Interfaces:**
- Produces: `TransactionRepository.balanceInputs(ids: readonly AccountId[]): Promise<BalanceInput[]>` where `BalanceInput = { amount: Money; fromAccountId: AccountId | null; toAccountId: AccountId | null }`. It selects exactly those three columns with the indexes `idx_tx_account_date` and `idx_tx_to_account_date`; every amount passes `paise()`. `balancesFromInputs(ids, inputs): ReadonlyMap<AccountId, Money>` in `domain/balance.ts` must equal `balanceOf` for every account.
- The Writer reads balances before and after `run` through `balanceInputs`. It never calls `listTouching` again.
- `countingExecutor(ex)` wraps a `SqlExecutor` and counts, per call, the rows returned and the columns per row. Task 41 reuses it.
- BD-33 fallback (only if Task 41 shows the lean read is too slow): a SQL total per account used only inside the Writer assertion, never returned to a service.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:**
  - `balance.test.ts`: for every account of D-02 (`loadDataset(buildD02())`), `balancesFromInputs` equals `balanceOf` over `listAll()`; an input amount of `1.5` throws `MoneyIntegrityError`.
  - `writer.test.ts`: seed `BANK` with 2,000 rows; one `write()` through `countingExecutor` reads the balance cells with exactly 3 columns per row, decodes no full transaction row except the declared rows and their `back` ledger, and the total rows read is pinned (write the measured number into the test on first green, with a comment that a change must be re-pinned on purpose). A planted undeclared `INSERT` into a touched account inside `fn` still fails with `INV-01` and stores nothing. `accounts.balance(id)` equals the D-02 manifest balance.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest src/domain/__tests__/balance.test.ts src/data/__tests__/writer.test.ts`. Expected: FAIL (`balancesFromInputs` is not exported; full rows are decoded).
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command, then `cd code && npm run check`. The D-01, D-02, T-86 and T-93 suites pass unchanged.
- [ ] **Step 5: C1-C3.** Stage the files and tests.
- [ ] **Step 6: C4.** Message: `Assert INV-01 from a lean balance read and pin read counts (Phase 2 T04, P1-SR finding 2, BD-33)`.

---

### Task 5: Validator rules BD-31 and FX-50; message copy check — dispatch (worker, sonnet, medium) · Group B

**Files:**
- Modify: `code/src/domain/validation/transactionValidator.ts`
- Test: `code/src/domain/validation/__tests__/transactionValidator.test.ts`

**Error rules (main thread adds first):** `not_recorded_correction_only`: "Not recorded is only for balance fixes. Choose another category".

**Interfaces:**
- Produces: `TransactionValidationContext.original?: Transaction | null` (the stored row for an edit). Rules: `out` or `in` with `category_id = not_recorded` → `ValidationError('categoryId', 'not_recorded_correction_only')` (BD-31). An edit whose account is archived passes when the row's account on that side is unchanged from `original` (FX-50), and still fails when the user picks an archived account (T-79). `date_in_future` keeps "Choose today or an earlier date" (prototype line 2259); a test pins it, which closes the Deferred copy review.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** BD-31 for `out` and `in` (rejected) and `correction` (accepted); FX-50 unchanged archived side (accepted) vs a newly chosen archived account (`archive_account_selected`); the `date_in_future` message equals the prototype text.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest src/domain/validation/__tests__/transactionValidator.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command.
- [ ] **Step 5: C1-C3.** Stage the file and test.
- [ ] **Step 6: C4.** Message: `Reject Not recorded on Spent and Received; allow edits on archived accounts (Phase 2 T05, BD-31, FX-50)`.

---

### Task 6: Change sets: inversion and apply order (pure domain) — dispatch (worker, sonnet, medium) · Group B

**Files:**
- Create: `code/src/domain/changeSet.ts`
- Test: `code/src/domain/__tests__/changeSet.test.ts`

**Interfaces:**
- Produces:

```ts
export type SnapshotTable = 'accounts' | 'categories' | 'payees' | 'commitments' | 'spending_limits' | 'preferences';
export type RowSnapshot = Readonly<Record<string, string | number | null>>;
export interface RowChange { table: SnapshotTable; id: string; before: RowSnapshot | null; after: RowSnapshot | null }
export interface ChangeSet {
  inserted: readonly Transaction[];
  updated: readonly { before: Transaction; after: Transaction }[];
  deleted: readonly Transaction[];
  otherRows: readonly RowChange[];
}
export function invertChangeSet(cs: ChangeSet): ChangeSet;   // inserted ↔ deleted, each pair swapped, before ↔ after
export function applyOrder(cs: ChangeSet): ApplyStep[];
```

- `applyOrder` gives the order every forward write and every undo uses, so foreign keys always hold: (1) other-row inserts, parents first (`accounts`, `categories`, `payees`, then `commitments`, `spending_limits`); (2) transaction inserts, parents before their `back` rows; (3) transaction updates; (4) other-row updates; (5) transaction deletes, `back` rows before their parents; (6) other-row deletes, dependents first (`spending_limits`, `commitments`, then `payees`, `categories`, `accounts`).

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** `invertChangeSet` twice is the identity; the inverse of a delete of a parent and its two backs inserts the parent before both backs; the inverse of a merge-shaped set (12 transaction updates, 2 payee updates, 1 limit update, 1 category delete) inserts the category first and updates exactly those 12 transaction IDs; forward deletes put a limit before its category.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest changeSet`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command.
- [ ] **Step 5: C1-C3.** Stage the file and test.
- [ ] **Step 6: C4.** Message: `Add change sets with inversion and foreign-key-safe apply order (Phase 2 T06)`.

---

### Task 7: WritePlan updates, deletes and other rows; `total_changes()`; INV-06 and INV-15 on every stored row — inline (high risk) · Group C

P1-SR finding 3 (MEDIUM) and Deferred items: the WritePlan covers inserts only; the rowid mark misses an `fn` that updates or deletes an existing row or reuses a rowid; a UNIQUE failure reaches the service with cause `unknown`. Adversarial review finding 3: the row-invariant ledger loads `back` rows only for inserted backs, so an edit that lowers a parent below its refunds escapes INV-06.

**Files:**
- Modify: `code/src/data/writer.ts`, `code/src/data/repositories/transactionRepository.ts` (`update(t)`, `deleteById(id)`), `code/src/domain/balance.ts` (`planDeltas`), `code/src/application/accountService.ts` (declare the account row in `otherRows`; mechanical)
- Test: `code/src/data/__tests__/writer.test.ts`, `code/src/domain/__tests__/balance.test.ts`, `code/src/data/repositories/__tests__/repositories.test.ts`

**Interfaces:**
- Produces:

```ts
export interface WritePlan {
  touchedAccountIds: readonly AccountId[];
  insertedTransactions: readonly Transaction[];
  updatedTransactions?: readonly { before: Transaction; after: Transaction }[];
  deletedTransactions?: readonly Transaction[];
  /** Rows the write changes in other tables, with their snapshots (Task 6). */
  otherRows?: readonly RowChange[];
}
export interface WriteOutcome<T> { value: T; assertedAccountIds: AccountId[]; canonicalVersion: number; changeSet: ChangeSet }
```

- Order inside the transaction: `prepare` → INV-15 on every inserted and `after` amount (a failure is reported before any Money operation can throw) → `planDeltas` → defensive check that every `before` and deleted row equals the stored row (`plan_mismatch`: only a bug can reach it, because `prepare` read them) → balances before → `SELECT total_changes() AS n` → `run` → `total_changes()` again; the difference must equal `inserted + updated + deleted + otherRows.length`, else `plan_mismatch` → every inserted and `after` row reads back equal; every deleted ID is absent → balances after and INV-01 → row invariants over a ledger that holds every stored row, its parent if it is a `back`, **and `listBacksOf(id)` for every stored or edited row** → bump `canonical_version`. `WriteOutcome.changeSet` is the plan as a `ChangeSet`.
- `planDeltas(inserted, updated, deleted)` = effect of inserted + effect of each `after` − effect of each `before` − effect of deleted (Money operations only).
- `causeOf` keeps the SQLite constraint text for both adapters' message formats, for example `UNIQUE constraint failed: accounts.name`. No value is echoed.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests** (`writer.test.ts` unless named):
  - an `fn` that updates an undeclared existing row (same rowid) → `plan_mismatch`, nothing stored;
  - an `fn` that deletes an undeclared row → `plan_mismatch`;
  - a declared update that moves ₹500 from `CASH` to `BANK` → ok; both balances move by exactly the declared deltas;
  - a declared update whose stored result differs from `after` → `plan_mismatch`;
  - **INV-06 on a parent edit:** `spend(1, 1000)` with `backOf(1, parent, 600)`; a declared update of the parent to 500 → `INV-06`, nothing stored;
  - an `after` amount of `1.5` → `INV-15` before any delta is computed;
  - a declared delete of a `start` row with its account (account row in `otherRows`) → ok;
  - `otherRows` one short → `plan_mismatch`;
  - record whether an `ON DELETE SET NULL` action counts in `total_changes()` on Node 22 SQLite 3.49 (write the test first; record the measured answer in the task log; Task 21 declares the affected payee rows to match it);
  - two UNIQUE failures (account name; category name) reach the caller with a cause that starts `UNIQUE constraint failed`, for the node adapter's message and for the expo adapter's message shape (through an exported `causeOf` test seam);
  - `balance.test.ts`: `planDeltas` for insert, update (account change, amount change, kind change) and delete;
  - `repositories.test.ts`: `update` and `deleteById` round-trip.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest src/data src/domain/__tests__/balance.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Remove the rowid mark and its query.
- [ ] **Step 4: Run to verify they pass.** Same command, then `cd code && npm run check`.
- [ ] **Step 5: C1-C3.** Stage the files and tests.
- [ ] **Step 6: C4.** Message: `Check updates, deletes and other rows by ID and total_changes(); assert INV-06 on edits (Phase 2 T07, P1-SR finding 3)`.

---

### Task 8: Edit rules and linked records (pure domain) — dispatch (worker, sonnet, medium) · Group C

**Files:**
- Create: `code/src/domain/validation/editRules.ts`, `code/src/domain/linked.ts`
- Test: `code/src/domain/validation/__tests__/editRules.test.ts`, `code/src/domain/__tests__/linked.test.ts`

**Error rules (main thread adds first):** `below_refunded`: "The amount cannot be less than what already came back"; `duplicate_not_allowed`: "This kind of entry cannot be copied".

**Interfaces:**
- Produces:
  - `applyEdit(original: Transaction, edit: EditFields, ctx: { category?: Category; at: IsoTimestamp }): Result<Transaction>`. Patch, never rebuild (D-22, C-33): `id`, `createdAt`, `backOfId`, `groupId`, `commitmentId`, `excludeFromTypical` always survive. Among `out`, `in` and `move`, a kind change nulls what the new kind forbids (T-77: `out`→`move` nulls `categoryId`, `essential`, `repeating`; `move`→`out` takes the category's defaults). A `back` or `correction` keeps its kind and its account side. A `start` row is not edited here (Task 14 owns it). `essential` keeps the user's choice; `repeating` keeps the original when the category is unchanged (prototype line 2129).
  - `checkAmountAgainstBacks(amount, backs)` → `ValidationError('amount', 'below_refunded')` when the amount is below the sum of the backs (C-33; the screen composes the prototype message with amounts).
  - `duplicateToToday(t, { id, today, nowTime, at })`: copies with today's date and the current time, and strips `backOfId`, `groupId`, `commitmentId` (FX-09). A `back`, `correction` or `start` → `ConstraintViolation('duplicate_not_allowed')`.
  - `linkedSet(rootId, rows)`: the root, its group members and its `back` rows, transitively (prototype `linkedSet`, line 2190).

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** T-77; links survive an amount edit; a `back` edit keeps `kind` and `toAccountId`; `below_refunded` at the boundary (equal passes, one paisa below fails); FX-09; `linkedSet` over a parent with two backs and a group.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest editRules linked`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command.
- [ ] **Step 5: C1-C3.** Stage the two files and tests.
- [ ] **Step 6: C4.** Message: `Add edit, duplicate and linked-record rules (Phase 2 T08, D-22, T-77, FX-09)`.

---

### Task 9: Icon set, prototype category icons, account icon validation — dispatch (worker, sonnet, medium) · Group C

Deferred: "AccountService: validate the account icon against the icon set (no rule today)". Today every seeded category has icon `tag`.

**Files:**
- Create: `code/src/domain/icons.ts`
- Modify: `code/src/domain/defaultCategories.ts`, `code/src/data/bootstrap.ts`, `code/src/domain/validation/accountRules.ts` (one rule; mechanical)
- Test: `code/src/domain/__tests__/defaultCategories.test.ts`, `code/src/domain/validation/__tests__/accountRules.test.ts`, `code/src/data/__tests__/bootstrap.test.ts`, `code/src/testfixtures/__tests__/t93.test.ts` (re-pin), `code/src/testfixtures/__tests__/d01.test.ts` (re-pin if pinned)

**Error rules (main thread adds first):** `icon_unknown`: "Choose an icon from the list".

**Interfaces:**
- Produces: `ICON_KEYS` = the prototype `iconPath` keys (lines 1355-1378: `food`, `eating_out`, … `card`) plus `tag` (doc 03 §14 system seed; drawn as `other`). `isIconKey(s)`. `accountIconForSubtype(subtype)`: `bank`→`bank`, `cash`→`cash`, `upi_wallet`→`wallet`, `card`→`card`, `savings`→ the glyph the prototype draws for a Savings row (if none exists, ask the owner: the one conditional question above). `DefaultCategory.icon` per the prototype seed (lines 1056-1066). `validateNewAccount` rejects an unknown icon with `ValidationError('icon', 'icon_unknown')`.
- Re-pin `D02_DUMP_SHA256` and any D-01 hash on purpose; note the old and new values in the task log.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** every default category's icon is in `ICON_KEYS` and matches the prototype seed; bootstrap stores those icons; `icon: 'rocket'` is rejected; the subtype map.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest src/domain src/data/__tests__/bootstrap.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement**, then re-pin the dump hashes.
- [ ] **Step 4: Run to verify they pass.** Run: `cd code && npm run check`.
- [ ] **Step 5: C1-C3.** Stage the files and tests.
- [ ] **Step 6: C4.** Message: `Add the prototype icon set and seed category icons (Phase 2 T09)`.

---

### Task 10: Design brief (decide phase) — inline · Group D

**Files:**
- Create: `docs/build/design/phase-2-ui-brief.md`

**Content (use the `ui-ux-pro-max` skill; the prototype decides, the brief maps):** per screen (S-01 partial, S-02 to S-13, S-19 partial, S-20, S-21, S-31, S-47): the prototype lines to follow (template lines 102-251 and 564-973; methods `addVals` 2853, `txListVals` 4339, `detailVals` 4402, `scr_accounts` 3689, `scr_account` 3799, `scr_newaccount` 4035, `scr_editaccount` 4076, `scr_categories` 3813, `scr_newcategory` 3831, `scr_editcategory` 4106, `scr_settings` 3678, `scr_onboarding` 3920, `calendarVals` 2242, `clockVals` 2293, sheets in `sheetVals` 2338); the component inventory (doc 12 C-01 to C-11, C-19 to C-27, C-33) and the React Native primitive for each; token use (doc 13 §1 type tokens, never literal sizes, FX-24); the six states per screen (doc 18); accessible names and roles per control (doc 19 §5, §10); a copy table quoting the prototype, with the doc 32/33 overrides marked (BD-36 to BD-41 included); the D-11 layout rules (360 × 640 fits; 320 dp does not break; 200 % text; tablet column 560 dp; FX-16 scroll cue; FX-25 tab labels wrap); the three tabs (BD-35).

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the brief.** Every copy line cites a prototype line or a decision ID.
- [ ] **Step 2: Review.** A reviewer subagent checks every cited line against the prototype file (grep), and that the brief re-decides nothing.
- [ ] **Step 3: C1-C4.** No code: C1 is `npm run check` unchanged. Message: `Add the Phase 2 UI design brief (Phase 2 T10)`.

---

### Task 11: Schema v1 amendment (BD-34); `PreferencesRepository` and `PreferencesService` — dispatch (worker, sonnet, medium) · Group D

Deferred from Phase 1: `PreferencesRepository`. Phase 2 needs `hide_all` (BD-16), `theme`, `palette`, `month_start_day`, `year_start_month`, `show_notes` and `onboarding_done`.

**Files:**
- Modify: `code/src/data/schema/v1.ts` (`ck_categories_name` to `BETWEEN 1 AND 40`; `preferences.onboarding_done INTEGER NOT NULL DEFAULT 0` with a bool check; mechanical DDL), `code/src/domain/entities.ts` (`Preferences` type; mechanical), `code/src/application/createServices.ts` (wiring; mechanical), `docs/engineering/03_Data_Model.md` (§2 name length and §10 new column, each with `> Amended 2026-12-25 per BD-15, BD-34.`)
- Create: `code/src/data/repositories/preferencesRepository.ts`, `code/src/application/preferencesService.ts`
- Test: `code/src/data/schema/__tests__/v1.test.ts`, `code/src/data/repositories/__tests__/repositories.test.ts`, `code/src/application/__tests__/preferences.test.ts`

**Interfaces:**
- Produces: `Preferences = { hideAll; theme; palette; monthStartDay; yearStartMonth; showNotes; decimals; onboardingDone }`. `PreferencesService.get(): Promise<Preferences>`; `setHideAll(on)` and `setOnboardingDone()` through `writer.run` (the preferences row in `otherRows` with its before and after snapshot; bumps `canonical_version`). No other setter (Preferences waits for G-60). `AppServices.preferences`.
- The owner erases the dev-phone database once after this task lands (BD-34); the task log says so, and the close-out device check starts from a fresh install.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** schema: a 40-character category name is accepted and 41 is rejected with `ck_categories_name`; `onboarding_done = 2` is rejected; defaults read back (`hideAll false`, `theme 'light'`, `palette 'sage'`, `monthStartDay 1`, `onboardingDone false`); `setHideAll(true)` persists and bumps `canonical_version` by 1; a row read with `hide_all = 2` throws `RowDecodeError`.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest src/data/schema preferences src/data/repositories`. Expected: FAIL.
- [ ] **Step 3: Implement.** Re-pin any dump hash the new column changes, on purpose, with old and new values in the log.
- [ ] **Step 4: Run to verify they pass.** Run: `cd code && npm run check`.
- [ ] **Step 5: C1-C3.** Stage the files, doc 03 and tests.
- [ ] **Step 6: C4.** Message: `Amend schema v1 for 40-character categories and onboarding_done; add preferences (Phase 2 T11, BD-34)`.

---

### Task 12: Formatter: signs, owed, masked, row and detail forms; dates and times — dispatch (worker, sonnet, medium) · Group D

Deferred from Phase 1: the D-13 sign and owed display in `formatMoney`.

**Files:**
- Modify: `code/src/app/format/money.ts`
- Create: `code/src/app/format/dates.ts`
- Test: `code/src/app/format/__tests__/money.test.ts`, `code/src/app/format/__tests__/dates.test.ts`

**Interfaces:**
- Produces (the Phase 1 `formatMoney(amount)` stays and keeps its tests):
  - `formatMoneyRow(amount, sign: '+' | '−' | 'none')`: drops a trailing `.00` (doc 13 §9; prototype line 1293); never prints `−₹0` or `+₹0` (line 1299).
  - `formatMoneyDetail(amount, sign)`: always 2 decimals.
  - `formatOwed(amountOwed)`: `owed ₹18,400` (BD-11; the word first, prototype line 3928; absolute value, no sign).
  - `formatBalance(accountClass, balance)`: asset negative → `−₹1,200` plus the word "overdrawn" for the label; owed → `formatOwed`.
  - `MASKED = '₹•••••'` (line 1446) and `MASKED_LABEL = 'Amount hidden'` (doc 04 §11.1).
  - `rowSign(row, accountInView?)`: `out` `−`; `in`, `back`, a to-side correction `+`; a `move` `−` leaving the account in view, `+` entering it, `'none'` with no account in view (D-13, BD-12).
  - `dates.ts`: `formatDate(iso, today, { relative })` (`16 Aug`, `16 Aug 2025`, Today, Yesterday; doc 13 §9); `formatTime('21:07')` → `9:07 pm` (line 1311).

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** `formatMoneyRow(paise(34000), '−')` = `−₹340`; `formatMoneyRow(paise(34050), '+')` = `+₹340.50`; `formatMoneyDetail(paise(34000), '−')` = `−₹340.00`; zero gets no sign; `formatOwed(paise(1840000))` = `owed ₹18,400`; every `rowSign` case including BD-12; dates across a year boundary; `00:05` → `12:05 am`, `12:00` → `12:00 pm`.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest src/app/format`. Expected: FAIL.
- [ ] **Step 3: Implement** with string slicing only (no `Intl`, no `toFixed`, no division of money).
- [ ] **Step 4: Run to verify they pass.** Same command.
- [ ] **Step 5: C1-C3.** Stage the files and tests.
- [ ] **Step 6: C4.** Message: `Add signed, owed and masked money forms and date formats (Phase 2 T12, D-13, BD-11, BD-12)`.

---

### Task 13: Payees: normalised names, repository, `PayeeService` — dispatch (worker, sonnet, medium) · Group E

**Files:**
- Create: `code/src/domain/payees.ts`, `code/src/data/repositories/payeeRepository.ts`, `code/src/application/payeeService.ts`
- Modify: `code/src/application/createServices.ts` (wiring; mechanical)
- Test: `code/src/domain/__tests__/payees.test.ts`, `code/src/application/__tests__/payees.test.ts`

**Error rules (main thread adds first):** `payee_name_length`: "Use a payee name of 60 characters or fewer".

**Interfaces:**
- Produces: `normalizePayeeName(name)` (trim, collapse inner spaces, case fold, accent fold via NFKD with marks removed; FX-44). `validatePayeeName` (1-60 characters, doc 03). `PayeeRepository`: `findByNormalized`, `getById`, `insert`, `update`, `suggest(prefixNormalized, limit)` ranked by `times_used` desc then `last_seen` desc, `recent(limit)` by `last_seen` desc, `snapshot(id)` for change sets. `PayeeService.suggest(prefix, limit)` returns `[]` below 3 characters (doc 26 §4, C-08); `recent(6)` for the G-33 chips; `usualCategoryFor(payeeId)`. No public payee write: Task 15 upserts payees inside the transaction writes.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** `"  Fresh   Mart "`, `"fresh mart"` and `"FRESH MART"` normalise equal; `"Café"` equals `"Cafe"`; `suggest('fr')` is empty; `suggest('fre')` ranks by `times_used`; `recent(6)` returns at most 6 by `last_seen`; a 61-character name is rejected.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest payees`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command.
- [ ] **Step 5: C1-C3.** Stage the files and tests.
- [ ] **Step 6: C4.** Message: `Add payee normalisation, repository and suggestions (Phase 2 T13)`.

---

### Task 14: `AccountService.update` and starting-balance edit (EX-08) — dispatch (worker, sonnet, high) · Group E

**Files:**
- Modify: `code/src/application/accountService.ts`, `code/src/data/repositories/accountRepository.ts` (`update`, `snapshot`), `code/src/domain/validation/accountRules.ts` (`validateAccountUpdate`)
- Test: `code/src/application/__tests__/accounts.test.ts`, `code/src/domain/validation/__tests__/accountRules.test.ts`

**Error rules (main thread adds first):** `start_locked`: "The starting balance can only change before other entries exist. Use a balance check instead"; `class_change`: "An account cannot change between money you have and money you owe".

**Interfaces:**
- Produces: `update(id, cmd: UpdateAccountCommand): Promise<Result<void>>` with `{ expectedUpdatedAt, name?, subtype? (same class only), dueDay?, countsAsAvailable?, isPrivate?, openingBalance? }`. Everything is read in `prepare`: the stored account (`updatedAt` differs → `stale_write`), active names, and whether any row but `start` exists. Rules: T-96 (a duplicate active name, case-insensitive, excluding itself → `name_taken`); T-103 (an owed account keeps `countsAsAvailable` false); FX-17 (a card keeps a due day 1-31); `class_change`; system accounts → `system_account`. `openingBalance` only while the account has no other row (doc 04 §6, EX-08): a sign change swaps the direction; 0 deletes the `start` row; from 0 creates it; otherwise `start_locked`. The account row goes in `otherRows`.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** T-96, T-103, FX-17, the three EX-08 start edits (INV-01 holds), `start_locked` after one `out`, `bank`→`card` → `class_change`, a stale `expectedUpdatedAt` → `stale_write`, a private switch round-trip.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest accounts accountRules`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command.
- [ ] **Step 5: C1-C3.** Stage the files and tests.
- [ ] **Step 6: C4.** Message: `Add account update and starting-balance edits (Phase 2 T14, T-96, T-103, EX-08)`.

---

### Task 15: `record()` with payees; `edit`, `delete` and `duplicate` — inline (high risk) · Group F

Deferred from Phase 1: payee resolution in `record()` (`payeeName`); D-02 payees.

**Files:**
- Modify: `code/src/application/transactionService.ts`, `code/src/data/repositories/transactionRepository.ts` (`listByGroup`), `code/src/testfixtures/d02.ts` (D-02 payees, then re-pin `D02_DUMP_SHA256`)
- Test: `code/src/application/__tests__/services.test.ts`, `code/src/testfixtures/__tests__/t93.test.ts`

**Error rules (main thread adds first):** `start_row`: "A starting balance goes only with its account".

**Interfaces:**
- Produces on `TransactionService` (every read in `prepare`):
  - `record(cmd)` accepts `payeeName?`. In the same write: resolve by `normalizePayeeName`; create if new (`times_used 1`, `first_seen = last_seen = at`, `usual_category_id` = the row's category); else `times_used + 1`, `last_seen = at`, and `usual_category_id` = this row's category when it has one (G-33: last used). The payee row goes in `otherRows`.
  - `edit(id, cmd: EditTransactionCommand): Promise<Result<void>>` with `expectedUpdatedAt`: the stored row is read in `prepare` (changed → `stale_write`); then `applyEdit`, the row's backs (`checkAmountAgainstBacks`), `validateTransaction` with `original`, a plan with `updatedTransactions: [{ before, after }]`. **Payee rule on edit:** same normalised payee → no payee write at all, except `usual_category_id` follows a changed category; a different payee → the new payee is upserted as in `record`, and the old payee's `times_used` falls by 1 (never below 0); payee removed → the old payee's `times_used` falls by 1. `last_seen` changes only on the payee that gains a use.
  - `delete(id, cascadeConfirmed: boolean, expectedUpdatedAt?): Promise<Result<DeleteOutcome>>` (doc 26 §1): `linkedSet` read in `prepare`; linked rows and `cascadeConfirmed = false` → `ReferenceInUse('transaction', count)`; a `start` row → `ConstraintViolation('start_row')`. Each linked row's payee loses one use.
  - `duplicate(id): Promise<Result<TransactionId>>` through `duplicateToToday`; the copy's payee gains one use.
  - Every write returns the Writer's `changeSet` and `canonicalVersion` to the caller inside the service (Task 18 registers undo from them).

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests** (`open(clock)`, `newAccount`, `category`, `storedRows`, `version`):
  - FX-44: record with "fresh mart" when "Fresh Mart" exists → one payee row, `times_used 2`;
  - G-33: `usual_category_id` follows the last category used;
  - a failed record leaves no payee row and no version bump;
  - payee on edit: unchanged payee and amount edit → `times_used` and `last_seen` unchanged; unchanged payee with a new category → `usual_category_id` changes, `times_used` unchanged; payee changed A → B → A loses 1, B gains 1; payee removed → A loses 1;
  - T-77 through `edit`; T-78 through `edit` (Moved to the same account → `self_transfer`);
  - an edit that changes the account moves both balances (INV-01 holds); FX-50 through `edit`;
  - an edit with a stale `expectedUpdatedAt` → `stale_write`, no diagnostics row;
  - edit of a parent below its refunds → `below_refunded` (the service check; Task 7 pins the Writer backstop);
  - `delete` of a parent with a `back` → `ReferenceInUse` count 1; with `cascadeConfirmed` both go and balances restore;
  - `delete` of a `start` row → `start_row`;
  - `duplicate` strips links and dates today;
  - T-93 with the new D-02 payees (re-pinned hash).
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest src/application src/testfixtures`. Expected: FAIL.
- [ ] **Step 3: Implement.** Add D-02's payees to `d02.ts` per doc 23 D-02; the manifest stays independently computed.
- [ ] **Step 4: Run to verify they pass.** Run: `cd code && npm run check`.
- [ ] **Step 5: C1-C3.** Stage the files and tests.
- [ ] **Step 6: C4.** Message: `Add payees to record and add edit, delete and duplicate (Phase 2 T15)`.

---

### Task 16: Periods, list maths, quick categories, search matching, masking rule (pure domain) — dispatch (worker, sonnet, medium) · Group F

**Files:**
- Create: `code/src/domain/periods.ts`, `code/src/domain/listing.ts`, `code/src/domain/masking.ts`
- Test: `code/src/domain/__tests__/periods.test.ts`, `code/src/domain/__tests__/listing.test.ts`, `code/src/domain/__tests__/masking.test.ts`

**Interfaces:**
- Produces:
  - `periodRange(key: 'this' | 'last' | 'all' | { month: 'YYYY-MM' }, today, monthStartDay): { start; end }` (doc 17 §2; BD-40; a start day past the month's length follows BD-01).
  - `isSpendRow`, `isIncomeRow` (doc 04: `out`, `back`, and corrections as doc 04 §5; the owed-less correction counts nowhere, D-18a); `summarize(rows, accounts)` → `{ count, spent (net of backs), cameBack, received }` (prototype line 4356); `groupByDay(rows)` with a per-day spend total net of backs (P1-14).
  - `rankQuickCategories(uses: { categoryId; date }[], categories, kind, today)`: categories used in the last 90 days ranked by count then most recent use, topped up from the prototype groups (`catGroupDefs`, line 1400) then the rest, 7 at most, system categories never (prototype `quickCats`, line 1387).
  - `matchesText(row, names, query)` over payee, note and category name, normalised like payees, minimum 2 characters (doc 17 §1, Q-6); `matchesAmountDigits(amount, query)` per BD-04.
  - `isMaskedAmount(row, accountsById, hideAll)` and `isMaskedBalance(account, hideAll)` per doc 04 §11.1 (D-05c; `start` and corrections stay visible). Search never matches a masked amount.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** periods on 2026-08-16 with start day 1 and 25; February with start day 31 (BD-01); `{ month: '2026-07' }`; `summarize` over D-02's August rows equals an independent sum in the test; quick categories: a category used 5 times beats one used once; ties go to the most recent; top-up order follows the prototype groups; BD-04 cases; "cafe" finds "Café"; a masked `in` is not found by digits; an `out` from a private account is not masked; a `start` is not masked.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest periods listing masking`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command.
- [ ] **Step 5: C1-C3.** Stage the files and tests.
- [ ] **Step 6: C4.** Message: `Add periods, list sums, quick categories, search matching and masking (Phase 2 T16)`.

---

### Task 17: Archive, unarchive, delete, list with balances, totals (M-02, M-03) — dispatch (worker, sonnet, high) · Group F

**Files:**
- Create: `code/src/domain/metrics/accountTotals.ts`
- Modify: `code/src/application/accountService.ts`, `code/src/data/repositories/accountRepository.ts` (`setArchived`, `deleteById`)
- Test: `code/src/application/__tests__/accounts.test.ts`, `code/src/domain/__tests__/accountTotals.test.ts`

**Interfaces:**
- Produces:
  - `moneyAvailable(accounts, balances)` (M-02: asset, `countsAsAvailable`, not archived, not system; private accounts count, D-05), `owedTotal(accounts, balances)` (M-03: Σ |balance| of owed accounts below zero), `inCreditTotal` (owed accounts above zero, reported separately).
  - `archive(id)`: the balance is read in `prepare`; zero → `{ kind: 'archived' }`; otherwise `{ kind: 'requiresBalanceMove', remaining: Money }` and nothing is written (EX-01, doc 26 §2). `unarchive(id)`. `delete(id)`: `prepare` reads whether any row but `start` exists (yes → `ReferenceInUse`, T-97), then deletes the `start` row and the account in one write; system → `system_account`.
  - `listWithBalances(includeArchived)` and `summary()` → `{ available, owed, inCredit }`, both from one lean balance read (Task 4).

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** T-97; T-98 (record into an archived account → `archive_account_selected`; after `unarchive` → ok); archive at non-zero → `requiresBalanceMove` with the exact remainder; an archive racing a record into the same account, not awaited, never archives a non-zero balance; delete of a system account; `summary().available` equals the sum of the listed available balances (doc 26 §2) and the D-02 manifest; a private account counts in `available`.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest accounts accountTotals`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command.
- [ ] **Step 5: C1-C3.** Stage the files and tests.
- [ ] **Step 6: C4.** Message: `Add archive, unarchive, delete and account totals (Phase 2 T17, T-97, T-98, EX-01)`.

---

### Task 18: `UndoService` (D-02, C-21) — inline (high risk) · Group G

**Files:**
- Create: `code/src/application/undoService.ts`, `code/src/data/repositories/rowSnapshotRepository.ts`
- Modify: `code/src/application/transactionService.ts`, `code/src/application/createServices.ts` (wiring; mechanical)
- Test: `code/src/application/__tests__/undo.test.ts`

**Error rules (main thread adds first):** `undo_empty`: "There is nothing to undo".

**Interfaces:**
- Produces: one undo slot per app session. `UndoService.register(label, changeSet, canonicalVersion)` is called by a service **after** its write returns `ok`, from `WriteOutcome`. A failed write registers nothing. Labels are codes (`'record' | 'edit' | 'delete' | 'duplicate' | 'merge'`). `current(): { label } | null`. `apply(): Promise<Result<void>>` runs `writer.run(prepare)`: `prepare` reads `canonical_version`; if it differs from the registered version (any write happened since, including one queued between commit and registration) → `ConstraintViolation('stale_write')` and the slot clears; else the plan is `invertChangeSet(changeSet)` and `run` applies it in `applyOrder`, using `rowSnapshotRepository.restore(change)` for other rows. `clear()` (the UI calls it on the next action and when a sheet opens, FX-03). A new registration replaces the old (C-21). Empty slot → `undo_empty`.
- `rowSnapshotRepository`: `snapshot(table, id)` and `restore(change)` over the `SnapshotTable` whitelist only (insert, update or delete by id). Services use `snapshot` to fill `otherRows`.
- `transactionService` registers after `record`, `edit`, `delete`, `duplicate`.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** undo after `record` → `canonicalDump` equals the dump before the record, except `canonical_version`; undo after a `record` that created a payee removes the payee; undo after `delete` with cascade restores every row byte-identical (parent inserted before its backs); undo after `edit` restores the row and the payee counts; undo after a second write → `stale_write` and the second write stays; `apply()` twice → `undo_empty`; a record that fails registers nothing (the earlier undo still applies); a write queued between a record's commit and its registration makes that undo `stale_write`.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest undo`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Run: `cd code && npm run check`.
- [ ] **Step 5: C1-C3.** Stage the files and test.
- [ ] **Step 6: C4.** Message: `Add the undo slot registered after commit with version-checked inverse writes (Phase 2 T18, D-02)`.

---

### Task 19: Add-sheet view model — dispatch (worker, sonnet, medium) · Group G

**Files:**
- Create: `code/src/app/viewmodels/addSheetModel.ts`
- Test: `code/src/app/viewmodels/__tests__/addSheetModel.test.ts`

**Interfaces:**
- Produces: a pure reducer `addSheetReducer(state, action)` and `initialAddState({ defaults, preset?, editing? })`. `preset` = `{ chip, fromId?, toId?, amount? }` (Task 37 opens a Moved entry from an account with the remaining amount). State: `chip`, `typed` (raw text, FX-30 a), `expr`, `categoryId`, `fromId`, `toId`, `payeeName`, `note`, `date`, `time`, `essential`, `moreOpen`, `calcMessage`, `tried`. Actions: key presses (`'0'`-`'9'`, `.`, `del`, `clear`, `+ − × ÷ =`), `chip`, `category`, `account`, `payee`, `note`, `date`, `time`. Selectors: `amount(state)` (via `parseAmountInput` / `evaluateExpression`), `saveBlock(state)` → `null | 'amount_zero' | 'category_required' | 'self_transfer' | 'calc_error'`, `isDirty(state, loaded?)` (G-43: digits, an expression, a payee or a note; FX-29: compared with the loaded values in edit mode), `toRecordCommand`, `toEditCommand`. A chip change resets what the new chip forbids (C-03, T-77). `defaults` (BD-41 account, quick categories) come from pre-loaded data. No arithmetic here.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** keys `3 4 .` keep `typed = '34.'`; `3 4 0 + 1 2 0 × 2 =` gives ₹580; `1 0 0 ÷ 0 =` sets `calcMessage` to the BD-39 copy; Spent → Moved drops the category; `saveBlock` cases; G-43 dirty cases (an empty sheet is not dirty); FX-29; the typed cap stops at 9 digits for Spent and 12 for Moved; a preset `{ chip: 'Moved', fromId: 'acc', amount: paise(50000) }` starts with those values and is not dirty.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest addSheetModel`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command.
- [ ] **Step 5: C1-C3.** Stage the file and test.
- [ ] **Step 6: C4.** Message: `Add the add-sheet view model (Phase 2 T19)`.

---

### Task 20: Add-sheet components: chip group, keypad, category grid — dispatch (worker, sonnet, high) · Group G

> Added 2026-12-25 (P2-T10 brief OQ-10): also add `formatTypedAmount(typed: string): string` to `code/src/app/format/money.ts` for the keypad display (FX-30 a: shows the raw typed text, e.g. "34." and "1,200."); the boundary scan requires it to live in the formatter.

**Files:**
- Create: `code/src/app/components/ChipGroup.tsx`, `code/src/app/components/Keypad.tsx`, `code/src/app/components/CategoryGrid.tsx`
- Test: `code/src/app/components/__tests__/addComponents.test.tsx`

**Interfaces:**
- Consumes: Tasks 2, 9, 10, 12.
- Produces: `ChipGroup({ options, value, onChange })` (C-03): role `radiogroup`, each chip role `radio` with `checked`, selection shown by fill **and** weight. `Keypad({ onKey })` (C-05): keys 0-9, `.`, `+ − × ÷ =`, delete, clear, each ≥ 48 dp with the doc 12 labels ("Delete last digit", "Clear amount", "Plus", "Minus", "Times", "Divide", "Equals"). `CategoryGrid({ categories, value, onPick, onAll })` (C-07, G-32): 4 columns, icon and label tiles, labels wrap to two lines (FX-38), an "All" tile that calls `onAll`; grid semantics with position in each label ("Food & Groceries, 1 of 8"). Icons through `react-native-svg` arrive with Task 22; until then the grid renders the label only, and Task 22 adds the glyph (one mechanical edit).

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** pressing "Received" calls `onChange` and the chip announces checked; each keypad key has its label and fires `onKey`; the grid shows 7 categories plus "All"; a long label is not truncated (`numberOfLines` is 2 or unset); "All" calls `onAll`.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest addComponents`. Expected: FAIL.
- [ ] **Step 3: Implement** with the `frontend-design` skill and the brief.
- [ ] **Step 4: Run to verify they pass.** Same command.
- [ ] **Step 5: C1-C3.** Stage the files and test.
- [ ] **Step 6: C4.** Message: `Add chip group, keypad and category grid components (Phase 2 T20, C-03, C-05, C-07)`.

---

### Task 21: `CategoryService` through the Writer: create, update, delete, usage — dispatch (worker, sonnet, medium) · Group H

**Files:**
- Create: `code/src/domain/validation/categoryRules.ts`
- Modify: `code/src/application/categoryService.ts`, `code/src/data/repositories/categoryRepository.ts`, `code/src/application/createServices.ts` (pass the Writer, clock and id generator into `createCategoryService`; mechanical)
- Test: `code/src/application/__tests__/categories.test.ts`, `code/src/domain/validation/__tests__/categoryRules.test.ts`

**Error rules (main thread adds first):** `category_name_used`: "That name is already used" (S-47); `category_name_length`: "Use a name of 40 characters or fewer" (BD-15).

**Interfaces:**
- Produces: `createCategoryService({ db, writer, clock, newId })`. Every write goes through `writer.run` with the category row in `otherRows`. `create({ name, icon, kind, essentialDefault?, repeatingDefault? })` (flags only for `out`; `flags_out_only` otherwise); `update(id, { expectedUpdatedAt, name?, icon?, essentialDefault?, repeatingDefault? })` (rename keeps id, history and links, S-47; T-102 changes no stored transaction); `delete(id)`: `prepare` counts transactions, commitments and spending limits that reference it (any → `ReferenceInUse`, T-100); `payees.usual_category_id` does **not** block, because the schema sets it NULL on delete; the affected payee rows are declared in `otherRows` if Task 7 measured that the FK action counts in `total_changes()`. System → `system_category` (T-101). `list({ kind?, includeSystem? })` adds `usageCount`. Names: 1 to 40 characters, unique case-insensitively.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** T-100 (a category with one transaction); a category referenced only as a payee's usual category deletes, and that payee's `usual_category_id` becomes NULL; T-101 (rename and delete of `interest` and `not_recorded`); T-102 (change `essential_default`; every stored row keeps its flag); a duplicate name in another case → `category_name_used`; 40 characters accepted, 41 → `category_name_length`; `repeatingDefault` on an `in` category → `flags_out_only`; every write bumps `canonical_version`.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest categories categoryRules`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Run: `cd code && npm run check`.
- [ ] **Step 5: C1-C3.** Stage the files and tests.
- [ ] **Step 6: C4.** Message: `Add category create, rename and delete through the Writer (Phase 2 T21, T-100, T-101, T-102)`.

---

### Task 22: Navigation shell with React Navigation (BD-29, BD-35) — inline · Group H

> Added 2026-12-25 (P2-T10 brief OQ-8): `HomeStackParamList` also gets `AccountEditor {accountId?}` (opened from Accounts and Account detail).

**Files:**
- Create: `code/src/app/navigation/routes.ts`, `code/src/app/navigation/RootNavigator.tsx`, `code/src/app/ServicesContext.tsx`
- Modify: `code/App.tsx` (wiring; mechanical), `code/__tests__/App.test.tsx`, `code/package.json` and `package-lock.json` (via `npx expo install`), `code/src/app/components/CategoryGrid.tsx` (add the icon glyph; mechanical)
- Create: `code/src/app/components/Icon.tsx` (draws an `ICON_KEYS` path with `react-native-svg`)
- Test: `code/src/app/navigation/__tests__/RootNavigator.test.tsx`

**Interfaces:**
- Consumes: Tasks 2, 9, 11.
- Produces: three tabs: Home, Transactions, Settings (BD-35). Typed param lists: `HomeStackParamList` (`Home`, `Accounts`, `AccountDetail { accountId }`, `TransactionList { filter }` (the drill-down list with its own filter, FX-01), `TransactionDetail { id }`); `TransactionsStackParamList` (`Transactions`, `TransactionDetail { id }`); `SettingsStackParamList` (`Settings`, `AccountSetup`, `AccountEditor { accountId? }`, `Categories`, `CategoryEditor { categoryId? }`, `Onboarding`). One native stack per tab, so each tab keeps its own back stack (doc 25 §8, doc 09 §7). `NavigationContainer` with **no `linking` prop** (deep linking off, BD-29). `ServicesProvider` and `useServices()`; `ThemeProvider` fed from `preferences`. `Icon({ name, size, color })` with an `other` fallback. Until Task 39, the Home stack's root renders the Phase 1 `HarnessScreen`.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Read the docs and install.** Run `npx expo install @react-navigation/native @react-navigation/bottom-tabs @react-navigation/native-stack react-native-screens react-native-safe-area-context react-native-svg`. Read the getting-started and TypeScript pages for the installed React Navigation major and the SDK 58 `react-native-svg` page. Record in the task log: the installed versions, every peer the docs require (install those too; BD-29 covers them), and the Jest mocks the docs recommend (for example `react-native-safe-area-context/jest/mock`).
- [ ] **Step 2: Write the failing tests:** the tab bar shows Home, Transactions and Settings, each with role `tab` and its label (C-01), and no Reports or Plan tab; pressing Transactions selects it (`accessibilityState.selected`); a pushed screen on Home survives a switch to Settings and back; `Icon` with an unknown name draws the `other` glyph; `App` still shows "Opening the database…" and the startup error.
- [ ] **Step 3: Run to verify they fail.** Run: `cd code && npx jest src/app/navigation __tests__/App`. Expected: FAIL, module not found.
- [ ] **Step 4: Implement.**
- [ ] **Step 5: Run to verify they pass.** Run: `cd code && npm run check && npx expo-doctor`. Expected: exit 0; expo-doctor reports no issue for the new packages.
- [ ] **Step 6: C1-C3.** Stage the files, `package.json`, `package-lock.json`.
- [ ] **Step 7: C4.** Message: `Add the React Navigation shell with three tabs and SVG icons (Phase 2 T22, BD-29, BD-32, BD-35)`.

---

### Task 23: Category merge with Undo (T-99, Q-14, BD-10) — dispatch (worker, sonnet, high) · Group I

**Files:**
- Modify: `code/src/application/categoryService.ts`, `code/src/data/repositories/categoryRepository.ts` (reassign statements and snapshots)
- Test: `code/src/application/__tests__/categories.test.ts`

**Error rules (main thread adds first):** `merge_kind_mismatch`: "Merge only into a category of the same type"; `merge_into_system`: "Built-in categories cannot take a merge".

**Interfaces:**
- Produces: `mergeTargets(sourceId)`: every other non-system category of the same kind (BD-10). `merge(sourceId, targetId): Promise<Result<MergeOutcome>>` with `{ reassignedTransactions, reassignedBills }`. `prepare` reads, inside the slot, every transaction, payee (`usual_category_id`), commitment and spending limit that references the source, and both limits. The plan declares each changed transaction in `updatedTransactions` and each payee, commitment, limit and the deleted source category in `otherRows`. Limit rule (Q-14): the target keeps its limit; if it has none, the source's limit moves to the target; if both have one, the source's limit is deleted. After commit, the service registers undo (`'merge'`) from `WriteOutcome`; undo restores exactly those rows (Task 6 order: the category first). Log spec conflict 2 first.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** T-99 (all references move in one write; a failure injected after the first statement leaves every row unchanged); Q-14 both limit cases (limit rows inserted through the repository test seam); undo restores the dump exactly (except `canonical_version`): the source category, its 12 transactions by ID, the payees' usual category, the commitment and the limit; a transaction recorded into the target after the merge, then undo → `stale_write`; `merge_kind_mismatch`; `merge_into_system`.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest categories`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Run: `cd code && npm run check`.
- [ ] **Step 5: C1-C3.** Stage the files and test.
- [ ] **Step 6: C4.** Message: `Add category merge with exact undo (Phase 2 T23, T-99, Q-14, BD-10)`.

---

### Task 24: `TransactionQueryService`; doc 22 T-01, T-02, T-19 to T-22; F-07 card purchase and payment — dispatch (worker, sonnet, high) · Group I

**Files:**
- Create: `code/src/application/transactionQueryService.ts`
- Modify: `code/src/data/repositories/transactionRepository.ts` (`queryPage`, `recentCategoryUses(kind, since)`, `lastAccountForKind(kind)`), `code/src/application/createServices.ts` (wiring; mechanical)
- Test: `code/src/application/__tests__/transactionQuery.test.ts`, `code/src/application/__tests__/acceptance.groupA.test.ts`

**Interfaces:**
- Produces: `list(filter: TransactionFilter, cursor?): Promise<TransactionPage>` with `{ rows (50 at most, doc 21 §3), nextCursor, days, summary }`. Filter: `period` (BD-40), `kind` (`out` means every spend row, prototype line 4345), `accountId`, `categoryId`, `payeeId`, `query`, `includeArchived`. Order: date desc, time desc, `created_at` desc, id (keyset cursor). The repository filters period, kind, account, category and payee in SQL; text and digit search run in the domain over the period's rows (doc 21: a scan is fine below 10k). Masked rows never match a query. `recentForAccount(accountId, 12)`: the last 12 non-`start` rows (G-61). `quickCategories(kind)` through `rankQuickCategories`. `defaultAccount(chip)` (BD-41: last used, else the first asset account in display order).
- `acceptance.groupA.test.ts`, with the doc 22 default preconditions (Bank ₹1,00,000): T-01, T-02, T-19, T-20, T-21, T-22, each asserting balances and the month `summary`, plus INV-01 through `runStartupChecks`. **F-07:** a card (due day 5, owed ₹0); Spent ₹3,000 from the card → owed ₹3,000; Moved ₹3,000 Bank → Card → card ₹0, Bank down ₹3,000; the month summary shows Spent ₹3,000 once (INV-03).

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** paging over 120 rows gives pages of 50, 50, 20 with no duplicate or gap; each filter alone and combined (AND); a 1-character query is ignored; G-61 excludes `start` and caps at 12; `{ month: '2026-07' }`; `defaultAccount('Spent')` after a Spent from Cash is Cash, and with no entries is the first asset account; the six T-rows and F-07 with their expected values.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest transactionQuery acceptance.groupA`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Run: `cd code && npm run check`.
- [ ] **Step 5: C1-C3.** Stage the files and tests.
- [ ] **Step 6: C4.** Message: `Add the transaction list query and Group A and F-07 acceptance tests (Phase 2 T24)`.

---

### Task 25: UI kit: bottom sheet, toast with Undo, FAB — dispatch (worker, sonnet, high) · Group I

> Added 2026-12-25 (P2-T10 brief OQ-9): also build the shared primitives listed in the brief §3 (row group with title/sub/amount/chevron or switch, SwitchRow, full-width Button variants, C-22 empty state, and the rest named there) so Groups J-N reuse them. If this pushes the task past 3 non-mechanical files, split it into 25a/25b in the same group.

**Files:**
- Create: `code/src/app/components/BottomSheet.tsx`, `code/src/app/components/ToastHost.tsx`, `code/src/app/components/Fab.tsx`
- Test: `code/src/app/components/__tests__/kit.test.tsx`

**Interfaces:**
- Produces:
  - `BottomSheet({ visible, title?, onRequestClose, children })` (C-19): React Native `Modal`, slide-up 250 ms ease-out (doc 13 §10), instant when `AccessibilityInfo.isReduceMotionEnabled()` is true (doc 19 §7); swipe-down on the handle (hit area ≥ 48 dp, FX-48), backdrop tap and Android back all call `onRequestClose`, so the owner of the sheet decides whether to ask "Discard this entry?". Opening any sheet calls `undo.clear()` and hides the toast (FX-03).
  - `ToastHost` and `useToast().show(message, { undoable })` (C-21): an undoable toast has no timer and stays until the next tap outside it; a plain toast hides after 5 s; a new toast replaces the old; the Undo button is ≥ 48 dp, role `button`, label "Undo"; `accessibilityLiveRegion="assertive"` and a label that ends "Undo available". After `undo.apply()`, a `stale_write` shows its message as a plain toast.
  - `Fab` (C-02): label "Add a transaction", role `button`, hidden while a sheet is open.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests** (jest fake timers): an undoable toast is still shown after 60 s; a plain toast is gone after 5 s; a second toast replaces the first; opening a `BottomSheet` hides an undoable toast and clears the undo slot (spy); pressing Undo calls `undo.apply()` once; a `stale_write` result shows its message; back press calls `onRequestClose`; the FAB has its label and hides while a sheet is open.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest src/app/components/__tests__/kit`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command.
- [ ] **Step 5: C1-C3.** Stage the files and test.
- [ ] **Step 6: C4.** Message: `Add the bottom sheet, undo toast and add button (Phase 2 T25, C-19, C-21, C-02)`.

---

### Task 26: Add sheet (S-02) with pre-warm and three-tap entry — dispatch (worker, sonnet, high) · Group J

**Files:**
- Create: `code/src/app/screens/add/AddSheet.tsx`, `code/src/app/screens/add/AddSheetHost.tsx` (`useAddSheet().open(preset?)`)
- Modify: `code/src/app/ServicesContext.tsx` (the pre-warm cache), `code/src/app/navigation/RootNavigator.tsx` (mount `AddSheetHost`, `Fab` and `ToastHost` once above the tabs; mechanical)
- Test: `code/src/app/screens/add/__tests__/AddSheet.test.tsx`

**Interfaces:**
- Consumes: Tasks 15, 18, 19, 20, 22, 24, 25; the brief.
- Produces: pre-warm (doc 21 §3): `ServicesContext` loads categories, `quickCategories` for each chip, accounts with balances and `defaultAccount` for each chip at app start, and refreshes them after each write; opening the sheet performs no service read. `AddSheet` composes `ChipGroup`, the amount line (raw typed text, announced formatted, C-04), the calculator message (BD-39 copy), `Keypad`, `CategoryGrid` (Spent and Received) or From and To rows (Moved), the "Paid from" row, and Save. Save is disabled while blocked, and its visible text names the reason (FX-26). On success the sheet closes, the service registers undo, and an undoable toast reads as the prototype (line 2181: "Spent ₹340 on Food & Groceries"). Closing a dirty sheet asks "Discard this entry?" / "What you typed has not been saved." with Discard and Keep (G-43); an empty sheet closes silently. With no accounts, Save opens "Add an account first" (Task 32); until Task 32 lands, it shows the message "Add an account first".

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests** (real services on `:memory:`):
  - **T-71:** one account, the defaults; open the sheet from the FAB, press keys `3`, `4`, `0`, press the "Food & Groceries" tile, press Save: three presses after the amount; the toast shows; the list query holds one `out` of ₹340 in that category.
  - BODMAS through keys (`340+120×2=` shows ₹580).
  - Save disabled with "Enter an amount" while zero; enabled after typing.
  - Spent with no category: the reason text is visible (FX-26).
  - Undo on the toast removes the row.
  - Close with digits → the discard dialog; Keep returns; Discard closes. Close when empty → no dialog.
  - Opening the sheet makes zero service calls (spy on every service method).
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest src/app/screens/add/__tests__/AddSheet`. Expected: FAIL.
- [ ] **Step 3: Implement** with the `frontend-design` skill and the brief.
- [ ] **Step 4: Run to verify they pass.** Same command, then `cd code && npm run check`.
- [ ] **Step 5: C1-C3.** Stage the files and test.
- [ ] **Step 6: C4.** Message: `Add the add sheet with pre-warm and three-tap entry (Phase 2 T26, S-02, T-71)`.

---

### Task 27: Accounts list under Home (S-11) with Hide all — dispatch (worker, sonnet, high) · Group J

**Files:**
- Create: `code/src/app/screens/accounts/AccountsScreen.tsx`, `code/src/app/components/AccountRow.tsx`, `code/src/app/viewmodels/accountsModel.ts`
- Test: `code/src/app/screens/accounts/__tests__/AccountsScreen.test.tsx`

**Interfaces:**
- Produces (prototype `scr_accounts`, line 3689, without its lending and "Somewhere else" sections and without its closing note, which is lending copy): the hero "Money available" with its note adapted to P0 (no loan wording; the brief fixes the line); "What you have" with its total; "What you owe" with `formatOwed` rows (BD-11); "Add an account". The "Hide all" switch in the header (BD-16; `preferences.setHideAll`): on, every balance and every Received amount shows dots; totals stay visible (D-05e). `AccountRow` (C-11): icon, name, subtitle "Private · <subtype label>" (the "checked" date waits for Phase 3), balance; its label includes "owed" for owed accounts and "Amount hidden" when masked. The main thread registers the route.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** the hero equals `formatMoneyRow(summary.available, 'none')` from the service (no trailing `.00`, FX-45; prototype 1293) and the asset rows' balances are the service's balances; an owed card reads "owed ₹18,400" (word first, BD-11; the prototype list shows the bare amount, 3700); Hide all on → every row shows `₹•••••` and the hero stays visible; Hide all persists after a re-render from the service; the switch has role `switch` with its checked state.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest AccountsScreen`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command.
- [ ] **Step 5: C1-C3.** Stage the files and test.
- [ ] **Step 6: C4.** Message: `Add the accounts list with the Hide all switch (Phase 2 T27, S-11, BD-16, D-05e)`.

---

### Task 28: Categories list, new category, editor, rename (S-20, S-21, S-47) — dispatch (worker, sonnet, medium) · Group J

**Files:**
- Create: `code/src/app/screens/settings/CategoriesScreen.tsx`, `code/src/app/screens/settings/CategoryEditorScreen.tsx`, `code/src/app/screens/settings/RenameCategorySheet.tsx`
- Test: `code/src/app/screens/settings/__tests__/categories.test.tsx`

**Interfaces:**
- Produces (prototype `scr_categories` 3813, `scr_newcategory` 3831, `scr_editcategory` 4106): the list grouped by kind with usage counts; system categories read-only (no rename, merge or delete); the editor with name, icon, essential and repeating defaults (spending only); the rename sheet (S-47): "N transactions keep this category when you rename it", "That name is already used" with Save disabled, a toast naming the new name. A defaults change says it affects new entries only (T-102). The main thread registers the routes.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** usage counts match the service; system categories ("Interest & charges", "Not recorded") are not listed (prototype 3819-3820 outranks S-20); rename to an existing name in another case shows the message and disables Save; rename keeps the id (its transactions show the new name in the list query); an `in` category shows no repeating switch.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest src/app/screens/settings/__tests__/categories`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command.
- [ ] **Step 5: C1-C3.** Stage the files and test.
- [ ] **Step 6: C4.** Message: `Add categories list, editor and rename (Phase 2 T28, S-20, S-21, S-47)`.

---

### Task 29: Category picker and inline create (S-04, G-32) — dispatch (worker, sonnet, high) · Group K

**Files:**
- Create: `code/src/app/screens/add/CategoryPickerSheet.tsx`, `code/src/app/screens/add/CreateCategorySheet.tsx`
- Modify: `code/src/app/screens/add/AddSheet.tsx` (open the picker from "All"; small wiring)
- Test: `code/src/app/screens/add/__tests__/categoryPicker.test.tsx`

**Interfaces:**
- Produces: the picker grouped as the prototype (`catGroupDefs`, line 1400), filtered by kind, `not_recorded` hidden (BD-31), search above 12 categories (S-04), and "+ Create a new category" (line 716), which opens `CreateCategorySheet` (name and kind) and calls `categories.create`; the new category is then selected.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** "Not recorded" is absent for both kinds; search appears with 13 categories and not with 12; a search filters the rows; create "Pets" inline → it is selected in the add sheet and saved with the entry.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest categoryPicker`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command.
- [ ] **Step 5: C1-C3.** Stage the files and test.
- [ ] **Step 6: C4.** Message: `Add the category picker with inline create (Phase 2 T29, S-04, G-32)`.

---

### Task 30: Transaction row and Transactions list (S-07) — dispatch (worker, sonnet, high) · Group K

**Files:**
- Create: `code/src/app/components/TransactionRow.tsx`, `code/src/app/screens/transactions/TransactionsScreen.tsx`, `code/src/app/viewmodels/transactionListModel.ts`
- Test: `code/src/app/screens/transactions/__tests__/TransactionsScreen.test.tsx`

**Interfaces:**
- Produces: `TransactionRow` (C-10): category or kind icon, title (payee, or category, or "From → To" for a move), subtitle per prototype `txRow` (line 4305; note shown when `show_notes`), amount through `formatMoneyRow` and `rowSign`, masked as `MASKED` with label "Amount hidden"; one accessible label covering kind, amount, title, category, account and date. The screen: a virtualised `SectionList` paged at 50 (`onEndReached` loads `nextCursor`), day sections with Today and Yesterday and the day's spend total, a sticky period header with the summary line ("N transactions · ₹X spent · ₹Y in", prototype line 4382), the empty state "No transactions in this period yet." with "Record something", and the filtered-empty state "Nothing matches those filters. Try a wider period." with "Clear filters" (lines 4388-4389). `start` rows are not listed (line 4343). The same screen serves the `TransactionList` drill-down route with a fixed filter.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** D-02 loaded: the first page shows 50 rows and scrolling loads more; a Spent row reads `−₹…` and a Received row `+₹…`; a move in the all-accounts list has no sign and reads "Moved" (BD-12); a Received row into a private account shows `₹•••••` and its label holds "Amount hidden" and no digits; the summary strings come from the service `summary`; the empty-state action opens the add sheet.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest src/app/screens/transactions/__tests__/TransactionsScreen`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command.
- [ ] **Step 5: C1-C3.** Stage the files and test.
- [ ] **Step 6: C4.** Message: `Add the transactions list with paging and signed rows (Phase 2 T30, S-07, C-10)`.

---

### Task 31: Create and edit account (S-13); Account set-up — dispatch (worker, sonnet, high) · Group K

**Files:**
- Create: `code/src/app/screens/accounts/AccountEditorScreen.tsx`, `code/src/app/components/DueDayPicker.tsx`, `code/src/app/screens/settings/AccountSetupScreen.tsx`
- Test: `code/src/app/screens/accounts/__tests__/AccountEditor.test.tsx`

**Interfaces:**
- Produces (prototype `scr_newaccount`, line 4035, and `scr_editaccount`, line 4076): Kind "Money you have" / "Money you owe"; Type with the G-35 labels (Bank account, Cash, Wallet, Savings; Credit card; Loan hidden, D-03c); name; "Balance right now" or "Amount currently owed" with "Confirm it really is zero" ("Zero is never assumed for you", line 4052); the private switch "Keep this balance private" on create and edit (S-13); for a card, the due day (any day 1-31, no "Not set", required, hint "Counted in Left to spend on this day each month", FX-17, D-10). Savings starts with "Counts in Money available" off (BD-23). The intro line "A starting balance is required. It is recorded as its own dated entry and never counts as income." Edit passes `expectedUpdatedAt`; the starting balance is editable only while no other entry exists, otherwise the field is replaced by a note (the balance-check link is Phase 3). Errors show inline (F-02). `AccountSetupScreen` lists accounts with no balances (D-14, BD-07), archived ones with Unarchive, and "Add an account". The main thread registers the routes.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** Loan is not offered; a card with no due day keeps Save disabled; the picker offers 1 to 31 and no "Not set"; a zero balance needs confirmation; a duplicate name shows the inline error (T-96); a new Savings account does not count in Money available until switched on; Account set-up renders no `₹`; Unarchive makes the account selectable again.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest AccountEditor`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command.
- [ ] **Step 5: C1-C3.** Stage the files and test.
- [ ] **Step 6: C4.** Message: `Add the account editor and account set-up (Phase 2 T31, S-13, G-35, FX-17)`.

---

### Task 32: Account picker and "Add an account first" (S-03) — dispatch (worker, sonnet, high) · Group L

**Files:**
- Create: `code/src/app/screens/add/AccountPickerSheet.tsx`, `code/src/app/screens/add/QuickAccountSheet.tsx`
- Modify: `code/src/app/screens/add/AddSheet.tsx` (open the pickers and the quick sheet; small wiring)
- Test: `code/src/app/screens/add/__tests__/accountPicker.test.tsx`

**Interfaces:**
- Produces: the account picker (S-03, C-06): grouped "Money I have" and "Money I owe", balances in the label (owed with the word "owed"; a masked balance reads "Amount hidden"), archived and system accounts absent, "Somewhere else (not tracked)" only for Moved, with an optional label field (`outsideLabel`, at most 40 characters). `QuickAccountSheet` (prototype `needacc`, line 2117): name, subtype (G-35 labels), balance with explicit zero confirmation, and a due day for a card (FX-17); after create, the entry is kept and saved to the new account.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** the Moved picker lists "Somewhere else (not tracked)" and the Spent picker does not; an archived account is absent (T-79); a private account's balance label reads "Amount hidden"; with no accounts, Save opens the quick sheet; a card without a due day keeps its Save disabled; after a Cash account is added, the typed entry is saved to it.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest accountPicker`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command.
- [ ] **Step 5: C1-C3.** Stage the files and test.
- [ ] **Step 6: C4.** Message: `Add the account picker and quick account creation (Phase 2 T32, S-03, FX-17)`.

---

### Task 33: Filter and search (S-10, G-65, BD-40) — dispatch (worker, sonnet, high) · Group L

**Files:**
- Create: `code/src/app/screens/transactions/FilterBar.tsx`, `code/src/app/screens/transactions/FilterSheets.tsx`, `code/src/app/viewmodels/filterModel.ts`
- Modify: `code/src/app/screens/transactions/TransactionsScreen.tsx` (mount the bar; small wiring)
- Test: `code/src/app/screens/transactions/__tests__/filters.test.tsx`

**Interfaces:**
- Produces: a search field (C-26): 250 ms debounce, a clear button, a live result count; period chips This month, Last month, All time, Choose month (single select, BD-40); kind chips Spent, Received, Moved, Came back, Balance fixes (prototype line 4362); the category row; account; payee ("Filter by payee"); active filters as removable chips with Clear all (doc 17 §2); "Include archived" only when an archived account exists. State lives for the session, survives tab switches and back (doc 09 §7), and resets on restart (doc 17 §2). A drill-down list keeps its own filter and never changes the tab's filter (FX-01). No amount-range control (G-65).

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests** (jest fake timers): typing "fresh" queries once after 250 ms; "Came back" shows only `back` rows; Choose month → July shows July's rows; removing a chip restores the list; Clear all; the filter survives a switch to Settings and back; a drill-down from an account shows that account's rows and leaves the tab filter unchanged; no amount-range control exists.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest filters`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command.
- [ ] **Step 5: C1-C3.** Stage the files and test.
- [ ] **Step 6: C4.** Message: `Add transaction search and filters (Phase 2 T33, S-10, G-65, BD-40, FX-01)`.

---

### Task 34: Category merge and delete UI — dispatch (worker, sonnet, medium) · Group L

**Files:**
- Create: `code/src/app/screens/settings/MergeCategorySheet.tsx`
- Modify: `code/src/app/screens/settings/CategoryEditorScreen.tsx` (merge and delete actions)
- Test: `code/src/app/screens/settings/__tests__/merge.test.tsx`

**Interfaces:**
- Produces: merge targets = every other category of the same kind (BD-10, FX-49); a confirm titled "Merge A into B?" with the prototype body (line 2464: "Move N transactions …"); an undoable toast; Undo restores (Q-14). Delete only when unused by transactions, bills or limits: otherwise the message names the count and offers merge (T-100).

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** with 14 spending categories the sheet lists 13 targets (no cap of 5); merge moves the transactions and the toast offers Undo, which restores them; delete of a used category shows the count and no delete button; delete of a category used only as a payee's usual category succeeds.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest merge.test`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command.
- [ ] **Step 5: C1-C3.** Stage the files and test.
- [ ] **Step 6: C4.** Message: `Add category merge and delete screens (Phase 2 T34, BD-10, Q-14)`.

---

### Task 35: Payee and note in More (G-33) — dispatch (worker, sonnet, high) · Group M

**Files:**
- Create: `code/src/app/screens/add/PayeeField.tsx`
- Modify: `code/src/app/screens/add/AddSheet.tsx` (the collapsed "More" row and the note field; small wiring)
- Test: `code/src/app/screens/add/__tests__/payee.test.tsx`

**Interfaces:**
- Produces: More stays collapsed until opened (D-09). Payee (G-33): up to 6 recent chips on an empty field (`payees.recent(6)`); suggestions from 3 characters ranked by `times_used` (combobox semantics, count announced, C-08); picking a payee fills its usual category (the user can change it). Note: at most 200 characters.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** six chips at most; no suggestions at 2 characters; suggestions at 3; picking "Fresh Mart" sets its usual category; a saved entry with a new payee creates it, and the next open shows it as a chip.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest src/app/screens/add/__tests__/payee`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command.
- [ ] **Step 5: C1-C3.** Stage the files and test.
- [ ] **Step 6: C4.** Message: `Add payee chips, suggestions and note to the add sheet (Phase 2 T35, G-33)`.

---

### Task 36: Transaction detail (S-08), delete, duplicate — dispatch (worker, sonnet, high) · Group M

**Files:**
- Create: `code/src/app/screens/transactions/TransactionDetailScreen.tsx`, `code/src/app/viewmodels/transactionDetailModel.ts`, `code/src/app/components/ConfirmSheet.tsx`
- Test: `code/src/app/screens/transactions/__tests__/TransactionDetail.test.tsx`

**Interfaces:**
- Produces: the amount through `formatMoneyDetail` with its sign (a Moved record never shows the Spent minus, D-13); rows per prototype `detailVals` (line 4402: When, Category, Payee, Paid from or Into or From, To, Note, Kind as "Must-pay" or "Flexible" plus "· repeats"); the account effect in plain words ("Bank went down by ₹3,000", S-08); linked records ("Money that came back", "This came back from", "Recorded together"). Phase 2 actions: Duplicate to today, Delete (Edit arrives with Task 43). "Mark money came back" is Phase 3; "Mark as a one-off" is P1; "Split" is P2. Delete uses `ConfirmSheet` (C-20, C-25): title "Delete this?", the body names the row and every linked record, the destructive button names the consequence ("Delete and 1 linked record"); afterwards the screen goes back and the toast "Deleted" or "Deleted with N linked records" offers Undo (line 2213). Duplicate shows "Copied to today" with Undo. A deleted row shows "Deleted" if reached again (line 4404). The main thread registers the route.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** a Spent row reads `−₹340.00` and "Bank went down by ₹340.00"; a Moved row shows no minus; delete of a parent with a `back` names "1 linked record" and removes both; Undo restores both; duplicate creates a row dated today with no links (FX-09) and Undo removes it; a private Received amount shows the mask with "Amount hidden".
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest TransactionDetail`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command.
- [ ] **Step 5: C1-C3.** Stage the files and test.
- [ ] **Step 6: C4.** Message: `Add transaction detail with delete and duplicate (Phase 2 T36, S-08, FX-09)`.

---

### Task 37: Account detail (S-12, G-61) — dispatch (worker, sonnet, medium) · Group M

**Files:**
- Create: `code/src/app/screens/accounts/AccountDetailScreen.tsx`, `code/src/app/viewmodels/accountDetailModel.ts`
- Test: `code/src/app/screens/accounts/__tests__/AccountDetail.test.tsx`

**Interfaces:**
- Consumes: Tasks 17, 24, 26 (`useAddSheet().open(preset)`), 30 and 33 (the drill-down list and its own filter).
- Produces (G-61, prototype line 3806): the balance (`formatBalance`), "Recent activity" with the last 12 non-start entries, "See all in Transactions" (pushes `TransactionList` with this account's filter, FX-01), Edit, Archive. Archive at zero archives; at non-zero shows "Move ₹X out of this account first" and opens the add sheet with the preset `{ chip: 'Moved', fromId: this account, amount: ₹X }` (EX-01; the guided flow is Phase 3). An archived account is read-only with a banner and Unarchive (S-12). No running balance (G-61). The Balance check action is Phase 3. The main thread registers the route.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** 15 entries → 12 rows plus the button; the button opens the drill-down list filtered to the account; archive at zero shows the banner and Unarchive; archive at ₹500 opens the Moved sheet with From and ₹500 filled; after Unarchive the account is selectable in the add sheet again (T-98 at UI level).
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest AccountDetail`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command.
- [ ] **Step 5: C1-C3.** Stage the files and test.
- [ ] **Step 6: C4.** Message: `Add account detail with recent activity and archive (Phase 2 T37, S-12, G-61)`.

---

### Task 38: Date and time sheets (S-06, C-09, FX-30 d) — dispatch (worker, sonnet, high) · Group N

**Files:**
- Create: `code/src/app/screens/add/DateSheet.tsx`, `code/src/app/screens/add/TimeSheet.tsx`
- Modify: `code/src/domain/time.ts` (`daysInMonth`, `weekdayOf`, `addDays`; pure date helpers), `code/src/app/screens/add/AddSheet.tsx` (date and time rows under More; small wiring)
- Test: `code/src/app/screens/add/__tests__/dateTime.test.tsx`, `code/src/domain/__tests__/time.test.ts`

**Interfaces:**
- Produces: the date sheet "When was it?" (S-06, C-09): Today and Yesterday shortcuts; days after today disabled, labelled "not available", and a tap on one shows "Choose today or an earlier date"; the next-month arrow stops at the current month; every day cell has an accessible label. The time sheet: typed hour and minute plus AM or PM (P1-04); a time later than now on today is refused with the D-21 message (FX-30 d).

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** 17 Aug is disabled on 16 Aug and pressing it shows the message; Yesterday sets 15 Aug; `9`, `07`, `pm` sets 21:07 on 15 Aug; 23:30 today is refused at 12:00; the next-month arrow is disabled in August 2026; `daysInMonth(2028, 2)` = 29.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest dateTime src/domain/__tests__/time.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command.
- [ ] **Step 5: C1-C3.** Stage the files and tests.
- [ ] **Step 6: C4.** Message: `Add date and time entry to the add sheet (Phase 2 T38, S-06, C-09, FX-30)`.

---

### Task 39: Home (S-01 partial, BD-38) — dispatch (worker, sonnet, medium) · Group N

**Files:**
- Create: `code/src/app/screens/home/HomeScreen.tsx`, `code/src/app/viewmodels/homeModel.ts`
- Test: `code/src/app/screens/home/__tests__/HomeScreen.test.tsx`
- Main thread after the agent returns: swap the Home route in `RootNavigator.tsx` and delete `code/src/app/harness/HarnessScreen.tsx` and its test (git keeps them).

**Interfaces:**
- Produces (prototype `homeVals`, line 4655, minus Left to spend, Spent, reliability and insight per BD-38): the date line; "Money available" in the `display` token (40, FX-24) with the label "Money available, ₹X. Opens your accounts." (line 4668); the Owed line "You owe ₹X" or "You owe nothing" with its own label (S-01: never merged); both open Accounts (D-14). First use (no entries): "Add your first expense to see where your money goes" with a button that opens the add sheet (S-01). No accounts: "Add an account" instead of figures (FX-28). Totals stay visible when Hide all is on (D-05e). Loading shows a skeleton for at most 300 ms (S-01).

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** D-02: the hero equals `formatMoneyRow(summary.available, 'none')` (no trailing `.00`, FX-45) and the Owed line is separate; first use shows the prompt and its button opens the add sheet; no accounts shows "Add an account" and no figure; Hide all on keeps the hero visible; after a save from the FAB the hero updates.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest HomeScreen`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Run: `cd code && npm run check` (after the main thread's route swap and harness deletion).
- [ ] **Step 5: C1-C3.** Stage the files, the deletions and the test.
- [ ] **Step 6: C4.** Message: `Add Home with money available and owed; retire the harness (Phase 2 T39, S-01, BD-38)`.

---

### Task 40: Settings (S-19, BD-36) — dispatch (worker, sonnet, medium) · Group N

**Files:**
- Create: `code/src/app/screens/settings/SettingsScreen.tsx`
- Test: `code/src/app/screens/settings/__tests__/Settings.test.tsx`

**Interfaces:**
- Produces (prototype `scr_settings`, line 3678, cut to BD-36): the "Your money" group with Account set-up (a count subtitle, no balances, D-14) and Categories (a count subtitle); the closing note "Everything lives on this device. There is no account, no sync, and no bank connection." (S-19). Getting started arrives with Task 42. The main thread registers the route as the Settings root.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** exactly the two rows, each with role `button` and its label; no `₹` anywhere; the closing note; each row opens its screen.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest src/app/screens/settings/__tests__/Settings`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command.
- [ ] **Step 5: C1-C3.** Stage the file and test.
- [ ] **Step 6: C4.** Message: `Add the Settings screen with its working rows (Phase 2 T40, S-19, BD-36)`.

---

### Task 41: Add-flow cost gate, wall-clock record, APK size check (BD-25 to BD-28, BD-33, BD-42) — dispatch (worker, sonnet, high) · Group O

Deferred: "add the BD-25 APK size check (≤25 MB arm64) to the build steps and the add-sheet/save timing gate measured on the BD-26 reference phone profile".

**What is gated, what is recorded (honest scope):**
- **Gated in `npm run check` (deterministic):** rows and columns read per save and per add-sheet open, measured with `countingExecutor` (Task 4) on D-14-shaped data at 1k and 10k rows. A save's reads are pinned per size; any change fails until re-pinned on purpose. An add-sheet open reads zero rows. These numbers do not depend on the machine.
- **Recorded, never failing:** wall-clock p50 and p95 of `transactions.record()` on `node:sqlite` and of `<AddSheet>` mounts in the React test renderer, printed under the heading "desktop proxy (node:sqlite, test renderer); not the reference phone". They measure JavaScript and SQLite work only: no native layout, no paint, no phone CPU.
- **BD-33 fallback check:** if the recorded 10k save p95 exceeds the doc 21 budget (80 ms) even on the desktop proxy, report it to the owner and switch the Writer assertion to the SQL total (BD-33), then re-pin the read counts.
- **Device timing (BD-28, BD-43) at phase close:** dev-only marks (`__DEV__` only) print `[perf] add_sheet_open_ms=N` and `[perf] save_ms=N` to the Metro console; they hold no amount, payee or note (doc 20 §3). Expo Go runs a development build, so these are upper bounds. Frame rate (BD-27) is read from Expo Go's Perf Monitor. **No Jest test asserts a device frame rate.** The release-build gate on the reference phone is Phase 8 (doc 28).
- **APK size (BD-25, BD-42):** `scripts/apk-size.js <path-to-apk>` exits 1 above 25,000,000 bytes (the stricter reading of "25 MB"; the owner may choose 25 MiB). `eas.json` gets a `preview` profile that builds an arm64-only APK; verify the profile keys (`buildType`, the gradle command or architecture setting) against the current EAS docs before writing them; do not assume.

**Files:**
- Create: `code/perf/addFlow.perf.tsx`, `code/src/testfixtures/d14.ts` (D-02 structure scaled by density to 1k and 10k rows, bulk-loaded in one transaction and checked with `runStartupChecks`), `code/scripts/apk-size.js`
- Create (config; mechanical): `code/jest.perf.config.js` (`testMatch: ['<rootDir>/perf/**/*.perf.ts?(x)']`, so `npm test` skips it), `code/eas.json`, `code/src/app/perf/marks.ts`
- Modify (mechanical): `code/scripts/check.js` (add the perf step), `code/package.json` (`"perf"` and `"apk:size"` scripts), `code/src/app/screens/add/AddSheet.tsx` (two mark calls)
- Test: `code/scripts/__tests__/apk-size.test.js`

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** `apk-size.test.js` (a 24,999,999-byte temp file passes, 25,000,001 fails, a missing path fails with a message); `addFlow.perf.tsx` (pinned save read counts at 1k and 10k; zero reads on open; the wall-clock table printed).
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest scripts/__tests__/apk-size.test.js && npm run perf`. Expected: FAIL (script and config missing).
- [ ] **Step 3: Implement.** Pin the read counts from the first green run, with a comment naming the dataset and size.
- [ ] **Step 4: Run to verify they pass.** Run: `cd code && npm run perf && npm run check`. Paste the read counts and the wall-clock table into the task log.
- [ ] **Step 5:** Add a "Build size check" section to `docs/build/README.md`: after any release build, run `npm run apk:size -- <apk>` and record the size; a local build needs a toolchain (none exists, BD-42); otherwise the owner runs `npx eas-cli build -p android --profile preview` (it uploads the project; it counts against the 15 free builds).
- [ ] **Step 6: C1-C3.** Stage the files, tests and README.
- [ ] **Step 7: C4.** Message: `Add the add-flow read-count gate, timing record and APK size check (Phase 2 T41, BD-25, BD-28, BD-33)`.

---

### Task 42: Onboarding (S-31, BD-37) and Getting started — dispatch (worker, sonnet, high) · Group O

**Files:**
- Create: `code/src/app/screens/onboarding/OnboardingScreen.tsx`
- Modify: `code/src/application/preferencesService.ts` (read `onboardingDone` in `get`; already writable since Task 11), `code/src/app/screens/settings/SettingsScreen.tsx` (add the "Getting started" row; mechanical)
- Test: `code/src/app/screens/onboarding/__tests__/Onboarding.test.tsx`
- Main thread after the agent returns: the first-launch gate in `RootNavigator.tsx` (show Onboarding while `onboardingDone` is false).

**Interfaces:**
- Produces (F-01, S-31, prototype `scr_onboarding`, line 3920): a step indicator labelled "Step N of 3" (P1-38); step 1 "What do you have right now?" with the user's accounts and "Add another account" (opens the account editor), next "Next — what repeats"; step 2 (BD-37): its intro, an empty list and Skip, next "Next — record one thing", no "Add a bill"; step 3 records one expense through the add sheet, with "Record something now" and the comparisons note; Skip on every step (D-06a); Done on the last step opens Home and calls `setOnboardingDone()`. Settings > Getting started replays it with current data and resets nothing.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** each step shows "Step N of 3" and a Skip button; step 2 has no "Add a bill"; Skip three times lands on Home and sets `onboardingDone`; an account added in step 1 has its `start` row; replay from Settings shows existing accounts and changes no data (`canonical_version` unchanged after a replay with three Skips, except the already-true flag is not re-written).
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest Onboarding`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command, then `cd code && npm run check` after the main thread's gate.
- [ ] **Step 5: C1-C3.** Stage the files and test.
- [ ] **Step 6: C4.** Message: `Add onboarding and getting started (Phase 2 T42, S-31, BD-37, D-06a)`.

---

### Task 43: Edit transaction (S-09, C-33) — dispatch (worker, sonnet, high) · Group P

**Files:**
- Modify: `code/src/app/screens/add/AddSheet.tsx` (edit mode), `code/src/app/viewmodels/addSheetModel.ts`, `code/src/app/screens/transactions/TransactionDetailScreen.tsx` (the Edit action; mechanical)
- Create: `code/src/app/screens/add/LinkedAmountSheet.tsx`
- Test: `code/src/app/screens/add/__tests__/EditSheet.test.tsx`

**Interfaces:**
- Produces: the add sheet pre-filled from the row (C-33), carrying the row's `updatedAt` as `expectedUpdatedAt`. A chip change warns which fields will be cleared (S-09). Closing with no change shows no prompt (FX-29). A row on an archived account opens the edit sheet (FX-50). A linked row whose amount changes opens "Change a linked amount?" naming the linked records, with "Save the new amount" and "Go back to the sheet" (prototype line 2416; the split option is P2). An amount below what came back shows "₹X of this has already come back, so the amount cannot be less than ₹X." composed with the formatter (C-33). Save calls `transactions.edit`; the toast "Updated to ₹X …" (line 2181) offers Undo; a `stale_write` shows its message and keeps the sheet open. Refund and correction rows keep their kind: their chips are not shown.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** FX-29 (open edit, close: no prompt; change the amount, close: prompt); Spent → Moved warns that the category will be cleared, and after Save the stored row has no category (T-77); FX-50; a parent with a `back`: changing the amount opens the linked sheet, and an amount below the refund shows the block message; the row changed by another write after the sheet opened → the `stale_write` message; Undo after edit restores the row.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest EditSheet`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command.
- [ ] **Step 5: C1-C3.** Stage the files and test.
- [ ] **Step 6: C4.** Message: `Add transaction edit with link warnings (Phase 2 T43, S-09, C-33, FX-29, FX-50)`.

---

### Task 44: Polish and accessibility review — dispatch (reviewer, sonnet, high), fixes inline or by a worker · Group Q

**Files:**
- Create: `code/src/app/__tests__/a11y.test.tsx`
- Modify: only the screens a confirmed finding names (each fix is its own small commit)

**Interfaces:**
- `a11y.test.tsx` renders every Phase 2 screen and sheet with D-02 data and asserts: every pressable has an accessible role and a non-empty label; no label contains digits when its amount is masked; every money row's label holds a `+`, `−`, "owed", "Moved" or "Amount hidden"; every screen has a header; no component uses a literal font size (a scan of `src/app/**/*.tsx` for `fontSize:` followed by a digit; sizes come from `typeTokens`).
- The reviewer uses the `design-taste-frontend` skill (app-screen mode) and the brief. It reviews against the prototype and doc 19 and reports findings only: layout at 360 × 640, 320 dp and 200 % text (D-11, FX-25), the FX-16 scroll cue, motion and reduce-motion, touch targets ≥ 48 dp, copy against the brief.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the a11y test; run it.** Run: `cd code && npx jest src/app/__tests__/a11y`. Expected: it fails on any gap; fix gaps until it passes. If it passes on the first run, record that.
- [ ] **Step 2: Dispatch the reviewer.** Fix confirmed findings; list layout checks that need the phone for the close-out device check.
- [ ] **Step 3: C1-C4.** Message: `Polish and accessibility fixes for Phase 2 screens (Phase 2 T44)`.

---

## Phase close (docs/build/README.md "Phase end")

1. **Whole-phase review.** A reviewer subagent (architect tier, high effort; reason: the phase changes the Writer and adds every write path) reviews the phase against this plan and doc 28 Phase 2 "Done when": a person can track cash and bank money accurately for a week, in three taps per entry (T-71, Task 26). It checks that doc 22 T-01, T-02, T-19 to T-22, T-71, T-77, T-78, T-96 to T-103 each map to a passing test, and that every Deferred item tagged Phase 2 landed or is re-deferred below with a reason.
2. **Checks.** `cd code && npm run check && npx expo-doctor`. Quote the output, the read counts, the wall-clock table and the test count.
3. **APK size (BD-25, BD-42).** No local toolchain exists, so the owner runs one EAS build: `cd code && npx eas-cli build -p android --profile preview` (it uploads the project; count it against the 15 free builds). Download the APK, run `npm run apk:size -- <apk>`, and record the size and the build count used in PROGRESS.md.
4. **Device check on the owner's phone in Expo Go** (owner-observed evidence, not automated). The phone is the reference phone (BD-43: 3-4 GB class, Android 14 or later). The owner erases the old dev database (BD-34), runs `cd code && npx expo start` and opens the app:
   - onboarding: Skip three times; then replay it from Settings;
   - add Cash ₹5,000 and a Bank account; record Spent ₹340 on Food in three taps; see Money available fall by ₹340;
   - record Moved ₹1,000 Bank → Cash and Received ₹2,000 to Bank; check both balances;
   - open the list; search "340"; open the row; edit it to ₹300; Undo; delete it; Undo;
   - add a card with due day 5; turn Hide all on and off;
   - rename a category; merge two categories; Undo;
   - kill the app and reopen: every balance is unchanged;
   - read the `[perf]` lines in Metro for 5 sheet opens and 5 saves; open the Perf Monitor and note the UI and JS fps during sheet open and a list scroll (BD-27; development mode, so upper bounds);
   - set the phone's text size to the largest and check the tab labels and Save stay readable (FX-25).
   Optionally install the EAS APK and repeat the three-tap entry as a feel check (no measurement).
5. **Owner sign-off.** Record it in PROGRESS.md. Then write `plans/phase-3.md`.

## Deliberately out of scope

Doc 28 Phase 3 and later · every loan and lending behaviour (D-03c, EX-07) · refund entry (`recordMoneyBack`, F-06, C-34) · balance check and corrections (S-14) · the guided "move the remainder first" archive flow · the per-label "Somewhere else" screen · Left to spend, Spent this month, reliability and insights on Home (BD-38) · Reports and Plan tabs (BD-35) · Preferences (S-30, G-60) · Your data, backup, CSV (Phase 7) · app lock, widget, payees list (P1) · split (P2) · "Mark as a one-off" (P1) · duplicate-entry prompt within 5 minutes (T-76, P1) · About and the limitations list (BD-36: Phase 4) · a local Android toolchain and `expo-dev-client` (BD-42) · the spec-only items in "Spec conflicts" item 5.

## Deferred (one line each; move to the phase that owns them)

- Phase 3: `recordMoneyBack` reads `refundedSoFar` inside its write: use `writer.run(prepare)` (Task 1).
- Phase 3: the archive-at-zero guided move (EX-01) builds on Task 37's interim "Move ₹X out first" path.
- Phase 4: doc 23 requirement 3 metrics (Received, Kept, typical, top-3 share) in the dataset manifests (unchanged from Phase 1).
- Phase 4: About and "What this cannot do" (BD-36).
- Phase 5: onboarding step 2 "Add a bill" (BD-37).
- Phase 7: acceptance tests for "an existing card with no due day is prompted once" (FX-17; only import can create such a card) and "files are never masked" (D-05d).
- Phase 8: the reference-phone timing gate on a release build, the ">10 % regression" rule (doc 21 §8) and the full benchmark suite over D-14 at 50k and 100k; older-Android device testing (BD-43 note).
- Phase 8: keypad haptics (prototype line 2014) need the Android `VIBRATE` permission; ask the owner then.
- Phase 8: T-80 banned-terms lint over every user-visible string.
