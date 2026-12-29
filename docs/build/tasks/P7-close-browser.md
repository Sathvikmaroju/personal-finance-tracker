# Phase 7 close: browser check

- Date: 29 Dec 2026. HEAD tested: `101c386e320dacdfb318854ef8417aa588188aae` on `feat/app-build`.
- Setup: Playwright, Expo web, 360 x 760, fresh profile (site storage cleared before the run).
- Result: 29 of 30 groups pass. Group 12 is **fail**: its archive steps work, but it found one REAL failure (F1) on the Edit account screen.

## Server note

- A fresh server ran on port 8083 (`npx expo start --web --port 8083 --clear`).
- The old server on port 8082 was not used and not stopped.
- The code tree was clean at the start. During the run, `docs/build/plans/phase-7.md` and `docs/build/tasks/P7-close.md` changed on disk (23:22). This agent did not edit them. No code file changed.

## Clock

- Real clock from the start (29 Dec 2026, about 23:12 IST) up to the end of the import checks.
- Then the Playwright clock was set to 5 Jan 2027 10:00 IST. It was used for the overdue and rollover check, for group 29, and for everything after it.

## Groups

| # | Group | Result |
|---|---|---|
| 1 | First run and reload | pass |
| 2 | Setup: onboarding, cash, bank, card with due day | pass |
| 3 | Add sheet: calculator, expense, received, move, new category, payee, note, past date | pass |
| 4 | Edit, delete, Undo, duplicate | pass |
| 5 | List, search, filters, paging | pass |
| 6 | Categories: create, rename, merge, delete | pass |
| 7 | Hide all, private account | pass |
| 8 | Card purchase and card payment | pass |
| 9 | Balance check and fix | pass |
| 10 | Money back | pass |
| 11 | Somewhere else | pass |
| 12 | Archive an account | **fail** (F1). Archive and the bill refusal work |
| 13 | Reports, drills, calendar, Revised, About, empty states | pass |
| 14 | Figures by hand | pass |
| 15 | Add sheet: bill preset and warning | pass |
| 16 | Home Left to spend card and sheet | pass |
| 17 | Plan hub, panels, buffer sheet, re-tap | pass |
| 18 | Bill list, overdue sheet (link, skip) | pass |
| 19 | Bill form | pass |
| 20 | Bill screen | pass |
| 21 | Spending limits | pass |
| 22 | Limits report | pass |
| 23 | Settings rows, onboarding, due-day hint, archive refusal | pass |
| 24 | Transaction "Bill" row, edit matched payment | pass |
| 25 | Figures by hand: bills and limits | pass |
| 26 | Your data: Settings row, screen rows, "Last one: never", About | pass |
| 27 | Backup and restore | pass |
| 28 | CSV export and import | pass |
| 29 | Erase | pass |
| 30 | Amount bound | pass |

Pass count: 29 of 30.

## Notes on groups 26 to 30

- 26: the row reads "Your data, Backup, export, erase". The screen has five rows. About has the sentence on lost devices and private files.
- 27: the backup downloaded as `pf-backup-2026-12-29-2336.json`. The row then read "Last one: 29 Dec". One ₹1,000 entry was added. The sheet showed the date, 65 transactions and data format 1. "Replace and restore" was disabled when it appeared and enabled after 614 ms. Home showed the earlier figures. No Undo button was left. The toast was "Backup restored".
- 28: Everything exported 65 rows. Current filter (Food & Groceries) exported 48 rows, and the list showed 48. A period (1 to 10 Dec) exported 3 rows. A period with From after To was refused.
- 28: import of the unchanged export: rows read 92, skipped 92, new 0, button "Nothing new to add" disabled.
- 28: unknown account file: "Transactions, row 3. Uses an account that is not on this device or in these files". Nothing was written before confirm. "Save the problem list" downloaded a CSV with that row.
- 29: "Back up first" appeared. "Back up now" saved a file. "Erase everything" stayed disabled for an empty box and "erase everythin". It enabled for "Erase Everything " and "erase everything". Home showed only "Add an account to see your money." Custom category "Hobby" stayed. No payee chips showed in the add sheet. The erase survived a reload.
- 30: keypad accepts 9 digits for Spent and Received and 12 for Moved. The limit sheet keeps 9 digits. Extra digits are ignored with no message. A calculator result over the cap shows "That's more than the amount box can hold."
- 30: import row above the cap: "That amount is too large. The most is ₹99,99,99,999.99, or ₹9,99,99,99,99,999.99 for a move or a balance." Confirm added the other row only.

## Hand sums (all equal the screen)

Groups 9 to 14:

- Cash: 5,000 − 200 − 250 − 50 − 200 − 46 − 900 + 100 = 3,454.
- Salary bank: 80,000 + 30,000 − 1,000 − 300 = 1,08,700.
- Money available: 3,454 + 1,08,700 = 1,12,154.
- Owed: 3,000 + 649 − 1,000 − 49 = 2,600.
- Spent in December: 200 + 649 + 250 − 49 + 50 + 200 + 46 = 1,346.
- Kept: 30,000 − 1,346 = 28,654 (96%).
- Must-pay 446 + Flexible 850 + Balance fixes 50 = 1,346.

After back-dated bills of 600 and 700 and an entry of 150:

- Cash: 3,454 − 600 − 700 − 150 = 2,004.
- Money available: 2,004 + 1,08,700 = 1,10,704.
- Spent: 1,346 + 600 + 700 + 150 = 2,796.
- Kept: 30,000 − 2,796 = 27,204.

Bills and limits:

- Promised: card payment 3,000 + Internet 100 = 3,100.
- Left to spend: 1,10,704 − 3,100 − 5,000 = 1,02,604.
- Monthly bills: 23,000 + 600 + 500 + 3,000 + 1,000 (12,000 / 12) + 100 = 28,200.
- Set aside: 12,000 / 3 = 4,000.
- Limits: Shopping 600 of 500 (₹100 over, 120%). Food 446 of 1,000 (₹554 left, 45%).

Backup and restore:

- At the backup (after a ₹5 entry): available 1,10,704 − 5 = 1,10,699. Owed 2,600. Spent 2,796 + 5 = 2,801. Left 1,10,699 − 3,100 − 5,000 = 1,02,599.
- Check against the backup file rows: Cash 1,999 + Salary bank 1,08,700 = 1,10,699. Visa −2,600.
- After the extra ₹1,000: 1,09,699, 3,801 spent, Left 1,01,599.
- After restore: 1,10,699, owed 2,600, Left 1,02,599, spent 2,801.

Import:

- Rows read 92 = 65 transactions + 4 accounts + 15 categories + 2 payees + 6 bills.
- The under-cap row of ₹43: all-time spent 3,701 + 43 = 3,744. Count 61 + 1 = 62.

At 5 Jan 2027:

- Money available: 1,10,699 − 43 = 1,10,656.
- Bills still to come: 100 + 23,000 + 100 + 500 + 600 + 3,000 = 27,300.
- Left to spend: 1,10,656 − 27,300 − 5,000 = 78,356.
- Set aside: 12,000 / 2 = 6,000.
- After erase, with one Cash account of ₹100: 100 − 5,000 = −4,900.

## Failures

### F1 (REAL): Edit account screen stays stale after Undo

This screen is from an earlier phase. It is wrong on Android too.

Steps:

1. Add a wallet "Old wallet" with a balance of ₹100.
2. Open it, then "Archive or rename".
3. Tap "Move it somewhere". Save the move of ₹100 to Cash.
4. Tap "Undo" on the toast.

Expected: the screen shows ₹100 again, and Archive is not offered as ready.

Actual: the screen still shows "Balance right now ₹0, Transactions 1" and an enabled "Archive this account". The service refuses the archive, and only then the screen reloads.

Worse case, also seen: a stale balance pre-fills "Move it somewhere". Saving it wrote a wrong move of ₹1,00,000 from Cash to Old wallet.

Cause: in `code/src/app/screens/accounts/AccountEditorScreen.tsx`, `EditAccount` reloads only on mount and on navigation focus (line 289). The add sheet call (line 456) passes only `onSaved`. The screen does not use `useReloadOnWrite`, which the Account detail screen uses.

## Observations (not counted as failures)

- Erase keeps preferences, so the ₹5,000 buffer stays. A new ₹100 account then shows Left to spend −₹4,900. This follows PL7-14.
- Erase keeps the "Last one: {date}" backup date. This follows PL7-14.
- Importing an unchanged export has no "Added 0" result screen. It shows "New 0" and a disabled "Nothing new to add".
- The over-cap hint names two limits. The plan's group 30 text names one ("The most is {max}."). The screen follows the UI brief line.
- Search "30000" also finds the ₹300.00 move (known from Phase 5).
- Two bills with the same name are allowed.

## Not exercised

- A pending Undo after a backup. The UI cannot reach it: opening the backup sheet hides the toast, and a tap outside clears the slot. Jest covers it (`backupService.test.ts`, "a backup during a pending Undo keeps the Undo").
- Recovery and newer-version screens (Jest only).
- Category archive. The app has merge and delete only.
- Delete refusal of a zero-balance account that a bill uses.
- `erase_copy_remains` (web has no file mover).

## Web-only noise

- React "does not recognize the prop on a DOM element" errors.
- `AccessibilityInfo.sendAccessibilityEvent is not a function`.
- `useNativeDriver` warnings.
- Backup, export and problem list are browser downloads. Restore and import use a browser file chooser.

## Needs the phone

- The Android folder picker and file picker for backup, export, restore and import.
- TalkBack on the restore, erase and import screens.

## Fix F1: the edit-account screen kept a stale balance after Undo

Repro: an account with ₹100, "Move it somewhere", Save, Undo. The screen still showed ₹0 and Archive stayed enabled. The stale amount could pre-fill the next move.

Cause: `EditAccount` (`AccountEditorScreen.tsx`) read the account on mount and on focus only. The Undo is a write from outside the screen and sends no focus.

Fix:

- `useReloadOnWrite(navigation, () => void load())`, as the other screens do. The balance, archive eligibility and move preset all come from that read.
- The starting-balance field was seeded once, at mount. It now holds only what the user typed (`typed ?? openingText`), so an untouched field follows each new read. Without this, an editor opened after the move showed `0` in the unlocked field after Undo, with "Save changes" on offer.

RED (3 new tests in `AccountEditor.test.tsx`, 2 failed before the fix): `Unable to find an element with text: Move the remaining ₹100 first`. The third test keeps a typed value through the move and Undo.

GREEN: `AccountEditor.test.tsx` 55 passed, 55 total.

Mutations, each restored from a copy and compared byte for byte:

- Hook call removed: 2 failed, 53 passed.
- `balanceText = openingText` (typed value ignored): 4 failed, 51 passed, the typed-value test among them.

Not checked: no new browser or device run.

Review (sonnet, combined): first CHANGES NEEDED (the typed-balance test passed by accident; set-state during render). After the rewrite: APPROVE (55 tests re-run, tsc exit 0).
