# Phase 7 UI design brief addendum (decide phase, plan Task 7)

Status: APPROVED at gate G7 by the main thread on 2026-12-28 under OQ7-7 (owner review later; REVIEW WHEN AWAKE), after the G7 copy review (§9) and plan amendments D-C1 to D-C5. Written 2026-12-28 on branch `feat/app-build`.

This addendum adds the Phase 7 screens to `phase-2-ui-brief.md` and the Phase 3 to Phase 5 addenda. It decides no style, palette, font or visual direction. The prototype is the aesthetic authority (D-29). Tasks 20-25, 30 and 31 read all the briefs. Where this file is silent, the earlier briefs apply. Where a plan task describes a screen differently, build what this brief says.

Prototype = `docs/design/prototype/Personal Finance App.dc.html`. A bare number is a line in that file. "doc N" is a spec file in `docs/shared/` or `docs/engineering/`. "P0-nn" and "P1-nn" are from `docs/design/30_Mobile_Design_Change_List.md`. BD, D and FX IDs are from design docs 32 and 33. "PL7-nn", "OQ7-1" to "OQ7-9" and "Plan" are from `docs/build/plans/phase-7.md`.

## 0. Contents

1. Method and skill record
2. Rules Phase 7 adds
3. Components
4. Routes and entry points
5. Screens, by task
6. Screen states
7. Conflicts, questions, not built, main-thread items
8. Error messages and import warnings
9. Review changes
10. New layout and behaviour
11. Gate G7 decision

IDs: **PC7** source conflict, **NC7** new or changed copy, **ND7** new layout or behaviour, **OQ7** open question (numbered from OQ7-10, because the plan uses OQ7-1 to OQ7-9), **MT7** item for the main thread.

In the tables: **V** = verbatim prototype string (with its line). **NC7-n** = NEW string: no prototype line. "spec words" means a spec gives the words. **built** = already in the app. **= NC7-n** = the same string used again.

## 1. Method and skill record

The `ui-ux-pro-max` skill ran in decide phase (UX searches: destructive confirmation, long-operation progress, error recovery). No design system was generated. The prototype wins over the advice.

| Skill advice | Treatment |
|---|---|
| Confirm an irreversible action | Adopted. Restore, erase and "Start again" confirm; erase and "Start again" also need typed words. |
| Show a brief success message | Adopted: toast or result panel. |
| Show progress for long work | Adopted as a text line with a busy indicator. No percentage and no step count: the services report none. |
| Every error gives a next step | Adopted (also doc 18 §5). |
| Errors are announced | Adopted: the built `InlineAlert`. |

## 2. Rules Phase 7 adds

All Phase 2 brief §2 rules apply.

| Rule | Build |
|---|---|
| Terms | "backup file" (the restorable file). "spreadsheet" (the action on CSV files) and "CSV files" (what is written). "device" (no new string says "phone"). "regular bill" (never "commitment"). "row" (a file line). "erase" (Your data). "start again" (recovery only). |
| No paths | No string names a destination (P1-37). Backup and export toasts show the file name or a count, never a folder. |
| Money | The only money figure in Phase 7 is the cap hint. It comes from `src/app/format/`. No `₹` in `errors.ts` (B-FORMAT). |
| Messages | No digit, underscore or code in `errors.ts` (`domain/__tests__/errors.test.ts`). Numbers go in a hint line built by the screen. |
| File content on screen | Never show a cell, name, note or ID from a file. Show a row number, a sheet name from the app's own list, and a fixed reason. A version or row number is shown only after a safe-integer check. |
| Busy | While a write runs, buttons are disabled, a close request and Android back are ignored, and the progress line shows (ND7-1). |
| Picker cancel | No message, no toast, no change. The screen or sheet stays as it was (ND7-2). |
| Destructive | Critical colour button, contrast at least 4.5:1 in all 16 pairs (P1-57). The word is in the label, never colour alone. |
| Folder hint | Shown wherever a folder is picked: backup, export, problem list, salvage. Not shown for file picking. |
| Masking | Files are never masked (D-05d). No Phase 7 screen shows a balance. |
| Words | No lending words (D-03c, EX-07). No accounting words (doc 13 §12, T-80). No exclamation marks. |

## 3. Components

Reuse the built `BottomSheet`, `ConfirmSheet` pattern, `Button`, `TextField`, `DueDateSheet`, `InlineAlert`, `RowGroup`, `Row`, `EmptyState`, `LoadingSkeleton`, `ToastHost` and `ScreenParts`. The key-value box for restore and import is the prototype `mathRows` box (581-590), already used by the Left to spend sheet. No new glyph.

New: `BackupSheet` (ND7-3), shared by the Your data row and the erase prompt.

## 4. Routes and entry points

