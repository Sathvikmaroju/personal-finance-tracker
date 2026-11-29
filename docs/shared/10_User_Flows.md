# 10 — Complete User Flows

Format for every flow: **Trigger → Preconditions → Steps → System behaviour → Success → Error → Edge cases → Exit.**
Financial effects reference doc 04; screens reference doc 09.

---

## F-01 · Onboarding · P0
> Amended 2026-11-15 per D-06, D-06a. Steps follow the prototype (`scr_onboarding`, lines 3920-3948), with Skip on every step.

**Trigger** First launch. **Preconditions** Empty database.
**Steps** (3 steps; **Skip** on every step)
1. Accounts: add the accounts the user has right now (F-02), or Skip. Nothing is guessed for the user.
2. Bills: add what repeats every month (F-11), or Skip. The app never pays or assumes these; it only reminds.
3. Record one expense: type the amount, tap a category, Save (F-03), or Skip.

There is no currency step and no categories step. The app is INR only, and the default categories are seeded without a step.
**System** Seeds default categories and system accounts; writes a `start` transaction for each account added; sets `schema_version`.
**Success** Lands on Home with exact balances. Until the first expense exists, Home shows an empty-state prompt to add it.
**Error** Invalid balance → inline validation, never a blocking dialog.
**Edge cases** Skip on every step is allowed, so the app must work with no accounts, bills or entries (D-06a). Every empty state needs a real design (doc 18). The prototype has no Skip on step 1 (lines 3929-3931) or step 3 (lines 3944-3947): build Skip there too. An owed account at step 1 asks for the amount currently owed with a statement hint; zero must be confirmed explicitly.
**Exit** Home (S-01).

## F-02 · Add account · P0
> Amended 2026-11-15 per FX-17, D-10, D-20, D-21, D-03c, D-14, BD-01, BD-07. The "Missing balance" step was checked against the prototype (lines 4036-4052): the rule stands, and zero needs explicit confirmation.

**Trigger** Settings → Account set-up → +, Accounts (under Home) → +, or onboarding. Accounts with balances lives only under Home (D-14, BD-07). Settings keeps account set-up only.
**Steps** Name → class (money I have / money I owe) → subtype → **payment due day (credit cards only)** → icon → starting balance → save.
**System** Creates account and a `start` transaction dated today (INV-10, D-21).
**Error** Duplicate active name → inline. Missing balance → blocks save; a zero balance must be confirmed explicitly ("Zero is never assumed for you", prototype line 4052). A credit card with no payment due day → blocks save.
**Edge cases** Owed accounts: prompt reads "How much do you owe right now?"; `counts_as_available` is forced to false.
**Card due day (FX-17).** The due day is required when a card is added, including a card made from "Add an account first". The picker accepts any day from 1 to 31, not only presets (D-10). The picker has no "Not set" option (the prototype has one at line 2675: remove it). The user can change the day later in Edit account (prototype line 4088). An existing card with no due day is prompted once to set one. The day sets when the card's dues count in Left to spend (D-20, FX-07).
> A due day of 29, 30 or 31 counts on the last day of a shorter month (31 becomes 30 June; 28 or 29 Feb). The matching window for a bill centres on that date (BD-01).

Loans: deferred (D-03c).
**Exit** Accounts list with the new account visible.

## F-03 · Record an expense · P0 — **the critical flow**
> Amended 2026-11-15 per D-21, D-09, FX-30. G-43 and G-33 are undecided.

**Trigger** FAB, widget, or `/add`.
**Preconditions** ≥1 account.
**Steps** Sheet opens with **Spent** preselected and the amount keypad focused → type amount (calculator accepted) → tap category → **Save**. Three taps.
**System** Creates `out` from the default account (last used), dated today, with `essential`/`repeating` inherited from the category. Balance, Spent, Kept recompute.
**Optional, never blocking** payee (autocomplete after 3 chars, sets category on second use), note, date and time (both under **More**, D-09), account override, essential override.
**Success** Sheet dismisses, a toast confirms with an Undo action, and the origin screen updates.
**Error** Amount zero or empty → Save disabled. Future dates are not allowed at all (D-21): the date picker disables every day after today, and a tap on one shows "Choose today or an earlier date" (prototype lines 2252-2259). A time later than now on today is not allowed either (FX-30).
**Edge cases** Duplicate within 5 minutes on the same amount + payee + account → soft prompt, never blocking (P1). No accounts → the sheet routes to F-02 first.
> OPEN: G-33 undecided (payee chips; whether the category is set on first use or second use). The wording "sets category on second use" above is the earlier spec text, not a decision.
> OPEN: G-43 undecided. Whether the add sheet asks before it closes with an amount typed.

