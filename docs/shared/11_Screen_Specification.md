# 11 — Screen Specification

All 47 screens: S-01 to S-45, plus S-46 and S-47 (added 2026-11-15). Every screen defines its six states (doc 18 governs state semantics). Accessibility requirements per screen supplement doc 19. Components referenced are defined in doc 12.

> Amended 2026-11-15 per P-01, D-29. Marked sections follow the owner decisions in design doc 32, the fixes in design doc 33 and the prototype as built (`docs/design/prototype/Personal Finance App.dc.html`, cited by line). Where the prototype is silent, the text says OPEN.
> Loans: deferred (D-03c). Every loan or lending element in a marked section is out of the P0 release.

---

## S-01 · Home · P0
**Purpose / question.** "How am I doing right now?"
**Entry** App launch, Home tab. **Exit** Any drill-down, add sheet.
**Layout (top to bottom).** Money available (large) with Owed on a separate line · Left to spend with a chevron to its breakdown · Spent this month with comparison · reliability sentence when not "Reliable" · at most one insight card · Monthly Review card in week 1 (P1).
**Hierarchy.** Money available is the largest element; everything else is secondary. Nothing competes for the same visual weight.
**Data / calculations.** M-02, M-03, M-13, M-04, M-19, M-16.
**Actions.** Tap any number to drill · FAB to add · dismiss insight.
**States.** *First use:* "Add your first expense to see where your money goes" with the balance already correct. *Empty:* balances shown, spending zero, no comparison. *Partial:* comparison replaced by "Once you've used this another month, I can compare." *Full:* all elements. *Error:* if the database is unreadable, a recovery screen (doc 18). *Loading:* skeleton for ≤300 ms, then content.
**Accessibility.** Money available is announced as a single label ("You have fifty-one thousand two hundred rupees"). Owed is announced separately and never merged. Insight cards are a labelled region with a dismiss action.

## S-02 · Add transaction · P0
> Amended 2026-11-15 per D-09, D-21, D-29, FX-30.
**Purpose.** Record a money event in three taps.
**Entry** FAB, widget, deep link. **Exit** Save or dismiss.
**Layout.** Chips `Spent | Received | Moved` (Spent preselected) → amount display with calculator strip → contextual selector (category grid for Spent/Received; from/to account rows for Moved) → "Paid from" (or "From" and "To" for Moved) account rows → collapsed "More" row (payee, note, date, time; all optional) → Save. Date and time stay hidden until the user opens More (D-09; prototype line 2942). The account rows stay outside More, as built (line 2895).
**Calculations.** Live expression evaluation for the calculator; no financial logic — the sheet submits an intent to the domain layer.
**Actions.** Switch chip (resets forbidden fields) · pick category · expand More · Save.
**States.** *First use:* a one-line hint under the chips explaining the three actions, shown twice then retired. *Invalid:* Save disabled while the amount is zero. *Error:* validation inline, never a dialog. *Confirmation:* toast with Undo.
**Dates and time.** Entries are for today and earlier only (D-21). The time cannot be later than now when the date is today (FX-30).
> Loans: deferred (D-03c). The prototype shows an Interest row when a Moved entry goes to a loan account (line 2897). Do not build it in P0.
**Accessibility.** The amount field takes focus on open with the numeric keypad; every chip and category tile has a text label, not an icon alone; touch targets ≥48 dp.

## S-03 · Account picker · P0
Bottom sheet listing non-archived, non-system accounts grouped by class, each showing its current balance. For Moved, includes "Somewhere else (not tracked)". *Empty:* routes to account creation. Accessibility: single-select list semantics with the balance in the accessible label.

## S-04 · Category picker · P0
Icon-and-label grid, ordered by recent-and-frequent use, filtered to the correct `kind`. Search field appears above 12 categories. *Empty:* impossible after onboarding; falls back to defaults.

## S-05 · Payee input · P0
Inline text field with an autocomplete list after 3 characters, ranked by `times_used`. Selecting a payee with a `usual_category_id` sets the category if none is chosen. Free text creates a new payee silently on save.

