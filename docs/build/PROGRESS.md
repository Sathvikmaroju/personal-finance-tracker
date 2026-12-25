# Build progress (branch `feat/app-build`)

> Resume protocol: follow `docs/build/README.md` before you do anything else.

## Current position

- **Phase:** 2 (Accounts and capture)
- **Task:** Phase 2 close — WAITING FOR OWNER: Expo Go device check, one EAS build, Awaiting-owner answers, sign-off
- **Status:** [~] all 44 tasks + senior-review fixes committed; build work for Phase 2 is complete
- **Updated:** 2026-12-25

## Next action

Owner: run the device check (PROGRESS Deferred: PHASE CLOSE items), run the EAS build (docs/build/README.md Build size check), answer Awaiting owner, then sign off. Do not merge to main without approval.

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

## Phase 2 tasks (plan: docs/build/plans/phase-2.md, approved by owner 2026-12-25)

Groups (max 3 agents at once): A 1/2/3 · B 4/5/6 · C 7/8/9 · D 10/11/12 · E 13/14 · F 15/16/17 · G 18/19/20 · H 21/22 · I 23/24/25 · J 26/27/28 · K 29/30/31 · L 32/33/34 · M 35/36/37 · N 38/39/40 · O 41/42 · P 43 · Q 44

- [x] T01 Writer run(prepare): preconditions and plans built inside the write slot (e13c504)
- [x] T02 Theme tokens, WCAG audit (D-04), theme provider (f213516)
- [x] T03 Calculator in exact integers (Q-5, Q-5a, FX-30, BD-39) (93fb645)
- [x] T04 INV-01 from a lean read; read counts pinned (59be258)
- [x] T05 Validator rules BD-31 and FX-50; message copy check (c605951)
- [x] T06 Change sets: inversion and apply order (pure domain) (b44ed24)
- [x] T07 WritePlan updates, deletes and other rows; total_changes(); INV-06 and INV-15 on every stored row (c888f68)
- [x] T08 Edit rules and linked records (pure domain) (68848a5)
- [x] T09 Icon set, prototype category icons, account icon validation (66d2cee)
- [x] T10 Design brief (decide phase) (9d4b8ed)
- [x] T11 Schema v1 amendment (BD-34); PreferencesRepository and PreferencesService (7955fca)
- [x] T12 Formatter: signs, owed, masked, row and detail forms; dates and times (88b73de)
- [x] T13 Payees: normalised names, repository, PayeeService (0b86da6)
- [x] T14 AccountService.update and starting-balance edit (EX-08) (d315756)
- [x] T15 record() with payees; edit, delete and duplicate (c55162d)
- [x] T16 Periods, list maths, quick categories, search matching, masking rule (pure domain) (f14e398)
- [x] T17 Archive, unarchive, delete, list with balances, totals (M-02, M-03) (cfe3ccb)
- [x] T18 UndoService (D-02, C-21) (698dba5)
- [x] T19 Add-sheet view model (f1206d4)
- [x] T20 Add-sheet components: chip group, keypad, category grid (d699d28)
- [x] T21 CategoryService through the Writer: create, update, delete, usage (e54e8ea)
- [x] T22 Navigation shell with React Navigation (BD-29, BD-35) (b91b050)
- [~] T23 Category merge with Undo (T-99, Q-14, BD-10)
- [~] T24 TransactionQueryService; doc 22 T-01, T-02, T-19 to T-22; F-07 card purchase and payment
- [~] T25 UI kit: bottom sheet, toast with Undo, FAB
- [x] T26 Add sheet (S-02) with pre-warm and three-tap entry (5f803bd)
- [x] T27 Accounts list under Home (S-11) with Hide all (9fb5566)
- [x] T28 Categories list, new category, editor, rename (S-20, S-21, S-47) (3683356)
- [ ] T29 Category picker and inline create (S-04, G-32)
- [ ] T30 Transaction row and Transactions list (S-07)
- [ ] T31 Create and edit account (S-13); Account set-up
- [ ] T32 Account picker and "Add an account first" (S-03)
- [ ] T33 Filter and search (S-10, G-65, BD-40)
- [ ] T34 Category merge and delete UI
- [ ] T35 Payee and note in More (G-33)
- [ ] T36 Transaction detail (S-08), delete, duplicate
- [ ] T37 Account detail (S-12, G-61)
- [ ] T38 Date and time sheets (S-06, C-09, FX-30 d)
- [ ] T39 Home (S-01 partial, BD-38)
- [ ] T40 Settings (S-19, BD-36)
- [ ] T41 Add-flow cost gate, wall-clock record, APK size check (BD-25 to BD-28, BD-33, BD-42)
- [ ] T42 Onboarding (S-31, BD-37) and Getting started
- [x] T43 Edit transaction (S-09, C-33) (10401ae)
- [x] T44 Polish and accessibility review (4ca4241, 012e506, a1953c2, f4a088f, 29b33fb)