| Route or sheet | Header or title | Opens from |
|---|---|---|
| `YourData` (Settings stack) | "Your data" (V 3102) | Settings row |
| `ImportReview` (Settings stack) | "Import a spreadsheet" (V 3903) | "Import a spreadsheet" row |
| Backup sheet | "Export a backup file" (V 3903) | "Export a backup file" row; "Back up now" |
| Export sheet | "Export a spreadsheet" (V 3903) | "Export a spreadsheet" row |
| Restore sheet | "Restore from a backup?" (V 2724) | "Restore from backup" row |
| Erase sheets | "Back up first", then "Erase everything?" | "Erase everything" row |
| Recovery, newer version | no header, no tabs | startup outcome (Task 30) |

Back returns to the screen that opened the current one (T-72).

## 5. Screens, by task

### 5.1 Task 20: Settings row, Your data, backup, About, onboarding

**Settings** (order in "App": "Your data", "Getting started", "About").

| ID | State | String | Spoken, if different | Source |
|---|---|---|---|---|
| V | row title | "Your data" | | 3683 |
| V | row sub | "Backup, export, erase" | | 3683 |

**Your data.** No intro line (the prototype has none). No PDF row (BD-06).

| ID | State | String | Spoken, if different | Source |
|---|---|---|---|---|
| V | section | "Backup" | | 3903 |
| V | row title | "Export a backup file" | | 3903 |
| V | row sub, never backed up | "Last one: never · everything, restorable into this app" | NC7-1 "Export a backup file. Last one: never. Everything, restorable into this app." | 3903 |
| V | row sub, after a backup | "Last one: {date} · everything, restorable into this app" (`formatDate`, not relative) | NC7-2 "Export a backup file. Last one: {date}. Everything, restorable into this app." | 3903, P1-37 |
| V | row title | "Export a spreadsheet" | | 3903 |
| NC7-3 | row sub | "CSV of transactions in the current filter, or everything" | | 3903; P1-37 (design doc 30): keeps the current filter and offers the full CSV |
| V | row title | "Restore from backup" | | 3903 |
| V | row sub | "Replaces everything on this device" | | 3903 |
| V | row title | "Import a spreadsheet" | | 3903 |
| V | row sub | "Adds rows, skips ones you already have" | | 3903 |
| V | section | "Danger" | | 3904 |
| V | row title, critical colour | "Erase everything" | | 3904 |
| V | row sub | "Cannot be undone" | | 3904 |
| built | load error | "This could not be loaded. Try again." and "Retry" | | `ScreenParts.tsx` |

**Backup sheet.** The disclosure and the hint show before the picker.

| ID | State | String | Spoken, if different | Source |
|---|---|---|---|---|
| = V | title | "Export a backup file" | | 3903 |
| NC7-4 | body | "This file contains all your financial data in readable form. Keep it somewhere private." | | spec words, doc 20 §5 (L62) |
| NC7-5 | hint | "Choose or create a folder. Android may not allow some folders." | | Android 11+ picker (Plan adversarial pass 2); no path named (P1-37) |
| NC7-6 | button | "Choose a folder" | | the picker step replaces the "Downloads" toast (P1-37) |
| NC7-7 | loading | "Saving the backup…" | | doc 21 L41-44 |
| NC7-8 | success toast | "Backup saved as {name}" (the name the system returned) | | replaces "Backup written to Downloads" (3903); doc 20 §5 |
| §8 | refusal | `file_write_failed`, `storage_full`, `folder_refused`, `backup_verify_failed`; the sheet stays open | | doc 18 L86 |

**About** (one note block above the version line). **Onboarding** step 1 (one caption under the intro).

| ID | State | String | Spoken, if different | Source |
|---|---|---|---|---|
| NC7-9 | About and onboarding | "If you lose this device, only a backup file kept somewhere else can recover your data." | | doc 16 §8, doc 20 §11; absent in 3909-3917 and 3920-3930 |
| NC7-10 | About | "Backup files and CSV files are readable, so keep them somewhere private." | | doc 20 §11 (L106) |
| NC7-11 | About | "There is no sign-up and no sync." | | doc 20 §11 (L106) |

### 5.2 Task 21: Restore sheet

Step 1 has no destructive button. Step 2 shows only after `inspect` succeeds (S-27, F-22, P1-37).