**Exit** Origin screen.

## F-04 · Record income · P0
**Trigger** FAB → **Received** chip.
**Steps** Amount → income category → save. Destination defaults to the last-used asset account.
**System** Creates `in`; Received and Kept recompute.
**Edge cases** Cash income later banked is `Received` to Bank, or `Received` to Cash then a separate `Moved` — both are correct and produce identical totals.
**Exit** Origin.

## F-05 · Move money · P0
**Trigger** FAB → **Moved** chip.
**Steps** Amount → from account → to account (list includes "Somewhere else (not tracked)") → save. Four taps.
**System** Creates `move`; no spending, no income (INV-02). If the destination is `Outside`, prompts for an optional label.
**Success** Both balances update; a one-line explanation appears the first two times ("Moving your own money isn't spending").
**Error** Same account both sides → blocked with an inline message.
**Edge cases** Destination is an owed account → confirmation copy reads "Paid ₹X toward your card".
**Exit** Origin.

## F-06 · Record a refund · P0
> Amended 2026-11-15 per D-23, D-21, BD-03. The prototype (`recordBack`, lines 4565-4568) always credits the original account and dates the refund today. Build D-23 instead.

**Trigger** Transaction detail → "Money came back".
**Preconditions** Parent is an `out`.
**Steps** Amount (defaults to the parent's full amount) → account credited (defaults to the parent's original account; the user can change it) → date (the purchase date or any later date, up to today; D-21, D-23, BD-03) → save.
**System** Creates `back` linked to the parent; spending reduces in the parent's category in the **receipt** period.
**Error** Amount exceeding the remaining refundable balance → blocked, showing what remains.
> A refund can carry the purchase date itself. D-23 "after" reads as "on or after" (BD-03).

**Edge cases** Refund months later → the parent's period is marked **revised** and the monthly review notes it. Reimbursement from a person uses the identical flow.
**Exit** Parent transaction detail, now showing "partially refunded".

## F-07 · Credit-card lifecycle · P0
**Purchase** F-03 with the card as the account → owed increases, spending recorded once.
**Pay the bill** F-05, Bank → Card → owed decreases, **no spending** (INV-03).
**Partial payment** Same, smaller amount.
**Fee or interest** F-03 from the card, category `Interest & charges`.
**Cash advance** F-05, Card → Cash.
**Refund** F-06 crediting the card.
**Edge cases** Overpayment leaves the card in credit and (P1) raises the card-in-credit signal. Card A paying Card B is a `move`; total owed is unchanged.

## F-08 · Loan lifecycle · Deferred (D-03c)

> Deferred (D-03c, EX-07): not built in P0; see design doc 34.

**Disbursement** F-05, Loan → Bank. Never income (INV-07).
**Repayment** F-05, Bank → Loan, with an optional "interest included" field (default 0). If > 0, the system writes two records sharing a `group_id`: a `move` for the principal and an `out` from the **paying account** for the interest (EX-02).
**Fee charged to the loan** F-03 from the loan account, `Interest & charges`.
**Payoff** F-05 for the remaining balance; the account becomes archivable.
**Balance check** F-10; drift becomes an `out` from the **loan** in `Interest & charges`. (Deferred (D-03c, EX-07).)
**Edge cases** Editing or deleting a repayment with interest acts on the whole group (EX-03).

## F-09 · Cash lifecycle · P0
Withdrawal → F-05 Bank → Cash. Spending cash → F-03 from Cash. Depositing → F-05 Cash → Bank. Total spending equals only what was spent, never the withdrawal (INV-05).

## F-10 · Balance check · P0
**Trigger** Monthly prompt per liquid account, 14 days without entries, or Settings → Balance check, or account detail.
**Preconditions** Account exists.
**Steps** App states its figure → user types the real balance ("How much do you owe right now?" for owed accounts) → app states the difference in plain words → **Fix it** or **Skip**.
**System** Computes the difference by class rule (INV-16). *Fix it* writes a `correction` in `Not recorded`, except loan accounts which write an `out` in `Interest & charges` (loan accounts deferred (D-03c, EX-07); see design doc 34). Records a `BalanceCheck` row.