## S-06 · Date picker · P0
> Amended 2026-11-15 per D-21, D-09, D-29, P1-04.
Calendar sheet titled "When was it?", defaulting to today. Entries are for today and earlier only (D-21). Every day after today is disabled. Tapping one leaves the date unchanged and shows "Choose today or an earlier date" (prototype lines 2259, 2270). Quick options: Today, Yesterday (line 2274). The sheet opens from the date row under More on S-02 (D-09). Disabled days (after today) show their day number at 3:1 contrast or better, and each day cell has an accessible label (P1-04). The time sheet takes the time as typed hour and minute plus AM or PM, not only a dial. A user can set 9:07 pm with no drag (P1-04, doc 12 C-09).

## S-07 · Transactions list · P0
**Question.** "What exactly happened?"
**Layout.** Period header (sticky) · day-grouped rows with per-day totals · row shows category icon, payee or category name, note snippet if enabled, account, amount signed by kind.
**Data.** Filtered transaction query; totals per day.
**Actions.** Tap → S-08 · search/filter → S-10 · pull to refresh recomputes.
**States.** *First use / empty:* "Your transactions will appear here." *Filtered empty:* "No transactions match. Clear filters?" *Full:* virtualised list.
**Performance.** Virtualised; pages of 50; targets in doc 21.
**Accessibility.** Each row announces kind, amount, category, date. Signed amounts are distinguished by prefix text, never by colour alone.

## S-08 · Transaction detail · P0
> Amended 2026-11-15 per D-22, D-23, D-24, D-29, FX-09, FX-19, FX-46, Q-13, BD-03.
Shows every field, the account effect in plain language ("Bank went down by ₹3,000"), linked records (refunds, group members, matched commitment), and the audit dates. Actions, in the order of the prototype (line 4436): Mark money came back, or "More of it came back" when part is back (Spent rows with an amount left) · Edit · Mark as one-off (P1; "Count this in typical again" when already marked) · Split across categories (P2; Spent rows not yet split) · Duplicate to today · Delete.
*States:* refunded transactions show remaining refundable amount; grouped records show their sibling.
**Edit.** Every row is editable, refund, correction and grouped rows included (D-22). Edit changes the existing row. The bill link, split link, group link and refund link always stay. A refund or correction keeps its kind and its accounts.
**Amount change on a linked row.** Before the amount of a bill-matched, split, grouped or refunded row changes, a sheet "Change a linked amount?" names the linked records (prototype line 2416). Options: save the new amount (links stay), go back to the sheet, and, for a split, delete all parts instead. An amount below what has already come back is blocked with the remaining-refundable message.
**Refund.** The refund account defaults to the original account and the user can change it. The refund date can be the purchase date or any later date, up to today (D-23, BD-03).
**Duplicate to today.** The copy takes today's date and the current time. The copy does not take the bill, split, group or refund link (FX-09). A toast "Copied to today" offers Undo.
**Delete.** The sheet names every linked record that goes with the row, such as a refund or an interest row. For one part of a split, the sheet asks "Delete all N parts", "Delete only this part" or "Keep it" (see S-44). When the deleted part holds the bill link, the sheet says the bill will show as unpaid (FX-46, FX-19). Undo stays until the next action (D-02).
**Mark as one-off.** The user picks the transaction to mark; nothing changes before the pick (Q-13).
> Loans: deferred (D-03c). Grouped records in the prototype include a loan EMI with its interest row. The loan part is out of the P0 release.

## S-09 · Edit transaction · P0
Same sheet as S-02, pre-filled. Changing kind warns which fields will be cleared. Saving recomputes; if a closed period is affected, a toast notes "Past figures updated."

## S-10 · Filter & search · P0
Free text over payee and note; chips for period, account, category, kind; amount range. Applied filters shown as removable chips above the list with a result count.