| ID | State | String | Spoken, if different | Source |
|---|---|---|---|---|
| V | title | "Restore from a backup?" | | 2724 |
| V | body, steps 1 and 2 | "Everything currently on this device is replaced by the contents of the backup file. There is no merge and no undo. Export a backup of what is here first if you are unsure." | | 2724 |
| NC7-12 | step 1 button (primary) | "Choose a file" | | P1-37: file first. 2724 says "Choose a file and restore" |
| V | second button, steps 1 and 2 | "Keep it" | | 922 |
| NC7-13 | loading | "Checking the file…" | | doc 21 L41-44 |
| NC7-14 | box row | "Made on" with "{date}, {time}" in local time | | S-27: the file's date |
| NC7-15 | box row | "Transactions" with the count | | S-27: transaction count |
| NC7-16 | box row | "Data format" with the version | | S-27: schema version; "schema" is jargon; term from 3915 |
| NC7-17 | step 2 button (destructive) | "Replace and restore" | | P1-37: the confirm label changes |
| NC7-18 | loading | "Restoring…" | | doc 21 L41-44 |
| NC7-19 | success toast, on Home | "Backup restored" | | doc 18 §4: a toast confirms |
| NC7-20 | refusal button, replaces the primary | "Choose a different file" | | spec words, doc 18 L87 |
| §8 | refusal | the six backup refusals, `restore_stale`, `restore_check_failed`, `file_too_large`, `file_read_failed`, `write_failed` | | doc 18 L87-88 |
| NC7-21 | hint under `backup_newer` | "Update the app, then try again. Your data was not changed." | | doc 18 L92; no link (no network) |

### 5.3 Task 22: Export sheet

Default scope: Everything. Date fields reuse `DueDateSheet`; days after today are disabled. Each field starts at "Choose" (built). Task 22 writes five files.

| ID | State | String | Spoken, if different | Source |
|---|---|---|---|---|
| = V | title | "Export a spreadsheet" | | 3903 |
| NC7-22 | option | "Everything" | | S-28, doc 10 F-23 "all" |
| NC7-23 | option | "A period" | | S-28 |
| NC7-138 | option | "Current filter" | | 3903, P1-37 |
| NC7-139 | what is written, Current filter | "Transactions that match the filter on the Transactions screen. With no filter, that is all of them. The other four files are complete." | | P1-37, PL7-13 |
| NC7-24 | field | "From" | "From, {date}" or "From, not chosen" (NC7-25) | S-28 |
| NC7-26 | field | "To" | "To, {date}" or "To, not chosen" (NC7-27) | S-28 |
| built | empty field value | "Choose" | | Phase 5 brief §5.6 |
| NC7-28 | what is written, Everything | "Five CSV files: transactions, accounts, categories, payees and regular bills. They hold exact amounts, names and notes, private accounts included. Keep them somewhere private." | | doc 20 §6 (L70), D-05d |
| NC7-29 | what is written, A period | "Transactions from these dates only. The other four files are complete. Money that came back may not import without its purchase." | | PL7-13, Task 17 (a parent outside the period) |
| NC7-30 | second line, all scopes | "Spending limits, balance checks, bill history and settings are only in a backup file." | | PL7-7: five sheets only |
| = NC7-5 | hint | folder hint | | |
| NC7-31 | button | "Export" (opens the folder picker) | | S-28 |
| NC7-32 | disabled, a date missing | "Choose both dates" | | Task 22 |
| NC7-33 | disabled, From after To | "The first date must be on or before the last date" | | Task 22 |
| NC7-34 | loading | "Exporting…" | | doc 21 L41-44 |
| NC7-35 | success, in the sheet | "Saved five files with {n} transactions." ("1 transaction") | | Plan Task 22: show the row count |
| built | success button | "Done" | | `OnboardingScreen` |
| §8 | refusal | `file_write_failed`, `storage_full`, `folder_refused` | | doc 18 L86 |
| NC7-36 | hint under a write refusal | "Some files may already be in the folder." | | five separate writes (PL7-13) |

### 5.4 Task 23: Import review, result, problem list

Order of the preview: the box, the nothing-new or problem line, "Rows with problems", "Notes", "Save the problem list", the confirm button. The two lists are one `FlatList` with section headings.

**Task 23 test strings follow this brief; the brief wins.** The row title is NC7-46 ("Transactions, row 7", not "Row 7"). The cap hint is NC7-48. The problem-list button is NC7-50 (not "Export the failures").

