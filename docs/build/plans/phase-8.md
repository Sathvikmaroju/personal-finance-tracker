# Phase 8 "Accessibility, security, performance" Implementation Plan

> Drafted 2026-12-30 by the planner (architect, opus), after two adversarial passes by the planner (see the end). **Revision 1 (2026-12-30)** handles two adversarial reviews (feasibility, sonnet, against SDK 58 and the code; data safety, opus), both "changes needed", and their re-checks ("Adversarial pass 2"). **Approved 2026-12-30 by the main thread** under the owner's authorisation (PROGRESS "Owner instruction (2026-12-27)" and "(2026-12-28)": build through Phase 10, browser check and Opus senior review at each close). **Unlike earlier phases, eight owner questions (OQ8-1 to OQ8-7 and OQ8-12) need an explicit owner answer and are never taken by default** (marked EXPLICIT below). Work that no owner question blocks (Groups A-J) can start at once. No merge to `main`.

> **Revision 1 (2026-12-30):** a safety review (S1-S11) and a feasibility review (F1-F11) both returned CHANGES NEEDED. The planner re-checked every finding in the code before applying it, and found three items that had already shipped. See "Adversarial pass 2 (reviews)" at the end. The count goes from 49 tasks in 14 groups to 58 tasks in 16 groups (A to P), plus R1-R4 on a GO. New EXPLICIT question: OQ8-12.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. UI tasks also follow the phased frontend flow in "UI flow" below.

**Goal:** Meet the non-functional bar as a gate. Doc 28 Phase 8 "Done when" (L77): F-03 is completable by screen reader, every chart has a table alternative, and add and save latency meets budget at 10k. This phase turns every doc 19 rule and every Group K and L test into a labelled, automated check where Jest can see it and a written phone check where it cannot; fixes what the checks find; closes the Phase 7 senior-review items M1-M3 and L4-L6; sanitises and bounds the diagnostics log and lets the person read and export it (S-45, if the owner agrees); removes the networking permission from the release manifest; measures every doc 21 budget at 1k-100k on a benchmark suite and pulls the over-budget reads back under it with a measured before and after; builds app lock (F-34, S-41, S-46) if the owner agrees; and decides the rollup cache by evidence (T-128 holds either way).