## S-11 · Accounts list · P0
> Amended 2026-11-15 per D-14, BD-07, BD-16, D-05a, D-05e.
Grouped by class. Assets show balances and sum to Money available exactly; owed accounts show amounts owed. Actions: add, reorder, open, archive. *Empty:* impossible post-onboarding.
**Where it lives.** Accounts, with balances, lives only under Home (D-14, BD-07). Settings has "Account set-up" instead. It shows no balances (S-19).
**Header.** A "Hide all" switch. It is the same switch as the one in Preferences (S-30): one switch, two places (BD-16). On: every account balance and every Received amount into an account shows as dots. Totals stay visible (D-05e). Off: the values show again (D-05a).

## S-12 · Account detail · P0
Balance with a running-balance transaction history, last balance check date, and actions: Balance check · Edit · Archive · Delete. *States:* archived accounts are read-only with a banner and an Unarchive action.

## S-13 · Create / edit account · P0
> Amended 2026-11-15 per D-05, D-05a, D-05b, D-05c, D-05e, D-10, D-29, FX-17, BD-01.
Fields: name, class (plain language — "Money I have" / "Money I owe"), subtype, icon, starting balance (owed: "How much do you owe right now?"), a private switch, and for credit cards a payment due day. Starting balance is editable only while no other transactions exist; otherwise the field is replaced by a link to the balance check.
**Private switch.** "Keep this balance private", off by default. A private account still counts in every total. On screen, the account's balance and every Received amount into that account show as dots (D-05, D-05c). Spending, money back and moves stay visible (D-05c). The account name and its transactions stay visible (D-05b). Totals stay visible (D-05e). The value comes back only when the user turns the account's private switch off, or turns Hide all off (D-05a). The switch sits on both the create and the edit screen. The prototype shows it on the edit screen only (line 4082).
**Payment due day (credit cards).** The field shows when the subtype is Credit card. The due day is required when a card is added, so Save stays disabled until the user sets it (FX-17). The picker has no "Not set" option. It accepts any day from 1 to 31 (D-10). The user can change it later in Edit account. The hint reads "Counted in Left to spend on this day each month" (prototype line 4088). A card created from the "Add an account first" sheet also needs a due day. An existing card with no due day gets one prompt to set it.
> A due day of 29, 30 or 31 counts on the last day of a shorter month (31 becomes 30 June; 28 or 29 Feb). Bill matching centres on that date (BD-01).
> OPEN: G-35 undecided (account subtype labels and the `savings` subtype). The prototype lists Bank account, Cash, Wallet and Savings for "Money you have", and Credit card and Loan for "Money you owe" (line 4038).
> Loans: deferred (D-03c). The Loan subtype is out of the P0 release. Credit cards stay.

## S-14 · Balance check · P0
**Layout.** "I think your Wallet has ₹2,400." → input "What does it actually have?" → difference stated in plain words → **Fix it** / **Skip**.
**States.** *Match:* "That matches — nothing to fix." *Difference:* "₹500 was spent but not recorded. Add it?" *Undo available:* banner until the next check. *Loan account:* copy names interest ("₹2,300 of interest and charges since you last checked").
**Accessibility.** The difference sentence is the accessible summary; no reliance on colour.

## S-15 · Reports hub · P0
> Amended 2026-11-15 per D-29, Q-11, P1-08a, BD-06, BD-08.
The folded hub replaces the six cards (prototype `scr_reports`, line 3144). Layout, top to bottom:
- A one-line intro: "Reports read your own numbers back to you. Nothing here is advice."
- When the record has gaps, a banner with the reliability sentence and a "Check a balance" action. Otherwise a one-line reliability note.
- A "Monthly review" banner with "Open the review" when last month has spending. Otherwise a "Reports fill in as you record" banner.
- A "Reports" list of six rows: Overview, Limits, What changed, Regular bills, Drifting categories, Seasons & year-on-year. Each row has a live one-line answer as its subtitle, for example "2 limits over" or "1 bill overdue". A row whose view lacks data shows its unmet condition and stays tappable.
- The "Save a report as a PDF" button is after P0 (BD-06). The first build has no PDF button on the hub.
- A closing note that names how many complete months the comparisons use.
**Where it goes (R-02).** It is not a hub row. In the prototype it opens from a month row in the Overview breakdown (line 3324). P1-08a adds a direct link, so the screen opens in three taps or fewer from the Home tab.
> The direct link to "Where it goes" is on Overview, as in the prototype: each month row opens it (line 3324; BD-08, P1-08a).
> OPEN: G-30 undecided (income vs expense trend inside Overview vs the separate "Over time" report, R-05). The hub has no "Over time" row. The prototype shows the trend inside Overview.
> Drifting categories and Seasons & year-on-year are hub rows in the prototype (screens at lines 4188 and 4214). They are later screens (phase 6 or after; outside the P0 release; engineering doc 28). Their entries here are written when that phase is planned. Until then the hub rows follow doc 12 C-31.