| ID | State | String | Spoken, if different | Source |
|---|---|---|---|---|
| NC7-37 | first use | "Choose up to five CSV files from an export. Nothing is added until you confirm." | | Task 23, doc 16 §2 |
| NC7-38 | button (first use, preview, refusal) | "Choose files" | | S-29 "File chooser" |
| NC7-39 | loading | "Reading the files…" | | doc 21 L41-44 |
| NC7-40 | empty | "These files hold no rows." | | T-70 |
| V | box row, preview and result | "Rows read" | | 2729 |
| V | box row, preview and result | "Already here — skipped" | "Already here, skipped" (NC7-41) | 2730 |
| NC7-42 | box row, preview | "New" | | S-29 "new" |
| NC7-43 | box row, preview; result when above 0 | "With problems" | | S-29 "invalid"; plain word |
| V | note under the box, preview and result | "Rows are matched on their own id, so importing the same file twice never doubles anything." | | 2732 |
| NC7-44 | line when problems exist | "Rows with problems are left out. Correct them in your file, then import it again." | | doc 18 §5 next step, doc 16 §2 |
| NC7-45 | section | "Rows with problems" | | S-29 |
| NC7-46 | list row title | "{Sheet}, row {n}" | | S-29: row numbers |
| NC7-47 | sheet names | "Transactions", "Accounts", "Categories", "Payees", "Regular bills" | | `CsvSheet`; "commitments" is never shown |
| §8 | list row sub | the reason for the `ImportReason` | row: "{Sheet}, row {n}. {reason}" | doc 16 §2 |
| NC7-48 | hint, once, if any row is `amount_too_large` | "The most is {max}, or {moveMax} for a move or a balance." | | OQ7-2; an issue carries no kind |
| NC7-49 | section | "Notes" | | warnings are not failures (doc 16 §7) |
| §8 | note rows | one line per `ImportWarning`, with title "{Sheet}, row {n}" | as above | doc 16 §6, §7 |
| NC7-50 | secondary button, when problems exist | "Save the problem list" | | doc 16 §2 (L77): export the failures |
| = NC7-5 | hint above that button | folder hint | | |
| NC7-51 | loading | "Saving the list…" | | doc 21 L41-44 |
| NC7-52 | toast | "Problem list saved" | | doc 16 §2 |
| NC7-53 | primary button | "Add {n} rows" ("Add 1 row") | | S-29 "confirm" |
| NC7-54 | disabled primary, n is 0 | "Nothing new to add" | | Task 23 |
| NC7-55 | loading | "Adding rows…" | | doc 21 L41-44 |
| V | result title | "Import finished" | | 2728 |
| V | result box row | "Added" | | 2731 |
| built | result button | "Done" (returns to Your data) | | |
| §8 | refusal | the six `csv_*` ids, `import_stale`, `file_too_large`, `file_read_failed`, `write_failed`, `invariant_failure` | | doc 16 §2, §6 |
| NC7-56 | hint under `csv_unreadable` | "Check near row {n}." | | Task 4: the parse gives the row |
| NC7-57 | hint under `csv_newer` | "The file is format {n}. This app reads up to format {m}." | | spec words "version named", doc 16 §6 |

### 5.5 Task 24: Erase sheets

Sheet 1, the backup prompt. "Back up now" opens the backup sheet. After a verified backup, the flow moves to sheet 2 and sheet 2 shows NC7-8 as a status line.

| ID | State | String | Spoken, if different | Source |
|---|---|---|---|---|
| NC7-58 | sheet 1 title | "Back up first" | | spec words, P1-54, S-27 |
| NC7-59 | sheet 1 body | "There is no cloud copy. After erasing, only a backup file can bring your records back." | | BD-05, P1-54 |
| NC7-60 | button (primary) | "Back up now" | | spec words, P1-54 |
| NC7-61 | button (secondary) | "Continue without a backup" | | the prompt must not block the erase (BD-05) |
| = V | button | "Keep it" | | 922 |
| V | sheet 2 title | "Erase everything?" | | 2523 |
| V | sheet 2 body | "Every transaction, account, bill and limit on this device is removed. There is no cloud copy. Export a backup first if you might want it back." | | 2523 |
| NC7-62 | sheet 2 body, added sentence | "There is no undo." | | S-27 requires it (PC7-A) |
| NC7-63 | field label | "Type "erase everything" to confirm" | | spec words, BD-05; no autocapitalise, no autocorrect |
| V | button (destructive, disabled until match) | "Erase everything" | disabled state is announced | 2523 |
| = V | button | "Keep it" | | 922 |
| NC7-64 | loading | "Erasing…" | | doc 21 L41-44 |
| V | toast, on Home | "Everything erased" | | 2523 |
| §8 | refusal | `confirm_mismatch`, `write_failed`, `invariant_failure` | | |

### 5.6 Task 25: Recovery and newer-version screens

**Recovery.** A scrolling screen: title, intro, reason line, then three blocks in this order (doc 14 §9). Each block has a title, a line that says what it does, and one button.