Phase 1 (signed off 2026-12-25): T01-T14 + P1-SR + device test; logs in docs/build/tasks/P1-*.md; last commit 2b7248d.

Phase 0 (signed off 2026-11-29): tasks T00-T12, logs in docs/build/tasks/P0-*.md.

## Last verified state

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
- 2026-12-25: `npm run check` → exit 0, 743 passed (after T12; T11 in tree, D-02 re-pinned d8fe6bbc…).
- 2026-12-25: `npm run check` → exit 0, 709 passed (after T07; group C done).
- 2026-12-25: `npm run check` → exit 0, 697 passed (T07 in tree; after T08, T09).
- 2026-12-25: `npm run check` → exit 0, 634 passed (after T04; group B done).
- 2026-12-25: `npm run check` → exit 0, 634 passed (T04 in tree, after T06).
- 2026-12-25: `npm run check` → exit 0, 625 passed (after T05; T06 in tree).
- 2026-12-25: `npm run check` → exit 0, 609 passed (T01-T03 in tree).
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

- Q (P2-T24 review): should the Transactions list and its summary HIDE entries whose only accounts are archived? Doc 17 §Archived says hide (built that way now; an account filter always shows them, S-12); the prototype hides nothing, so archived-account spending would still count in the list total. Recommend: keep doc 17 (hide), as built. Easy to reverse.
- Q (P2-T27): approve new error/loading copy (no prototype or brief text exists): "Your accounts could not be loaded." + "Retry"; skeleton label "Loading accounts". P2-T39 adds "Home could not be loaded." (brief S-01 says reuse the Phase 1 recovery screen instead). P2-T28 used a different line: "This could not be loaded. Try again." + Retry (LOAD_FAILED in settingsParts.tsx). Recommend ONE shared line for all screens; T44 unifies to whichever the owner picks.
- Q (P2-T26): approve add-sheet load-failure copy "Accounts and categories could not be loaded. Close this sheet and open it again." (no prototype text).
- Q (P2-T31): approve new copy with no prototype source: "Archived" (Account set-up group heading), "That account could not be found" (editor; Categories editor uses the same pattern), "Type" (read-only row on the edit form). Also: the "Counts in Money available" switch is shown when editing a Savings account (brief lists it on create only; BD-23/NC-8) — keep?
- Q (P2-T34): approve new copy: delete refusal "A bill or limit still uses this category. Merge it instead." (T-100/NC-7 cover only the transaction count) and the delete toast "{name} deleted" (no Undo; BD-53 does not list category delete).
- Q (P2-T32): approve new copy "+ Add an account" (account picker, Moved with fewer than two accounts) and the quick-sheet button "Add {name}" when it was not opened by Save (the prototype only has "Add {name} and save the entry").
- Q (P2-T33): approve new filter copy: "Filter by account", "Every account" (account filter is in G-65/doc 17 §2 but has no prototype sheet), "Clear search" (screen-reader label), singular "1 payment", and the "Spending" / "Money in" headings in the Every-category filter picker (prototype groups: Everyday, Home & Bills, Health & Family, Other, Income — BD-47 flattens spending; option: use the prototype's "Income" for the second heading).
- Q (P2-T35): approve the screen-reader count "N suggestions" / "1 suggestion" for typed payee suggestions (brief ND-3; the prototype has no typed suggestions, only the 6 recent chips).
- Q (P2-T43): editing a private/hidden amount — built the brief line 108 reading (D-05c/D-05e): the edit sheet, edit toast and linked-amount sheet keep the amount masked until you type a new one. The prototype (editTx 4446) shows it in full. Keep masked?
- Q (P2-T43): Edit is hidden on start rows (service refuses start_row; start balances change in the account editor, EX-08) while the prototype (4437) shows Edit on every row. Keep hidden?
- Q (P2-T43): money-back and correction rows — the prototype (2127-2128) lets their account change; C-33 says they keep their accounts. Built per C-33 (spec). Confirm.
- Q (P2-T44 review): the date sheet calendar has 7 columns (prototype, brief ND-6 "7 columns, 48 dp cells"); cells are 46.9 dp at 360 dp and 39 dp at 320 dp, below the 48 dp target (doc 19 §1). Options: keep 7 columns (prototype) and accept smaller cells on narrow phones, or shrink gaps / allow horizontal scroll. Kept as built.
- Q (Phase 2 senior review): the phone cannot time a save at 10k rows — no loader exists in the app (D-14 runs on node:sqlite only; the harness is gone). Options: (a) a __DEV__-only "load test data" action (scaffolding; G-67/G-68 spirit says no scaffolding in the app) or (b) re-defer the 10k phone timing to Phase 8 and time saves on real-size data now. Recommend (b).
- (overnight rule) (owner, 2026-12-25): a task that needs an owner decision is skipped and its question logged here; continue with independent tasks.

## Deferred

- Phase 8 (from the Phase 2 senior review): cold start decodes every transaction in startupChecks listAll (267 ms for 10k on desktop vs doc 21 §4 150 ms) — Phase 1 code; category merge and its Undo read one row at a time (~3N reads, writer.ts) — batch reads by ID; timestamps are whole seconds, so a no-change edit in the same second as the last write logs plan_mismatch instead of a no-op (systemClock.ts, writer.ts sameRow); add eslint-plugin-react-hooks.
- PHASE CLOSE device check additions (senior review): clear Expo Go storage first (schema v1 was amended in place, BD-34 — an old database fails startup); Android back closes only the top sheet (picker over add sheet, then the discard prompt); no double gap above the navigation bar in sheets; list scroll frame rate while pages append; Home Money available updates after a save without leaving Home.
- EAS build note (senior review): app.json has no android.package and no EAS projectId — the first `eas build` asks for both and a keystore and writes app.json; the owner runs it interactively and the change is committed after.
- PHASE CLOSE device check (from P2-T44 review, "needs the phone"): category tile labels at 360 dp ("Subscriptions", "Entertainment" mid-word breaks, FX-38); add sheet at 200 % text on 360×640 (footer crowding the body); keyboard over sheet inputs (no KeyboardAvoidingView); Home hero digits at 200 %; row amounts at 200 %; native-stack transitions with Remove animations on; toast appears instantly (brief wants a 200 ms fade).
- PHASE CLOSE device check (owner, Expo Go; BD-28/BD-43): load D-14 at 10k rows, save on the largest account and read `[perf] save_ms` in the Metro console — desktop proxy p95 is 47-51 ms (lean INV-01 read scans the account, O(rows), BD-33); a 3-4 GB phone may be 150-400 ms. Over the 80 ms budget → switch the Writer assertion to the SQL total (BD-33) and re-pin reads. Also read `[perf] add_sheet_open_ms` (RN Modal unmounts content between opens) and the Perf Monitor frame rate (BD-27).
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
- Phase 3 (balance checks): deleting a correction must revert its balance check to `ignored` (doc 04 §5); today only the FK SET NULL runs (P2-T15 review).
- Default categories have no stable seed id (bootstrap generates UUIDs), so the quick-grid top-up recognises them by name + icon + kind; a renamed default stops counting as a default. Consider stable seed ids (P2-T16).
- Copy review: merge_kind_mismatch, merge_into_system, start_locked, class_change are plan-authored (no prototype/spec source). start_locked points to the balance check, which ships in Phase 3; until then it names a screen the user cannot reach (P2-T13/T14).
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
- Phase 3 recordMoneyBack: read refundedSoFar inside the queued write (needs a writer hook), not before it.
- Phase 2 AccountService: validate the account icon against the icon set (no rule today).
- Add acceptance tests (doc 22) for: new card without due day rejected; one-time due-day prompt; masking per D-05c/D-05e; files never masked (D-05d). Do at T12 or in the phase that builds each feature.