## S-16 · This month (R-01) · P0
Per doc 08 §2. L1 summary block, L2 category list with shares, L3 on tap. Period selector in the header. `Not recorded` always the final row, visually distinct, excluded from shares.

## S-17 · Where it goes (R-02) · P0
Per doc 08 §3. Top-3 share headline, must-pay/flexible stacked bar, ranked category list with a toggle.

## S-18 · Limits (R-03) · P0
Per doc 08 §4. Progress bars with a pace marker; over-limit shown calmly as an amount over.

## S-19 · Settings · P0
> Amended 2026-11-15 per D-14, D-29, P1-06a, P1-37, BD-07, BD-16.
Grouped list, as built (prototype `scr_settings`, line 3678). Payees and Balance check come from the earlier spec and design doc 30 P2-02. The prototype lacks both rows.
- **Your money:** Account set-up · Categories · Payees (P1) · Balance check · Regular bills · Spending limits.
- **App:** Preferences · App lock (P1) · Home screen widget · Your data · Getting started · About.
- A closing note: "Everything lives on this device. There is no account, no sync, and no bank connection."
**Account set-up.** Accounts, with balances, lives only under Home (S-11; D-14, BD-07). Settings keeps account set-up only: add, edit and archive (S-13). Settings shows no balances.
**Regular bills and Spending limits.** Settings keeps both rows, as in the prototype (BD-07). They open the same screens as Plan (S-23 and S-25).
**Your data** replaces the separate Backup & restore, Export and Import rows (see S-27).
**Getting started** replays S-31 (see the added actions after S-47).
**About.** The page lists the app principles and a "What this cannot do" button. That button opens the known-limitations list. The list has eight rows, as built (prototype `scr_limitations`, line 4269). It replaces the six verbatim limitations (D-29):
1. One currency. Rupees only.
2. Money sent somewhere untracked is never valued. It is recorded at what you put in, not what it is worth now.
3. Loan interest is approximate. Until you check the balance against a statement.
4. Comparisons need three good months. Before that you get facts, not comparisons.
5. No seasons or year-on-year yet. This row shows only until the record holds 24 complete months. It says how many months are left. Until then, trends across months are shown instead.
6. App lock is not encryption. It keeps people out of the app, not out of the file. The app cannot recover access.
7. A private balance is hidden on screen only. It still counts in every total. Turn the account's private switch, or Hide all, off to see the value again. Backups and CSV files hold the exact values.
8. Completeness depends on you. Which is exactly what the balance check is for.
Rows 6 and 7 follow D-30a, D-30b, D-05, D-05a and D-05d. The prototype row 7 says "anyone who opens Accounts can see it", which D-05a replaces. The same eight rows, with the same wording, are in v1.1 §27.
> Deferred with loans (D-03c). Row 3 shows only when loans return. The P0 list has seven rows.
> Loans: deferred (D-03c). The loan-interest limitation applies when loans return.

## S-20 / S-21 · Categories list and editor · P0
List with drag-reorder and usage counts; editor covers name, icon, kind, essential and repeating defaults. Merge and delete (unused only) available. System categories are read-only.