| ID | State | String | Spoken, if different | Source |
|---|---|---|---|---|
| built | title (heading role) | "Your data needs a check before the app can open" | | `errors.ts` `startup_check_failed` |
| NC7-65 | intro | "Nothing has been repaired or removed. Save what you can first. Start again only as a last resort." | | doc 14 §9: no silent repair |
| NC7-66 | reason: the file did not open or failed its structure check | "The data file is damaged and cannot be read properly." | | doc 14 §9 (L89) |
| NC7-67 | reason: any other failed check | "Some saved records do not agree with each other." | | doc 14 §9; no codes (doc 18 §5) |
| NC7-68 | reason: `migration_failed_v<n>` | "An update to your data did not finish." | | doc 27 §3, PL7-15 |
| NC7-69 | block 1 title | "Save what can be read" | | doc 14 §9 salvage |
| NC7-70 | block 1 line | "Writes CSV files of your records to a folder you choose. Your data is not changed." | | doc 14 §9 |
| = NC7-5, NC7-6 | hint and button | folder hint; "Choose a folder" | "Choose a folder, save what can be read" (NC7-71) | |
| NC7-72 | loading | "Saving what can be read…" | | doc 21 L41-44 |
| NC7-73 | result | "Saved {n} CSV files. Keep them somewhere private." For one file: "Saved 1 CSV file. Keep it somewhere private." | | doc 20 §6 |
| NC7-74 | result, tables unread | "Could not read: {sheet names}." (names from NC7-47) | | Task 18b |
| NC7-75 | result, rows skipped | "Rows left out because they could not be read: {n}" | | Task 18b |
| NC7-76 | result line, always | "Spending limits, balance checks, bill history and settings are not in these files." | | PL7-7 |
| V | block 2 title | "Restore from backup" | | 3903 |
| NC7-77 | block 2 line | "Replaces the data on this device with a backup file. The app first tries to keep a copy of the damaged data." | | PL7-16 (2): the copy is best effort |
| = NC7-12 | block 2 button | "Choose a file" | "Choose a file, restore from backup" (NC7-78) | |
| NC7-79 | block 3 title and destructive button | "Erase and start again" | disabled (in the sheet): NC7-140 "Erase and start again, unavailable until you type the words" | PL7-16 (3), doc 14 §9 "reset" |
| NC7-80 | block 3 line | "Removes all data in this app, including the kept copy of the damaged data." | | PL7-16 (3) |

**Restore from recovery** uses the restore sheet of §5.2 (title, box, "Replace and restore", refusals) with one different body, because no export is possible here:

| ID | State | String | Source |
|---|---|---|---|
| NC7-81 | sheet body | "The data on this device is replaced by the contents of the backup file. There is no merge and no undo. The app first tries to keep a copy of the damaged data." | 2724 changed: its last sentence asks for an export |

**Start again sheet.**

| ID | State | String | Source |
|---|---|---|---|
| NC7-82 | title | "Start again?" | PL7-16 (3) |
| NC7-83 | body | "All data in this app is removed, including the copy of the damaged data. There is no cloud copy and no undo." | PL7-16 (3); more is removed than by erase |
| NC7-84 | field label (word: "start again") | "Type "start again" to confirm" | Task 18b: the typed word comes from G7 |
| = NC7-79 | button (destructive, disabled until match; spoken NC7-140 while disabled, and the disabled state is set) | "Erase and start again" | |
| = V | button | "Keep it" (922) | |
| NC7-85 | loading | "Starting again…" | doc 21 L41-44 |
| §8 | refusal | `confirm_mismatch`, `reset_failed`, `recovery_copy_failed` | |

**Newer version.** A blocking screen. No button writes. No link.

| ID | State | String | Source |
|---|---|---|---|
| built | message (heading role) | "This data was created by a newer version of the app" | `errors.ts` `newer_schema`, doc 27 §1 |
| NC7-86 | line | "Install the newest version of the app to open it. Nothing has been changed." | doc 18 L92 "Update the app" |

### 5.7 Tasks 30 and 31

Task 30 adds no string. Task 31 checks: each progress line is announced (polite live region), the invalid-row list is reachable row by row, 200 % text on 360 dp, the critical row title and button in all 16 pairs, targets of 48 dp.

## 6. Screen states (T-70)

| Screen | FirstUse / Empty | Partial | Complete | Loading | Error |
|---|---|---|---|---|---|
| Your data | "Last one: never"; all rows work on an empty install | same layout | "Last one: {date}" | skeleton after 300 ms | built load error with "Retry" |
| Import review | NC7-37 before a pick; NC7-40 for no rows | some rows with problems | all rows new or already here | NC7-39, NC7-55 | file-level refusal with "Choose files" |
| Recovery | not applicable | salvage with unread sheets | three blocks | the progress lines | inline under the block |
| Newer version | not applicable | none | the message | none | none |

## 7. Conflicts, questions and notes

### 7.1 Source conflicts (PC7)

