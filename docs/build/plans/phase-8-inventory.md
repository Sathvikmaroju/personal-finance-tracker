# Phase 8 inventory (planner, read-only, 2026-12-30)

> Revision 1 (2026-12-30): corrections 8-18 added after the safety review (S1-S11) and the feasibility review (F1-F11). Each one was re-read in the code before it was applied.

Scope: doc 28 Phase 8 "Accessibility, security, performance" (L71-78): full doc 19 conformance; app lock (F-34); permission handling in context; diagnostics sanitisation; the rollup cache with the equivalence test; list virtualisation; the startup budget; the benchmark suite over D-14; screen S-41; tests Groups K (T-130 to T-136) and L (T-137 to T-142), cache equivalence (T-128) and doc 20 verification. "Done when" (L77): F-03 is completable by screen reader, every chart has a table alternative, and add and save latency meets budget at 10k. Plus every item that earlier phases moved to Phase 8, including the Phase 7 senior-review items M1-M3 and L4-L6.

Repo state read: branch `feat/app-build`, HEAD `47e78b1`, tree clean. Paths are relative to the repo root; `code/src` is shortened to `src/`. Bare numbers after "prototype" are lines of `docs/design/prototype/Personal Finance App.dc.html`.

One planner (architect) read the sources directly; no scouts ran. Load-bearing lines read: doc 28 L71-78, L112-120; shared doc 19 (all, L1-137); doc 20 (all, L1-108); doc 21 (all, L1-112); doc 15 (all, L1-115); doc 22 L1-7, L120-158; doc 23 L83-95; doc 25 §11-§12 L136-158; doc 30 (engineering) §11-§19 L96-142; doc 31 rows 1.6, 4.7, 5.1-5.6, 6.1-6.9, 7.1-7.7, 8.1-8.8, 14.5; doc 03 §10 L297-306, §11.1-§11.2 L332-360; shared doc 10 F-03 L38-53, F-26 L208-218; shared doc 11 S-41 L235-249, S-45 L265-266, S-46 L268-282, "Lock now" L292; doc 24 L65; doc 01 L110; design doc 32 D-02, D-04, D-11 (revised), D-30a, D-30b, D-10a, P0-17a, BD-17, BD-25 to BD-28, BD-33, BD-42, BD-43, BD-46; design doc 30 P0-17 L264-270, P1-47 L679-686; design doc 33 FX-02, FX-16, FX-25, FX-26, FX-36, FX-38; prototype 940-952 (lock screen), 1253 (delay labels), 2215-2236 (lock and prompt), 3683 (Settings "App" rows), 3994-4018 (`scr_lock`); `docs/build/PROGRESS.md` (all); `docs/build/README.md` (all); `docs/build/plans/phase-7.md` (Decided, Owner questions, Global Constraints, Tasks 1-5 and 29-32, Phase close, Out of scope, Deferred, both adversarial passes); `phase-7-inventory.md` (all); `phase-2.md:1132, 1240-1242`; `phase-3.md:875-894`; `phase-4.md:963-964, 994, 1002`; `phase-5.md:1278-1279`; `docs/build/tasks/P5-close.md:37-45`, `P7-close.md` (all); `docs/build/design/redesign/20-frontend-a11y-review.md` §0, §4 (on-hold redesign; its findings on the current code are re-checked below where cited); `code/package.json`; `code/app.json`; `code/eas.json`; `code/scripts/{check,scan,apk-size}.js`; `code/jest.perf.config.js`, `jest.portability.config.js`; `code/perf/reports.perf.tsx:1-60`; `node_modules/expo/bundledNativeModules.json`; the Android manifests of every installed native package; `node_modules/@expo/config-types/build/ExpoConfig.d.ts:550-556`; the code files cited below.

"(inferred)" marks a reading, not a quoted source. Claim labels follow the global rule: **[Certain]** read directly, **[Likely]** strong inference, **[Guessing]** speculation.

**Corrections to earlier claims** (each applied in the tables below):