## S-22 · Plan hub · P0
> Amended 2026-11-15 per D-29, Q-11, D-20, FX-07, FX-28, P2-10, BD-09.
Plan hub as built (prototype `scr_plan`, line 3559). Layout, top to bottom:
- **Hero:** "Left to spend this month" with the line "After ₹X of bills still to come and a ₹Y buffer you asked me to keep back."
- **The maths:** Money available (opens Accounts) · Bills still to come (opens Regular bills) · Buffer kept back (opens the buffer sheet) · Left to spend. Each row shows its amount.
- **Regular bills:** one row to view, add or edit what repeats. The row shows the number set up, the total monthly load and the next due bill, for example "₹X a month, next: Rent in 3 days" (P2-10).
- **Spending limits:** one bar per limit, with "all on track" or "N over" as the section note.
- A "Manage limits" button.
**Rules.** The text "Card-paid bills count when the card is due" shows in the Left to spend explanation, as in the prototype (line 2481; BD-09, FX-07, D-20). The "N left" count equals the number of bills inside the amount shown. The user can change a card's due day in Edit account. With zero accounts the hub shows no Left to spend. It shows an "Add an account" prompt instead (FX-28).
*Empty:* each section explains its value and offers a one-tap create.

## S-23 / S-24 · Commitments list and editor · P0
List shows name, amount, cadence, next due, and status. Editor covers name, category, amount, cadence, next due, optional payee and account. Annual commitments display set-aside guidance. Overdue occurrences offer "Link a payment".

## S-25 / S-26 · Limits list and editor · P0
List shows category, limit, spent, remaining. Editor suggests an amount from the user's median once ≥3 qualifying months exist, and blocks repeating categories with an explanation.

## S-27 · Your data (backup, restore, export, import, erase) · P0
> Amended 2026-11-15 per D-29, Q-2, Q-8, Q-10, FX-10, D-05d, BD-05, BD-06.
One "Your data" screen replaces S-27, S-28 and S-29 (prototype `scr_data`, line 3900). It opens from Settings > Your data. Layout:
- **Backup group:** Export a backup file (shows the last backup date, or "never") · Export a spreadsheet (CSV) · Restore from backup · Import a spreadsheet.
- **Danger group:** Erase everything.
**Backup.** The user picks the destination with the file picker. The row shows the real last backup date.
**CSV.** The file holds readable data. It follows S-28. The prototype names the scope "transactions in the current filter". A full CSV is needed for a round trip (T-73).
**PDF.** After P0 (BD-06). The first build has no PDF row on this screen and no PDF button on the Reports hub (S-15). D-29 kept the PDF sheets, and they return later. This also removes the "Over time" PDF row. Phase 7 stays backup and CSV.
**Restore.** The user chooses the file first. The sheet then shows the file's date, transaction count and schema version. It warns that everything on the device is replaced, with no merge and no undo. The user then confirms.
**Import.** See S-29.
**Erase everything.** First a prompt asks the user to back up, with a "Back up now" action. Then the user types "erase everything" to confirm (BD-05). The Erase button stays disabled until that text is typed. The copy lists exactly what goes: transactions, accounts, bills and limits (FX-10, Q-2). It says there is no cloud copy and no undo. After the erase, the app shows the empty first-run state. Home shows no negative figure.
**Files are never masked.** Backups and CSV files hold exact values, private accounts included (D-05d).
> The confirmation text is "erase everything" (BD-05). The backup prompt and the disabled button follow design doc 30 P1-54.
> Erase everything removes transactions, accounts, bills and limits, and nothing else. The copy lists exactly those four (prototype line 2523; design doc 33 FX-10; design doc 30 P1-54). Custom categories and preferences stay.
> When PDF export is built (after P0), a PDF report is not masked either: D-05d says never mask files. This is the assistant's reading of "files" (design doc 32 D-05d). Confirm it then.
> PDF export ships after the P0 release (BD-06). Doc 01 F-42 keeps it at P2.

## S-28 · Export · P0
> Amended 2026-11-15 per D-29, Q-2, Q-10, BD-06. This section is now part of S-27 "Your data". The ID stays so that old references still work.
Scope (all / period), format CSV, destination chosen with the file picker. Explains that the file contains all data in readable form. A PDF option is after P0 (BD-06; see S-27).