| ID | Conflict | Treatment |
|---|---|---|
| PC7-A | Erase body 2523 does not say "no undo"; doc 11 S-27 requires "no cloud copy and no undo" | Keep 2523 verbatim; add NC7-62 |
| PC7-B | 2724 confirms before a file is chosen ("Choose a file and restore") | P1-37, S-27: file, details, confirm (NC7-12, NC7-17) |
| PC7-C | 3903 export sub "CSV of transactions in the current filter". P1-37 (design doc 30) keeps it and offers the full CSV. PL7-13 and the plan's out-of-scope line drop the current filter | Follow P1-37: keep the current filter (NC7-3, NC7-138, NC7-139) beside Everything and A period. The plan changes (MT7-12) |
| PC7-D | 3903 toasts "written to Downloads" | Doc 20 §5: picked folder (NC7-6, NC7-8) |
| PC7-E | 2728-2732 show fixed numbers and no preview | S-29: preview, then real numbers |
| PC7-F | About (3909-3917) and onboarding (3920) lack the recovery sentence | Doc 16 §8, doc 20 §11 (NC7-9) |
| PC7-G | Doc 18 L88 says "naming the failed check"; doc 18 §5 says no codes in user copy | Plain words, no code (`restore_check_failed`) |
| PC7-H | Doc 27 §1 asks for a link to update | No link: no network, no store listing |
| PC7-I | Plan browser group 30 expects the G7 message on the keypad and the limit sheet. Both drop the extra digit without a message (`cappedAmountText`), and a calculator result over the cap shows the built "That's more than the amount box can hold." | Keep the built behaviour. `amount_too_large` shows only on fields that do not cap (opening balance, balance check). Correct group 30 (MT7-1) |
| PC7-J | S-27 lists "transactions, accounts, bills and limits"; erase also removes balance checks and bill history, and keeps payees (OQ7-5) | Keep 2523. If OQ7-5 flips, change the body to name payees |

### 7.2 Undecided gaps

G-30, G-38, G-40, G-41 and G-60 are not decided here. A restore copies `month_start_day` with no extra line (OQ7-6).

### 7.3 Open questions (OQ7), with defaults

| ID | Question | Default | Reason |
|---|---|---|---|
| OQ7-10 | May the folder hint name "Downloads"? Android can refuse it, and naming it helps | No: NC7-5 names no folder | P1-37 |
| OQ7-11 | What do loan rows and loan backups say, with no lending words? | "a kind of account this app does not support" (§8) | D-03c; the built `loan_deferred` line is not reused |
| OQ7-12 | Erase has two sheets (prompt, then confirm). May one sheet hold both? | Two sheets | Plan Task 24, P1-54 "first" |
| OQ7-13 | Is the added sentence "There is no undo." wanted next to the prototype body? | Yes | PC7-A |
| OQ7-14 | Does "Choose a file" (step 1) open inside the sheet, or does the row open the picker at once? | Inside the sheet | The warning is read before the pick |

### 7.4 Not built in Phase 7

PDF row and sheet (2715-2721, BD-06). Jump-list entry (3071). Backup reminders (D-28). Share actions (doc 16 §9). Backup passwords (doc 20 §5). App-lock strings (4010-4012). Restore merge.

### 7.5 Items for the main thread (MT7)

| ID | Item |
|---|---|
| MT7-1 | Plan browser group 30: see PC7-I. |
| MT7-2 | `BackupSheet` is in no task's file list. Task 24 runs before Task 20 and needs "Back up now". Create it in Task 24 (or pass an `onBackUp` prop). |
| MT7-3 | No task modifies `OnboardingScreen.tsx` for NC7-9. Add it to Task 20. |
| MT7-4 | The cap hint "The most is {max}." (NC7-87, shown under `amount_too_large`, built with `formatMoney` from `MAX_ENTRY_PAISE` or `MAX_BALANCE_PAISE`) has no owning task. The fields are the account forms and the balance check. |
| MT7-5 | `RecoveryService` has no `inspect` and no picker. The recovery screen needs the file details before "Replace and restore", and needs `pickFolder` and `pickFiles`. Extend the service (Task 18b) or pass the `FilePort`. |
| MT7-6 | `StartupOutcome.checks` must let the screen tell the three reasons apart (NC7-66 to NC7-68). `integrity_check` or an open failure gives NC7-66; a `migration_failed_v` rule gives NC7-68; anything else gives NC7-67. |
| MT7-7 | The toast host must survive `reload()`, or NC7-19 and "Everything erased" are lost. |
| MT7-8 | `Row` has no title colour. "Erase everything" needs the critical colour (3904). |
| MT7-9 | The file ports must map a full disk to `storage_full` and a refused folder to `folder_refused`; other write failures give `file_write_failed`. |
| MT7-10 | A failed `recordBackupTime` after a verified write: the file is good. Show NC7-8 and log the code; do not show "Nothing was changed". |
| MT7-11 | The problem-list CSV "reason" column holds the §8 message, not the id. |
| MT7-12 | Add a current-filter scope: `ExportScope` (Task 17), the option (Task 22), PL7-13 and the out-of-scope line. The export sheet must read the Transactions filter. |
| MT7-13 | NC7-130 has a digit, so `errors.test.ts` rejects it in `errors.ts`. Keep it in the app layer with the warnings. Do not loosen the test. |
| MT7-14 | Plan: erase also deletes `recovery-damaged.db`, so the 2523 body stays true. |

One more string, for MT7-4:

| ID | State | String | Source |
|---|---|---|---|
| NC7-87 | hint under `amount_too_large` | "The most is {max}." | OQ7-2 |

## 8. Error messages and import warnings

### 8.1 Go into `errors.ts`