> Amended 2026-11-15 per D-18, D-18a. When an owed account (a card) shows that the user owes **less** than recorded, *Fix it* writes a `correction` in `Not recorded` that counts in no total: not Spent, Received, Kept or baselines. Undo works as for other balance checks. Loan accounts are deferred out of P0 (D-03c).

> Amended 2026-11-15 per D-02 (only the Success line below). Undo for a balance check follows the same no-timer rule as every other Undo.

**Success** Balance now matches; reliability improves. The Undo in the confirmation toast has no timer and stays until the next action (D-02).
**Error** Non-numeric input → inline. No difference → "That matches — nothing to fix."
**Edge cases** Wrong figure entered → Undo restores the prior state and sets `outcome = ignored`. Skipping alters no data. Rate-limited to one prompt per account per day.
**Exit** Origin.

## F-11 · Create a commitment · P0
> Amended 2026-11-15 per Q-9, Q-4, FX-21, FX-51. The prototype already opens the editor from a detected bill (lines 3601-3652).

**Trigger** Plan → Commitments → +, or opening a detected suggestion (P1, "Looks like a regular bill", prototype line 3604).
**Steps** Name → category → expected amount → cadence → next due date → optional payee and account → save.
**System** Generates occurrences up to a 12-month horizon; *Promised* and *Left to spend* update.
**Edge cases** Annual cadence displays set-aside guidance. Detected suggestions arrive pre-filled and require confirmation — never auto-created.
**Accepting a detected bill (Q-9).** Accepting opens a pre-filled bill editor for the user to review, with a **Dismiss** action (prototype line 3652: "Not a bill — dismiss"). Nothing is added and no history changes until the user taps Save. On Save, past payments to the same payee are linked and counted by the bill-match rule of F-12: within 7 days of the due date and within 20% of the amount (Q-4, FX-51). Going Back from the editor clears the draft, so the next "Add a regular bill" opens an empty editor (FX-21).
**Exit** Commitments list.

## F-12 · Match, overdue, and price change · P0/P1
**System** On each new `out`, attempts to match an occurrence: same payee (or category if none), within ±7 days of due date, within ±20% of expected amount. Match sets `status = matched`.
**Unmatched past due** → `overdue`, prompting "Did you pay your rent? Link it."
**Amount change** → appends to history and (P1) raises a price-change notice, never an unusual-spending alert.