## S-29 · Import · P0
> Amended 2026-11-15 per D-29, Q-2, Q-10. This section is now part of S-27 "Your data". The ID stays so that old references still work.
File chooser → validation preview (new / skipped / invalid with row numbers and reasons) → confirm. Proceeding with a valid subset is permitted. The result lists rows read, rows skipped because they are already here, and rows added. Rows match on their own id, so importing the same file twice never doubles anything (prototype line 2727). The numbers in the prototype sheet are placeholders.

## S-30 · Preferences · P0
> Amended 2026-11-15 per D-15, D-16a, D-28, D-04, D-31, D-29, BD-16, D-05a, D-05e.
As built (prototype `scr_prefs`, line 3873). Groups:
- **Privacy:** Hide all. One switch, also on the Accounts screen header (S-11). On: every account balance and every Received amount into an account shows as dots. Totals stay visible (D-05e). Off: the values show again (D-05a). The prototype has no Hide all switch (BD-16).
- **Appearance:** theme and colour palette. The palette switcher stays in Preferences (D-04). Dark is a designed grey, with no true-black option (D-31).
- **Numbers:** show paise, show notes in lists, buffer kept back, month start day.
- **Reminders:** bills coming up, balance check nudge, monthly review.
**Month start day.** When the start day is not 1, every period label shows its date range, for example "25 Jul - 24 Aug" (D-15). With start day 1 the label stays "Aug 2026".
> OPEN: G-41 undecided (the month start day choices, and the warning that report periods shift). The prototype offers days 1, 5, 15 and 25, and says "Changing the month start re-cuts every report. Past transactions are untouched." Do not build either until the owner decides.
**Year start.** A "Year starts in" setting offers January or April. The default is January (D-16a). Monthly views still use the month start day.
**Reminders.** All reminders are off by default (D-28). The prototype turns them on by default. The app asks for notification permission at the moment the user turns the first reminder on, and not before. The cap stays at four reminders a month. Reminders never concern a single transaction.
> OPEN: G-60 undecided ("Show paise" and the "follow system" theme option). The prototype has a Dark theme switch and a Show paise switch. It has no follow-system choice.

## S-31 · Onboarding · P0
> Amended 2026-11-15 per D-06, D-06a, D-29.
Three steps, as built (prototype `scr_onboarding`, line 3920). Doc 10 F-01 has the flow. Each step shows a visual step indicator, with the text "Step N of 3" as its label. Text alone is not enough (P1-38).
1. **Accounts.** "What do you have right now?" lists the user's accounts and offers "Add another account". The next button reads "Next — what repeats".
2. **Bills.** "What repeats every month?" lists the user's regular bills. The next button reads "Next — record one thing".
3. **Record one expense.** The user types an amount, taps a category and saves. A note says comparisons stay hidden until enough months exist. The action is "Record something now".
**Skip on every step** (D-06a). The prototype shows Skip on step 2 only. Steps 1 and 3 need it too. The last step has a Done action that opens Home (P1-38). The app works with no accounts, bills or entries. Every empty state needs a real design (P1-50).
No account creation, no network, no permissions requested beyond storage at the moment of first backup.

## S-32 · Category drill-down · P0
Category total for the period, its share, its trend sparkline (P1), payee breakdown, and the transaction list. Every level sums exactly.

## S-33 · Payee drill-down · P0
Payee total for the period, transaction count, typical amount, category split, and the transaction list.

## S-34 · What changed (R-04) · P1
Per doc 08 §5. Waterfall with tappable bars. *Insufficient:* reachable, explains the unmet condition.

## S-35 · Monthly Review · P1
Mode of S-34: narrative header, the seven-part sequence, and a single pre-filled closing action. Dismissible; does not reappear within the period.

## S-36 · Over time (R-05) · P1
Per doc 08 §6. Window selector, trend lines with typical band, per-category sparkline rows.

## S-37 · Regular bills (R-06) · P1
Per doc 08 §7. Table plus due-date calendar strip; detected suggestions appear as a distinct, confirmable section.

## S-38 · Insight detail · P1
Signal, explanation with the qualifying months used and any exclusions, impact, and the four actions (see transactions, set a limit, mark one-off, not useful).