1. **The amount field takes no keyboard input.** The Phase 2 brief (`docs/build/design/phase-2-ui-brief.md:125`, C-04) says the amount is a `TextInput` with the soft keyboard suppressed, so hardware keys work. The code renders a labelled `View` with two `Text` children (`src/app/screens/add/AddSheet.tsx:548`) and the `Keypad` buttons (`AddSheet.tsx:526`). No `TextInput`, `showSoftInputOnFocus` or `onKeyPress` exists under `src/app/screens/add/` except in `QuickAccountSheet.tsx:188` and `TimeSheet.tsx:141`. So doc 19 §10 L106 ("the amount field accepts direct keyboard entry") and §6 L80 are not met. [Certain]
2. **The release APK will declare INTERNET.** `node_modules/expo-file-system/android/src/main/AndroidManifest.xml` declares `INTERNET`, `WRITE_EXTERNAL_STORAGE` and `READ_EXTERNAL_STORAGE` (maxSdk 32). The manifest merger adds them to the app. `code/app.json` has no `android.blockedPermissions`. Doc 20 §8 L83 and doc 31 row 5.1 (Blocking) require no networking permission. [Certain for the package manifest; Likely for the merged APK, not built yet.] React Native's `SYSTEM_ALERT_WINDOW` and `ACCESS_LOCAL_NETWORK` are only in `ReactAndroid/src/debug` and `src/debugOptimized` manifests, not `src/main`. [Certain]
3. **The rollup cache as specified cannot speed up the post-save reads.** Doc 15 §4 keys rows by `canonical_version`, and every write bumps it (`src/data/writer.ts:338`; also every preferences write, `src/application/preferencesService.ts:26-31`). So after each save every cached month is stale. A rebuild must read the rows, because scan rule SQL-AGG forbids `SUM`/`TOTAL`/`AVG` in any `src/data` literal (`code/scripts/scan.js` `SQL_AGG_RE`). The "Home reads after a save" path (P5-close p95 120-125 ms vs 120) is the one that is over budget. Only a carry-forward of unchanged months to the new version would help, and doing that inside the Writer's transaction would break its `total_changes()` check (`writer.ts:289`). [Certain for the mechanism; the plan's OQ8-4 decides.]
4. **App lock is P1, and S-45 is P2.** F-34 is P1 (doc 01 L110, doc 24 L65); doc 20 §4 heads it "(P1)"; S-41 and S-46 are P1 and S-45 is P2 (doc 09 L73-78, doc 11 L235, L265). Doc 28 still puts app lock and S-41 in Phase 8, and doc 31 row 14.5 (Blocking) and doc 20 §8 L88 require a sanitised diagnostics log that the user can read and export. Doc 31 row 1.6 (Blocking): a P1 feature is complete or fully absent. Owner questions OQ8-1 and OQ8-5. [Certain]
5. **Nine hero figures cap text scaling at 1.5x, calendar days at 1.4x.** `maxFontSizeMultiplier={1.5}` (for example `src/app/screens/home/HomeScreen.tsx:154`, `AccountDetailScreen.tsx:189`, `AccountsScreen.tsx:179`, `OverviewScreen.tsx:185`) and `1.4` (`src/app/components/SpendCalendar.tsx:85`). They came in with P4-T26 (`bc0da40`) and the Phase 4 close (`84bd1c8`). No brief or decision names them, and doc 19 §2 L22 says all text scales to 200%. OQ8-8. [Certain]
6. **The lock preferences exist in the schema, not in the entity.** `preferences.app_lock_enabled` (`src/data/schema/v1.ts:301`, CHECK L320) and `lock_delay_seconds` (L305, CHECK `IN (0, 60, 300, 900)` L324) exist. `Preferences` (`src/domain/entities.ts`) and `preferencesRepository.ts` do not read them (no match for `appLock` or `lockDelay`). No schema change is needed. [Certain]
7. **Non-text contrast fails for interactive boundaries.** The `border` token is `#DCE0E6` in sage light (`src/app/theme/tokens.ts:81`), about 1.3:1 on white. Doc 19 §3 L39 asks 3:1 for interactive borders. `tokens.test.ts:71-111` audits only text pairs and the disabled day. The redesign review §4.1 measured 16 of 16 pairs failing for input and unselected-chip borders and for the selected segment (1.08:1). [Certain for sage light; the 16-pair figures are the review's, Likely.]

**Revision 1 corrections (2026-12-30, after the safety and feasibility reviews; each re-read in the code):**

8. **A bottom sheet is a separate Android window.** `BottomSheet` renders a React Native `Modal` (`src/app/components/BottomSheet.tsx:179`), and it is the only `Modal` in `src/app` (grep). An overlay in the main window cannot cover an open sheet for touch or for TalkBack. [Certain for the code; Likely for the Android window behaviour, which the phone confirms.]
9. **A restore copies the lock preferences.** `replaceAll` copies every `preferences` column except `id` and `last_backup_at` (`src/data/portability/bulkWrite.ts:170-173`), and `portableDump` blanks only `last_backup_at` (`src/data/dump.ts:67-70`). A backup with the lock on, restored onto a phone with no screen lock, would turn on a lock that cannot open. [Certain]
10. **Android `onKeyPress` is for soft keyboards only.** `ReactEditTextInputConnectionWrapper.kt` says: "this class is only applicable for soft keyboards behavior. For hardware keyboards [android.view.View.onKeyDown] can be overridden". A hardware key reaches JS through `onChangeText`. [Certain]
11. **Phase 4 M2 already shipped.** `category()` reads only its category's rows (`src/application/reportService.ts:499-503`, commit `cb18ae1`, pinned in `perf/reports.perf.tsx:83-97`). Only Phase 4 M3 (three qualifying months) is open. [Certain]
12. **Shared row amounts already stack.** `RowGroup.tsx:99, 144` and `TransactionRow.tsx:29, 93` stack the amount through `useNarrowLayout()` (commit `bc0da40`), and `src/app/components/__tests__/layout.test.tsx:33-54` pins it with `Dimensions.set({ fontScale })`. `phase-3.md:879` is closed. Only the `Button` padding half of `phase-3.md:882` stays open (`Button.tsx:59` sets `minHeight`, no `paddingVertical`). [Certain]
13. **A WAL-truncate helper exists.** `removeErasedPages` (`bulkWrite.ts:224-236`) runs `PRAGMA wal_checkpoint(TRUNCATE)` and reads the `busy` column, because a blocked checkpoint returns a row and does not throw. Phase 7 L5 reuses that pattern. [Certain]
14. **The startup decode validates columns the ledger check does not read.** `mapTransactionRow` (`src/data/repositories/transactionRepository.ts:60-82`) validates `kind`, `amount_paise`, `essential`, `repeating` and `exclude_from_typical`. `checkDatabase` also checks restore staging (`backupService.ts:181`) and migrations (`migrations/runner.ts:42`), so a lean read must keep every validated column. [Certain]
15. **Focus moves with `sendAccessibilityEvent(..., 'focus')`** (`BottomSheet.tsx:107-108, 125, 139-141`), not `setAccessibilityFocus`. The sheets that lack `returnFocusTo` are opened from `TransactionDetailScreen`, `PlanScreen`, `OverviewScreen`, `WhereItGoesScreen`, `BillScreen`, `SettingsScreen`, `CategoryEditorScreen`, `AccountEditorScreen` (its own `BottomSheet`) and `AddSheet` (grep of each `<XSheet`). [Certain]
16. **Tests press the backdrop as the first "Close".** For example `kit.test.tsx:266-267`, `EraseSheet.test.tsx:189`, `reportParts.test.tsx:284, 296`, `ConfirmSheet.test.tsx:54`, `planParts.test.tsx:170, 255`, `BackupSheet.test.tsx:124, 189, 259`, `AddSheet.test.tsx:61`, `EditSheet.test.tsx:139`, `BalanceCheck.test.tsx:187`. [Certain]
17. **Date cells live in `src/app/components/MonthGrid.tsx`**, which `DateSheet.tsx:7, 59` renders. Jest's default `testMatch` runs every file under `__tests__/`, so a helper there would fail as an empty suite. [Certain]
18. **`colors.border` is used in 23 `src/app` files** (grep), some on controls and some on dividers. [Certain]

---

## 1. Scope items

Status key: BUILT / PARTIAL / MISSING (code under `src/`).

| # | Item | Spec sources | Decisions | Prototype | Status in code |
|---|---|---|---|---|---|
| 1 | Doc 19 conformance: labels, roles, headers, masking, chart tables | doc 19 §4-§5, §8; T-132, T-135 | D-05c, D-05e, BD-46 | — | PARTIAL: `src/app/__tests__/a11y.test.tsx` (1666 lines) sweeps every screen of Phases 2-7 for role, name, header, masked-amount leaks, money sign words, chart captions and tables (its header L80-101). Not labelled with T-ids |
| 2 | Toast announcements, Undo in the announcement | doc 19 §5 L70 | D-02 | — | PARTIAL: one assertive live region per toast (`ToastHost.tsx:223-224`); no `announceForAccessibility` anywhere in `src/app` (0 matches). Phase 3 deferred (`phase-3.md:881`) |
| 3 | Sheet focus: into the sheet, back to the opener | doc 19 §6 L76 | — | — | PARTIAL: `BottomSheet.tsx:107-144` moves focus by `setTimeout`; 10 sheet files pass no `returnFocusTo` (ConfirmSheet, ExplanationSheet, AccountEditorScreen, LinkedAmountSheet, BillAmountSheet, BufferSheet, BalanceCheckChooserSheet, CategoryEditorScreen, MergeCategorySheet, RenameCategorySheet). `Button` and `Row` already take refs (`Button.tsx:49`, `RowGroup.tsx:162`) |
| 4 | One "Close" per sheet for TalkBack | doc 19 §5 | — | — | PARTIAL: a full-screen backdrop labelled "Close" before the sheet plus a title-row "Close" (`BottomSheet.tsx:187`, `241`) |
| 5 | Keyboard does not cover sheet actions | brief phase-3 §1 | — | — | MISSING: no `KeyboardAvoidingView` in `BottomSheet.tsx` (Phase 3 deferred `phase-3.md:880, 890, 892`) |
| 6 | Hardware-keyboard amount entry | doc 19 §6 L80, §10 L106 | — | prototype `inputMode="none"` (brief C-04, 602) | MISSING (correction 1) |
| 7 | Text to 200%, amounts never truncate | doc 19 §2 L22-24; T-130 | D-11 (revised), FX-25, FX-38 | — | PARTIAL: rows stack when width/fontScale < 300 (`useNarrowLayout.ts:4-9`), the add sheet stacks above 1.3 (`AddSheet.tsx:68`); hero caps (correction 5); shared row amounts stack through `useNarrowLayout` (correction 12) |
| 8 | Contrast in 16 pairs | doc 19 §3; T-131 | D-04, FX-02 | CSS tokens | PARTIAL: text pairs pass (`tokens.test.ts:71-111`); interactive boundaries fail (correction 7) |
| 9 | 48 dp targets, 8 dp separation | doc 19 §1 L11; doc 31 6.9 | — | — | PARTIAL: most controls set 48 dp (review §4.2); date cells about 44.9 dp wide at 360 dp (the cells are in `MonthGrid.tsx`, correction 17; review arithmetic, Likely); no automated layout assertion |
| 10 | Errors carry a glyph and are tied to their field | doc 19 §11 L115 | — | — | PARTIAL: lines without a glyph at `accountFormParts.tsx:148-155`, `AccountsScreen.tsx:163-170`, `AccountSetupScreen.tsx:80-84`, the `DateSheet` message, the `TimeSheet` hint, `AddSheet.tsx:548-553` (review §4.3; the worker re-checks each) |
| 11 | Reduce motion | doc 19 §7; T-136 | BD-27 | — | PARTIAL: `BottomSheet.tsx:75, 92-94, 148` reads the setting once per open; stacks use `animation: 'default'` (`RootNavigator.tsx:67`); no other JS animation (grep: only those two files) |
| 12 | F-03 by screen reader | doc 19 §10; T-134; doc 31 6.5 | — | — | PARTIAL: chips are a radio group (`ChipGroup.tsx:23`); tiles say "Name, n of N" (`CategoryGrid.tsx:90`); keypad keys are labelled buttons in a toolbar (`Keypad.tsx:61-62, 117`); the save toast carries Undo (`AddSheet.tsx` L383-394). No end-to-end screen-reader test |
| 13 | Spoken numbers ("one lakh", "eighteen per cent", "twelfth of March") | doc 19 §9 | — | — | PARTIAL: labels carry formatted text such as "₹1,00,000.00" (`src/app/format/money.ts:18-37`); what TalkBack says depends on the phone's speech engine (phone check) |
| 14 | App lock (F-34), S-41, S-46, lock screen | doc 20 §4; doc 10 F-26; doc 11 S-41, S-46 | D-30a, D-30b, D-10a, P0-17a, BD-17, FX-36 | 940-952, 1253, 2215-2236, 3683, 3994-4018 | MISSING. Columns exist (correction 6). No package (`package.json`); `expo-local-authentication ~58.0.3` and `expo-screen-capture ~58.0.6` are in the SDK 58 bundle (`bundledNativeModules.json:62, 80`) |
| 15 | Permissions in context, none at launch; no network permission | doc 20 §8, §10; doc 31 5.1, 8.3, 8.4 | — | — | PARTIAL: the app requests no runtime permission (SAF picker, Phase 7 correction 6); the merged manifest will hold INTERNET (correction 2) |
| 16 | Diagnostics sanitisation (T-129 full) | doc 20 §3 L41; doc 31 8.2 | — | — | PARTIAL: `diagnostics_log` has no free-text column (`v1.ts:363-377`); five writers (`backupService.ts:253`, `createServices.ts:149`, `migrations/runner.ts:134`, `startupChecks.ts:127`, `writer.ts:349`); Phase 7 swept its own paths (`portability.acceptance.test.ts:188-214, 540`); no guard in `diagnosticsRepository.ts:18-26`; nothing prunes the table (`phase-3.md:875`); `console.warn` in `revisionTracker.ts:64` passes a cause |
| 17 | Diagnostics screen and export (S-45) | doc 11 S-45; doc 20 §3, §8; doc 31 14.5 | — | none | MISSING |
| 18 | Rollup cache and T-128 | doc 15 §4-§9; doc 21 §3, §8; doc 03 §11.1 | — | — | MISSING by design so far: `monthly_rollups` exists (`v1.ts:343-360`), read by nothing; the migration runner clears it (`runner.ts:81`); excluded from dumps (`dump.ts:5`) |
| 19 | List virtualisation | doc 21 §3, §5 | BD-69 | — | BUILT for the lists: `FlatList` paged with `initialNumToRender` 12 and `windowSize` 7 (`TransactionsScreen.tsx:48-50, 305-319`; `DrillListScreen.tsx:184-230`). The data array grows page by page (`TransactionsScreen.tsx:200-201`), so doc 21 §5 "at most three pages in memory" is not met |
| 20 | Startup budget | doc 21 §4 | — | — | PARTIAL: `checkDatabase` decodes every transaction (`startupChecks.ts:174-175`); 267 ms at 10k on desktop vs 150 ms (PROGRESS L264) |
| 21 | Benchmark suite over D-14 | doc 21 §2, §8; doc 23 D-14 | BD-28 | — | PARTIAL: read-count gates at 1k and 10k (`perf/addFlow.perf.tsx`, `reports.perf.tsx`, `plan.perf.tsx`), wall-clock recorded only; portability timings non-gating (`perf/portability.perf.ts`); no 50k or 100k run, no cold-start row |
| 22 | Reference-phone release-build timing | doc 21 §2a, §8; BD-26, BD-43 | BD-28 | — | MISSING: dev-only marks (`src/app/perf/marks.ts:1-54`; `__DEV__` false does nothing) |
| 23 | Static checks: parameterised SQL, no shadow storage | doc 31 8.5; doc 20 §2 | — | — | PARTIAL: B-SQL keeps SQL in `data/`; 77 `${...}` interpolations inside SQL templates under `src/data` (grep), none checked; no AsyncStorage, SecureStore or localStorage in `src` (grep: 0) |

---

## 2. Screens and copy (map for the Phase 8 brief, gate G8)

- **Settings, "App" section** (prototype 3683): Preferences (not built, G-60), "App lock" with sub "On" or "Off", Home screen widget (Phase 9), Your data, Getting started, About. App lock goes first in "App" (`SettingsScreen.tsx:103-124` holds Your data, Getting started, About).
- **S-41 App lock** (prototype 3994-4018): intro "App lock asks for your fingerprint, or your phone’s own PIN or pattern, before the app opens. The app never stores a PIN of its own."; section "Lock" with switch "App lock", sub "Fingerprint, or your phone’s screen lock" when on, "Off — the app opens straight away" when off; section "Lock again after leaving the app" with "Immediately", "After 1 minute", "After 5 minutes", "After 15 minutes" (1253) and "Chosen" on the current one; button "Lock now"; "What app lock does": "Locks every time the app starts" / "And when you come back after the time chosen above"; "Hides the app in recent apps" / "The app switcher shows a blank screen, not your figures"; "What app lock does not do": "It does not encrypt your data" / "The file on this device is readable by anything with access to it"; "The app cannot recover access" / "There is no app PIN and no reset. Only your fingerprint or your phone’s own screen lock opens it"; "Backups are not locked" / "An exported backup opens without app lock"; note "Said plainly here rather than implied by a lock icon. Your data stays on this device either way."
- **Lock screen** (940-952, 2216-2236): heading "The app is locked"; status "Use your fingerprint, or your phone’s own PIN or pattern."; button "Unlock"; line "There is no app PIN and no reset. Only your phone’s own lock can open it."; after a cancel "Still locked. Tap Unlock to try again." The prompt title "Unlock the app" (2232) becomes the system prompt's `promptMessage`. The "Simulate …" buttons are scaffolding (doc 11 S-41 L249).
- **S-46 Turn on app lock** (doc 11 L268-282): screen 2 copy approved (BD-17). **No source copy** for: the "phone has no lock set" sentence and its button to the phone's security settings (P1-47), the step buttons, the turn-off prompt message, and a lockout message (too many failed tries).
- **S-45 Diagnostics** (doc 11 L265-266): no prototype screen and no copy. Content: invariant failures, database size, timings; "exportable as a text file".
- **Backup or export too large** (Phase 7 senior review M1, `phase-7.md:1178`): no copy.
- **About** (doc 20 §7 L78): "There is no 'request deletion' flow … Settings → About states this directly." The About screen has no such line (`AboutScreen.tsx:13-23`). No copy.
- **Refund-sheet account line** (`QuickAccountSheet.tsx:124`, `phase-3.md:892`): "…, then it saves." is wrong when the sheet opens from the refund sheet. Copy fix needed.
- **Toast announcement:** doc 19 §5 L70 asks that the announcement include the Undo action. Composition from existing words ("{toast}. Undo") is listed in the brief for the owner to see.

---

## 3. Rules and budgets

- **Doc 21 §2 at 10k (p95, warm, reference phone):** cold start 900 ms; warm resume 250 ms; add-sheet open 100 ms; save 80 ms; Home refresh after save 120 ms; list first page 120 ms; scroll 60 fps; filter apply 40 ms; text search 60 ms; R-01 and R-02 120 ms; backup 1 s; restore + validate 2 s; export 800 ms; import + validate 1.5 s. At 50k and 100k the table holds larger figures; T-140 to T-142 (P1) use 50k.
- **Doc 21 §4 startup at 10k:** first frame 400 ms; database open + integrity + FK 100 ms; balance derivation and INV-01 150 ms; Home metrics 150 ms; first interactive frame ≤ 900 ms.
- **Doc 21 §8:** add-sheet open and save: regression above 10% fails the build ("instrumented in CI on reference hardware"); cache equivalence: byte-identical output.
- **Doc 15 §8:** at or below 10k transactions rollups are optional; 10k-50k they are required for R-04 and R-05; 50k-100k for every report.
- **Doc 19:** 48 × 48 dp, 8 dp apart (§1); 200% text, amounts never truncate (§2); 4.5:1 body, 3:1 large text, interactive borders and chart elements (§3); colour never alone (§4); one H1 per screen, H2 sections, live regions, assertive toasts with Undo (§5); focus into sheets and back (§6); reduce motion (§7); table alternative per chart (§8); spoken numbers (§9); F-03 by screen reader with a save announcement (§10); errors with glyph, wording and focus (§11); test methods (§13).
- **Doc 20:** IDs only in logs (§3); app lock: biometric with the phone's own fallback, no PIN, delays 0/1/5/15 min default 1, content hidden from assistive tech while locked, blank app switcher, no recovery path stated at setup (§4); permissions only in context (§10); About statements (§11); no networking permission (§8).
- **Doc 31 Blocking rows for Phase 8:** 4.7, 5.1-5.3, 5.6, 6.1-6.9, 7.1-7.4, 7.7, 8.1-8.5, 8.8 (if shipped), 14.5.

---

## 4. Tests

| ID | P | Doc 22 meaning | Code today | Phase 8 |
|---|---|---|---|---|
| T-128 | P0 | rollup cache dropped → every report identical | no cache | yes: drop and poison the table over every built dataset |
| T-129 | P0 | diagnostics log holds no amounts, payee names or notes | Phase 7 paths (`portability.acceptance.test.ts:540`), startup (`startupChecks.test.ts`) | yes: every write, failure and console path |
| T-130 | P0 | text at 200%, no truncated amount | partial (layout choices only) | yes: rendered-tree rules + phone |
| T-131 | P0 | contrast passes in both themes | text pairs (`tokens.test.ts`) | yes: add interactive boundaries and chart elements |
| T-132 | P0 | every interactive element labelled | `a11y.test.tsx` rule 1 | label with the T-id; extend to new screens |
| T-133 | P0 | Money available and Owed are two announcements | not asserted by name | yes |
| T-134 | P0 | F-03 end to end by screen reader | none | yes: accessible-query script + TalkBack script |
| T-135 | P0 | every chart has a table | `a11y.test.tsx` rule 8 | label; Phase 6 charts later |
| T-136 | P0 | reduce motion disables all transitions | partial | yes |
| T-137 | P0 | add-sheet open within budget at 10k | read-count gate (`addFlow.perf.tsx`) | desktop proxy + phone release build |
| T-138 | P0 | save within budget at 10k | read-count gate | desktop proxy + phone release build |
| T-139 | P0 | cold start within budget at 10k | none | desktop proxy row + phone |
| T-140 | P1 | R-05 12 months within budget at 50k | R-05 not built (G-30) | not applicable until Phase 6 |
| T-141 | P1 | list scroll < 1% dropped frames at 50k | none | phone (Perf Monitor); recorded, not gating |
| T-142 | P1 | memory under ceiling at 50k | none | phone profiler not available; deferred |

---

## 5. Datasets

| Dataset | Doc 23 | In code | Phase 8 use |
|---|---|---|---|
| D-14 | L88-91: 1k, 10k, 50k, 100k, D-02 structure | `src/testfixtures/d14.ts` (`loadD14(size, seed)` at L178 takes any size) | benchmark at all four sizes; 50k and 100k opt-in (load time); correctness at 100k (doc 31 7.7) |
| D-01 to D-12, D-02B, D-15, D-16 | various | yes (registry, Phase 7 Task 26b) | T-128 harness over every built dataset; T-129 sweep |
| D-13 | L83-86 | no | not needed (migration realism is Phase 10) |

---

## 6. Code that Phase 8 reuses

- **Perf harness:** `countingExecutor`, `loadD14`, the read-count pins and the wall-clock record in `perf/*.perf.tsx`; configs `jest.perf.config.js` (gated, in `npm run check`) and `jest.portability.config.js` (non-gating).
- **A11y sweep:** `snapshot()` over `screen.toJSON()` in `a11y.test.tsx:121-176` (controls, headers, labels, focus stops).
- **Theme:** `contrastRatio` (`src/app/theme/contrast.ts`), the 16-pair audit (`tokens.test.ts:71-111`).
- **Toasts and sheets:** `ToastHost` (`PLAIN_TOAST_MS` 5000 at L21), `BottomSheet` (`returnFocusTo` prop L56).
- **Writer and preferences:** `writer.run` with `otherRows` for the preferences row (`preferencesService.ts:39-55`); `canonical_version` bump at `writer.ts:338`.
- **Files:** `FilePort.writeTextVerified` (Phase 7 PL7-2, PL7-6) for the diagnostics export.
- **Startup:** `checkDatabase(ex, { integrity })` (`startupChecks.ts:151`); `checkLedger` and `checkRows` (`src/domain/invariants.ts:78-117`).
- **Scan:** NET, NET-PKG, B-FILES, B-SQLFILE, SQL-AGG, REPORT-ARITH, B-FORMAT, SRC-CHARS (`code/scripts/scan.js`).
- **React Native 0.88 APIs present in the installed sources:** `Linking.sendIntent` (`node_modules/react-native/Libraries/Linking/Linking.js`), `showSoftInputOnFocus` (`AndroidTextInputNativeComponent.js`), `AccessibilityInfo.announceForAccessibility` (`AccessibilityInfo.js`). The worker reads their docs for 0.88 before use.

---

## 7. Undecided gaps

| Gap | Phase 8 status |
|---|---|
| G-30 | **Touched only by the cache question.** Doc 15 §8 requires rollups for R-05 above 10k, and R-05's place is G-30. OQ8-4 does not decide G-30. |
| G-60 | Not decided. The contrast audit covers the 16 stored pairs; no theme or paise preference is added. `app.json` `userInterfaceStyle: "light"` is unchanged. |
| G-38, G-40, G-41 | Not touched. |

---

## 8. Conflicts found while reading

Precedence: design doc 32 > design doc 33 > design doc 30 §9 > prototype > spec.

1. F-34 is P1 (doc 01, doc 24, doc 20 §4) vs doc 28 Phase 8 scope (OQ8-1).
2. S-45 is P2 (doc 11) vs doc 31 14.5 Blocking and doc 20 §8 (OQ8-5).
3. Doc 15 §8 (rollups optional at 10k or below) vs doc 28 Phase 8 "rollup cache with the equivalence test" (OQ8-4); and the post-save invalidation (correction 3).
4. Doc 30 §17 and doc 21 §3 ("do not optimise portability") vs doc 21 §2 budgets and Phase 7 M3 (10k restore 4,977 ms vs 2,000; import 3,726 vs 1,500; `P7-close.md` table).
5. Doc 21 §8 "regression above 10% on reference hardware in CI" vs no reference hardware in CI; desktop wall-clock varies run to run (Phase 3 note: p95 37-221 ms under load, PROGRESS L268).
6. Doc 19 §2 (200%) vs the hero caps (correction 5).
7. Doc 19 §3 interactive borders vs the prototype tokens (correction 7); D-04 (a decision) outranks the prototype.
8. Doc 19 §1 (48 dp, 8 dp apart) vs a 7-column date grid at 360 dp: 7 × 48 + 6 × 8 = 384 dp > 360 dp.
9. Doc 19 §6, §10 vs the keypad-only amount (correction 1).
10. Doc 21 §5 (three pages in memory) vs the growing list array (`TransactionsScreen.tsx:200-201`).
11. Doc 20 §8 (no networking permission) vs the `expo-file-system` manifest (correction 2).
12. Doc 20 §7 (About states there is no deletion request flow) vs the About screen.
13. Doc 21 §3 ("startup integrity checks: do not optimise yet") vs §4 (150 ms at 10k) and the 267 ms measured.
14. `phase-2.md:1242` (T-80 lint in Phase 8) vs doc 28 L83-85 (T-80 in Phase 9).
15. Doc 20 §10 ("biometrics requested at app-lock setup") vs `USE_BIOMETRIC` being a normal, install-time Android permission with no runtime prompt (inferred; the worker confirms in the package manifest).
16. Doc 28 Phase 8 depends on Phases 2-7, and Phase 6 is not built (waits for G-30, G-38, G-40).
17. Doc 19 §8 ("View as table" control on each chart) vs ND4-7 (the bar list is its own table; Phase 4 decided). Note only.

---

## 9. Schema impact

**None.** App lock uses `preferences.app_lock_enabled` and `lock_delay_seconds` (`v1.ts:301, 305`). The cache, if the owner says GO, uses `monthly_rollups` (`v1.ts:343-360`). Diagnostics use `diagnostics_log` (`v1.ts:363-377`) with its existing `event` values. Release timings stay in memory. If a task finds a schema change necessary, it stops: the owner's phone holds real data (BD-34 note in phase-7.md Global Constraints).

---

## 10. Items carried into Phase 8

| # | Item | Source |
|---|---|---|
| 1 | M1 backup and CSV size refusal before the write (needs copy) | `phase-7.md:1178` |
| 2 | M2 memory near 32 MiB (drop references, per-table hashes, cap CSV bytes) | `phase-7.md:1180` |
| 3 | M3 batched inserts in `snapshot.ts:153-157`; measure a 10k restore on the phone | `phase-7.md:1182`, `P7-close.md:27` |
| 4 | L4 device facts before `setAside` (`recoveryService.ts:326-332`) | `phase-7.md:1184` |
| 5 | L5 `wal_checkpoint(TRUNCATE)` after `replaceAll` | `phase-7.md:1186` |
| 6 | L6 chunked read when the provider reports size 0 (`expoFilePort.ts:122-126`) | `phase-7.md:1188` |
| 7 | Diagnostics retention must keep `migration_failed_` rows | `phase-7.md:1274` |
| 8 | Cold start decodes every transaction; merge and its Undo read one row at a time; same-second no-op edit logs `plan_mismatch`; eslint-plugin-react-hooks | PROGRESS L264 |
| 9 | Reference-phone release timing gate; >10% rule; full benchmark at 50k and 100k; older-Android testing | `phase-2.md:1132, 1240` |
| 10 | Keypad haptics need `VIBRATE`; ask the owner | `phase-2.md:1241` |
| 11 | T-80 banned-terms lint | `phase-2.md:1242` (doc 28 says Phase 9) |
| 12 | `diagnostics_log` grows (up to 50 rows per launch from `balance_check_link`) | `phase-3.md:875` |
| 13 | Shared row amount stacking above 1.3: **already shipped** (correction 12); `Button` padding still open | `phase-3.md:879, 882` |
| 14 | `KeyboardAvoidingView` in `BottomSheet` (balance-check and refund sheets too) | `phase-3.md:880, 890, 892` |
| 15 | Toast announcement through `announceForAccessibility` | `phase-3.md:881` |
| 16 | `returnFocusTo` for the Settings chooser and editor sheets; Button padding for wrapped labels (`Button.tsx:89`) | `phase-3.md:882` |
| 17 | Archive move preset amount shown unmasked for a private or Hide-all account | `phase-3.md:887` |
| 18 | QuickAccountSheet "then it saves" wrong from the refund sheet | `phase-3.md:892` |
| 19 | Phase 4 M2 `category()` reads (**already shipped**, correction 11); M3 seven-month history reads (open) | `phase-4.md:963-964`, `phase-5.md:1279` |
| 20 | `paise(part * 100)` in `shares.ts` caps near ₹9×10^11 | `phase-4.md:994` |
| 21 | The rollup cache, if reads are over budget at 10k | `phase-4.md:1002`, P5-close L49 |
| 22 | `readBillState` re-anchor if over budget | `phase-5.md:1278` |
| 23 | Add-sheet open vs 100 ms; Modal unmounts the keypad | PROGRESS L274 (P2-T41) |

---

## 11. Items only the phone can verify

TalkBack: F-03 end to end, sheet focus in and back (the `onShow` question: correction 15), one "Close", toast announcements, the lock screen hiding the app **with a sheet open** (correction 8), spoken numbers (doc 19 §9). Layout: 200% text at 360 × 640 and 320 dp wide, the keyboard over sheet actions, hero wrapping. Input: a hardware keyboard in the amount field, Escape and arrow keys. Lock: the biometric prompt, the PIN fallback, the no-lock state and the security-settings intent, the blank app switcher (also with a sheet open: does the secure flag reach the `Modal` window?), a restored backup with the lock on over a phone with no screen lock, re-lock after each delay, no re-lock loop after the PIN screen or a file picker. Performance: release-build add-sheet open, save and cold start at 10k on the reference phone; list scroll frame rate over 5,000 rows; a 10k restore; a 32 MiB backup and restore. Manifest: the permissions of the EAS APK (read on the desktop with the Phase 8 script, but only an EAS build produces the APK).