## F-13 · Create a limit · P0
**Trigger** Plan → Limits → +, or from a report action.
**Steps** Category (flexible only) → amount (suggested from the user's own median once available) → save.
**Error** Repeating category → blocked with an explanation pointing to commitments.
**Exit** Limits list.

## F-14 · Review reports · P0
**Trigger** Reports tab, or drilling from Home.
**Steps** Hub → view → L1 answer → expand L2 → tap into L3 transactions.
**Edge cases** Views needing history are reachable and explain the specific unmet condition; they are never hidden or blank.
**Exit** Back preserves scroll and filter state.

## F-15 · Monthly Review · P1
**Trigger** Home card in the first week of a period, once ≥1 prior qualifying month exists.
**Steps** Narrative sequence (doc 07 §12) → closing action "Set next month's limits", pre-filled from the user's medians.
**Edge cases** One prior month → runs without the typical comparison. Dismissed card does not reappear that period.
**Exit** Home, or the limits flow.

## F-16 · Search and filter · P0
**Trigger** Transactions → search icon.
**Steps** Free text over payee and note; filter chips for period, account, category, kind; amount range.
**System** Applies filters cumulatively; result count is always shown.
**Edge cases** No results → "No transactions match. Clear filters?" with a one-tap reset.
**Exit** Filters persist within the session.

## F-17 · Edit a transaction · P0
**Trigger** Transaction detail → Edit.
**System** Recomputes all affected periods; closed periods touched are marked **revised**. Changing kind nulls fields the new kind forbids. Grouped records edit as a unit.
**Edge cases** Editing a `start` is permitted only while the account has no other transactions; otherwise the user is directed to the balance check. Editing a correction's amount updates its balance check atomically (EX-05).

## F-18 · Delete a transaction · P0
**Trigger** Transaction detail → Delete.
**System** Confirmation names any linked records ("This also deletes 1 refund"). Cascades on confirm. A `move` restores both balances atomically. A grouped record deletes its whole group.
**Edge cases** Deleting a correction reverts its balance check to `ignored`.

## F-19 · Manage categories · P0
> Amended 2026-11-15 per Q-14, BD-10. The prototype already does this (`mergeCategory`, lines 4132-4149; confirm sheet, line 2458).

Create, rename, re-icon, reorder, set essential/repeating defaults, **merge** (reassigns all references atomically), delete (only when unused).
**Merge (Q-14).** The user picks a target category. The list shows all other categories of the same kind (BD-10). The app first shows a confirmation that names how many transactions and regular bills move, and what happens to the limit. The target keeps its limit. If the target has no limit, it takes the source's limit. The source category is then removed. A toast offers **Undo**. Undo restores the source category, its limit, and every reassigned transaction and bill. Undo follows the no-timer rule (D-02).
> The prototype lists only 5 merge targets (line 4122, `slice(0,5)`). That limit is replaced: all other categories of the same kind are targets (BD-10, FX-49).
**Edge cases** System categories cannot be renamed or deleted. Changing `essential_default` does not retroactively alter existing transactions; the user is told so and offered a bulk update for the current period only.

## F-20 · Manage payees · P1
> Amended 2026-11-15 per BD-19.

List by frequency; rename; merge (reassigns transactions); set usual category. A payee merge is undoable like a category merge: the app confirms first, and Undo restores both payees and their transactions. Undo follows the no-timer rule (D-02, BD-19). Deleting a payee sets `payee_id = NULL` on its transactions.

## F-21 · Backup · P0
**Trigger** Settings → Backup, or scheduled reminder.
**Steps** Choose local destination → write versioned file → confirm.
**Error** Insufficient storage or permission denied → plain-language message with a retry.
**Edge cases** Interrupted write leaves no partial file (write to temp, then atomic rename).

## F-22 · Restore · P0
**Steps** Choose file → app shows its date, transaction count, and schema version → warn that current data will be **replaced** → confirm → restore → restart into Home.
**Error** Corrupt or incompatible file → refuses, naming the reason; the existing database is never touched until validation passes.

## F-23 · Export and import CSV · P0
**Export** Settings → Export → choose scope (all, or a period) → write file.
**Import** Choose file → validate → preview summary (new / skipped / invalid rows) → confirm → additive merge by ID.
**Error** Invalid rows are listed with row numbers and reasons; the user may proceed with the valid subset.
**Edge cases** Re-importing an export produces no duplicates (ID collision detection). Round-trip fidelity is guaranteed (T-73).

## F-24 · Archive or delete an account · P0
**Archive** Requires a zero balance (EX-01). If non-zero, the flow offers "Move the remaining ₹X to…" and completes the archive afterwards.
**Delete** Permitted only when no transactions exist other than `start`.
**Edge cases** Archived accounts remain in historical reports and are excluded from Money available and from new-entry pickers.

## F-25 · Preferences · P0
Decimals, month-start day, theme, buffer amount, notification settings. Changing month-start day recomputes all period boundaries and warns that report periods will shift.

## F-26 · App lock · P1
> Amended 2026-11-15 per D-30a, D-10a, P0-17a, FX-36. Prototype: `scr_lock` (lines 3994-4018) and the lock screen (lines 2215-2236).

**Trigger** Settings → App lock.
**Turn on app lock (D-10a).** The user switches App lock on. The app checks that the phone has a screen lock or a biometric set. The app asks the user to confirm once. There are no PIN screens: the app stores no PIN (D-30a).
**Phone has no lock set (P1-47).** The app-lock switch stays off and cannot turn on. One sentence says the phone needs a screen lock first. A button opens the phone's security settings. No PIN entry or PIN creation screen exists in the app.

**Unlock.** The app opens with the phone's biometric. The fallback is the phone's own PIN, pattern or password. The app never sees what the user enters on the phone's screen lock. A cancelled or failed unlock leaves the app locked, with a message and a way to try again (prototype lines 2219-2236).
**When it locks.** On every cold start, and when the user returns after the chosen delay: Immediately, 1 minute, 5 minutes or 15 minutes. The default is 1 minute (P0-17a; prototype lines 1025, 3996). A **Lock now** action locks the app at once (prototype line 4004). While locked, the app content behind the lock screen is hidden from touch, keyboard and screen readers (FX-36).
**No recovery.** There is no app PIN and no reset (prototype line 4011). The setup copy says so plainly, because there is no server to authenticate against. Only the biometric or the phone's own screen lock opens the app.

## F-27 · Catch-up entry · P1
**Trigger** Returning after ≥7 days without entries, or Settings.
**Steps** The add sheet stays open after each save, retaining the chosen date, so a week of transactions can be entered in sequence.
**Exit** Explicit close; a summary shows what was added.