## S-39 · Detected commitment review · P1
Pre-filled commitment editor labelled as a suggestion, with the evidence shown ("3 payments to Netflix, monthly, ₹199–₹199"). Confirm or dismiss; never auto-created.

## S-40 · Payees list · P1
Frequency-ranked list with rename, merge, and usual-category assignment.

## S-41 · App lock · P1
> Amended 2026-11-15 per D-30a, D-30b, D-10a, P0-17a, D-29.
App lock is biometric, with the phone's own PIN or pattern as the fallback. The app stores no PIN and has no PIN screen (D-30a). There is no encrypt-at-rest toggle in v1 (D-30b).
**Settings screen** (prototype `scr_lock`, line 3994):
- An "App lock" switch. Off: "Off — the app opens straight away". On: "Fingerprint, or your phone's screen lock". Turning it on starts S-46.
- When on, "Lock again after leaving the app" with four choices: Immediately, After 1 minute, After 5 minutes, After 15 minutes. The default is 1 minute (P0-17a).
- When on, a "Lock now" button. It locks the app at once.
- "What app lock does": it locks every time the app starts and after the chosen time. It hides the app in recent apps, so the app switcher shows a blank screen.
- "What app lock does not do": it does not encrypt the data. The app cannot recover access, because there is no app PIN and no reset. Backups are not locked.
**Lock screen.** The text reads "Use your fingerprint, or your phone's own PIN or pattern." An Unlock button opens the fingerprint prompt. The prompt has a "Use PIN or pattern" fallback and a Cancel action. The prompt unlocks only on success. Cancel leaves the app locked with "Still locked. Tap Unlock to try again." (lines 2216-2234). While the app is locked, the content below it is hidden from assistive technology and from the keyboard (FX-36).
A cold start with the lock on shows the lock screen first.
> The "Simulate ..." buttons in the prototype lock prompt are scaffolding. Do not build them.

## S-42 · Widget config · P1
> Amended 2026-11-15 per D-27, D-29, FX-12.
Home screen widget settings (prototype `scr_widget`, line 3970). The widget shows no figures by default. The default widget has three quick-add buttons: Spent, Received and Moved. Each opens the add sheet preset to that kind.
**Layout.** An intro line ("By default it shows three ways in and no figures.") · a preview of the widget · a "What it shows" group with two switches, both off by default: "Money available" and "Spent this month" · a closing note that nothing leaves the device and the widget works with no signal.
**Rules.** Each switch controls only its own figure (FX-12). Only "Spent this month" on shows Spent and no Money available. Both off shows no figure. The switch text warns that anyone who sees the phone sees the figure. The preview shows both states and reads well in light and dark.
> The opt-in figures are "Money available" and "Spent this month" (design doc 33 FX-12; prototype line 3976). Design doc 30 P1-48 names "Left to spend" instead. Design doc 33 ranks higher, so it wins. The user can turn both on, and each switch shows only its own figure.

## S-43 · Catch-up entry · P1
Mode of S-02: the sheet remains open after save, retaining the date, with a running count of what has been added in the session.

## S-44 · Split transaction · P2
> Amended 2026-11-15 per D-24, P0-13/14a, D-29.
Post-hoc only, opened from S-08. Allocates the parent amount across categories; the sum must equal the parent exactly before saving. Never appears in the add flow.
**Parts (as built, prototype line 4485).** A split has two to four parts. Each part has a category and an amount. The last part fills with the rest. The sheet says how much is still to place. Save stays disabled until every rupee is placed and at least two parts have an amount and a category. A purchase that has money back cannot be split.
**What each part inherits (D-24).** The bill link goes on the first part only. "Exclude from typical" goes on every part.
**Delete.** Deleting one part asks "Delete all parts" or "Delete only this part". The single-part option warns that the split total changes, for example from ₹1,605 to ₹1,005. The sheet names the linked records that go with it (FX-19). One Undo restores all parts and stays until the next action.

## S-45 · Diagnostics · P2
Local-only view of invariant-assertion failures, database size, and recomputation timings. Never transmitted; exportable as a text file for support.