- NC7-141 (NEW, main thread at G7, 2026-12-28): `database_copy_unverified` → "A copy of your data could not be checked, so nothing was changed. Try again". Reason: Task 9 verifies every database copy; a failed check stops the migration or recovery step. `snapshot_invalid` reuses the `invariant_failure` line "Something did not add up, so nothing was saved" (no write happens before it).
- NC7-142 (NEW, main thread at G7, 2026-12-28): `csv_total_too_large` → "The amounts in this file add up to more than the app can hold, so nothing was imported". Reason: the Task 8b data review found that reusing amount_too_large misled. Every row is within its cap, but the file's sums overflow a balance. Owner APPROVED 2026-12-29.
- NC7-143 (NEW, owner APPROVED 2026-12-29): `erase_copy_remains` → "Your records were erased, but an older copy is still on this phone. Erase again to remove it." Reason: the Task 18a data review found that reusing reset_failed ("Starting again did not finish...") was wrong for erase.

`amount_too_large` replaces the Task 2 placeholder "Enter an amount". `newer_schema`, `startup_check_failed`, `write_failed` and `invariant_failure` are built and unchanged. None of these is a prototype line.

Amount, restore, backup, file and erase:

| ID | Rule | Message | Source |
|---|---|---|---|
| NC7-88 | `amount_too_large` | "That amount is too large." | OQ7-2 |
| NC7-89 | `backup_not_ours` | "This is not a backup file from this app. Choose a different file" | Task 6, doc 18 L87 |
| NC7-90 | `backup_newer` | "This backup was created by a newer version" | spec words, doc 16 §6 |
| NC7-91 | `backup_corrupt` | "This backup file is damaged or incomplete. Choose a different file" | Task 6, EX-13 |
| NC7-92 | `backup_unknown_table` | "This backup holds data this app does not recognise. Choose a different file" | Task 6 |
| NC7-93 | `backup_counts` | "Some records are missing from this backup. Choose a different file" | Task 6 |
| NC7-94 | `backup_has_loans` | "This backup holds a kind of account this app does not support yet. Choose a different file" | D-03c, OQ7-11 |
| NC7-95 | `restore_stale` | "The file changed after you chose it. Choose it again" | Task 16 |
| NC7-96 | `restore_check_failed` | "The records in this backup do not add up, so your data was not changed. Try another backup" | doc 18 L88, PL7-5 |
| NC7-97 | `backup_verify_failed` | "The backup did not read back correctly, so it was not saved. Try again" | PL7-6 |
| NC7-98 | `storage_full` | "There is not enough space. Free some space or choose another folder" | doc 18 L86 |
| NC7-99 | `file_write_failed` | "The file could not be saved. Choose another folder and try again" | doc 18 §5 |
| NC7-100 | `folder_refused` | "The app cannot use that folder. Choose or create another one" | Android 11+ picker |
| NC7-101 | `file_read_failed` | "This file could not be read. Choose it again, or choose another file" | doc 18 §5 |
| NC7-102 | `file_too_large` | "This file is too large for the app to read. Choose a different file" | PL7-12 |
| NC7-103 | `confirm_mismatch` | "Type the words shown to confirm" | BD-05 (erase and start again) |
| NC7-104 | `recovery_copy_failed` | "The backup could not be put in place. The app keeps this screen so you can try again" | PL7-16 (2) |
| NC7-105 | `reset_failed` | "Starting again did not finish. Close the app and open it once more" | PL7-16 (3) |

CSV file as a whole (nothing is added):

| ID | Rule | Message | Source |
|---|---|---|---|
| NC7-106 | `csv_unreadable` | "This file is not set up as a CSV file. A quote may be missing. Check it and try again" | Task 4 |
| NC7-107 | `csv_unknown_sheet` | "This is not a CSV file exported by this app" | PL7-7 |
| NC7-108 | `csv_missing_column` | "A column the app needs is missing from this file" | Plan conflict 21 |
| NC7-109 | `csv_newer` | "This file was created by a newer version of the app. Update the app to import it" | spec words, doc 16 §6 |
| NC7-110 | `csv_too_many_files` | "Choose five files or fewer" | five sheets (PL7-13) |
| NC7-111 | `csv_duplicate_sheet` | "Two of these files hold the same kind of records. Choose one of them" | PL7-7 |
| NC7-112 | `import_stale` | "Your data changed after this preview. Choose the files again" | PL7-9 |

Invalid rows, one per `ImportReason`:

| ID | Rule | Message | Source |
|---|---|---|---|
| NC7-113 | `unknown_account` | "Uses an account that is not on this device or in these files" | doc 16 §2, §7 |
| NC7-114 | `unknown_category` | "Uses a category that is not on this device or in these files" | doc 16 §2 |
| NC7-115 | `unknown_parent` | "The spending this money came back from is not on this device or in these files" | PL7-11j |
| NC7-116 | `parent_invalid` | "The spending this money came back from has its own problem" | PL7-11j |
| NC7-117 | `loan_row` | "Uses a kind of account this app does not support yet" | PL7-11a, OQ7-11 |
| NC7-118 | `card_without_due_day` | "The card has no due day. Add one in the accounts file" | PL7-11b |
| NC7-119 | `name_clash` | "That name is already used by a different item. Rename one and try again" | PL7-11c |
| NC7-120 | `partial_group` | "Belongs to a set of linked entries, and another one is missing or has a problem" | T-116, EX-03 |
| NC7-121 | `over_refund` | "More cannot come back than was spent" | same words as built `back_exceeds_parent` |
| NC7-122 | `invalid_kind` | "The type of entry is not one the app knows" | doc 16 §2 |
| NC7-123 | `invalid_amount` | "The amount is not valid. Use a whole number of paise" | doc 16 §1 |
| = NC7-88 | `amount_too_large` | (hint NC7-48 in the import list) | |
| NC7-124 | `future_date` | "The date or time is in the future" | D-21 |
| NC7-125 | `invalid_date` | "The date is not a real date" | doc 16 §2 |
| NC7-126 | `invalid_time` | "The time is not a real time" | doc 16 §2 |
| NC7-127 | `invalid_id` | "The id in this row is not one the app can read" | PL7-11k |
| NC7-128 | `invalid_shape` | "This row is not set up correctly" | doc 16 §2 |
| NC7-129 | `archived_not_zero` | "An archived account would not end at zero. Bring it back, then import again" | PL7-11d, EX-01 |
| NC7-130 | `invalid_text` (app layer, not `errors.ts`: it holds a digit) | "The text has characters the app cannot read. Save the file as CSV UTF-8 and try again" | PL7-11f |
| NC7-131 | `duplicate_in_file` | "The same id is used earlier in this file" | Task 8a, 8b |

### 8.2 Import warnings (in the app layer, not `errors.ts`; the row is still handled)

| ID | `ImportWarning` | Line | Source |
|---|---|---|---|
| NC7-132 | `no_header` | "The version line is missing, so the file’s version could not be checked" | D-16, PL7-10 |
| NC7-133 | `unknown_column` | "A column the app does not know was ignored" | doc 16 §6 |
| NC7-134 | `payee_cleared` | "The payee was not found, so this is added with no payee" | doc 16 §7 |
| NC7-135 | `bill_cleared` | "The regular bill was not found, so this is added with no bill" | doc 16 §7 |
| NC7-136 | `payee_name_clash` | "A payee with this name is already here, so this one is not added" | PL7-11c |
| NC7-137 | `formula_text` | "Text starting like a spreadsheet formula is kept as plain text" | PL7-8 |

## 9. Review changes

G7 copy review (CHANGES NEEDED), all applied 2026-12-28.

1. NC7-30 and NC7-76 name bill history.
2. 2523 stays; erase must delete `recovery-damaged.db` (MT7-14). The current filter stays (PC7-C, NC7-3, NC7-138, NC7-139).
3. New words: NC7-9, NC7-10, NC7-11, NC7-107.
4. New words: NC7-65, NC7-79 (title and button; typed words unchanged), NC7-80, NC7-83.
5. New words: NC7-96, NC7-103, NC7-105. NC7-63 and NC7-84 quote the typed words.
6. NC7-94, NC7-102, NC7-106 give a next step. NC7-98 says "folder". NC7-130 says "CSV UTF-8" (MT7-13).
7. New words: NC7-44, NC7-50, NC7-51, NC7-52, NC7-132.
8. NC7-29 last sentence; NC7-73 singular; NC7-140 for the disabled button; doc 18 line cites (L86, L87, L88). Task 23 test strings follow this brief (§5.4).

## 10. New layout and behaviour

| ID | Layout or behaviour | Source |
|---|---|---|
| ND7-1 | Busy state: progress line, disabled buttons, close and back ignored | doc 21 L41-44 |
| ND7-2 | A cancelled picker shows nothing | Task 20 |
| ND7-3 | Backup sheet with disclosure and hint before the picker | NEW (3903 is a toast) |
| ND7-4 | Restore sheet in two steps, with the `mathRows` box | P1-37 |
| ND7-5 | Export sheet with scope options, two date fields and a result | NEW |
| ND7-6 | Import review screen: box, two lists, confirm, result on the same screen | NEW (2728 is a sheet with fixed numbers) |
| ND7-7 | Backup prompt sheet before the erase sheet; typed field | P1-54 |
| ND7-8 | Recovery screen: three blocks; newer-version screen | NEW (no prototype; P2-13) |
| ND7-9 | A note block in About and a caption in onboarding step 1 | NEW |

## 11. Gate G7 decision

Approved. The main thread approved this draft on 2026-12-28 (OQ7-7). The owner approved it on 2026-12-29 ("yes"), including the three recovery lines drafted in the Phase 7 plan. Logged as BD-80 in design doc 32.