**Architecture:** The same four layers under `code/src/` (doc 25 §11). Phase 8 verifies more than it introduces (doc 28 L78). New code: an app-lock policy in `domain/appLock.ts` (pure), `AppLockService` in `application/` over two ports (`LockPort` for the phone's own authentication, `ScreenGuardPort` for the secure window flag) with one Expo adapter each; a `DiagnosticsService` over the existing `diagnostics_log` with a guard and a retention rule in its repository; an in-memory timing ring in `app/perf/marks.ts` so a release build can show its own add-sheet, save and cold-start times on the phone; a benchmark suite beside the existing perf gates; and, only on an owner GO, a rollup cache whose rows are carried forward after each commit in the write queue, never inside the Writer's transaction (PL8-3).

**Tech Stack:** As Phase 7 (`docs/build/plans/phase-7.md` header): Expo SDK 58 (`expo ~58.1.5`), React Native 0.88.2, React 19.3.0, TypeScript ~6.0.3 strict, Jest ~30.5.2 with `jest-expo ~58.0.18`, `@testing-library/react-native` ^14.1.0, `expo-sqlite ~58.0.20`, `expo-file-system ~58.0.18`, Node 22 `node:sqlite` in Jest, React Navigation. **Possible new dependencies, each behind an EXPLICIT owner gate:** `expo-local-authentication ~58.0.3` (gate P8-LOCK) and `expo-screen-capture ~58.0.6` (gate P8-SECURE), both listed in `node_modules/expo/bundledNativeModules.json:62, 80`; `expo-haptics ~58.0.8` (`:51`, OQ8-6, default no); `eslint` with `eslint-plugin-react-hooks` (OQ8-7, default no). No `@shopify/flash-list`, no `expo-intent-launcher` (RN core `Linking.sendIntent` is enough, PL8-20). The worker reads the SDK 58 docs of each installed package (`.d.ts` files and Android sources in `node_modules`) before any call, and the main thread adds a package only with `npx expo install <pkg>` after the owner says yes (the install needs the network; the app never does).

**Spec:** `docs/engineering/28_Implementation_Plan.md` Phase 8, read with shared doc 19 (all); engineering docs 20 (all), 21 (all), 15 (§4-§9), 22 (Groups J, K, L), 23 (D-14), 25 (§11, §12), 30 (§11-§19), 31 (rows 1.6, 4.7, 5.x, 6.x, 7.x, 8.x, 14.5), 03 (§10, §11); shared docs 10 (F-03, F-26), 11 (S-41, S-45, S-46, "Lock now"); design doc 30 (P0-17, P1-47), design doc 32 (D-02, D-04, D-11 revised, D-30a, D-30b, D-10a, P0-17a, BD-17, BD-25 to BD-28, BD-33, BD-42, BD-43, BD-46), design doc 33 (FX-02, FX-16, FX-25, FX-26, FX-36, FX-38); the prototype (940-952, 1253, 2215-2236, 3683, 3994-4018). The inventory `docs/build/plans/phase-8-inventory.md` lists every source line read and the planner's seven corrections at its top.

## Decided

The planner settles these from the sources, or picks the simplest design that meets them. Task 44 logs each in design doc 32 as "PL8-n".

| ID | Question | Decision | Used in |
|---|---|---|---|
| PL8-1 | How much does Phase 8 build? | It verifies first (doc 28 L78). Each Group K and L test and each doc 19 §13 row becomes a labelled check. A fix lands only where a check fails, and it starts with that failing check (F4). | all |
| PL8-2 | The rollup cache without a GO | Not built (OQ8-4 default). T-128 still runs (Task 4): every report output over every built dataset is identical after `DELETE FROM monthly_rollups` and after the table is filled with wrong rows at the current `canonical_version`. Scan rule ROLLUP keeps the name `monthly_rollups` in `data/schema/v1.ts`, `data/dump.ts`, `data/migrations/runner.ts` and (on GO) `data/repositories/rollupRepository.ts`. | 1, 4 |
| PL8-3 | The rollup cache with a GO (only then) | Rows keyed as doc 15 §4 (`canonical_version`, `period_start`, `scope`, `scope_id`; `period_start` already encodes `month_start_day`). After each commit, inside the write queue and outside the Writer's transaction, unchanged months are copied forward to the new version and the touched months are rebuilt from a bounded read and summed in `domain/`. Any failure there only leaves a miss; a miss reads the rows directly. Scope: the history months that `spendComparison` and `limits.overview` read ('all' and 'category'). Restore, import, erase and migration empty the table; rows of older versions are deleted after each carry-forward. The Writer, its `total_changes()` check and the save path do not change. Group R. | R1-R4 |
| PL8-4 | The benchmark suite and the CI gate | `perf/benchmark.perf.ts` under its own config, `npm run perf:bench`, not in `npm run check`. It records every doc 21 §2 row that Node can reach, at 1k and 10k always and 50k and 100k when `BENCH_LARGE=1`, and **fails only on a correctness check** (no ledger finding; manifest totals hold) at every size (doc 31 7.7). The CI regression gate for add-sheet open and save stays the deterministic read and cell counts in `perf/addFlow.perf.tsx`: a change is a re-pin on purpose. Doc 21 §8's ">10% on reference hardware" cannot run in CI (no reference hardware; desktop p95 varied 37-221 ms under load, PROGRESS L268); logged as a conflict. | 2, 32 |
| PL8-5 | How the owner reads release-build timings | An in-memory ring of the last 50 values per label (`add_sheet_open_ms`, `save_ms`, `cold_start_ms`) in every build; the Metro line stays dev-only; nothing is written to disk. S-45 shows the p50 and p95 (OQ8-5). `cold_start_ms` runs from the first line of `index.ts` to the first Home commit, so it misses the native process start (doc 21 §4 row 1); disclosed on the phone-check sheet. Without S-45, the phone reads Expo Go dev marks only (upper bounds). | 33, 34, 41 |
| PL8-6 | The startup ledger check | Reads every column `mapTransactionRow` validates (`kind`, `amount_paise`, `essential`, `repeating`, `exclude_from_typical`) and every field of the structural `LedgerRow` type that `checkRows`, `checkLedger`, `balanceOf` and `checkBalanceCheckLinks` read (Task 6a), through a validating lean decoder. It skips only unvalidated pass-through columns, instead of decoding every column (`startupChecks.ts:174-175`). `checkDatabase` also checks restore staging and migrations, so their suites run unchanged. An equivalence test proves the same findings as the full decode over every built dataset and every corruption fixture, plus new `exclude_from_typical` and `essential` fixtures. If the measured saving at 10k is under 10%, the change is dropped. Doc 21 §3 "do not optimise yet" yields to doc 21 §4's 150 ms at 10k (267 ms measured, PROGRESS L264), because no check is skipped. | 6a, 6b |
| PL8-7 | Portability batching (M3) against doc 30 §17 | Multi-row INSERTs inside the same single transaction, at most **999 bound parameters** a statement, so `floor(999 / columns)` rows a statement and `ceil(rows / floor(999 / columns))` statements a table. The limit is safe on every SQLite build; the Android or bundled limit is not assumed. Rowid order is kept (PL7-17). Atomicity is unchanged, so doc 21 §2's budget wins over "do not optimise portability". The WAL truncate reuses the `busy`-row pattern of `removeErasedPages` (`bulkWrite.ts:224-236`). | 7 |
| PL8-8 | Diagnostics guard | `diagnosticsRepository.log` checks each field on its own. `rule` must match `^[A-Za-z][A-Za-z0-9_.:-]{0,39}$` with no run of 4 or more digits except a `v` version suffix; a failing rule is replaced by `diag_rejected`. `record_id` must be null, a UUID, a system ID, or `'1'` (the singleton rows of `preferences` and `app_meta`); a failing one is set to null. `table_name` must be null or a schema table; a failing one is set to null. The other fields of the row stay. `log` never throws on a failure path. The checks are tested against every `rule`, `table_name` and `record_id` value the five writers produce today (Task 3 lists them). | 3 |
| PL8-9 | Diagnostics retention | Keep the newest 500 rows and every row whose `rule` starts with `migration_failed_` (PL7-15). Pruned once at startup, after the startup checks pass, in its own statement; a failure is ignored and never blocks startup. No `canonical_version` bump (the log is not canonical data). | 3, 41 |
| PL8-10 | Toast announcements | `ToastHost.show` calls `AccessibilityInfo.announceForAccessibility` with the toast text, plus ". Undo" for an Undo toast. That suffix is new spoken copy, so it is a G8 draft and Task 8 is held for G8. The assertive live region on the toast goes, so TalkBack does not speak it twice. Timers are unchanged (D-02, doc 19 §1). | 8 |
| PL8-11 | Reduce motion | One hook, `useReduceMotion()`, with a `reduceMotionChanged` listener. `BottomSheet` opens and closes instantly when it is on; the stack navigator uses `animation: 'none'`. No other motion exists (only `BottomSheet.tsx` and `RootNavigator.tsx` animate; grep). | 17 |
| PL8-12 | Hardware-keyboard amount entry | A `TextInput` with `showSoftInputOnFocus={false}` and `caretHidden` replaces the amount line's outer `View` (brief C-04; prototype `inputMode="none"`, 602). Its value is the model's raw entry text. `onChangeText` compares new and old text: one allowed character added at the end dispatches `{ type: 'key', key }`, the last character removed dispatches Backspace, and any other change is ignored (the controlled value snaps back). `onSubmitEditing` saves when Save is enabled. Android `onKeyPress` is not used, because it fires for soft keyboards only (inventory correction 10). The keypad is unchanged and stays the main route. The input keeps the amount line's spoken label and live region. | 15 |
| PL8-13 | Date-grid touch size at 360 dp | Each day cell's touch area is 48 dp (sheet padding 12 dp: 336 / 7 = 48); the visible day disc is 40 dp, so visuals stand 8 dp apart. Doc 19 §1's "8 dp separation" is read as visual separation for a 7-column grid; logged (7 × 48 + 6 × 8 = 384 > 360). Shown to the owner in the brief. | 22 |
| PL8-14 | Target-size rule | Every rendered pressable declares `minHeight` or `height` ≥ 48 after `StyleSheet.flatten`, or sits on an allowlist with a reason (for example a full-width row whose height comes from 48 dp content). | 22 |
| PL8-15 | Text-scale rule (T-130) | In the rendered tree: no `numberOfLines`, `ellipsizeMode` or `adjustsFontSizeToFit` on a `Text` that holds "₹" or "Amount hidden"; `maxFontSizeMultiplier` below 2 only on the hero allowlist (OQ8-8); at font scale 2 the stacked row layouts are chosen. Jest does no layout, so the rest is the browser and the phone. | 24 |
| PL8-16 | App-lock structure | `domain/appLock.ts`: `shouldLock({ enabled, coldStart, leftAt, now, delaySeconds, suspended })`, pure. `AppLockService`: `status()`, `enable()` (checks the phone's lock level; `none` refuses with `no_device_lock`; one phone prompt; writes `app_lock_enabled = 1`), `disable()` (one phone prompt), `setDelay(s)`, `lockNow()`, `unlock()`, `onAppState(state, now)`, `suspendWhile(p)`. Preferences are written through `writer.run` like `setHideAll` (`preferencesService.ts:26-31`), so they bump `canonical_version`. `lockNow`, `unlock` and every AppState change write nothing. Lock state lives in memory; a cold start with the lock on always starts locked. | 31a, 31b, 35, 36, 39 |
| PL8-17 | System screens the app opens | While a phone prompt, a file or folder picker, or the security-settings screen that the app itself opened is pending, the app does not count as left (`suspendWhile`). Otherwise "Immediately" would re-lock on return from the PIN screen and loop, and would lock in the middle of a backup (OQ8-11). The suspension is bounded: an absence longer than 30 s locks on return even while suspended, so a pending prompt cannot hold the lock open. | 31b, 35 |
| PL8-18 | What the lock covers | Every window. `LockGate` puts an opaque lock screen over the main window, and the children get no touch and no accessibility (FX-36). Each `BottomSheet` is its own `Modal` window (inventory correction 8), so `LockContext` makes every `BottomSheet` pass `visible={visible && !locked}` to its `Modal`, without calling `onRequestClose` and without running its close effects. The `Modal` renders nothing while hidden, so the sheet comes back after unlock with the state held above `BottomSheet`; state inside its children resets. The gate renders before Home, the recovery screen and the newer-version screen. If the preferences cannot be read (recovery), the gate fails closed when the phone has a lock set, because recovery can save readable data as CSV. | 36, 41 |
| PL8-19 | The blank app switcher | While app lock is on, the secure window flag is set from startup (Android takes the recents picture at pause, so setting it on background is too late); it is cleared when the lock is turned off. Side effect: no screenshots or screen recordings of the app while app lock is on (OQ8-2). | 31b, 35 |
| PL8-20 | "Open the phone's security settings" | React Native core `Linking.sendIntent('android.settings.SECURITY_SETTINGS')` inside the lock adapter; no new package. Scan rule NET bans `Linking.openURL`/`openURL(` (a browser is a network path). | 1, 35 |
| PL8-21 | The release manifest | `app.json` `expo.android.blockedPermissions`: `android.permission.INTERNET`, `ACCESS_NETWORK_STATE`, `READ_EXTERNAL_STORAGE`, `WRITE_EXTERNAL_STORAGE`, `SYSTEM_ALERT_WINDOW`, `VIBRATE` (unless OQ8-6), each as `android.permission.<NAME>`. The key exists in the installed config types (`@expo/config-types/build/ExpoConfig.d.ts:555`: "Not available in Expo Go"). Verified only on an EAS APK with `npm run apk:perms` (Task 23). | 23, 28 |
| PL8-22 | Parameterised SQL (doc 31 8.5) | Scan rule SQL-PARAM: every `${…}` inside a SQL template literal under `src/data` is one of an allowlist of expressions (schema identifier constants and placeholder builders). The allowlist sits in `scan.js` with one comment per entry. | 27 |
| PL8-23 | No shadow copies (doc 20 §2) | Scan rule SHADOW bans `AsyncStorage`, `SecureStore`, `localStorage`, `sessionStorage` and `MMKV` in `src`. | 1 |
| PL8-24 | List memory (doc 21 §5) | `FlatList` virtualisation stays; the three-page cap is not built (the row data at 5,000 rows is small; inferred). T-142 (P1) at 50k needs a phone profiler; deferred and logged as an exception. | 44 |
| PL8-25 | Report reads (Phase 4 M3) | Phase 4 M2 already shipped (`cb18ae1`; inventory correction 11). History for `spendComparison` reads the lean figure rows newest first and stops after 3 qualifying months. Results are identical (existing report tests unchanged). Row and cell counts are asserted, not statement counts. `perf/reports.perf.tsx` and `PINNED_HOME` (`perf/addFlow.perf.tsx:84`) are re-pinned on purpose. The Phase 5 bill-state re-anchor runs only if the after-table still shows Home or a transaction detail over budget at 10k (Task 30). | 9, 30 |
| PL8-26 | T-80 | Stays in Phase 9 (doc 28 L83-85), although `phase-2.md:1242` named Phase 8. | — |
| PL8-27 | F-03 by screen reader | Two checks, both required (doc 19 §13): an RNTL script that uses only accessible queries (`getByRole`, `getByLabelText`) and asserts the save announcement, and a written TalkBack script for the phone (close log). | 26 |
| PL8-28 | Spoken numbers (doc 19 §9) | A phone check first. If TalkBack does not say "one lakh" for "₹1,00,000.00" with the owner's speech engine, a spoken-form formatter becomes a follow-up task with owner copy. | close |
| PL8-29 | The diagnostics export | Plain text: a header line (app version, schema version, export time, database size), then one line per row with its five fields, then the timing p50 and p95. Written through `FilePort.writeTextVerified` to a picked folder. It holds no amount, name or note by construction (PL8-8). Never masked (D-05d). | 33, 40 |
| PL8-30 | A no-change edit | When every user field of an edit equals the stored row, the service returns `ok` with `changed: false` before the Writer, at any time and not only in the same second. No write, no `canonical_version` bump, no diagnostics row, no "Saved" or Undo toast, the Undo slot untouched; the edit sheet closes. Today a no-change edit in a later second writes a new `updated_at` and offers Undo (inferred from `writer.ts:272`), so this goes under "REVIEW WHEN AWAKE". | 21 |
| PL8-31 | Lock settings on restore, and a lost phone lock (OQ8-12 default) | `app_lock_enabled` and `lock_delay_seconds` are device facts. A restore keeps the device's values, as it keeps `last_backup_at` (`bulkWrite.ts:170`), and `portableDump` blanks them (`dump.ts:68`). The backup format does not change. CSV import and erase do not touch them (Task 31c tests this). After a restore, an import, an erase, a recovery reload and "Start again", `AppLockService.refresh()` re-reads the status. At start and on each foreground, if the lock is on and `level()` is `'none'`, the app opens, turns the lock off through the Writer and shows the G8 notice once. | 31b, 31c, 36, 41 |
| PL8-32 | Sheet focus and Escape | Focus keeps the existing `setTimeout(0)` and `sendAccessibilityEvent(..., 'focus')` path (`BottomSheet.tsx:107-108`). `onShow` is not used, because the Jest `Modal` mock never calls it, so no test could see it. The phone check decides whether TalkBack lands on the title; a failure becomes a follow-up task. Escape already closes a `Modal` natively, so nothing is added. | 11 |

## Owner questions

**EXPLICIT** means the main thread must not take the default: it skips the blocked tasks, logs the question under "Awaiting owner" in PROGRESS.md, and continues with independent tasks (PROGRESS L260 overnight rule). The others may be taken by default and go under "REVIEW WHEN AWAKE".

| ID | Question | Recommended default | Blocks |
|---|---|---|---|
| OQ8-1 (gate P8-LOCK) **EXPLICIT** | Build app lock (F-34, P1) now, as doc 28 Phase 8 lists, with the new package **`expo-local-authentication ~58.0.3`**? It is in the SDK 58 bundle (`bundledNativeModules.json:62`) and works in Expo Go. It uses the phone's own biometric prompt with the PIN fallback and needs no network (Likely; the worker confirms in its Android sources). It adds the normal permissions `USE_BIOMETRIC` and `USE_FINGERPRINT` (Likely), which Android grants at install with no prompt. Doc 31 1.6: a P1 feature ships complete or not at all. | Yes. If no: no Settings row, no screen, no code (doc 31 1.6); doc 20 §1's "casual access" row stays uncontrolled, logged. | 31a, 31b, 35, 36, 39 and parts of 41, 42 |
| OQ8-2 (gate P8-SECURE) **EXPLICIT** | Add **`expo-screen-capture ~58.0.6`** (`bundledNativeModules.json:80`; works in Expo Go; no network, Likely) for the blank app switcher (S-41 "Hides the app in recent apps"; doc 20 §1, §4)? It sets Android's secure window flag, which **also blocks screenshots and screen recordings of the app while app lock is on** (PL8-19). The worker records any permission its manifest adds; Task 28 blocks extras. | Yes, only while app lock is on. If no: the lock ships without that row and its sentence, and the owner approves the changed S-41 copy. | 35 (screen-guard half), 39 copy |
| OQ8-3 (gate G8) **EXPLICIT** | Approve the Phase 8 copy batch in `docs/build/design/phase-8-ui-brief.md` (Task 5): the "phone has no lock" sentence and its button, the turn-on step buttons, the turn-off prompt, the lockout message, the S-45 screen and its export lines, the M1 "too large" refusal, the About "no deletion request" line (doc 20 §7), the refund-sheet account line fix, the ". Undo" toast suffix (PL8-10), the "lock turned off because this phone has no screen lock" notice (OQ8-12), and the date-grid and boundary-token look. Owner memory: new wording needs the owner; the main thread does not approve it (unlike G5 and G7). | Approve the drafts as written. | 8, 34, 36 (lockout line, lock-off notice), 37, 38a-d, 39, 40 |
| OQ8-4 (cache) **EXPLICIT** | Build the persisted rollup cache now? | **No-go for P0.** Doc 15 §8 makes it optional at 10k or below; as specified it is stale after every save (inventory correction 3), so it cannot help the over-budget post-save read; its equivalence risk is high (refund netting, archived-only rows, Must-pay by category). T-128 holds either way (PL8-2). GO trigger: Phase 6 builds R-04 or R-05 (doc 15 §8; R-05 is tied to G-30, which this does not decide), or the phone shows a P0 report over budget at 10k after Tasks 9 and 30. If GO: Group R (PL8-3). | R1-R4 |
| OQ8-5 **EXPLICIT** | Build S-45 Diagnostics (P2 in doc 11) now? Doc 31 14.5 (Blocking) and doc 20 §8 require a sanitised log the person can read and export, and PL8-5 needs a place to show release-build timings. New screen and new copy. | Yes, minimal: the log rows, database size, timings, "Export as text". | 32, 33, 40 and parts of 39, 41, 42 |
| OQ8-6 **EXPLICIT** (package) | Keypad haptics with `expo-haptics ~58.0.8` (`bundledNativeModules.json:51`), which needs the `VIBRATE` permission (`phase-2.md:1241`)? | No; Phase 9 polish if wanted. `VIBRATE` stays blocked (PL8-21). | nothing |
| OQ8-7 **EXPLICIT** (package) | Add `eslint` and `eslint-plugin-react-hooks` as dev dependencies (PROGRESS L264)? | Not in Phase 8: doc 28 Phase 8 does not list it, and a lint setup with its fixes is its own task. Revisit in Phase 9. | nothing |
| OQ8-12 **EXPLICIT** (only if OQ8-1 is yes) | When a backup is restored, should this phone keep its own app-lock setting instead of taking the one in the backup? And if the lock is on but the phone no longer has a screen lock, should the app open, turn the lock off and say so once? Today a restore copies every preference (`bulkWrite.ts:170-173`), so a backup with the lock on, restored onto a phone with no screen lock, would lock the person out for ever, and a backup with the lock off would turn it off without a word (inventory correction 9). | Yes to both (PL8-31). The notice is a G8 draft. | 31c, the lock-off branch of 31b, 36, 41 |
| OQ8-8 | The nine hero figures cap text scaling at 1.5x and calendar days at 1.4x (inventory correction 5); doc 19 §2 says 200% for all text. | Keep the caps and log EX-16: Android 14 and later already scale large text less than small text (the owner's phone is Android 14+, BD-43), and a hero at 80 sp would split one figure over three lines. Every other amount scales to 200%. | 24, 44 |
| OQ8-9 | Interactive boundaries fail 3:1 in all 16 pairs (inventory correction 7). | Add one token, `borderStrong`, at ≥ 3:1 on `surface` and `bg` in every pair, used only on text-input borders, unselected chips and the selected segment indicator (D-04 outranks the prototype). Cards and dividers keep `border`. The brief shows it. | 38 |
| OQ8-10 (review only) | One EAS build at the phase close (1 of the 15 free builds, BD-42), the owner runs it: needed for `blockedPermissions` (not in Expo Go), the APK permission audit, the secure flag and release timings. | One build at the close, when the owner asks. | close step 8 |
| OQ8-11 | App-opened system screens (phone prompt, file picker, security settings) do not count as leaving the app (PL8-17). | Yes. | 31b |

**Undecided gaps.** None is decided. G-30 is named in OQ8-4 only as context; G-60 stays as stored (the audit covers the 16 stored pairs); G-38, G-40 and G-41 are not touched. Any other G-xx a task meets: stop, log it, skip the task.

## Spec conflicts found while planning

Task 44 logs each in design doc 32 (or `Requirements_Exceptions.md` where marked). Inventory §8 lists the sources.

1. **F-34 P1 vs doc 28 Phase 8** (OQ8-1).
2. **S-45 P2 vs doc 31 14.5 Blocking** (OQ8-5).
3. **Rollups optional at 10k vs doc 28 scope**, and stale after every save (OQ8-4, PL8-2, PL8-3).
4. **Doc 30 §17 "do not optimise portability" vs doc 21 §2 and M3** (PL8-7).
5. **Doc 21 §8 >10% wall-clock gate vs no reference hardware in CI** (PL8-4).
6. **Doc 19 §2 200% vs hero caps** (OQ8-8; **EX-16**).
7. **Doc 19 §3 interactive borders vs prototype tokens** (OQ8-9; D-04 wins).
8. **Doc 19 §1 8 dp separation vs a 7-column date grid at 360 dp** (PL8-13; **EX-17**).
9. **Doc 19 §6, §10 keyboard entry vs keypad-only amount; brief C-04 vs the code** (PL8-12).
10. **Doc 21 §5 three-page cap vs FlatList data growth** (PL8-24; **EX-18**).
11. **Doc 20 §8 no network permission vs the `expo-file-system` manifest** (PL8-21).
12. **Doc 20 §7 About line missing** (Task 37, G8).
13. **Doc 21 §3 vs §4 on startup checks** (PL8-6).
14. **T-80 phase** (PL8-26).
15. **Doc 20 §10 "biometrics requested at setup" vs an install-time permission** (inferred; Task 35 confirms; note in doc 20).
16. **Phase 6 not built** under doc 28's Phase 8 dependency: Group K covers the built screens; the Phase 6 close re-runs it (Deferred).
17. **"View as table" on each chart vs ND4-7** (note only; Phase 4 decided).

## Global Constraints

- **Design brief wins over task text for UI:** `docs/build/design/phase-2-ui-brief.md`, the Phase 3, 4, 5 and 7 addenda, and the Phase 8 addendum `docs/build/design/phase-8-ui-brief.md` (Task 5) once gate G8 passes.
- **Scope:** doc 28 Phase 8 plus the carried items. No loan or lending data, copy or rows (D-03c, EX-07, L-07). No PDF (BD-06). No Preferences screen (G-60). No widget (Phase 9). No T-80 (Phase 9).
- **Boundaries** (doc 25 §12; `npm run check` enforces B-SQL, B-DOMAIN, B-APP-DATA, B-FORMAT, B-NODE, B-FIXTURES, B-FILES, B-SQLFILE, NET, NET-PKG, SQL-AGG, REPORT-ARITH, SRC-CHARS, and the new SHADOW, ROLLUP, B-LOCK and SQL-PARAM): no financial arithmetic outside `domain/` (cache sums too) · no SQL outside `data/` · no platform type in `domain/` (`appLock.ts` takes plain numbers) · `app/` never imports `data/` · money formatted only in `src/app/format/` · no derived value persisted except the discardable cache (GO only) · no networking API, no `Linking.openURL` · every write path re-asserts the invariants: lock preferences through `writer.run`; diagnostics writes are not canonical and bypass the Writer as today.
- **Accessibility tests** assert roles, labels, states, focus targets and announcements, never pixel values, hex colours or class strings. A layout rule reads declared style values (minHeight, numberOfLines) from the rendered tree, never measured pixels.
- **Performance work** records a before and an after on the existing harness (`npm run perf`, `npm run perf:portability`) and on the benchmark (`npm run perf:bench`), in the task log, on a quiet machine where possible (state the load). A changed read count is re-pinned on purpose with old and new values. Results must stay identical: the existing tests of the touched reads pass unchanged.
- **Money:** branded integer paise; every operation asserts `Number.isSafeInteger`.
- **Write budget:** the add-flow pins in `perf/addFlow.perf.tsx` must not move, except in Task 9 (`PINNED_HOME`, fewer rows and cells) and Task 13 (fewer reads), each re-pinned on purpose with old and new values.
- **Source precedence** (`.claude/CLAUDE.md`): design doc 32 > design doc 33 > design doc 30 §9 > the prototype > the spec.
- **Copy:** prototype lines first (S-41 and the lock screen have them); every other new line comes from the approved Phase 8 brief. A task that needs a line not yet approved builds and tests behind the error id, stages the work, and the main thread holds the commit until G8 passes (owner memory "New copy needs owner approval").
- **Visual tokens:** colours through `useTheme()`; targets ≥ 48 dp; the critical colour keeps ≥ 4.5:1 in 16 pairs.
- **Screen states:** every new screen renders FirstUse, Empty, Partial, Complete, Loading (skeleton after 300 ms) and Error with Retry through `ScreenState` (T-70).
- **Real data:** the owner's phone holds real data. **No schema change** (inventory §9).
- **Dependencies:** only the packages an EXPLICIT owner answer approves. Never `expo-updates`, `expo-dev-client`, `expo-constants`, `expo-sharing`, `expo-network`, analytics, crash reporting, ads or a network package. No native module, no custom dev client.
- **Test data and helpers:** seed `pf-tracker-v1`, anchor `2026-08-16`, `testClock(ANCHOR_TIMESTAMP)`, `seededIdGenerator(...)`, `loadDataset`, `loadD14`, the dataset registry, `countingExecutor`, `stableJson`. A test that opens `node:sqlite` starts with `/** @jest-environment node */`. Expected values are literals or come from an independent manifest.
- **Shared files owned by the main thread:** `src/domain/errors.ts` (after G8), `docs/build/PROGRESS.md`, `src/app/navigation/routes.ts` and the navigators, `src/application/createServices.ts` and `deviceServices.ts`, `src/app/ServicesContext.tsx`, `code/App.tsx`, `code/index.ts`, `code/scripts/scan.js`, `code/package.json`, the lock file, `code/app.json`, design doc 32 and `Requirements_Exceptions.md`. Agents never edit these.
- **Git:** branch `feat/app-build`. Standing approval (docs/build/README.md "Task end"): commit and push once `npm run check` is green and the reviewers approve. Ask the owner first for a package (P8-LOCK, P8-SECURE, OQ8-6, OQ8-7), new copy (G8), an unresolved review finding, the EAS build, a schema change, merging to `main`, or anything irreversible. Subagents never commit or push.
- **Tracker** (docs/build/README.md): write ahead (`[~]`) before each step; `[x]` with fresh command output after.
- **Agents:** at most **4 agents at once, reviewers included**; an inline task counts as one. A dispatched task touches **at most 3 source files** (tests and task logs excluded); a task that finds more splits itself and says so. Dispatched workers run in their own git worktree (docs/build/README.md "Worktree agents", rules 1-4, including the node_modules junction rule); the main thread applies each diff in task order and runs C1 on the result.

### Close-out steps (referenced by every task as C0-C4)

- **C0 (first step):** copy `docs/build/tasks/_TEMPLATE.md` to `docs/build/tasks/P8-Tnn.md` (`P8-T16a` and so on). Fill Goal, Done when, Files, Mode. Mark it `[~]`. The main thread sets Task, Status `[~]` and Next action in PROGRESS.md. Before Task 1, the main thread replaces the "Phase 7 tasks" checklist with a "Phase 8 tasks" checklist (the titles below), sets the Phases table row 8 to "in progress", and logs OQ8-1 to OQ8-7 and OQ8-12 under "Awaiting owner".
- **C1:** in `code/`, run `npm run check` (scans, typecheck, tests, perf gate). Expected: exit 0. Quote `Tests: N passed, N total`, the perf count and the exit code in the task log. Performance tasks also quote their before and after tables.
- **C2:** mark the steps `[x]` in the task log with the evidence. The main thread marks the task `[x]` in PROGRESS.md, adds a "Last verified state" line and sets Next action.
- **C3:** `git add` exactly the task's files plus its task log. Dispatch the reviewers with the diff. Normal risk: one combined reviewer (sonnet, high). High risk: a spec reviewer and a quality reviewer as separate agents; the spec reviewer is **opus, high** for Tasks 6b, 7, 10a, 13, 31b, 31c, 35, 36, 41 and R2 (reason: each can lose or expose data: startup integrity, restore, the Writer, or the lock that guards the figures). Every reviewer checks "no SQL outside `data/`, no amount, name or note in a log, every write in one transaction, no new copy outside the approved brief" by reading the diff.
- **C4:** on a green C1 and reviewer approval, the main thread runs `git commit -m "<message>" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"` and `git push`, and records the hash in the task log. If any "ask the owner" condition holds, it writes the proposed message under "Awaiting owner" in PROGRESS.md and stops instead.

### UI flow (global rule F9, for Tasks 5, 15, 22, 24, 36-40, 43)

1. **Decide:** Task 5 writes the addendum with the `ui-ux-pro-max` skill. The prototype is the aesthetic authority (D-29) for S-41 and the lock screen; the addendum maps them and drafts every line that has no source.
2. **Build:** each screen task reads the briefs and uses the `frontend-design` skill. It never re-decides direction.
3. **Polish:** Task 43 reviews every Phase 8 screen with `design-taste-frontend` (app-screen mode).
4. **Verify:** RNTL tests in every task; the browser check at the phase close; the owner's phone for the items in "Phone checks".

## Review Focus

1. **Nothing gets weaker.** The startup check finds exactly what it found before (Tasks 6a, 6b), on live data, restore staging and migrations; the restore stays one transaction with every check (Tasks 7, 10a, 31c); the Writer's assertions and change count are untouched (Task 13 reads fewer rows, checks the same rows).
2. **The lock hides everything, always, and never traps the person.** Cold start, recovery and newer-version screens are behind it; no open sheet shows or speaks over it; nothing behind it is reachable; a restore or a lost phone lock can never lock the person out; no re-lock loop after the PIN screen or a picker; no PIN stored (Tasks 31b, 35, 36, 41).
3. **The log stays clean and small.** No amount, name or note in any log row or console line; the table stays bounded; `migration_failed_` markers survive (Tasks 3, 19).
4. **Every budget claim has a measurement.** Before and after on the same harness; phone-only claims are marked as such.
5. **No network path.** No networking permission in the release manifest; no `openURL`; no new package with a network role (Tasks 1, 23, 28).
6. **Screen-reader parity.** F-03 by accessible queries only, with the save announcement and Undo; every chart's table; Money available and Owed apart (Tasks 8, 25, 26).

## File map

New files (tests beside them in `__tests__/`):

```
code/perf/benchmark.perf.ts                    Task 2    doc 21 §2 rows at 1k-100k; correctness gate only
code/jest.bench.config.js                      Task 2
code/src/__tests__/cacheEquivalence.test.ts    Task 4    T-128
code/src/testfixtures/reportSnapshot.ts        Task 4    every report output of a service tree, as stable JSON
docs/build/design/phase-8-ui-brief.md          Task 5    gate G8
code/src/app/screens/add/AmountField.tsx       Task 15
code/src/app/useReduceMotion.ts                Task 17
code/src/__tests__/sanitisation.test.ts        Task 19   T-129
code/src/testfixtures/a11yTree.ts              Task 22   the snapshot helper, moved out of a11y.test.tsx
code/src/testfixtures/a11ySweep.ts             Task 22   the sweep's screen and sheet setups, exported
code/scripts/permissions.js                    Task 23   BLOCKED and NEVER permission lists
code/src/app/__tests__/targets.test.tsx        Task 22
code/scripts/apk-perms.js                      Task 23
code/src/app/__tests__/textScale.test.tsx      Task 24   T-130
code/src/app/__tests__/groupK.test.tsx         Task 25   T-132, T-133, T-135 (labelled)
code/src/__tests__/f03ScreenReader.test.tsx    Task 26   T-134
code/src/application/lock/lockPort.ts          Task 31a  LockPort, ScreenGuardPort (types)
code/src/domain/appLock.ts                     Task 31b
code/src/application/appLockService.ts         Task 31b
code/src/testfixtures/fakeLock.ts              Task 31b
code/src/application/diagnosticsService.ts     Task 33
code/src/application/lock/expoLockPort.ts      Task 35   (gate P8-LOCK)
code/src/application/lock/expoScreenGuard.ts   Task 35   (gate P8-SECURE)
code/src/application/lock/webLockPort.ts       Task 35   (test tool: always "no lock")
code/src/app/lock/LockContext.tsx              Task 41a
code/src/app/lock/LockGate.tsx, LockScreen.tsx Task 36
code/perfStart.ts                              Task 41   cold-start time, first import of index.ts
code/src/app/screens/settings/AppLockScreen.tsx, TurnOnLockScreen.tsx   Task 39
code/src/app/screens/settings/DiagnosticsScreen.tsx                     Task 40
(GO only) code/src/domain/metrics/rollups.ts, code/src/data/repositories/rollupRepository.ts   Tasks R1, R2
```

Changed: `data/startupChecks.ts`, `data/repositories/transactionRepository.ts` (Task 6b); `domain/invariants.ts`, `balance.ts`, `balanceCheck.ts` (Task 6a); `data/portability/snapshot.ts`, `bulkWrite.ts`, `data/writer.ts` (Task 7); `app/components/ToastHost.tsx` (Task 8); `application/reportService.ts`, `perf/reports.perf.tsx`, `perf/addFlow.perf.tsx` (Task 9); `data/dump.ts`, `bulkWrite.ts` (Tasks 10a, 31c); `application/backupService.ts`, `csvService.ts` (Tasks 10b, 34); `app/components/BottomSheet.tsx` (Tasks 11, 17, 36); `Button.tsx` (Tasks 12, 38a); `application/categoryService.ts`, `data/writer.ts` (Task 13); `application/recoveryService.ts`, `files/expoFilePort.ts` (Task 14); `screens/add/AddSheet.tsx` (Tasks 15, 20, 16f); `viewmodels/addSheetModel.ts` (Task 20); the sheets and their openers (Tasks 16a-f); error lines (Tasks 18a-b); `MonthGrid.tsx`, `DateSheet.tsx`, `ChipGroup.tsx` (Task 22); `data/repositories/diagnosticsRepository.ts` (Tasks 3, 33); `app/perf/marks.ts` (Task 32); `domain/entities.ts`, `data/repositories/preferencesRepository.ts` (Task 31a); `theme/tokens.ts`, `TextField.tsx` and the control files from 38a's list (Tasks 38a-d); `settings/SettingsScreen.tsx` (Tasks 16e, 39); `AboutScreen.tsx`, `QuickAccountSheet.tsx` (Task 37); main-thread files as listed above.

## Order and parallel groups

Groups run in letter order (Revision 1: 58 tasks in 16 groups, A to P, plus R1-R4 on a GO). All tasks in one group start together and share no file. A group has at most 4 tasks; an inline task counts as one. High-risk tasks get both reviews before the next group starts, and reviewers count toward the 4-agent limit, so a group of 4 dispatched tasks queues its reviewers.

**Groups A to J need no owner answer.** Groups K to P wait for the owner gates named on each task. If a gate is still closed when Group J ends, the main thread skips that task, logs it, and runs the next unblocked one. Group R runs only on an OQ8-4 GO, after Group J.

**Gate G8.** Tasks 8, 34, 36 (lockout line and lock-off notice), 37, 38a-d, 39 and 40 commit only after the owner approves the Task 5 brief and the main thread adds the approved messages to `errors.ts`.

| Group | Tasks | Why they can run together |
|---|---|---|
| A | 1 (inline) ∥ 2 ∥ 3 ∥ 4 | Scan rules vs benchmark files vs diagnostics repository vs a test-only harness |
| B | 5 (inline) ∥ 6a ∥ 7 ∥ 8 | Brief (doc only) vs domain signatures vs portability inserts (`snapshot.ts`, `bulkWrite.ts`, `writer.ts`) vs toast |
| C | 6b ∥ 10a ∥ 11 ∥ 12 | Startup read (after 6a) vs chunked restore compare (after 7: `bulkWrite.ts`) vs BottomSheet vs Button |
| D | 9 ∥ 14 ∥ 15 ∥ 16a | Report reads (after 6b: `transactionRepository.ts`) vs recovery and file port vs amount field (`AddSheet.tsx`) vs focus run a |
| E | 13 ∥ 17 (inline) ∥ 18a ∥ 19 | Batched reads (after 9 and 10a: `transactionRepository.ts`, `writer.ts`) vs reduce motion (after 11: `BottomSheet.tsx`) vs error glyphs run a vs log sweep |
| F | 16b ∥ 18b ∥ 20, then 21 | Focus run b vs error glyphs run b vs preset masking (after 15: `AddSheet.tsx`), then the no-op edit (after 13 and 20: both edit `AddSheet.tsx`, whose edit path is at L391) |
| G | 16c ∥ 16d ∥ 22 ∥ 10b | Focus runs c and d vs target sizes (after 18b: `DateSheet.tsx`) vs backup and CSV memory |
| H | 24 ∥ 25 ∥ 26 ∥ 16e | Text scale and Group K (after 22's fixtures) vs F-03 script (after 8, 15) vs focus run e |
| I | 23, then 28 (inline) ∥ 27 (inline) ∥ 16f | Permission list, then manifest (reads it) vs SQL-PARAM rule vs focus run f (after 20: `AddSheet.tsx`) |
| J | 29, then 30 (conditional) | Benchmark after-table (after 6b, 7, 9, 10a, 13), then the bill-state re-anchor only on evidence |
| R (GO only) | R1, then R2, then R3, then R4 | Each needs the one before |
| K | 31a (P8-LOCK) ∥ 31c (P8-LOCK, OQ8-12) ∥ 32 (OQ8-5) ∥ 33 (OQ8-5) | Lock preferences vs restore device facts (`bulkWrite.ts`, `dump.ts`) vs timing ring vs diagnostics service (after 3) |
| L | 31b (P8-LOCK) ∥ 35 (P8-LOCK, P8-SECURE) ∥ 34 (G8) ∥ 37 (G8) | Lock policy and service vs adapters (both on 31a's ports) vs size refusal (after 10b) vs copy-only fixes |
| M | 41a (inline, first), then 36 ∥ 39 ∥ 40 | Service and route types, then lock gate (after 31b, 35) vs lock settings and Settings rows vs diagnostics screen (after 32, 33) |
| N | 38a, then 38b ∥ 38c ∥ 38d (OQ8-9, G8) | Token and audit, then control runs from 38a's list |
| O | 41 (inline), then 42 (inline) | Wiring, then the sweep |
| P | 43 ∥ 44 (inline) | Polish review vs spec amendments (docs only) |

## T-id coverage

| T-id | Task(s) | Test file |
|---|---|---|
| T-128 | 4 (R4 on GO) | `cacheEquivalence.test.ts` |
| T-129 | 3, 19 | `diagnosticsRepository.test.ts`, `sanitisation.test.ts` |
| T-130 | 12, 24 | `textScale.test.tsx`, `RowGroup.test.tsx`; phone |
| T-131 | 38 (existing `tokens.test.ts` for text) | `tokens.test.ts` |
| T-132 | 25 (existing sweep), 36, 39, 40 | `groupK.test.tsx`, `a11y.test.tsx` |
| T-133 | 25 | `groupK.test.tsx` |
| T-134 | 8, 15, 26 | `f03ScreenReader.test.tsx`; TalkBack script (phone; stays open until the phone run) |
| T-135 | 25 | `groupK.test.tsx` |
| T-136 | 11, 17 | `useReduceMotion.test.tsx`, `BottomSheet.test.tsx`, `RootNavigator.test.tsx` |
| T-137, T-138 | existing `addFlow.perf.tsx` gates; 2, 29, 32 | `benchmark.perf.ts`; phone (release ring; stays open until the phone run) |
| T-139 | 2, 6, 29, 32 | `benchmark.perf.ts` (desktop proxy); phone |
| T-140 | — | R-05 not built (G-30); Phase 6 |
| T-141 | — | phone (Perf Monitor, 5,000 rows); recorded, P1 |
| T-142 | — | deferred (no phone profiler) |
| doc 19 §1 targets | 22 | `targets.test.tsx` |
| doc 19 §6 focus | 11, 16a-f | `BottomSheet.test.tsx`, each sheet's test |
| doc 19 §11 errors | 18a-b | each screen's test |
| doc 20 §8 manifest | 23, 28 | `apk-perms.test.js`, `appConfig.test.ts`; EAS APK |
| doc 31 8.5 | 27 | `scan.test.js` |

## Carried items

| Item | Source | Where |
|---|---|---|
| M1 size refusal | `phase-7.md:1178` | Task 34 (G8) |
| M2 memory | `phase-7.md:1180` | Tasks 10a, 10b |
| M3 batched inserts | `phase-7.md:1182` | Task 7 |
| L4 recovery facts order | `phase-7.md:1184` | Task 14 |
| L5 WAL truncate | `phase-7.md:1186` | Task 7 |
| L6 chunked read | `phase-7.md:1188` | Task 14 |
| Keep `migration_failed_` rows | `phase-7.md:1274` | Task 3 |
| Cold-start decode | PROGRESS L264 | Tasks 6a, 6b |
| Merge and Undo read per row | PROGRESS L264 | Task 13 |
| Same-second no-op edit | PROGRESS L264 | Task 21 |
| eslint-plugin-react-hooks | PROGRESS L264 | OQ8-7 (default: not now) |
| Release timing gate, >10% rule, 50k and 100k | `phase-2.md:1132, 1240` | Tasks 2, 29, 32; PL8-4 |
| Keypad haptics | `phase-2.md:1241` | OQ8-6 (default: no) |
| T-80 | `phase-2.md:1242` | Phase 9 (PL8-26) |
| Log growth | `phase-3.md:875` | Task 3 |
| Row amount stacking; Button padding | `phase-3.md:879, 882` | Row stacking already shipped (`bc0da40`, inventory correction 12); Button padding: Task 12 |
| KeyboardAvoidingView | `phase-3.md:880, 890, 892` | Task 11 |
| Toast announcement | `phase-3.md:881` | Task 8 |
| returnFocusTo | `phase-3.md:882` | Tasks 16a-f |
| Archive preset unmasked | `phase-3.md:887` | Task 20 |
| Refund-sheet account line | `phase-3.md:892` | Task 37 (G8) |
| Phase 4 M2, M3 | `phase-4.md:963-964`; `phase-5.md:1279` | M2 already shipped (`cb18ae1`, inventory correction 11); M3: Task 9 |
| `paise(part * 100)` cap | `phase-4.md:994` | Deferred (the Phase 7 entry cap bounds each row; only a total above ₹9×10^11 still breaks shares) |
| Rollup cache | `phase-4.md:1002` | OQ8-4 |
| Bill-state re-anchor | `phase-5.md:1278` | Task 30 (conditional) |
| Add-sheet open vs 100 ms | PROGRESS L274 | Tasks 29, 32; phone |

---

### Task 1: Phase 8 scan rules — inline (high risk) · Group A

**Files:**
- Modify: `code/scripts/scan.js`
- Test: `code/scripts/__tests__/scan.test.js`

- New rule **SHADOW** (PL8-23): `AsyncStorage`, `SecureStore`, `localStorage`, `sessionStorage`, `MMKV` anywhere in `src` (tests excepted).
- New rule **ROLLUP** (PL8-2): the literal `monthly_rollups` only in `src/data/schema/v1.ts`, `src/data/dump.ts`, `src/data/migrations/runner.ts`, `src/data/repositories/rollupRepository.ts`.
- New rule **B-LOCK**: `expo-local-authentication` only in `src/application/lock/expoLockPort.ts`; `expo-screen-capture` only in `src/application/lock/expoScreenGuard.ts`. Harmless before any install.
- NET_PATTERNS gains `/\bopenURL\s*\(/` (PL8-20).
- Test files (`__tests__/`, `*.test.*`, `*.perf.*`) are exempt from SHADOW, ROLLUP and B-LOCK, so a test may name `monthly_rollups` or mock a lock package.

- [ ] **Step 0: C0.** Main thread replaces the PROGRESS checklist and logs OQ8-1 to OQ8-7 and OQ8-12 (C0 note).
- [ ] **Step 1: Write the failing tests:** fixtures: `AsyncStorage.getItem(` in an app file → SHADOW; `'DELETE FROM monthly_rollups'` in `src/application/x.ts` → ROLLUP, in `runner.ts` → clean; `import * as LA from 'expo-local-authentication'` in `src/app/x.tsx` → B-LOCK, in `expoLockPort.ts` → clean; `Linking.openURL(` → NET; the real tree still passes `node scripts/check.js --scan-only`.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest scripts/__tests__/scan`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command, then `node scripts/check.js --scan-only` (expected: "check: scans passed").
- [ ] **Step 5: C1-C3.** High risk (the scan is the boundary). Reviewers: spec (sonnet, high), quality (sonnet, high).
- [ ] **Step 6: C4.** Message: `Add the shadow-storage, rollup, lock-package and openURL scan rules (Phase 8 T01)`.

---

### Task 2: Benchmark suite and the before table — dispatch (worker, sonnet, high) · Group A

**Files:**
- Create: `code/perf/benchmark.perf.ts`, `code/jest.bench.config.js`
- Modify (main thread, Step 0): `code/package.json` script `"perf:bench": "jest --config jest.bench.config.js"`; `code/jest.perf.config.js` ignores `benchmark\.perf\.ts$` (as it ignores the portability file)
- Test: `code/scripts/__tests__/perfSuites.test.js` (extend: the bench config matches exactly one file; `npm run perf` does not run it)

**Interfaces:**

```ts
// benchmark.perf.ts: one describe per size; SIZES = [1000, 10000] plus [50000, 100000] when process.env.BENCH_LARGE === '1'
type Row = { op: string; size: number; p50: number; p95: number; budget: number | null; samples: number };
// ops (doc 21 §2 names): 'cold start path (open + checkDatabase + Home reads)', 'save', 'Home refresh after save',
// 'list first page', 'filter apply', 'text search', 'R-01 overview', 'R-02 whereItGoes', 'category report (oldest month)',
// 'plan.home', 'limits.overview', 'transaction detail', 'startup checkDatabase'
```

- Desktop proxy only (`node:sqlite`, no render); the table heading says so, as the existing suites do (README "Add-flow cost gate").
- **Gating:** at every size, `checkDatabase(db, { integrity: true })` returns no finding, and the D-14 manifest totals hold (doc 31 7.7). Nothing else fails.
- Prints one table; the worker pastes the 1k and 10k rows into the task log as **the before table**, with the machine load stated. 50k and 100k: one run with `BENCH_LARGE=1`, load time noted.

- [ ] **Step 0: C0.** Main thread adds the script and the ignore line.
- [ ] **Step 1: Write the failing test:** `perfSuites.test.js` expects `jest.bench.config.js` to match `perf/benchmark.perf.ts` only.
- [ ] **Step 2: Run to verify it fails.** Run: `cd code && npx jest scripts/__tests__/perfSuites`. Expected: FAIL.
- [ ] **Step 3: Implement** the suite.
- [ ] **Step 4: Run.** `npm run perf:bench` (exit 0), then `BENCH_LARGE=1 npm run perf:bench` once. Record both tables.
- [ ] **Step 5: C1-C3.** Normal risk.
- [ ] **Step 6: C4.** Message: `Add the doc 21 benchmark suite over D-14 at 1k-100k and record the before table (Phase 8 T02)`.

---

### Task 3: Diagnostics guard and retention — dispatch (worker, sonnet, high) · Group A (high risk)

**Files:**
- Modify: `code/src/data/repositories/diagnosticsRepository.ts`
- Test: `code/src/data/__tests__/diagnosticsRepository.test.ts` (create or extend)

**Interfaces:**

```ts
export const DIAG_KEEP_ROWS = 500;
export interface DiagnosticsRepository {
  log(e: DiagnosticEntry): Promise<void>;                 // PL8-8: a bad field is nulled; a bad rule becomes 'diag_rejected'; never throws on bad input
  prune(keep?: number): Promise<number>;                  // PL8-9: keeps every 'migration_failed_%' row; returns rows deleted
  list(limit: number): Promise<readonly StoredDiagnostic[]>;  // newest first (for S-45)
  count(): Promise<number>;
}
export function isSafeRule(rule: string): boolean;        // exported for the sanitisation sweep
```

- PL8-8: a failing field is nulled on its own and the rest of the row stays; only a failing `rule` becomes `diag_rejected`.
- Step 1 lists every `rule`, `table_name` and `record_id` value the five writers produce (`backupService.ts:253`, `createServices.ts:149`, `migrations/runner.ts:134`, `startupChecks.ts:127`, `writer.ts:349`), by reading them, in the task log; each must pass `isSafeRule`.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** each listed rule passes; `'note:Rent 45000'`, `'payee Swiggy'`, a 41-character rule and `'amount_1234567'` have their `rule` replaced by `diag_rejected`; a record ID `'Swiggy'` is nulled while the row's valid `rule` and `table_name` stay; a UUID, `'starting_balance'` and `'1'` (the `preferences` and `app_meta` rows) pass; a `table_name` `'notes about rent'` is nulled while the rule stays; the `createServices.ts` rules `staging_remove_failed:<code>` and `safety_prune_failed:<code>` (L245, L249) pass; `prune(3)` over 10 rows plus 2 `migration_failed_v2` rows leaves 5 (3 newest + 2 markers); `list(2)` returns the newest two.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest diagnosticsRepository`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command, then the full suite (no existing writer may now log `diag_rejected`).
- [ ] **Step 5: C1-C3.** High risk (the migration marker). Reviewers: spec (sonnet, high), quality (sonnet, high).
- [ ] **Step 6: C4.** Message: `Guard diagnostics rows and bound the log, keeping migration markers (Phase 8 T03, T-129)`.

---

### Task 4: Cache-equivalence harness (T-128) — dispatch (worker, sonnet, high) · Group A

**Files:**
- Create: `code/src/testfixtures/reportSnapshot.ts`, `code/src/__tests__/cacheEquivalence.test.ts`

**Interfaces:**

```ts
// Every report output a service tree produces for the dataset's anchor date, as stable JSON, keyed by call.
export async function reportSnapshot(services: AppServices): Promise<Record<string, string>>;
// calls: reports.home(), reports.overview('this'), reports.whereItGoes('this'), reports.category(<each category>, <shown month and oldest month>),
// the first drill page of each, plan.home(), plan.plan(), limits.overview(), commitments list, the Home figures.
```

- For each dataset in the Phase 7 registry: snapshot → `DELETE FROM monthly_rollups` → snapshot (equal) → insert wrong rows (`spend_paise` 999999999, every `period_start` the reports could ask for, `scope` 'all', 'category', 'account', at the current `canonical_version`) → snapshot (equal). On a GO, Task R4 adds the cache-on comparison.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the test.** It passes today (no reader of the table). **RED proof (F4, test that passes from the start):** in a scratch copy, make one report read `monthly_rollups` (a throwaway line in the worker's worktree), watch the poisoned case fail, then discard the scratch line; record both outputs in the task log. Never commit the scratch line.
- [ ] **Step 2: Run.** Run: `cd code && npx jest cacheEquivalence`. Expected: PASS on the real tree; FAIL on the scratch tree.
- [ ] **Step 3: C1-C3.** Normal risk.
- [ ] **Step 4: C4.** Message: `Pin T-128: every report is identical with the rollup table emptied or poisoned (Phase 8 T04)`.

---

### Task 5: Phase 8 UI brief and gate G8 — inline · Group B

**Files:** Create `docs/build/design/phase-8-ui-brief.md` (decide phase, `ui-ux-pro-max`).

- Maps S-41 and the lock screen line by line to the prototype (inventory §2), with D-30a, D-30b, D-10a, P0-17a, BD-17, FX-36; S-46 per doc 11 L268-282; the Settings "App" order (prototype 3683).
- Drafts, numbered NC8-n, every line with no source: the "phone has no lock set" sentence and button (P1-47); S-46 step buttons; the turn-off prompt message; the lockout message; S-45 title, sections, empty state, export rows and export result; the M1 refusal (backup and CSV); the About "no deletion request" line (doc 20 §7); the refund-sheet account line (`QuickAccountSheet.tsx:124`); the toast announcement composition and its ". Undo" suffix (PL8-10); the notice shown once when the app turns the lock off because the phone has no screen lock (OQ8-12, PL8-31).
- Decides the looks for owner review: PL8-13 date grid, OQ8-9 `borderStrong`, OQ8-8 hero caps; the S-45 layout from existing components (`RowGroup`, `ScreenParts`, `Button`).
- Lists the tasks held until G8: Tasks 8, 34, 36 (lockout line, lock-off notice), 37, 38a-d, 39, 40.
- No behaviour change: the B3 signal is a re-read and a grep that each cited prototype line and decision ID exists.

- [ ] **C0, write, C2.** Then the main thread writes "Gate G8: owner approval of docs/build/design/phase-8-ui-brief.md" under "Awaiting owner" (EXPLICIT, OQ8-3) and commits the brief (a document with drafts is not shipped copy).
- [ ] **C4.** Message: `Add the Phase 8 UI brief with the copy drafts for gate G8 (Phase 8 T05)`.

---

### Task 6a: Ledger checks take a structural row type — dispatch (worker, sonnet, medium) · Group B

**Files:**
- Modify: `code/src/domain/invariants.ts` (`checkRows` L78, `checkLedger` L105), `code/src/domain/balance.ts` (`balanceOf` L21), `code/src/domain/balanceCheck.ts` (`checkBalanceCheckLinks` L102)
- Test: the existing domain and startup tests, unchanged

- Each function takes `readonly LedgerRow[]` (or a map of them), with `LedgerRow` exported from `invariants.ts` as a `Pick<Transaction, …>` of exactly the fields the bodies read. `Transaction` still satisfies it, so no caller changes. The worker lists the picked fields in the task log; Task 6b reads exactly those plus the validated columns (PL8-6).
- Pure type widening, no behaviour change (F4 boundary). The B3 signal is `npm run typecheck` and every existing test unchanged.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Edit the signatures.** No body changes.
- [ ] **Step 2: C1.** Quote the typecheck and test lines.
- [ ] **Step 3: C3.** Normal risk; the reviewer confirms that no function body changed.
- [ ] **Step 4: C4.** Message: `Let the ledger checks take a structural row type (Phase 8 T06a)`.

---

### Task 6b: Startup ledger check reads lean rows — dispatch (worker, sonnet, high) · Group C (high risk)

**Files:**
- Modify: `code/src/data/startupChecks.ts` (L172-187), `code/src/data/repositories/transactionRepository.ts` (`ledgerRows()` with a validating lean decoder that reuses `kindFromText`, `paise`, `nullableBool` and `boolFromInt`, as `mapTransactionRow` does at L60-82)
- Test: `code/src/data/__tests__/startupChecks.test.ts` (extend)

- PL8-6. The lean read keeps every column `mapTransactionRow` validates (`kind`, `amount_paise`, `essential`, `repeating`, `exclude_from_typical`) and every field of Task 6a's `LedgerRow`. It skips only unvalidated pass-through columns.
- **Before:** `npm run perf:bench` rows "startup checkDatabase" and "cold start path" at 10k.
- Every existing startup test passes **unchanged** (T-125, T-126, INV-06, 10, 11, 12, 15, `balance_check_link`).
- `checkDatabase` also checks restore staging (`backupService.ts:181`) and migrations (`migrations/runner.ts:42`). The restore, portability and migration suites run unchanged.
- Equivalence: for every built dataset and every corruption fixture in `startupChecks.test.ts`, plus two new fixtures (`exclude_from_typical = 2`, `essential = 3`), the lean path's findings equal the full decode's. The full decode stays as a test oracle in the test file only.
- A decode error in the lean read still maps to `integrity_check` (`startupChecks.ts:183-186`).
- **After:** the same two rows. If the saving at 10k is under 10%, the main thread does not apply the diff, and the task closes as "not worth it" with both tables.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** the equivalence test calls `ledgerRows()` (missing); the two new fixtures give `integrity_check` on both paths; a counting executor shows that the lean read names only the chosen columns.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest startupChecks`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command, then `npx jest backup restore portability migrations`, then `npm run perf:bench` for the after table.
- [ ] **Step 5: C1-C3.** High risk (startup, restore and migration integrity). Reviewers: spec (**opus, high**), quality (sonnet, high).
- [ ] **Step 6: C4.** Message: `Read only the validated ledger columns in the startup check, with the same findings (Phase 8 T06b, doc 21 §4)`.

---

### Task 7: Portability inserts in batches and WAL truncate (M3, L5) — dispatch (worker, sonnet, high) · Group B (high risk)

**Files:**
- Modify: `code/src/data/portability/snapshot.ts` (L153-157), `code/src/data/portability/bulkWrite.ts` (a `truncateWal(db)` helper beside `removeErasedPages`, L224-236, sharing its `busy`-row reading), `code/src/data/writer.ts` (`replaceAll`, L419-422, calls `truncateWal` after the commit, outside the transaction). If the commit point is elsewhere, the worker names the real call site in the log, and that file replaces `writer.ts`.
- Test: `code/src/data/portability/__tests__/snapshot.test.ts`, `bulkWrite.test.ts` (extend)

- Multi-row INSERT, at most 999 bound parameters a statement, so `floor(999 / columns)` rows a statement (PL8-7). Rowid order is kept (PL7-17), inside the existing single transaction.
- After `replaceAll` commits, `truncateWal` runs `PRAGMA wal_checkpoint(TRUNCATE)` in its own statement. A blocked checkpoint returns a row with `busy = 1` and does not throw (`bulkWrite.ts:231-233`). That row is logged as `wal_truncate_busy`, and an error as `wal_truncate_failed:<code>`. Neither fails the restore.
- **Before and after:** `npm run perf:portability` at 1k and 10k (Phase 7 10k: restore 4,977 ms, import 3,726 ms).

- [ ] **Step 0: C0.** Record the before table.
- [ ] **Step 1: Write the failing tests:**
  - a counting executor shows that a 10k load uses at most `ceil(rows / floor(999 / columns))` INSERT statements per table;
  - a 23-column table takes 43 rows a statement;
  - the per-table rowid sequence and `portableDump` after a restore equal the source (T-75 unchanged);
  - a fault on the third batch rolls everything back (T-120 unchanged);
  - the `-wal` file is 0 bytes after a restore (Node);
  - a mocked checkpoint row with `busy: 1` logs `wal_truncate_busy` and the restore result is ok;
  - a throwing checkpoint logs `wal_truncate_failed:<code>` and the restore result is ok.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest snapshot bulkWrite`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command, the portability acceptance suite, then `npm run perf:portability` for the after table.
- [ ] **Step 5: C1-C3.** High risk (restore). Reviewers: spec (**opus, high**), quality (sonnet, high).
- [ ] **Step 6: C4.** Message: `Batch restore and import inserts and truncate the WAL after a replace (Phase 8 T07, Phase 7 M3, L5)`.

---

### Task 8: Toasts announce themselves — dispatch (worker, sonnet, medium) · Group B

**Files:**
- Modify: `code/src/app/components/ToastHost.tsx`
- Test: `code/src/app/components/__tests__/ToastHost.test.tsx`

- PL8-10. `show(text, { undoable })` calls `AccessibilityInfo.announceForAccessibility(undoable ? `${text}. Undo` : text)` once; the toast view keeps `accessibilityRole="alert"` but drops `accessibilityLiveRegion` (L224). The Undo button keeps its label and 48 dp height. Timers unchanged.
- **Held for G8:** the ". Undo" suffix is new spoken copy (PL8-10). The worker builds and tests it; the main thread commits only after the owner approves the line.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** with `announceForAccessibility` spied, an Undo toast announces "Saved … . Undo" once; a plain notice announces its text only; no element under the toast has `accessibilityLiveRegion`; the plain notice still closes after 5 s and the Undo toast does not.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest ToastHost`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command, then `a11y.test`.
- [ ] **Step 5: C1-C3.** Normal risk.
- [ ] **Step 6: C4.** Message: `Announce toasts once, with their Undo action (Phase 8 T08, doc 19 §5)`.

---

### Task 9: Comparison history reads three qualifying months (Phase 4 M3) — dispatch (worker, sonnet, high) · Group D

**Files:**
- Modify: `code/src/application/reportService.ts`, and `code/src/data/repositories/transactionRepository.ts` only if a newest-first lean read is needed
- Re-pin on purpose (perf harness files, outside the 3-file cap): `code/perf/reports.perf.tsx` (`home`, `overview`) and `PINNED_HOME` in `code/perf/addFlow.perf.tsx:84`. Old and new values go in the log.
- Test: the existing report tests (unchanged), `code/src/application/__tests__/reportService.test.ts` (extend)

- Phase 4 M2 already shipped (`cb18ae1`, `reportService.ts:499-503`, pinned in `reports.perf.tsx:83-97`). It is not redone.
- PL8-25. Results stay identical: every existing report test and the T-128 snapshot (Task 4) pass unchanged.
- **Before and after:** `npm run perf` counts and wall-clock for `home`, `overview` and Home after a save; `npm run perf:bench` rows R-01, "Home refresh after save" and `limits.overview`.

- [ ] **Step 0: C0.** Record the before table.
- [ ] **Step 1: Write the failing tests:**
  - on D-05 (18 months) a counting executor shows that `overview` and `home` read fewer **rows and cells** than the pinned values. Statement counts are not asserted, because they vary by dataset;
  - figures equal the current output on D-02, D-05, D-09 and D-12;
  - a dataset whose 3 qualifying months are spread across gaps still finds all 3.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest reportService`. Expected: FAIL.
- [ ] **Step 3: Implement.** Re-pin both perf files on purpose.
- [ ] **Step 4: Run to verify they pass.** Same command, `cacheEquivalence`, then `npm run perf` and `npm run perf:bench`.
- [ ] **Step 5: C1-C3.** Normal risk (identical results are pinned).
- [ ] **Step 6: C4.** Message: `Read three qualifying months for spend comparisons (Phase 8 T09, Phase 4 M3)`.

---

### Task 10a: Restore compares in chunks (Phase 7 M2, data half) — dispatch (worker, sonnet, high) · Group C (high risk)

**Files:**
- Modify: `code/src/data/dump.ts` (`portableDumpChunks(ex)`: an async generator over the same text `portableDump` writes, L67-79, at most 1,000 rows a chunk, in the same order), `code/src/data/portability/bulkWrite.ts` (L186-187: walk both generators in step and stop at the first difference, in place of two whole dump strings), and `code/src/data/writer.ts` only if the restore entry holds a dump too (the worker checks L419-422 and says)
- Test: a dump test and `bulkWrite.test.ts` (extend)

- Peak memory drops from two whole dumps to two chunks. The `Hasher` port takes only whole text (`sha256Hex(text)`, `domain/portability/types.ts:96-98`), so a chunked compare is simpler than per-table hashes, and it needs no new port.
- A mismatch in one row still aborts the restore and leaves live data unchanged (T-120).

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** the joined chunks equal `portableDump` byte for byte on every dataset; a staging copy that differs in one row of the 3,000th transaction aborts with `portable_dump_mismatch`, and live data stays byte-identical; T-75 unchanged.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest dump bulkWrite`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command, the portability acceptance suite, `npm run perf:portability`.
- [ ] **Step 5: C1-C3.** High risk (restore). Reviewers: spec (**opus, high**), quality (sonnet, high).
- [ ] **Step 6: C4.** Message: `Compare a restore with its staging copy in chunks (Phase 8 T10a, Phase 7 M2)`.

---

### Task 10b: Backup and CSV memory (Phase 7 M2, service half) — dispatch (worker, sonnet, high) · Group G

**Files:**
- Modify: `code/src/application/backupService.ts`, `code/src/application/csvService.ts`
- Test: `backupService.test.ts`, `csvService.test.ts` (extend)

- The backup text and the decoded payload go out of scope before verify and before replace (no variable holds them across the `await`).
- `validate` refuses when the total CSV bytes exceed `MAX_BACKUP_BYTES` (32 MiB, PL7-12), with the existing `file_too_large` refusal (no new copy).

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** five CSV files of 7 MiB each are refused with `file_too_large` before parsing; T-73 and T-75 unchanged.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest backupService csvService`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command, the portability acceptance suite.
- [ ] **Step 5: C1-C3.** Normal risk.
- [ ] **Step 6: C4.** Message: `Release backup text early and cap the CSV total (Phase 8 T10b, Phase 7 M2)`.

---

### Task 11: BottomSheet: keyboard and one Close — dispatch (worker, sonnet, high) · Group C

**Files:**
- Modify: `code/src/app/components/BottomSheet.tsx`
- Test: `code/src/app/components/__tests__/BottomSheet.test.tsx` and `kit.test.tsx`, plus the test edits below (tests are outside the 3-file cap)

- The worker first reads the RN 0.88 docs for `KeyboardAvoidingView` and `Modal`, and Android `softwareKeyboardLayoutMode` (SDK 58 is edge-to-edge). It records the chosen approach; the phone confirms it.
- The backdrop pressable gets `testID="sheet-backdrop"` and is hidden from assistive technology (`importantForAccessibility="no"`, `accessibilityElementsHidden`). TalkBack then meets one "Close" (L241). A touch on the backdrop still closes the sheet.
- **Not in this task (PL8-32):** focus keeps the existing `setTimeout(0)` path, because the Jest `Modal` mock never calls `onShow`. Escape already closes a `Modal` natively.
- **Test edits** (each press of the backdrop as the first "Close" moves to `getByTestId('sheet-backdrop', { includeHiddenElements: true })`, as `kit.test.tsx:315` does for the handle, because RNTL hides an element hidden from accessibility from `getByTestId` too; each count of 2 becomes 1): `kit.test.tsx:266-267`, `EraseSheet.test.tsx:189`, `reportParts.test.tsx:284, 296`, `ConfirmSheet.test.tsx:54`, `planParts.test.tsx:170, 255`, `BackupSheet.test.tsx:124, 189, 259`, `BalanceCheck.test.tsx:187`, the comments at `AddSheet.test.tsx:61` and `EditSheet.test.tsx:139`, and any further match of `getAllByRole('button', { name: 'Close' })` that the worker finds with grep. A test that meant the title-row button keeps `.at(-1)`.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** the rendered tree has exactly one accessible "Close"; a press on `getByTestId('sheet-backdrop', { includeHiddenElements: true })` calls `onRequestClose`; the sheet body sits inside the keyboard-avoiding container.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest BottomSheet kit`. Expected: FAIL.
- [ ] **Step 3: Implement, then make the listed test edits.**
- [ ] **Step 4: Run to verify they pass.** Same command, then the full suite.
- [ ] **Step 5: C1-C3.** Normal risk; the reviewer checks that each test edit keeps its intent (backdrop or title button).
- [ ] **Step 6: C4.** Message: `Keep sheet actions above the keyboard and give TalkBack one Close (Phase 8 T11)`.

---

### Task 12: Wrapped button labels keep their padding — dispatch (worker, sonnet, medium) · Group C

**Files:**
- Modify: `code/src/app/components/Button.tsx`
- Test: `code/src/app/components/__tests__/layout.test.tsx` (extend)

- Shared row amounts already stack (inventory correction 12: `useNarrowLayout`, `bc0da40`, pinned in `layout.test.tsx:33-54`). Only the `Button` half of `phase-3.md:882` stays open. `Button.tsx:59` sets `minHeight` with no `paddingVertical`, so a label that wraps to two lines touches the edges.
- The test drives the font scale with `Dimensions.set({ window: { ...original, width, fontScale } })`, as `layout.test.tsx:13` does.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing test:** at width 320 and font scale 2, a long `Button` label has `paddingVertical` set (flattened style) and `minHeight` 48 or 50, and the label has no `numberOfLines`.
- [ ] **Step 2: Run to verify it fails.** Run: `cd code && npx jest layout`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify it passes.** Same command, then `a11y.test`.
- [ ] **Step 5: C1-C3.** Normal risk.
- [ ] **Step 6: C4.** Message: `Pad wrapped button labels (Phase 8 T12, doc 19 §2)`.

---

### Task 13: Batched reads by ID in merge and the Writer — dispatch (worker, sonnet, high) · Group E (high risk)

**Files:**
- Modify: `code/src/application/categoryService.ts` (L350-351), `code/src/data/writer.ts` (the pre-image check at L276-279 and the read-back at L309-316), `code/src/data/repositories/transactionRepository.ts` (`getByIds(ids)`, chunked at 999)
- Test: `categories.test.ts`, `writer.test.ts`, `transactionRepository.test.ts` (extend); `perf/addFlow.perf.tsx` re-pinned on purpose if a save reads fewer statements

- `getByIds` runs on the executor it is given. In the Writer that is always `tx`, so the pre-image and read-back reads stay inside the transaction.
- The Writer still compares every declared `before` and deleted row with the stored row, and every stored row with its declared version, and checks that every deleted ID is gone. Only the statement count changes.
- **Before and after:** a counting executor over a merge of 500 rows (statements and rows), and the add-flow save pins.

- [ ] **Step 0: C0.** Record the before counts.
- [ ] **Step 1: Write the failing tests:**
  - a merge of 500 rows reads them in at most 1 statement per 999 IDs (today 500);
  - the Writer's pre-image check and read-back each use `getByIds`;
  - a declared `before` or deleted row that is missing from storage gives `plan_mismatch` with its ID (`writer.ts:277`);
  - a changed stored row still gives `plan_mismatch`;
  - the result does not depend on the order `getByIds` returns rows (the test executor returns them reversed);
  - a write that declares 1,200 rows reads across the 999-ID chunk boundary and still catches a mismatch in row 1,100;
  - merge, its Undo and every Writer test pass unchanged.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest categories writer transactionRepository`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command, then `npm run perf` (re-pin on purpose if the save reads changed).
- [ ] **Step 5: C1-C3.** High risk (the Writer). Reviewers: spec (**opus, high**), quality (sonnet, high).
- [ ] **Step 6: C4.** Message: `Read merge rows and Writer pre-images and read-backs by ID in chunks (Phase 8 T13)`.

---

### Task 14: Recovery facts order and chunked read (L4, L6) — dispatch (worker, sonnet, medium) · Group D

**Files:**
- Modify: `code/src/application/recoveryService.ts` (L326-332), `code/src/application/files/expoFilePort.ts` (L122-126)
- Test: `recoveryService.test.ts`, `expoFilePort.test.ts` (extend)

- L4: the device facts are written into staging before `setAside`; if that fails, nothing is set aside and the slot stays free.
- L6: when the provider reports size 0, the device adapter reads in chunks and stops at `maxBytes + 1`, then refuses `file_too_large`. The worker checks the `expo-file-system` 58 `FileHandle` API in `node_modules` first.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** a fault in `writeDeviceFacts` leaves `asideState` empty and `canRestore` true; with a mocked file of reported size 0 and 33 MiB content, `readText` reads at most `maxBytes + 1` bytes and refuses.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest recoveryService expoFilePort`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command, then `recovery.acceptance`.
- [ ] **Step 5: C1-C3.** Normal risk.
- [ ] **Step 6: C4.** Message: `Write recovery device facts before setting aside; cap size-0 reads (Phase 8 T14, Phase 7 L4, L6)`.

---

### Task 15: Hardware-keyboard amount entry — dispatch (worker, sonnet, high) · Group D

**Files:**
- Create: `code/src/app/screens/add/AmountField.tsx`
- Modify: `code/src/app/screens/add/AddSheet.tsx` (L548-575: the amount line)
- Test: `code/src/app/screens/add/__tests__/AmountField.test.tsx`, the add-sheet tests (unchanged)

- PL8-12. The worker reads the RN 0.88 `TextInput` docs (`showSoftInputOnFocus`, `caretHidden`, `onChangeText`, `onSubmitEditing`) first. **Android `onKeyPress` is not used:** it fires for soft keyboards only (`ReactEditTextInputConnectionWrapper.kt`; inventory correction 10).
- The input's value is the model's raw entry text. `onChangeText` compares the new text with the old one:
  - one allowed character (`0-9 . + - * /`) added at the end: dispatch `{ type: 'key', key }`;
  - the last character removed: dispatch Backspace;
  - any other change (a paste, an edit in the middle): ignored, and the controlled value snaps back.
- `onSubmitEditing` saves when Save is enabled. The formatted display and the spoken label with its polite live region stay as they are. Focus order: chips → amount → category → More → Save (doc 19 §6 L78).
- The add-flow perf pins do not move.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:**
  - `fireEvent.changeText(input, '3')`, then `'30'`, `'300'`, `'3000'` and `'30000'` show ₹30,000, and the spoken label says it;
  - `'3000'` after `'30000'` is a Backspace;
  - `'30000+'` builds an expression as the keypad does;
  - a paste of `'12abc'` changes nothing;
  - `fireEvent(input, 'submitEditing')` saves when Save is enabled and does nothing when it is not;
  - the input has `showSoftInputOnFocus={false}`;
  - the keypad path gives the same state.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest AmountField AddSheet`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command, then `npm run perf`.
- [ ] **Step 5: C1-C3.** Normal risk; the reviewer reads the critical flow end to end.
- [ ] **Step 6: C4.** Message: `Accept amount entry from a hardware keyboard (Phase 8 T15, doc 19 §6, §10)`.

---

### Tasks 16a-16f: Focus returns to the opener — dispatch (worker, sonnet, medium) · Groups D, F, G, H, I

Mechanical. Each run gives a sheet a `returnFocusTo` ref on the control that opened it. `BottomSheet` already sends `sendAccessibilityEvent(opener, 'focus')` after close (`BottomSheet.tsx:131-144`). `Button` and `Row` take refs (`Button.tsx:49`, `RowGroup.tsx:162`). A sheet that does not take the prop yet gains an optional `returnFocusTo` and passes it to `BottomSheet`. The runs are split by **opener file**, so no run edits a file that another run in the same group edits.

| Run | Group | Files (sheet and opener) |
|---|---|---|
| 16a | D | `components/ConfirmSheet.tsx`, `components/ExplanationSheet.tsx` (add the prop), `screens/transactions/TransactionDetailScreen.tsx` (ConfirmSheet opener) |
| 16b | F | `screens/plan/PlanScreen.tsx` (ExplanationSheet and BufferSheet opener), `screens/plan/BufferSheet.tsx`, `screens/reports/OverviewScreen.tsx` |
| 16c | G | `screens/reports/WhereItGoesScreen.tsx`, `screens/plan/BillScreen.tsx`, `screens/plan/BillAmountSheet.tsx` |
| 16d | G | `screens/settings/CategoryEditorScreen.tsx`, `screens/settings/MergeCategorySheet.tsx`, `screens/settings/RenameCategorySheet.tsx` |
| 16e | H | `screens/settings/SettingsScreen.tsx`, `screens/settings/BalanceCheckChooserSheet.tsx`, `screens/accounts/AccountEditorScreen.tsx` (its own `BottomSheet`) |
| 16f | I | `screens/add/LinkedAmountSheet.tsx`, `screens/add/AddSheet.tsx` (after Tasks 15 and 20) |

- [ ] **Step 0: C0** (one log per run).
- [ ] **Step 1: Write the failing tests:** for each sheet, open it from its control, close it, run the pending timers, and assert that `AccessibilityInfo.sendAccessibilityEvent` was called with the opener's node and `'focus'` (as `kit.test.tsx:388-396` does).
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest <the run's test files>`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command.
- [ ] **Step 5: C1-C3.** Normal risk (mechanical).
- [ ] **Step 6: C4.** Message: `Return screen-reader focus to the opener of <sheets> (Phase 8 T16x, doc 19 §6)`.

---

### Task 17: Reduce motion — inline · Group E

**Files:**
- Create: `code/src/app/useReduceMotion.ts`
- Modify: `code/src/app/navigation/RootNavigator.tsx` (L67, main-thread file), `code/src/app/components/BottomSheet.tsx` (L75, L92-94, L148)
- Test: `code/src/app/__tests__/useReduceMotion.test.tsx`, `BottomSheet.test.tsx`, `RootNavigator.test.tsx` (extend)

- PL8-11. T-136.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** with `isReduceMotionEnabled` resolving true, the hook returns true, and a `reduceMotionChanged` event flips it; `BottomSheet` calls no `Animated.timing` when it is on; the stack screen options carry `animation: 'none'` when on and `'default'` when off.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest useReduceMotion BottomSheet RootNavigator`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command.
- [ ] **Step 5: C1-C3.** Normal risk.
- [ ] **Step 6: C4.** Message: `Honour reduce motion in sheets and stack transitions, live (Phase 8 T17, T-136)`.

---

### Tasks 18a-18b: Errors carry a glyph and are tied to their field — dispatch (worker, sonnet, medium) · Groups E, F

Each error line uses the existing warning glyph from `Icon` beside the words (doc 19 §11 L115), is announced when it appears (polite region or `InlineAlert`), and its field's `accessibilityHint` or label names it. No new words. The worker re-checks each line first (inventory §1 row 10).

| Run | Group | Files |
|---|---|---|
| 18a | E | `screens/accounts/accountFormParts.tsx` (L148-155), `screens/accounts/AccountsScreen.tsx` (L163-170), `screens/settings/AccountSetupScreen.tsx` (L80-84) |
| 18b | F | `screens/add/DateSheet.tsx` (the message), `screens/add/TimeSheet.tsx` (the hint) |

The add-sheet error line (`AddSheet.tsx:548-553`) moves with Task 15's `AmountField` only if Task 15's reviewer finds it lacks a glyph; otherwise Task 20 owns it.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** each error renders a glyph element (role `image`, hidden or labelled per the brief) beside its text, the text is in a live region, and focus moves to the first invalid field on a failed save (doc 19 §11).
- [ ] **Step 2: Run to verify they fail.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.**
- [ ] **Step 5: C1-C3.** Normal risk.
- [ ] **Step 6: C4.** Message: `Give every error a glyph, a live region and its field (Phase 8 T18x, doc 19 §11)`.

---

### Task 19: Sanitisation sweep (T-129) — dispatch (worker, sonnet, high) · Group E

**Files:**
- Create: `code/src/__tests__/sanitisation.test.ts`
- Modify (only if a leak is found): `code/src/application/revisionTracker.ts` (L64), at most one more file
- Test: itself

- A sentinel dataset: D-02 with every payee name, note and outside label replaced by unique sentinels (for example `SENTINEL-PAYEE-07`) and amounts with a distinctive digit run (for example 7,31,73,17,31 paise). Then run: a save, an edit, a delete, an Undo, a refused save (INV failure through a test seam), the startup checks over a corrupted copy, a refused migration (test chain), a refused restore, an import with bad rows, an erase, a recovery refusal. Spy on `console.*` and the perf sink.
- Assert: no `diagnostics_log` cell and no console argument contains a sentinel or the digit run; every `rule` passes `isSafeRule` (Task 3); every `record_id` is a UUID, a system ID, `'1'` (the `preferences` and `app_meta` rows) or null.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the test.** If it passes at once, prove it can fail: in the worker's worktree, add the payee name to one log call, watch it fail, discard (log both outputs).
- [ ] **Step 2: Run.** Run: `cd code && npx jest sanitisation`. Fix any real leak test-first.
- [ ] **Step 3: C1-C3.** Normal risk.
- [ ] **Step 4: C4.** Message: `Sweep every write and failure path for user data in logs (Phase 8 T19, T-129)`.

---

### Task 20: Archive-move preset masks the amount — dispatch (worker, sonnet, medium) · Group F

**Files:**
- Modify: `code/src/app/viewmodels/addSheetModel.ts` (the preset carries `masked`), `code/src/app/screens/add/AddSheet.tsx` (the preset amount display), and `code/src/app/screens/accounts/AccountEditorScreen.tsx` (L457-460) only if the preset must carry the account's privacy
- Test: the add-sheet tests (extend)

- D-05c: a private account's balance is masked. With Hide all on, per-account balances are dotted (D-05e). The archive move preset (`AccountEditorScreen.tsx:457-460`) carries the balance into the add sheet, which shows it unmasked (`phase-3.md:887`). The sheet shows "Amount hidden" (BD-46) until the person types a new amount. The save toast for an untyped masked amount stays masked (`AddSheet.tsx:383`) on the record path as well as the edit path.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:**
  - the archive preset for a private account renders no digit of the balance, and shows "Amount hidden";
  - Save still moves the exact balance;
  - the save toast holds no digit of the balance;
  - with Hide all on, the same;
  - a public account shows the figure.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest AddSheet archive`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command, then `a11y.test`.
- [ ] **Step 5: C1-C3.** Normal risk.
- [ ] **Step 6: C4.** Message: `Mask a private balance in the archive move preset and its toast (Phase 8 T20, D-05c)`.

---

### Task 21: A no-change edit is a no-op — dispatch (worker, sonnet, medium) · Group F (after 20)

**Files:**
- Modify: the edit path that builds the plan (the worker finds it, for example `transactionService.ts`) and its caller in the edit sheet, `AddSheet.tsx:391`. Runs after Task 20, which also edits `AddSheet.tsx`.
- Test: the nearest existing service test and `EditSheet.test.tsx`

- PL8-30. Timestamps are whole seconds, so an edit that changes nothing in the same second as the last write reaches `sameRow` (`writer.ts:272`) and logs `plan_mismatch` (PROGRESS L264). The service returns `ok` with `changed: false` before the Writer whenever every user field equals the stored row.
- **Defined outcome:** no write, no `canonical_version` bump, no diagnostics row, **no "Saved" or Undo toast**, the Undo slot untouched, and the edit sheet closes. No new copy.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:**
  - with a test clock frozen at one second, save, then submit the same edit: the result is ok with `changed: false`, no `diagnostics_log` row, and `canonical_version` unchanged;
  - the same edit one minute later gives the same outcome;
  - in `EditSheet.test.tsx` no toast appears, the earlier Undo still undoes the earlier save, and the sheet closes.
- [ ] **Step 2: Run to verify they fail.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.**
- [ ] **Step 5: C1-C3.** Normal risk. PL8-30 goes under "REVIEW WHEN AWAKE".
- [ ] **Step 6: C4.** Message: `Treat a no-change edit as a no-op before the Writer (Phase 8 T21)`.

---

### Task 22: Touch-target audit and the date grid — dispatch (worker, sonnet, high) · Group G

**Files:**
- Create: `code/src/testfixtures/a11yTree.ts` (the `snapshot()` helper and its types, moved from `a11y.test.tsx:105-176`), `code/src/testfixtures/a11ySweep.ts` (the screen and sheet setups that the sweeps render, moved out of `a11y.test.tsx` and exported), `code/src/app/__tests__/targets.test.tsx`
- Modify: `code/src/app/__tests__/a11y.test.tsx` (imports both; behaviour unchanged), `code/src/app/components/MonthGrid.tsx` (the day cells, PL8-13), `code/src/app/screens/add/DateSheet.tsx` (its sheet padding, only if the 48 dp math needs it), `code/src/app/components/ChipGroup.tsx` (segment separation)
- The helpers go in `src/testfixtures/`, because Jest's default `testMatch` runs every file under `__tests__/`, and a helper file there fails as an empty suite (inventory correction 17). The worker runs `node scripts/check.js --scan-only` to confirm that no scan rule blocks it.

- PL8-14. The audit renders every screen and sheet that the sweep renders (from `a11ySweep.ts`) and checks each pressable. The worker counts violations first. If the fixes reach more than these 3 source files, it splits a Task 22b and says so.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Move the helpers;** `a11y.test.tsx` must pass unchanged.
- [ ] **Step 2: Write the failing tests:** `targets.test.tsx` lists today's violations (the date cells at 360 dp among them); the cell style math gives 48 dp at width 360.
- [ ] **Step 3: Run.** Run: `cd code && npx jest targets a11y MonthGrid DateSheet`. Expected: FAIL in `targets`, PASS in `a11y`.
- [ ] **Step 4: Implement, then run to pass.**
- [ ] **Step 5: C1-C3.** Normal risk.
- [ ] **Step 6: C4.** Message: `Assert 48 dp targets on every screen; widen date cells at 360 dp (Phase 8 T22, doc 19 §1)`.

---

### Task 23: APK permission audit script — dispatch (worker, sonnet, medium) · Group I

**Files:**
- Create: `code/scripts/permissions.js` (the one permission list), `code/scripts/apk-perms.js`, `code/scripts/__tests__/apk-perms.test.js`
- Modify (main thread, Step 0): `code/package.json` script `"apk:perms": "node scripts/apk-perms.js"`

- `permissions.js` exports `BLOCKED` (the names that `app.json` blocks, PL8-21: `INTERNET`, `ACCESS_NETWORK_STATE`, `READ_EXTERNAL_STORAGE`, `WRITE_EXTERNAL_STORAGE`, `SYSTEM_ALERT_WINDOW`, and `VIBRATE` unless OQ8-6) and `NEVER` (names that no installed manifest declares today, which the audit checks stay absent: `ACCESS_WIFI_STATE`, `CHANGE_NETWORK_STATE`, `MANAGE_EXTERNAL_STORAGE`, `READ_SMS`, `RECEIVE_SMS`, `READ_CONTACTS`, `ACCESS_FINE_LOCATION`, `ACCESS_COARSE_LOCATION`, `CAMERA`, `RECORD_AUDIO`, `POST_NOTIFICATIONS`). Task 28's test reads `BLOCKED`, so the two lists cannot drift.
- `apk-perms.js` reads the APK as a zip (central directory, `zlib.inflateRawSync`; no new package) and takes `AndroidManifest.xml`. It lists every string in the binary string pool that starts with `android.permission.` or ends with `.permission.<NAME>`. It exits 1 if any name is in `BLOCKED ∪ NEVER`, and prints the others. A string in the pool is an upper bound on what is declared, so a pass is certain, and a failure is checked by hand.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** a synthetic zip built in the test, whose string pool holds `android.permission.USE_BIOMETRIC`, passes; one that holds `android.permission.INTERNET` exits 1 and names it; a missing file or a non-zip exits 1 with a plain message; `BLOCKED` and `NEVER` share no name.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest scripts/__tests__/apk-perms`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command.
- [ ] **Step 5: C1-C3.** Normal risk.
- [ ] **Step 6: C4.** Message: `Add the APK permission audit and the one permission list (Phase 8 T23, doc 20 §8)`.

---

### Task 24: Text-scale audit (T-130) — dispatch (worker, sonnet, high) · Group H

**Files:**
- Create: `code/src/app/__tests__/textScale.test.tsx`
- Modify: only files where the audit finds a truncated amount (at most 3; else split)

- PL8-15, with the hero allowlist from OQ8-8 (default: the nine heroes at 1.5 and the calendar days at 1.4). If the owner removes the caps, this task removes them too.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the test** over every screen and sheet (reuse `a11yTree.ts`), at font scale 1 and 2.
- [ ] **Step 2: Run.** Run: `cd code && npx jest textScale`. Record violations; fix each test-first, or allowlist it with the brief's reason.
- [ ] **Step 3: C1-C3.** Normal risk.
- [ ] **Step 4: C4.** Message: `Pin T-130: no amount can truncate at 200% text (Phase 8 T24)`.

---

### Task 25: Group K labelled checks (T-132, T-133, T-135) — dispatch (worker, sonnet, medium) · Group H

**Files:**
- Create: `code/src/app/__tests__/groupK.test.tsx`

- T-132: every pressable, switch and input on every screen has a role and a name (the sweep's rule 1, named). T-133: on Home, Accounts and Account detail, "Money available" and "Owed" are two focus stops whose labels never share one stop. T-135: every chart (Overview columns, calendar, Where it goes bars, category columns, limit bars) has its caption and a table of every value (rule 8, named).

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the tests.** Each starts RED in the worker's worktree by breaking one label (proof, discarded).
- [ ] **Step 2: Run.** Run: `cd code && npx jest groupK`. Expected: PASS on the real tree.
- [ ] **Step 3: C1-C3.** Normal risk.
- [ ] **Step 4: C4.** Message: `Name Group K checks T-132, T-133 and T-135 (Phase 8 T25)`.

---

### Task 26: F-03 by screen reader (T-134) — dispatch (worker, sonnet, high) · Group H

**Files:**
- Create: `code/src/__tests__/f03ScreenReader.test.tsx`

- PL8-27. Real services over D-02 in `:memory:`; only `getByRole`, `getByLabelText` and `getAllByRole` queries. Steps: the FAB by its label → the sheet title gets focus → the "Spent" radio is selected → amount by keypad buttons ("3", "0", "0", "0") and, separately, by hardware keys (Task 15) → the tile "Food & Groceries, n of N" → "Save" → `announceForAccessibility` called with the saved text and ". Undo" (Task 8) → the Undo button by its label works. Count the steps; doc 19 §10 asks "a reasonable number".
- The TalkBack script for the phone (F-03, F-10, F-14, F-22; doc 19 §13) goes into `docs/build/tasks/P8-close.md` at the close.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the test.**
- [ ] **Step 2: Run.** Run: `cd code && npx jest f03ScreenReader`. Fix a real gap test-first.
- [ ] **Step 3: C1-C3.** Normal risk.
- [ ] **Step 4: C4.** Message: `Pin T-134: record an expense with accessible queries only (Phase 8 T26)`.

---

### Task 27: Parameterised-SQL scan rule — inline · Group I

**Files:** `code/scripts/scan.js`, `code/scripts/__tests__/scan.test.js`

- PL8-22. The main thread lists the 77 interpolations (inventory row 23) and checks that each is a schema identifier constant or a placeholder builder. It writes the allowlist with one comment per expression.
- The rule also catches SQL built with `+`: a string literal that holds a SQL keyword, joined with `+` to an expression that is not a literal and not on the allowlist (for example `transactionRepository.ts:293` builds SQL this way, and must pass).

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:**
  - `` `SELECT * FROM transactions WHERE note = '${note}'` `` in `src/data/x.ts` → SQL-PARAM;
  - `"SELECT * FROM t WHERE note = '" + note + "'"` → SQL-PARAM;
  - `` `SELECT ${COLUMNS} FROM transactions` `` → clean;
  - the real tree passes.
- [ ] **Step 2: Run to verify they fail.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Then `node scripts/check.js --scan-only`.
- [ ] **Step 5: C1-C3.** High risk (boundary). Reviewers: spec (sonnet, high), quality (sonnet, high).
- [ ] **Step 6: C4.** Message: `Allow only listed expressions inside SQL templates and concatenations (Phase 8 T27, doc 31 8.5)`.

---

### Task 28: Block the network and storage permissions — inline · Group I

**Files:** `code/app.json` (main-thread file); Test: `code/src/__tests__/appConfig.test.ts` (create)

- PL8-21. The main thread first reads `@expo/config-plugins/build/android/Permissions.js` to confirm the key and the name form. This is config, not code: the B3 signal is the test below and the EAS APK audit at the close.

- [ ] **Step 0: C0.** Runs after Task 23 (it reads `scripts/permissions.js`).
- [ ] **Step 1: Write the test:** `app.json` `expo.android.blockedPermissions` equals `BLOCKED` from `scripts/permissions.js`, each as `android.permission.<NAME>`; `expo.android.permissions` adds no name from `BLOCKED ∪ NEVER`.
- [ ] **Step 2: Run to verify it fails, then edit `app.json`, then run again.** Run: `cd code && npx jest appConfig`.
- [ ] **Step 3: C1-C3.** Normal risk. **Phone check** at the close: the EAS APK passes `npm run apk:perms`, and the app opens and records a transaction with no network permission.
- [ ] **Step 4: C4.** Message: `Block network, storage and overlay permissions in the release manifest (Phase 8 T28, doc 20 §8)`.

---

### Task 29: Benchmark after-table and Group L — dispatch (worker, sonnet, medium) · Group J

**Files:**
- Modify: `code/perf/benchmark.perf.ts` (labels T-137, T-138, T-139 on their rows)

- Re-run `npm run perf:bench` (and `BENCH_LARGE=1` once) on a quiet machine after Tasks 6b, 7, 9, 10a and 13. The task log holds before and after side by side, row by row, with doc 21 budgets. Any 10k row still over budget on the desktop proxy is named for Task 30 or the phone.

- [ ] **C0-C4.** Message: `Record the Phase 8 benchmark after-table and label Group L rows (Phase 8 T29)`.

---

### Task 30: Bill-state re-anchor — dispatch (worker, sonnet, high) · Group J (after 29) · **conditional**

Runs only if Task 29's 10k after-table shows Home, Plan or a transaction detail over budget and the read counts point at `readBillState` (`phase-5.md:1278`). Otherwise it is closed as "not needed" with the numbers. Design per `phase-5.md:1278` (re-anchor at the first unresolved occurrence after freezing earlier outcomes, PL5-11); files at most 3; results identical (every bill test unchanged); before and after counts. High risk (bill matching): spec reviewer opus, high.

---

### Tasks R1-R4: The rollup cache — **only on an OQ8-4 GO** · Group R

Each is high risk; spec reviews are **opus, high**. Design PL8-3.

- **R1 (worker, sonnet, high):** `code/src/domain/metrics/rollups.ts`: `buildRollups(rows, periods, monthStartDay): RollupRow[]` per doc 03 §11.1 content rules (a start and a move never count; a correction counts in 'all' only). Test: for every built dataset and every period, the rollup equals the figures the existing domain functions compute.
- **R2 (worker, sonnet, high):** `code/src/data/repositories/rollupRepository.ts` (read by version and periods; write; delete older versions; clear) and the post-commit carry-forward hook in the write queue (`createServices.ts` wiring by the main thread). Tests: a failure in the hook leaves the save committed and the cache empty; restore, import, erase and migration clear the table; the `total_changes()` check is untouched (Writer tests unchanged); the add-flow pins do not move.
- **R3 (worker, sonnet, high):** `reportService.ts` and `limitService.ts` read history months through the repository with a direct-read fallback on a miss. Tests: identical outputs; read counts drop on a warm cache.
- **R4 (worker, sonnet, high):** `cacheEquivalence.test.ts` adds cache-on vs dropped vs poisoned over every dataset and over a seeded sequence of 200 edits, deletes and Undos; scan rule ROLLUP passes.

---

### Task 31a: Lock preferences and ports — dispatch (worker, sonnet, medium) · Group K · gate P8-LOCK

**Files:**
- Modify: `code/src/domain/entities.ts` (`Preferences` gains `appLockEnabled: boolean`, `lockDelaySeconds: 0 | 60 | 300 | 900`), `code/src/data/repositories/preferencesRepository.ts` (read both; `withAppLock`, `withLockDelay`, setters)
- Create: `code/src/application/lock/lockPort.ts` (types only)
- Test: `preferencesRepository.test.ts` (extend)

```ts
export type DeviceLockLevel = 'none' | 'secret' | 'biometric';
export type AuthResult = { ok: true } | { ok: false; reason: 'cancelled' | 'failed' | 'lockout' | 'unavailable' };
export interface LockPort {
  level(): Promise<DeviceLockLevel>;
  authenticate(promptMessage: string): Promise<AuthResult>;
  openSecuritySettings(): Promise<void>;
}
export interface ScreenGuardPort { setSecure(on: boolean): Promise<void> }
```

- [ ] **C0; RED:** the repository reads `app_lock_enabled = 1, lock_delay_seconds = 300` as `true, 300`; the setters write them; a value outside the CHECK is refused by SQLite. **GREEN; C1-C4.** Normal risk. Message: `Read and write the app-lock preferences; add the lock ports (Phase 8 T31a)`.

---

### Task 31c: Lock settings stay on the phone across a restore — dispatch (worker, sonnet, high) · Group K (high risk) · gates P8-LOCK, OQ8-12

**Files:**
- Modify: `code/src/data/portability/bulkWrite.ts` (L170: keep `app_lock_enabled` and `lock_delay_seconds` as device facts, as `last_backup_at` is kept), `code/src/data/dump.ts` (L68: blank both in `portableDump`, as `last_backup_at` is blanked)
- Test: `bulkWrite.test.ts`, the dump test (extend)

- PL8-31 (the OQ8-12 default). The backup format does not change: a backup still holds both columns, and a restore ignores them.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:**
  - a backup with the lock on, restored onto a device with the lock off, leaves the lock off;
  - the reverse leaves it on, with the device's delay;
  - T-75 and the dump compare still pass;
  - a CSV import leaves both columns unchanged. This proves that import does not touch preferences; if it does, the worker stops and reports;
  - an erase leaves both columns unchanged.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest bulkWrite dump`. Expected: FAIL on the first two.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command, the portability acceptance suite.
- [ ] **Step 5: C1-C3.** High risk (restore). Reviewers: spec (**opus, high**), quality (sonnet, high).
- [ ] **Step 6: C4.** Message: `Keep the app-lock settings on the phone across a restore (Phase 8 T31c)`.

---

### Task 32: Release timing ring — dispatch (worker, sonnet, medium) · Group K · gate OQ8-5

**Files:**
- Modify: `code/src/app/perf/marks.ts`
- Test: `code/src/app/perf/__tests__/marks.test.ts`

- PL8-5. `PerfLabel` gains `cold_start_ms`; `timedMark` and `useOpenMark` record into the ring in every build; the console line stays `__DEV__` only; `readTimings(): Record<PerfLabel, { p50: number; p95: number; n: number }>` and `markColdStart(startedAt)`. The ring holds only label and whole milliseconds.

- [ ] **C0; RED:** with `__DEV__` false, a `timedMark('save_ms', …)` records one value and prints nothing; the ring keeps the last 50; `readTimings` gives p50 and p95 by nearest rank; the result of the wrapped call passes through. **GREEN; C1-C4.** Normal risk. Message: `Keep the last add-sheet, save and cold-start times in memory in every build (Phase 8 T32)`.

---

### Task 33: DiagnosticsService — dispatch (worker, sonnet, medium) · Group K · gate OQ8-5

**Files:**
- Create: `code/src/application/diagnosticsService.ts`
- Modify: `code/src/data/repositories/diagnosticsRepository.ts` (`databaseBytes()` from `PRAGMA page_count` and `page_size`)
- Test: `code/src/application/__tests__/diagnosticsService.test.ts`

```ts
export interface DiagnosticsService {
  overview(): Promise<Result<{ entries: readonly StoredDiagnostic[]; total: number; databaseBytes: number }>>;
  exportText(folder: FolderRef, timings: TimingSummary): Promise<Result<FileRef>>;  // PL8-29, FilePort.writeTextVerified
  prune(): Promise<void>;                                                            // startup, PL8-9
}
```

- [ ] **C0; RED:** the overview lists newest first and the byte count is positive; the export text has the header line, one line per row with the five fields and the timings, and no sentinel from the Task 19 dataset; a write failure returns the FilePort error. **GREEN; C1-C4.** Normal risk. Message: `Read, size and export the diagnostics log (Phase 8 T33)`.

---

### Task 34: Backup and export size refusal (M1) — dispatch (worker, sonnet, high) · Group L · gate G8

**Files:**
- Modify: `code/src/application/backupService.ts` (L298-315), `code/src/application/csvService.ts` (export)
- Test: `backupService.test.ts`, `csvService.test.ts` (extend)

- Before any write, the UTF-8 length of the backup text, or of each CSV file and their total, is compared with `MAX_BACKUP_BYTES`; above it, the service refuses with the G8 message id and writes nothing, so "Last one" never records a backup that cannot be restored. The main thread adds the approved message to `errors.ts` first.

- [ ] **C0; RED:** a backup text of `MAX + 1` bytes is refused, no file is written and `last_backup_at` is unchanged; at `MAX` it is written; the CSV export the same. **GREEN; C1-C4.** Normal risk. Message: `Refuse a backup or export that could never be restored (Phase 8 T34, Phase 7 M1)`.

---

### Task 31b: App-lock policy and service — dispatch (worker, sonnet, high) · Group L (high risk) · gate P8-LOCK (lock-off branch: OQ8-12)

**Files:**
- Create: `code/src/domain/appLock.ts`, `code/src/application/appLockService.ts`, `code/src/testfixtures/fakeLock.ts`
- Test: `code/src/domain/__tests__/appLock.test.ts`, `code/src/application/__tests__/appLockService.test.ts`

- PL8-16, PL8-17, PL8-19, PL8-31.
- `enable()` refuses with `no_device_lock` when `level()` is `'none'`; otherwise it asks once and writes on success. `disable()` asks once. `setDelay` writes. `lockNow`, `unlock` and `onAppState` write nothing.
- The screen guard is on whenever the lock is on (from `start()`), and off after `disable()`.
- `suspendWhile(p)` is bounded: an absence longer than `SUSPEND_CAP_MS = 30_000` locks on return even while suspended (PL8-17).
- `refresh()` re-reads the stored status. Task 41 calls it after a restore, an import, an erase, a recovery reload and "Start again".
- `checkDeviceLock()` runs at `start()` and on each foreground. When the lock is on and `level()` is `'none'`, it turns the lock off through the Writer and returns `{ turnedOff: true }`, so the gate can show the G8 notice once (OQ8-12).

- [ ] **Step 1: Write the failing tests:**
  - `shouldLock` table: cold start with the lock on → locked; back after 59 s with delay 60 → open; after 61 s → locked; delay 0 → locked on any return; lock off → never locked; suspended and back after 20 s → not counted; suspended and back after 31 s → locked;
  - enable on a phone with no lock refuses and writes nothing;
  - a cancelled prompt writes nothing;
  - a successful enable writes `app_lock_enabled = 1` through the Writer (one `canonical_version` bump) and sets the guard;
  - `disable` clears both;
  - a return from the PIN screen inside `suspendWhile` does not re-lock with delay 0;
  - `lockNow` locks and writes nothing;
  - `unlock` with `lockout` stays locked and reports the reason;
  - lock on with `level()` `'none'` → `checkDeviceLock()` turns it off, returns `turnedOff: true`, and clears the guard;
  - after the stored value changes underneath (a restore in the test), `refresh()` reports the new value.
- [ ] **Steps 2-4:** run (`npx jest appLock appLockService`), see FAIL, implement, see PASS.
- [ ] **Step 5: C1-C3.** High risk (the lock guards the figures). Reviewers: spec (**opus, high**), quality (sonnet, high).
- [ ] **Step 6: C4.** Message: `Add the app-lock policy and service over the phone's own lock (Phase 8 T31b, F-34)`.

---

### Task 35: Lock and screen-guard adapters — dispatch (worker, sonnet, high) · Group L (high risk) · gates P8-LOCK, P8-SECURE

**Files:**
- Create: `code/src/application/lock/expoLockPort.ts`, `code/src/application/lock/expoScreenGuard.ts`, `code/src/application/lock/webLockPort.ts`
- Test: `code/src/application/lock/__tests__/expoLockPort.test.ts` (with `jest.mock` of the packages)

- Step 0 (main thread): after the EXPLICIT owner yes, `npx expo install expo-local-authentication expo-screen-capture`; then `npx expo-doctor`. The worker reads both packages' `.d.ts` files and Android sources and records in the task log: the functions used, any network use (expected none) and every permission in their `AndroidManifest.xml` files. A permission outside doc 20 §10 goes to Task 28's list (main thread).
- `level()`: `getEnrolledLevelAsync` mapped to `'none' | 'secret' | 'biometric'`. `authenticate(msg)`: `authenticateAsync({ promptMessage: msg, disableDeviceFallback: false })`, mapping `user_cancel`/`system_cancel` → cancelled, `lockout` → lockout. `openSecuritySettings()`: `Linking.sendIntent('android.settings.SECURITY_SETTINGS')`. `setSecure`: `preventScreenCaptureAsync` / `allowScreenCaptureAsync`. Web adapter: `level()` is `'none'` (test tool).
- If OQ8-2 is no, `expoScreenGuard.ts` is not created and `setSecure` is a no-op port.

- [ ] **C0; RED:** each mapping above, with mocked package functions; the web port reports `'none'`; scan rule B-LOCK passes. **GREEN; C1-C3.** High risk. Reviewers: spec (**opus, high**), quality (sonnet, high). **C4.** Message: `Add the Android lock and screen-guard adapters (Phase 8 T35)`.

---

### Task 37: Copy-only fixes — dispatch (worker, sonnet, medium) · Group L · gate G8

**Files:** `code/src/app/screens/settings/AboutScreen.tsx` (the doc 20 §7 line), `code/src/app/screens/add/QuickAccountSheet.tsx` (L124, the refund-sheet wording); tests: their existing tests (`accountPicker.test.tsx:339, 363` change with the wording).

- [ ] **C0; RED** (brownfield flip: assert the approved new text; watch it fail); **GREEN; C1-C4.** Normal risk. Message: `Add the About deletion line and fix the refund-sheet account line (Phase 8 T37)`.

---

### Tasks 38a-38d: Interactive boundary token and the extended contrast audit — dispatch (worker, sonnet, medium) · Group N · gates OQ8-9, G8

`colors.border` is used in 23 `src/app` files (inventory correction 18), on controls and on dividers alike. Only control boundaries change.

- **38a (first):** `code/src/app/theme/tokens.ts` (`borderStrong` in 16 pairs), `code/src/app/components/TextField.tsx`, `code/src/app/components/Button.tsx` (only if a variant draws a border); test `tokens.test.ts`. The audit adds three checks: `borderStrong` on `surface` and `bg` is at least 3:1; chart elements (bar fills, and the hatch stripe as the brief maps it) are at least 3:1 on their track, or a printed value sits beside them (doc 19 §3); the selected segment indicator is at least 3:1 against its track. The audit is RED first (it fails for `border` today). 38a also writes in its task log a classification of all 23 uses (control boundary, or divider and card), and that list sets the runs below.
- **38b, 38c, 38d (after 38a, in parallel):** at most 3 control files each, from 38a's list. Candidates from grep, to be confirmed: `CategoryGrid`, `IconGrid`, `DueDayPicker` · `TimeSheet`, `PayeeField`, `FilterBar` · `MonthGrid` or `DateSheet`, `BillFieldSheets`, `QuickAccountSheet`. `ChipGroup`'s selected indicator goes into the run with the fewest files. If the list holds more than 9 control files, the main thread adds 38e.
- 38b-38d change only which token a style uses. That is appearance only (F4 boundary). The B3 signal is visual inspection at the browser check, disclosed as such, plus `npm run check`.

- [ ] **C0; RED** (the 38a audit fails); **GREEN; C1-C4** per run. Normal risk. Message: `Give interactive boundaries 3:1 in all 16 pairs (Phase 8 T38x, T-131)`.

---

### Task 41a: Service members, route types and the lock context — inline (4 main-thread files, so it is never dispatched) · Group M (first)

**Files (main-thread):** `code/src/application/createServices.ts` and `deviceServices.ts` (`AppServices` gains `lock` from Task 31b with the Expo or web port, and `diagnostics` from Task 33; a member whose gate is closed is not added), `src/app/navigation/routes.ts` (param types `AppLock`, `TurnOnLock`, `Diagnostics`), `code/src/app/lock/LockContext.tsx` (create: `{ locked: boolean }`, default `false`, with a provider that Task 36 drives).

- This step comes before Group M's dispatches, because Tasks 36, 39 and 40 import these types (feasibility review F8). The navigator registration and the startup wiring stay in Task 41.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing test:** `createServices(...)` returns `lock` and `diagnostics` objects with the methods of Tasks 31b and 33; `useLockState()` returns `locked: false` outside a provider.
- [ ] **Step 2: Run to fail, implement, run to pass.** Run: `cd code && npx jest createServices LockContext`.
- [ ] **Step 3: C1-C3.** Normal risk (wiring only).
- [ ] **Step 4: C4.** Message: `Add the lock and diagnostics service members, route types and the lock context (Phase 8 T41a)`.

---

### Task 36: Lock gate, lock screen and sheets hidden while locked — dispatch (worker, sonnet, high) · Group M (high risk) · gate P8-LOCK (+ G8 for the lockout line and the lock-off notice)

**Files:**
- Create: `code/src/app/lock/LockGate.tsx`, `code/src/app/lock/LockScreen.tsx`
- Modify: `code/src/app/components/BottomSheet.tsx` (reads `useLockState()`)
- Test: `code/src/app/lock/__tests__/LockGate.test.tsx`, `BottomSheet.test.tsx` (extend)

- PL8-18. `LockGate` drives `LockContext`. Until the lock status is known, it renders only the background. When locked, it renders `LockScreen` over the children, and the children get `importantForAccessibility="no-hide-descendants"`, `accessibilityElementsHidden` and `pointerEvents="none"` (FX-36).
- **Sheets:** each `BottomSheet` is its own `Modal` window (inventory correction 8), which the overlay cannot cover. While `locked` is true, `BottomSheet` passes `visible={visible && !locked}` to its `Modal`. It does not call `onRequestClose`, and it does not run its close effects (focus return, undo-toast handling): those keep keying on `visible`. The sheet's state is kept, and the sheet comes back after unlock.
- `LockScreen`: prototype copy (inventory §2), a heading role, a polite status line, "Unlock" (at least 48 dp), the no-recovery line. Android back on the lock screen leaves the app and never reveals it. `AppState` changes go to `onAppState`.
- **What survives a lock.** React Native's `Modal` renders `null` when `visible` is false (`Modal.js:283-285`), and so does its Jest mock. The sheet's children unmount while locked, so only state held above `BottomSheet` survives (for example the add sheet's model in `AddSheetHost`); state local to a sheet's children resets. The worker lists which sheets keep their entry and which reset, in the task log.
- **The test must not pass for the wrong reason.** Each sheet test asserts that `queryByTestId('sheet-modal')` is null while locked, and that no sheet label is found.

- [ ] **Step 1: Write the failing tests:**
  - a cold start with the lock on renders no Home label at any time;
  - while locked, the a11y snapshot finds only the lock screen's labels;
  - **with the add sheet open and ₹250 typed, background past the delay and then foreground: `queryByTestId('sheet-modal')` is null and no sheet label is found; after unlock the sheet shows again and still shows ₹250 (its state is held above `BottomSheet`), and `onRequestClose` was never called;**
  - Unlock calls `authenticate` with "Unlock the app" and opens on success;
  - cancel shows "Still locked. Tap Unlock to try again.";
  - lockout shows the G8 line;
  - lock on with `level()` `'none'`: the app opens, the G8 lock-off notice shows once, and `app_lock_enabled` is 0 (OQ8-12);
  - the recovery screen under the gate is hidden the same way.
- [ ] **Steps 2-4:** run (`npx jest LockGate BottomSheet`), see FAIL, implement, see PASS.
- [ ] **Step 5: C1-C3.** High risk. Reviewers: spec (**opus, high**), quality (sonnet, high). **Phone check** at the close: a sheet open, then the app switcher and a return past the delay; no sheet shows or speaks over the lock.
- [ ] **Step 6: C4.** Message: `Add the lock gate and lock screen, and hide every sheet while locked (Phase 8 T36, FX-36)`.

---

### Task 39: App lock settings, turn-on flow and the Settings rows — dispatch (worker, sonnet, high) · Group M (after 41a) · gates P8-LOCK, G8 (Diagnostics row: OQ8-5)

**Files:**
- Create: `code/src/app/screens/settings/AppLockScreen.tsx` (S-41), `code/src/app/screens/settings/TurnOnLockScreen.tsx` (S-46)
- Modify: `code/src/app/screens/settings/SettingsScreen.tsx` (rows "App lock" with "On"/"Off" first in "App"; "Diagnostics" if OQ8-5)
- Test: `AppLockScreen.test.tsx`, `TurnOnLockScreen.test.tsx`, `SettingsScreen` tests

- S-41 per prototype 3994-4018: the switch (`role="switch"`, state announced); delay options as a radio group with "Chosen" on the current one; "Lock now"; the two explanation sections and the note. Turning the switch on opens S-46: the BD-17 screen, one phone prompt, then the delay choice; at most three screens. Phone with no lock: the switch stays off and cannot turn on; the G8 sentence and button (`openSecuritySettings`, inside `suspendWhile`). Turning off asks the phone once.

- [ ] **Step 1: Write the failing tests:** each state (off, on, no lock, turning on, prompt cancelled); the delay radio writes 0/60/300/900; Lock now locks; every control has a role, a name and its state; the Settings row says "On" or "Off".
- [ ] **Steps 2-4:** run, FAIL, implement, PASS.
- [ ] **Step 5: C1-C3.** Normal risk (the service is high risk and already reviewed).
- [ ] **Step 6: C4.** Message: `Add the App lock settings, the turn-on flow and the Settings rows (Phase 8 T39, S-41, S-46)`.

---

### Task 40: Diagnostics screen and export — dispatch (worker, sonnet, high) · Group M (after 41a) · gates OQ8-5, G8

**Files:**
- Create: `code/src/app/screens/settings/DiagnosticsScreen.tsx`
- Test: `DiagnosticsScreen.test.tsx`

- Layout from the brief: database size; release timings (p50 and p95 per label, with "Not measured yet" or the G8 equivalent when empty); the log rows (time, event, rule, table, record ID), newest first; "Export as text" (folder picker inside `suspendWhile` if the lock exists; result toast with the returned file name). Six states (T-70).

- [ ] **C0; RED:** each state; the export calls the service and announces the result; no amount, name or note can appear (rows carry only the five fields); every control labelled. **GREEN; C1-C4.** Normal risk. Message: `Add the Diagnostics screen and its text export (Phase 8 T40, S-45)`.

---

### Task 41: Wiring — inline · Group O

**Files (main-thread):** `code/src/application/createServices.ts`, `deviceServices.ts` (startup `prune` after the checks pass, ignoring failure, PL8-9; `lock.refresh()` after a restore, an import, an erase, a recovery reload and "Start again", PL8-31), `code/App.tsx` (`LockGate` outside the navigator, around Home, recovery and newer-version screens; `markColdStart` at the first Home commit), `code/perfStart.ts` (create: records the start time when it loads) imported as the **first** line of `code/index.ts` (ES imports are hoisted, so a statement in `index.ts` would run after `App` and its whole import tree have loaded), and the Settings stack registration of `AppLock`, `TurnOnLock` and `Diagnostics` (the route types came in Task 41a).

- [ ] **C0; RED:** `App.test.tsx`: with the lock on, the first render shows the lock screen and no Home label; after a restore that leaves the stored lock value changed, the gate follows the new value without a restart; with the database unreadable and the phone locked, recovery is behind the lock (PL8-18); startup prunes the log to 500 and keeps markers; a prune failure still opens Home; each new route renders. **GREEN; C1-C4.** High risk (startup). Reviewers: spec (opus, high), quality (sonnet, high). Message: `Wire app lock, diagnostics and log pruning into startup and Settings (Phase 8 T41)`.

---

### Task 42: Screen-state sweep and startup with the lock — inline · Group O

**Files:** `code/src/app/__tests__/screenStates.test.tsx`, `a11y.test.tsx` (add the new screens to the sweep).

- [ ] **C0; RED:** every new screen renders its six states (T-70); Back from each returns to its origin (T-72); the a11y sweep covers AppLock, TurnOnLock, Diagnostics and the lock screen. **GREEN; C1-C4.** Message: `Sweep Phase 8 screens for states, Back and accessibility (Phase 8 T42)`.

---

### Task 43: Polish and accessibility review — dispatch (reviewer, sonnet, high), fixes inline or by a worker · Group P

- `design-taste-frontend` (app-screen mode) over the Phase 8 screens and the changed shared components against the briefs: hierarchy, the lock screen at 360 × 640 and 200% text, S-41 switch and radio states, the Diagnostics rows at 200%, the boundary token in light and dark. Fixes follow F4.
- [ ] **C0-C4.** Message: `Polish Phase 8 screens and fix accessibility findings (Phase 8 T43)`.

---

### Task 44: Spec amendments and logs — inline · Group P

**Files:** `docs/shared/19_Accessibility.md` (§1 date grid note PL8-13; §2 hero exception per OQ8-8; §13 the automated rules that now exist), `docs/engineering/20_Security_Privacy.md` (§8 the blocked permissions and the APK audit; §10 biometrics are an install-time permission; §4 the app-opened system screens rule PL8-17, if app lock is built), `docs/engineering/21_Performance.md` (§8 the read-count gate and the benchmark command, PL8-4; §5 the list memory note), `docs/engineering/15_Recomputation_Spec.md` (§5 the cache decision: OQ8-4 answer, and PL8-3 if GO), `docs/engineering/22_Acceptance_Test_Suite.md` (T-128 and T-142 notes), `docs/shared/Requirements_Exceptions.md` (EX-16 hero caps, EX-17 date-grid separation, EX-18 list memory cap), `docs/design/32_Decisions_Log.md` (PL8-1 to PL8-32, the owner answers, conflicts 1-17). Each amended section gets an "Amended 2026-12-xx per …" line.

- No behaviour change: the B3 signal is a re-read of the diff and a grep that each cited ID exists.
- [ ] **C0-C4.** Message: `Amend docs 15, 19, 20, 21 and 22 and log Phase 8 decisions (Phase 8 T44)`.

---

## Phase close (docs/build/README.md "Phase end"; owner rule 2026-12-27; format as `docs/build/tasks/P7-close.md`)

Log: `docs/build/tasks/P8-close.md`.

1. **Whole-phase review.** A reviewer subagent (opus, high; reason: Phase 8 is the non-functional release gate and changes startup, restore and the Writer's reads) reviews the phase against this plan and doc 28 Phase 8 "Done when". It checks that each T-id in the coverage table maps to a passing test or a named phone check; that Tasks 6b, 7, 9, 10a, 13 and 31c changed no result; that every log path is sanitised; that the scan rules hold; that the lock hides everything and stores no secret; and that every carried item landed or is re-deferred with a reason.
2. **Checks.** `cd code && npm run check && npx expo-doctor`. Quote the output, the test count, the perf count and every re-pin.
3. **Senior review.** One agent, model **opus**, high effort, briefed as a senior engineer expert in Expo SDK 58, React Native 0.88 on Android, SQLite and accessibility services. It reviews `git diff 47e78b1..HEAD -- code/` for: the lock lifecycle on Android (BiometricPrompt, the device-credential activity, AppState, the secure flag, process death); TalkBack behaviour of the changed sheets, toasts and the amount input; the lean startup read; the batched inserts and the WAL truncate; the Writer's batched pre-image read; and the manifest merger with `blockedPermissions`. HIGH findings are fixed with tests before sign-off; others go to Deferred.
4. **Browser check on Expo web** (`docs/build/browser-scenarios.md`). `cd code && npx expo start --web --port 8082`, Playwright at 360 × 760, fresh profile. Re-run groups 1-30, then add and run:
   - **31 Keyboard amount:** open the add sheet, type "2500" on the keyboard, see ₹2,500; Backspace; Save with Enter.
   - **32 Reduce motion:** with `prefers-reduced-motion: reduce` emulated, sheets open with no animation.
   - **33 App lock (web):** Settings "App lock" row; S-41 shows the no-lock state (the web port has no lock), the switch cannot turn on (if OQ8-1 yes).
   - **34 Diagnostics:** Settings "Diagnostics"; rows and size; "Export as text" downloads a file holding no payee or note (if OQ8-5 yes).
   - **35 Focus and announcements:** open and close a sheet; focus returns to the opener (accessibility snapshot); one "Close" in the sheet.
   A REAL failure is fixed with a RED test first, re-reviewed and re-checked; a web-only issue is logged only. Two failed attempts at one failure: stop and report.
5. **Quiet perf re-measure.** `npm run perf`, `npm run perf:portability`, `npm run perf:bench` on a quiet machine; the before and after table in the close log.
6. **Group K and L status table** in the close log: each T-id with its test or phone check and its state.
7. **Sign-off: "signed off, pending phone checks".** Under the owner's authorisation, Phase 8 counts as signed off, pending phone checks, once every unblocked task passes check and review, the browser check passes and the reviews' HIGH findings are fixed. Tasks blocked by an EXPLICIT question stay listed under "Awaiting owner"; the sign-off names them. T-134, T-137 and T-138 stay open in the Group K and L table until the phone run in step 8 passes, and the close log says so. Record it in PROGRESS.md. **No merge to `main`.**
8. **Later, with the owner (phone checks; OQ8-10 for the EAS build):**
   - EAS APK: `npm run apk:size -- <apk>` and `npm run apk:perms -- <apk>`; the app opens with no network permission.
   - TalkBack script: F-03, F-10, F-14, F-22 (written in the close log); toasts spoken once with "Undo"; one "Close" per sheet; focus back to the opener; spoken amounts, dates and percents (PL8-28).
   - 200% text at 360 × 640 and 320 dp wide on Home, Transactions, the add sheet, Overview, a detail; hero wrapping; the keyboard never covers a sheet's actions.
   - A hardware keyboard (or a Bluetooth one) in the amount field; Escape closes a sheet; arrow keys move through the category grid.
   - App lock: turn on (one prompt); cold start locked; each delay; Lock now; the PIN fallback returns without a re-lock loop; a backup's folder picker with "Immediately" does not lock mid-flow; the app switcher is blank, **also with a sheet open** (does the secure flag reach the `Modal` window?); **with a sheet open and money typed, background past the delay: no sheet shows, speaks or takes a touch over the lock, and the sheet and its entry come back after unlock**; no lock set → the button opens security settings; turn off; **restore a backup made with the lock on onto the phone with the lock off: it stays off; turn the lock on, remove the phone's screen lock, return: the app opens, turns the lock off and says so once (OQ8-12)**.
   - Release-build timings from S-45 after 10 opens and 10 saves on D-14 at 10k (the owner loads it through a CSV import or a restore of the D-14 backup, if provided): add-sheet open ≤ 100 ms, save ≤ 80 ms, cold start (JS part) within doc 21 §4; list scroll over 5,000 rows in the Perf Monitor (T-141, recorded).
   - A 10k restore time; a 32 MiB backup and its restore (Phase 7 M2, M3).
9. Then Phase 6 if G-30, G-38 and G-40 are answered; otherwise Phase 9.

## Deliberately out of scope

Every loan and lending behaviour, word and row (D-03c, EX-07) · PDF (BD-06) · the widget S-42 and catch-up S-43 (Phase 9) · T-80 banned-terms lint (Phase 9, PL8-26) · motion polish and the 200 ms toast fade (Phase 9) · the Preferences screen, theme following the system, show paise (G-60) · database encryption at rest (D-30b) · an app PIN of any kind (D-30a) · keypad haptics unless OQ8-6 says yes · eslint unless OQ8-7 says yes · `@shopify/flash-list` (FlatList stays; a failing phone scroll check reopens it as an owner question) · a spoken-number formatter unless the phone check fails (PL8-28) · the rollup cache unless OQ8-4 says GO · R-04, R-05 and T-140 (Phase 6; G-30) · a memory profiler run and T-142 (no tool) · navigation-state persistence across process death (doc 09 §7, doc 31 13.6: Phase 10) · an app-level error boundary (PROGRESS L276: Phase 10 crash handling) · a native module or custom dev client · a schema change of any kind · G-30, G-38, G-40, G-41, G-60.

## Deferred

- (Phase 6 close) Re-run Group K (`groupK.test.tsx`, `textScale.test.tsx`, `targets.test.tsx`) over every Phase 6 screen and chart; doc 28 makes Phase 8 depend on Phase 6, which is not built.
- (Phase 9 or on evidence) `shares.ts` `paise(part * 100)`: each row is now capped (Phase 7 T02), but a period total above ₹9×10^11 would still break shares (`phase-4.md:994`).
- (When `accountFormParts.tsx` is next touched) `parseBalance` duplicates `parseSignedAmountInput` (`phase-3.md:890`).
- (Phase 10) Older-Android device testing below Android 14 (BD-43 note; doc 31 13.1).
- (Phase 10) T-141 and T-142 at 50k on a device, with a profiler if one becomes available.
- (Phase 9) If the widget or catch-up needs notifications, `POST_NOTIFICATIONS` moves from `NEVER` in `scripts/permissions.js` after an owner answer (safety review S10).
- (After the phone check, if it fails) Sheet focus on show through `onShow` with a Jest seam (PL8-32).

## Planner's adversarial pass 1a (design)

One deliberate attempt to break this plan. Each finding names what fails and what changed.

1. **The cache cannot help where reads are slow.** Every save bumps `canonical_version` (`writer.ts:338`), so a version-keyed cache is empty after each save, and a rebuild reads every row because SQL-AGG forbids `SUM` in `src/data`. Updating rows inside the Writer would break its `total_changes()` check (`writer.ts:289`). **Changed:** OQ8-4 defaults to no-go with stated GO triggers; PL8-3 puts carry-forward after the commit in the write queue; T-128 is met by the poisoned-table harness (Task 4), which is a real test now and the equivalence harness later.
2. **"Immediately" can trap the person in a loop.** The phone's PIN fallback opens a separate Android screen, so the app goes to the background and returns; with delay 0 it re-locks at once. The same happens with the file picker during a backup. **Changed:** PL8-17 and `suspendWhile` (Task 31b tests the PIN return and a picker; OQ8-11; phone check in close step 8).
3. **The recents picture is taken before any background handler runs.** **Changed:** PL8-19 sets the secure flag from startup while the lock is on; OQ8-2 states that this also blocks screenshots.
4. **The lock can flash Home at cold start.** The lock preference is read asynchronously. **Changed:** `LockGate` renders only the background until the status is known; Tasks 36 and 41 assert no Home label in any render.
5. **Recovery can expose data with the lock on.** Recovery offers "save what can be read as CSV", and an unreadable database hides the lock preference. **Changed:** PL8-18 (fail closed when the phone has a lock); Task 41 tests it.
6. **The release APK will ask for the internet.** `expo-file-system`'s manifest declares INTERNET (inventory correction 2). **Changed:** PL8-21 and Task 28; Task 23's script verifies the EAS APK; `blockedPermissions` does not apply in Expo Go, so only the EAS build proves it (close step 8, OQ8-10).
7. **A lean startup read could quietly miss corruption.** **Changed:** PL8-6 requires equal findings over every dataset and fixture, existing tests unchanged, and an opus spec review.
8. **Batched inserts could exceed the parameter limit on the phone's SQLite.** The limit is 32,766 on recent builds and 999 on old ones; the device's value is not measured. **Changed:** PL8-7 caps at 999 parameters (still about 43 rows per statement for 23 columns).
9. **Retention could delete a migration marker**, and the runner would then retry a failed migration. **Changed:** PL8-9 keeps every `migration_failed_` row; Task 3 tests it.
10. **The guard could reject today's own log rows** (for example `INV-01`, `migration_failed_v2`, `erase_scrub_failed:<code>`), turning real diagnostics into `diag_rejected`. **Changed:** PL8-8's pattern is checked against every rule the five writers produce (Task 3 Step 1 lists them).
11. **A toast could be spoken twice** (live region plus announce). **Changed:** PL8-10 removes the live region.
12. **The add sheet is the survival path, and Task 15 changes its amount line.** **Changed:** the keypad stays the primary route, the add-flow pins must not move, and the reviewer reads the flow end to end; the phone checks the soft keyboard stays hidden.
13. **T-130 cannot be measured in Jest.** **Changed:** PL8-15 states what Jest can see (declared props in the rendered tree, layout choice at scale 2); the rest is the browser and the phone, disclosed.
14. **Doc 19 §1 cannot hold for the date grid at 360 dp.** **Changed:** PL8-13 and EX-17.
15. **The hero caps break a spec line nobody decided.** **Changed:** OQ8-8 with EX-16.
16. **New copy would be committed by a worker.** **Changed:** gate G8 is EXPLICIT; tasks with new lines are in Groups J-L, behind it.
17. **Phase 6 screens will not be covered.** **Changed:** Deferred line to re-run Group K at the Phase 6 close.

## Planner's adversarial pass 1b (feasibility against the code and the capacity rules)

1. **The lock preferences were assumed readable.** `Preferences` and its repository ignore both columns (inventory correction 6). **Changed:** Task 31a adds them before the service; no schema change.
2. **Task 31 as first drafted touched 5 files.** **Changed:** split into 31a (entity, repository, port types) and 31b (policy, service, fake); the adapters (35) depend only on 31a's ports, so they run beside 31b.
3. **Several tasks would extend `a11y.test.tsx` at once** (1,666 lines), which would collide in parallel worktrees. **Changed:** Task 22 moves the snapshot helper into `src/testfixtures/a11yTree.ts` (Revision 1, F6); Tasks 24, 25 and 26 each own a new test file and run after 22.
4. **`transactionRepository.ts` is shared by Tasks 6, 9 and 13.** **Changed:** they are in Groups B, C and D, in that order.
5. **`BottomSheet.tsx` is shared by Tasks 11 and 17, `AddSheet.tsx` by 15 and 20, `snapshot.ts` by 7 and 10, `DateSheet.tsx` by 18b and 22, `writer.ts` by 13 and 21, `backupService.ts` and `csvService.ts` by 10 and 34, `ChipGroup.tsx` by 22 and 38, `SettingsScreen.tsx` by the lock and diagnostics rows.** **Changed:** each pair is in different groups in dependency order; Task 39 owns both Settings rows.
6. **`RootNavigator.tsx`, `scan.js`, `app.json` and `package.json` are main-thread files.** **Changed:** Tasks 1, 17, 27 and 28 are inline; Tasks 2 and 23 get their scripts from the main thread at Step 0.
7. **A test that passes from the start proves nothing** (Tasks 4, 19, 25). **Changed:** each records a scratch-tree RED in the task log and never commits the scratch line.
8. **The release timing ring was dev-only by design** (`marks.ts`: `__DEV__` false does nothing). **Changed:** Task 32 records in every build with no I/O; only S-45 reads it; the console line stays dev-only.
9. **`npx expo install` needs the network.** The rule "no network" binds the app and the planner, not the owner-approved install. **Changed:** the install is a main-thread step after an EXPLICIT yes (Task 35 Step 0), as Phase 7 did for `expo-file-system`.
10. **Group sizes with reviewers.** A group of 4 dispatched tasks with high-risk reviews would need 8 agents. **Changed:** the order table says reviewers queue within the 4-agent limit; high-risk tasks are spread (B: 6 and 7; C: 10; D: 13; K: 31b and 35).

## Adversarial pass 2 (reviews)

Two reviewers read the Revision 0 plan: a safety review (opus, S1-S11) and a feasibility review (sonnet, F1-F11; F1 and F2 repeat S1 and S2). The planner re-checked each finding in the code before applying it. No finding was rejected. The changes are in Revision 1.

| ID | Finding | Checked in the code | How it is handled |
|---|---|---|---|
| S1 / F1 | An open sheet is a separate `Modal` window and stays visible, touchable and readable over the lock screen | `BottomSheet.tsx:179`; the only `Modal` in `src/app` (grep) | PL8-18 rewritten: `LockContext` makes every `BottomSheet` pass `visible={visible && !locked}` without closing. Task 36 owns `BottomSheet.tsx`; its test asserts the `sheet-modal` `visible` prop as well as the labels, because the Jest `Modal` mock renders children inline. Phone check added. |
| S2 / F2 | A restore copies the lock preferences, so a backup can lock the person out, or turn the lock off silently; lock state goes stale after restore, import, erase or recovery | `bulkWrite.ts:170-173`, `dump.ts:67-70` | New EXPLICIT question OQ8-12 with the default as PL8-31. New Task 31c (device-local columns). Task 31b adds `refresh()` and `checkDeviceLock()`; Task 36 and Task 41 test them; the lock-off notice is a G8 draft. |
| S3 | The lean read must keep `exclude_from_typical` and validate it, because `checkDatabase` also checks restore staging and migrations | `transactionRepository.ts:78`; `backupService.ts:181`; `runner.ts:42` | PL8-6 rewritten: every validated column is kept. Task 6b adds two corruption fixtures and runs the restore and migration suites. |
| S4 | Writer batched-read tests: a missing row, order independence, a chunk boundary, `tx` | `writer.ts:276-279, 309-316` | Task 13 lists all four tests and states that `getByIds` runs on `tx`. |
| S5 | An unbounded `suspendWhile` is a bypass | — (design) | PL8-17: a 30 s cap. Task 31b tests 20 s and 31 s. |
| S6 / F9 | Task 10's files were wrong: the dump compare is in `bulkWrite.ts:187`, `portableDump` in `dump.ts:67` | Both read | Task 10 split into 10a (`dump.ts`, `bulkWrite.ts`: a chunked compare, simpler than hashes because `Hasher` takes whole text, `types.ts:96-98`) and 10b (services, CSV cap). |
| S7 | The sign-off must not claim phone-only tests | — | Close step 7 now says "signed off, pending phone checks"; T-134, T-137 and T-138 stay open until the phone run. |
| S8 | ". Undo" is copy; Task 21 needs a defined outcome | — | Task 8 is in the G8 hold list. PL8-30 and Task 21 define the outcome: no toast, the Undo slot untouched, the sheet closes; tested in `EditSheet.test.tsx`. |
| S9 | Null only the failing field; `'1'` must pass; list each writer's table and record values | `createServices.ts:151-153, 245, 249`; `runner.ts:136-138`; `backupService.ts:255-257` (`readableIdOf` gives a UUID, a system ID or null) | PL8-8 and Task 3 rewritten. |
| S10 | The app switcher with a sheet open; one permission list; Phase 9 notifications | — | Phone check added. Task 23 creates `scripts/permissions.js` (`BLOCKED`, `NEVER`), and Task 28's test reads it. A Deferred line covers `POST_NOTIFICATIONS`. |
| S11 | A busy checkpoint returns a row and does not throw | `bulkWrite.ts:231-233` already reads `busy` | Task 7 reuses that pattern and tests a `busy: 1` row. |
| F3 | Android `onKeyPress` does not fire for hardware keys | `ReactEditTextInputConnectionWrapper.kt` header: "only applicable for soft keyboards" | PL8-12 and Task 15 use a controlled `onChangeText` and `onSubmitEditing`. |
| F4 | Phase 4 M2 already shipped; "fewer statements" fails on D-05; `PINNED_HOME` moves | `reportService.ts:499-503`, `cb18ae1`, `reports.perf.tsx:83-97`, `addFlow.perf.tsx:84, 311` | Task 9 does M3 only, asserts rows and cells, and re-pins both perf files on purpose. |
| F5 | Focus uses `sendAccessibilityEvent`; the openers are in other files; `AddSheet.tsx` clashed with Task 15 | `BottomSheet.tsx:107-108, 139-141`; grep of each `<XSheet` | Tasks 16a-16f, split by opener file; 16f (`AddSheet.tsx`) runs in Group I after Tasks 15 and 20; the test asserts `sendAccessibilityEvent`. |
| F6 | A helper under `__tests__/` runs as an empty suite; the date cells are in `MonthGrid.tsx`; the sweep setups are private | No `testMatch` override (only the perf configs set one); `MonthGrid.tsx` exists; `a11y.test.tsx:144` | Task 22 moves the helper and the setups to `src/testfixtures/`, and modifies `MonthGrid.tsx`. |
| F7 | Hiding the backdrop breaks tests that press it as the first "Close"; `onShow` never fires in the mock | 12 test sites found by grep (listed in Task 11) | Task 11 adds `testID="sheet-backdrop"` and lists the test edits. PL8-32 drops `onShow` and Escape. |
| F8 | Tasks 39 and 40 need service members and routes before Task 41; Task 38 touches about 10 more files | 23 files use `colors.border` (grep) | New inline Task 41a at the start of Group M. Task 38 split into 38a (token, audit, classification) and 38b-38d (at most 3 files each). |
| F9 | Hidden files in Tasks 6, 7, 10 and 20 | `balance.ts:21`, `balanceCheck.ts:102`; `writer.ts:419-422`; `viewmodels/addSheetModel.ts` | Task 6 split into 6a (domain types) and 6b (data). Task 7 lists `writer.ts`. Task 10 split. Task 20 lists `addSheetModel.ts` and masks the record-path toast. |
| F10 | Batch bound formula; the Writer read-back | `writer.ts:309-316` | Task 7 uses `ceil(rows / floor(999 / cols))`. Task 13 batches the read-back. |
| F11 | Test exemptions in Task 1; `Dimensions` in Task 12; hoisted imports in Task 41; `+` concatenation in Task 27 | `layout.test.tsx:13`; `index.ts`; `transactionRepository.ts:293` | All four applied. Task 41 adds `code/perfStart.ts` as the first import of `index.ts`. |

**Planner's own findings during the re-check:**

1. **Shared row amounts already stack** (`RowGroup.tsx:99, 144`, `TransactionRow.tsx:29, 93`, `bc0da40`, `layout.test.tsx:33-54`). **Changed:** Task 12 now covers only `Button` padding.
2. **A WAL-truncate pattern exists** (`removeErasedPages`, `bulkWrite.ts:224-236`). **Changed:** Task 7 reuses it (global rule A5).
3. **A lean read that keeps every validated column may save little.** **Changed:** Task 6b drops the change if the saving at 10k is under 10%.
4. **Two lines in pass 1b are superseded:** item 2 (Task 31 split) now also has Task 31c, and item 3 (the `__tests__/support/` helper) is replaced by F6's `src/testfixtures/`.

**Re-check of Revision 1 (feasibility, 2026-12-30), each checked in the code:**

| ID | Finding | Checked | How it is handled |
|---|---|---|---|
| R1-F1 | A hidden `Modal` renders nothing, so asserting its `visible` prop is wrong, and the children unmount | `Modal.js:283-285` returns `null` | Task 36 asserts `queryByTestId('sheet-modal')` is null; PL8-18 and Task 36 say only state held above `BottomSheet` survives. |
| R1-F5 | Task 21's caller is `AddSheet.tsx:391`, which Task 20 also edits | `AddSheet.tsx:385-391` | Group F runs 20, then 21. |
| R1-F7 | RNTL hides the hidden backdrop from `getByTestId` | `kit.test.tsx:315` uses `includeHiddenElements: true` | Task 11 uses `getByTestId('sheet-backdrop', { includeHiddenElements: true })`. |
| R1-F4 | The write budget named only Task 13's re-pin | — | Global Constraints add Task 9's `PINNED_HOME` re-pin. |
| R1-nit | Task 41a lists 4 files | — | Marked inline: 4 main-thread files, never dispatched. |
| R1-nit | Task 22 cited `DateSheet.tsx` L195-199 | `DateSheet.tsx` has 127 lines | Citation removed (also in inventory §1 row 9). |
| R1-nit | Task 19's `record_id` list lacked `'1'` | PL8-8 | `'1'` added. |