## S-46 · Turn on app lock · P1
> Amended 2026-11-15 per D-10a, D-30a, P1-47, BD-17. This is a new section (P-01). The prototype has only a switch that turns the lock on at once, so this flow follows design doc 30 P1-47.
Entry: the "App lock" switch on S-41. Exit: the lock is on, or the user cancels. There is no PIN screen.
1. The app checks that the phone has a screen lock or a biometric.
2. One plain screen says the following (BD-17). Title: "Your phone's unlock protects this app". Body: "The app uses your fingerprint, face, PIN or pattern — the same as your phone." "It keeps no PIN of its own." "If you can't unlock your phone, nobody can get you back into the app." "Backups you save are not locked."
3. The user confirms once with the phone's own prompt.
4. The user picks the lock delay (Immediately, 1, 5 or 15 minutes; default 1 minute).
The flow ends in at most three screens with one phone prompt.
**State: the phone has no lock set.** The switch stays off. One sentence says the phone needs a screen lock first. A button opens the phone's security settings.
**Turning the lock off** asks for the phone's own prompt once.
**Accessibility.** Every control has a label and an announced state.
> The screen 2 wording is the draft the owner approved (BD-17). It covers the four facts in design doc 30 P1-47.

## S-47 · Rename category · P0
> Amended 2026-11-15 per D-10, P2-22, BD-15. This is a new section (P-01). The prototype rename is a stub: it adds or removes "(yours)" on the name (line 4126). This section follows design doc 30 P2-22.
Entry: the name row on the category editor (S-21). Exit: Save or dismiss.
**Layout.** A bottom sheet with the current name, a text input and a Save button. The editor row reads "N transactions keep this category when you rename it" (line 4113).
**Rules.** A rename keeps the category's id, history, limit and bill links. A name already in use shows "That name is already used" and Save stays disabled. System categories are read-only and have no rename.
**States.** *Invalid:* empty name or a duplicate. *Confirmation:* a toast names the new name.
> A category name has at most 40 characters (BD-15). Rows may wrap. Amounts never truncate (doc 19).

## Added actions
> Amended 2026-11-15 per D-10, D-10a, Q-8, D-29, FX-09, FX-18, BD-02. These are new sections (P-01). They are actions the prototype has and the earlier spec lacks.
- **Duplicate to today** (on S-08). Copies a transaction with today's date and the current time. The copy drops the bill, split, group and refund links (FX-09). A toast "Copied to today" offers Undo. Prototype line 4570.
- **Lock now** (on S-41). Locks the app at once, so the next open shows the lock screen. Shown only when app lock is on. Prototype line 4004.
- **Getting started** (Settings > App). Replays S-31 from step 1 with the user's current accounts and bills. Prototype lines 3683 and 3920. The prototype does not reset any data on replay.
- **Record this payment now** (on S-24, the regular bill editor, and on the bill sheet). Opens the add sheet pre-filled with the bill's amount, category, payee and account, and linked to the bill (prototype lines 2577 and 4169). For a bill that moves money, it opens a Moved entry from the paying account to the target account. If the bill is already paid for the month, the app warns "already paid this month". The user can still save. The second row is not linked (BD-02, FX-18). Automatic matching follows Q-4: within 7 days of the due date and within 20% of the amount.
> A second "Record this payment now" in one month warns and can still be saved, but is not linked, so Promised cannot count it twice (BD-02).
> Loans: deferred (D-03c). The prototype shows a loan EMI as an example of a bill that moves money. The loan part is out of the P0 release.

---

## Screen-state coverage matrix

Every screen implements all applicable states from doc 18. Screens with no asynchronous work (pickers, editors) omit *Loading*. Screens that display no aggregates (preferences, onboarding) omit *Partial data*. All screens implement *First use*, *Error*, and *Confirmation* where a destructive action exists.

## Instrumentation (local only)

For prototype validation, the app may record locally — never transmitted — time-to-save in the add flow, balance-check completion, insight dismissal, and drill-down depth. Recording is opt-in, visible in Settings, and exportable by the user.
