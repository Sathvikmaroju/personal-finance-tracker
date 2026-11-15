# 12 — UI Component System

Reusable components. Every component is presentation-only: none contains financial logic, and all money values arrive pre-computed from the domain layer (doc 25). Tokens referenced come from doc 13.

Common contract: all components accept a `testID`, expose an accessible label, honour dynamic type up to 200%, and meet a 48 dp minimum touch target.

---

## C-01 · Tab bar
> Amended 2026-11-15 per D-08, D-11, FX-25.

**Anatomy** 5 items (Home, Transactions, Reports, Plan, Settings). The FAB (C-02) is a separate control. It is not part of the tab row and is not centred.
**States** active, inactive, pressed.
**Behaviour** Preserves an independent navigation stack per tab; re-tapping an active tab scrolls to top without clearing the stack.
**Accessibility** `tab` role, selected state announced, labels always visible (never icon-only). At 200% text the labels stay separate and readable: they wrap or truncate, and never run together (FX-25).

## C-02 · Floating add button
> Amended 2026-11-15 per D-08, P2-03.

**Anatomy** Circular, primary colour, plus glyph in `on-accent`. It floats at the bottom-right, above the tab bar. Prototype line 560: 56 dp, 16 dp from the right edge.
**States** default, pressed, hidden (while a sheet is open).
**Props** `onPress`, `presetChip?`.
**Behaviour** One meaning on every tab and child screen: add a transaction. The label and the action never change. There is no "Add a regular bill" variant. That action is an inline button on the Regular bills screen.
**Accessibility** Label "Add a transaction"; reachable via keyboard focus order.

## C-03 · Action chip group
**Anatomy** Three segmented chips — Spent · Received · Moved.
**States** selected, unselected, pressed, disabled.
**Props** `value`, `onChange`.
**Behaviour** Changing selection clears fields the new kind forbids and animates the contextual selector swap.
**Accessibility** `radiogroup`; each chip announces its selected state. Selection is never conveyed by colour alone — the selected chip also carries a filled background and bolder weight.

## C-04 · Amount input
**Anatomy** Large right-aligned figure with currency prefix, expression line above when a calculation is in progress.
**States** empty (shows ₹0), valid, invalid, calculating.
**Props** `valuePaise`, `onChange`, `maxDigits`.
**Validation** Integer paise; rejects more than 2 decimal places; rejects zero on save.
**Accessibility** Announces the formatted amount, not raw digits.

## C-05 · Number keypad with calculator
> Amended 2026-11-15 per Q-5, Q-5a, FX-30.

**Anatomy** 0–9, decimal, backspace, clear, and `+ − × ÷ =`. There is no bracket key.
**Behaviour** Evaluates with standard precedence (BODMAS): × and ÷ come before + and −. There are no brackets. Example: 340 + 120 × 2 = 580, not 920. `=` collapses to a value. An error never opens a modal. A result below zero keeps the expression and shows "Result is below zero. Change the sum to save it." (prototype line 2056).
**Typing and results (FX-30).** While the user types, the display shows the raw typed text, so `34.` shows as "34." and the live region reads the dot too. A calculated result has a digit cap, so no result can overflow the display (a result such as 99999999 × 99999999 is capped). A divide by 0 is ignored, and the keypad shows a message that says why it was ignored. The result stays as before the divide.
> OPEN (settle when built): the digit cap for a calculated result is "9 or 12 digits" in FX-30, with no choice made. Typed input keeps its 9-digit cap (design doc 30 P1-03).
**Accessibility** Each key labelled ("Delete last digit", "Clear amount", "Plus", "Minus", "Times", "Divide", "Equals"); the running expression is announced on change.

## C-06 · Account selector row / sheet
**Anatomy** Icon, name, balance (formatted per class), chevron.
**States** default, selected, disabled (archived), system (hidden).
**Props** `accounts`, `value`, `onChange`, `includeOutside`.
**Behaviour** Groups by class with headers "Money I have" / "Money I owe".
**Accessibility** Label includes the balance and, for owed accounts, the word "owed".

## C-07 · Category selector grid
**Anatomy** Icon tiles with labels, 4 per row, recent-and-frequent first.
**States** default, selected, search-filtered.
**Props** `kind`, `value`, `onChange`.
**Accessibility** Grid semantics with position announcements; labels always rendered.

## C-08 · Payee input
**Anatomy** Text field with an autocomplete dropdown after 3 characters.
**States** empty, typing, suggestions, selected, new-payee.
**Behaviour** Ranked by `times_used`; selecting sets the category when none is chosen.
**Accessibility** Combobox semantics; suggestion count announced.

## C-09 · Date picker
> Amended 2026-11-15 per D-21, P1-04, FX-30.

Calendar modal with Today and Yesterday shortcuts. Entries are for today and earlier only: every future date is disabled, tomorrow included. Tapping a future day shows "Choose today or an earlier date" and leaves the date unchanged (prototype line 2259). The next-month arrow stops at the current month. A disabled day is marked "not available" for assistive technology (prototype line 2255). Disabled day text has at least 3:1 contrast, and every day cell has an accessible label.
**Time entry (P1-04).** The time sheet takes numeric hour and minute entry plus AM or PM. This replaces the dial with its 5-minute marks and its drag, so a switch-access or TalkBack user can set 9:07 pm with no drag. The time cannot be later than now when the date is today (FX-30).

## C-10 · Transaction row
> Amended 2026-11-15 per D-13.

**Anatomy** Category icon · primary line (payee or category) · secondary line (account, note snippet) · amount with a sign, `+` or `−` (D-13).
**States** default, pressed, refunded (badge), grouped (badge), matched-to-commitment (badge), correction (distinct styling).
**Props** `transaction`, `showRunningBalance?`.
**Accessibility** One announcement per row covering kind, amount, category, payee, date. The `+` or `−` sign carries the direction, so colour is never the only signal (D-13).

## C-11 · Account row
> Amended 2026-11-15 per D-13, BD-11.

Icon, name, balance, last-checked date, chevron. Owed accounts display the word "owed" with the absolute amount and no sign (prototype line 3928; BD-11). A balance row is not a transaction, so this is an exception to D-13.

## C-12 · Report card
**Anatomy** Title, live one-line answer, chevron.
**States** ready, insufficient (shows the unmet condition), locked-by-tier.
**Behaviour** Always tappable — an insufficient card opens the report and explains, rather than being disabled.

## C-13 · Chart components
Four permitted types, each with a required `caption` prop stating the decision it supports.
| Type | Use | Accessibility |
|---|---|---|
| Horizontal bar | Category comparison | Bars exposed as a data table alternative |
| Line + band | Direction over time | Series described in text; band described as "usual range" |
| Waterfall | Explaining a change | Each bar announced with label and signed value |
| Progress | Limits | Announced as "X of Y, Z per cent" |
All charts are readable without colour: bars carry labels and values; the typical band uses a pattern as well as a tint. Estimates render with an outline/hatched treatment (INV-13).

## C-14 · Progress indicator (limits)
Bar with fill, a pace marker at the linear-expectation point, and an over-limit state that extends in a warning tone without alarm styling.

## C-15 · Insight card
> Amended 2026-11-15 per Q-13 (delegated to the assistant by the owner; open to revision), P1-55, D-02.

**Anatomy** One-line signal · one-line why · up to four actions (see transactions, set a limit, mark one-off, not useful).
**States** default, expanded, dismissed.
**Behaviour** Maximum one on Home, three in Reports. Dismissal is permanent for that instance; "not useful" suppresses the type. A toast says that the type is hidden. Its Undo follows C-21.
"Mark as a one-off" opens a picker that lists the category's transactions. The user chooses the transaction. Nothing changes before the choice. After the choice, the toast names the marked transaction (FX-40).

> Decided in design doc 32 Q-13: "Not useful" hides the insight type. The owner delegated this choice and can revisit it. It stands until then.

## C-16 · Commitment row
Name, amount, cadence, next due, status badge (upcoming / matched / overdue), price-change indicator.

## C-17 · Limit row
Category, limit, spent, remaining, progress bar, pace marker.

## C-18 · Balance-check sheet
> Amended 2026-11-15 per D-02.

Sequenced content: app figure → input → plain-language difference → Fix it / Skip. Includes an undo banner state. The balance-check Undo has no timer. It follows C-21: it stays until the next action.

## C-19 · Bottom sheet
Drag handle, optional title, scrollable content, safe-area padding. Dismiss by swipe, backdrop tap, or explicit close. Warns on dismissal if unsaved input exists.

## C-20 · Modal / alert
Title, body, up to two actions. Destructive actions are labelled with the consequence ("Delete transaction and 1 refund"), never a bare "OK".

## C-21 · Toast
> Amended 2026-11-15 per D-02, VB-6, FX-02, P1-21.

Message plus an optional Undo action. Never stacked.
- **No timer on Undo.** A toast with Undo stays until the next action. It never auto-dismisses at 5 s. The next action is the next tap outside the toast (prototype lines 1241-1245).
- **Sheets and dialogs clear it.** Opening any sheet or dialog clears the Undo toast. Undo is not offered after that (VB-6, FX-03).
- **Which actions carry Undo.** Every Undo-bearing action: save, edit, delete, merge, balance check, "Not useful". There is no exception.
- **Plain notices** (no Undo) still auto-dismiss at 5 s (prototype line 1989).
- **Replacement.** A new toast replaces the current one, so the earlier Undo is no longer offered (prototype lines 1984-1987).
- **Touch and announcement.** The Undo target is at least 48 dp (prototype line 973). The toast is announced assertively and includes "Undo available".
- **Contrast.** Undo text on the toast surface has at least 4.5:1 contrast in all 16 palette and theme pairs (FX-02).

> A new toast replaces the current one. It is not queued: a queue cannot advance for a toast with no timer (D-02), and the prototype replaces it (lines 1984-1989; D-29).

## C-22 · Empty state
Illustration or icon, one sentence explaining what will appear, and a primary action. Never a bare "No data".

## C-23 · Insufficient-data state
Distinct from empty: shows what exists, plus one sentence naming the **specific** unmet condition ("Available once you've completed another month"). Never a padlock, never a blank chart.

## C-24 · Error state
Plain-language cause, a recovery action, and — for data errors — a path to backup/restore. No error codes in user-facing copy; codes appear only in Diagnostics (S-45).

## C-25 · Confirmation dialog
Used only for destructive or irreversible actions. Always names what will be affected and the count.

## C-26 · Search field
Leading icon, clear button, live results with a count. Debounced 250 ms.

## C-27 · Filter chip row
Removable chips for each active filter, plus a Clear all. Always shows the resulting count.

## C-28 · Period selector
Segmented control (This month / Last month / Choose) with a month-picker sheet and custom range. Respects `month_start_day` and displays the resolved date range as text.

## C-29 · Section header
Title, optional trailing action, sticky within scroll containers.

## C-30 · Explanation panel
Opened by tapping a structurally exempt figure (doc 08 §9) or a metric's "?" affordance. Shows the plain-language definition, the inputs used, the period, and the data state. This component is the mechanism by which the explainability guarantee is met for figures with no transaction list.

## C-31 · Reports hub (folded)
> Amended 2026-11-15 per D-29, Q-11, P1-08, P1-08a, P-01, BD-06, BD-08. New section: doc 30 names doc 12 for the hub, and doc 12 had no hub component.

Used by S-15 (doc 09 §3). It composes C-12 report cards in one list. Prototype lines 3144-3169.
**Anatomy** From top to bottom:
1. Intro line.
2. Reliability banner (title, one line, action "Check a balance") when the data has gaps; otherwise a one-line status note.
3. Monthly review banner when last month has spending ("Open the review").
4. One section titled "Reports" with six C-12 rows: Overview, Limits, What changed, Regular bills, Drifting categories, Seasons & year-on-year.
5. A one-line note on how comparisons are made.

The "Save a report as a PDF" button is after P0 (BD-06). The first build has no PDF button.

**States** Each row follows C-12: ready, insufficient (the subtitle names the unmet condition), locked-by-tier. A row is never disabled.
**Subtitles** Each subtitle is a live answer that changes with the data (prototype lines 3136-3142, 3160-3162). Examples:
- Overview: "₹X spent so far, ₹Y above a typical month".
- Limits: "2 of 5 limits over", or "No limits set".
- What changed: "Eating Out is ₹X above a typical month", or "Needs N more complete months".
- Regular bills: "1 bill overdue", or "Every bill this month is paid".
- Drifting categories: "N categories have drifted", or "Nothing has drifted".
- Seasons & year-on-year: "Needs two years of recording — open to see what is missing", until two years exist.

**Behaviour** "Where it goes" (R-02) opens from Overview. It also has a direct link, so that it opens within 3 taps from the Home tab.
**Accessibility** As C-12.

> The direct link to "Where it goes" is on Overview, as in the prototype: each month row opens it (line 3324; BD-08, P1-08a). The hub has no "Where it goes" row.
> OPEN: G-30 undecided (income versus expense trend inside Overview, or the separate "Over time" report R-05).

## C-32 · Home screen widget
> Amended 2026-11-15 per D-27, D-29, FX-12, P1-48, P-01. New section: doc 30 names doc 12 for the widget, and doc 12 had no widget component.

Used by S-42 (the widget and its preview in Settings). Prototype lines 496-517 (preview) and 3970-3992 (settings screen).
**Anatomy** A card titled "Record something" with three quick-add buttons: Spent, Received, Moved. Each button opens the add sheet set to that kind (doc 09 §6, `/add?chip=`). An optional figure block sits between the title and the buttons.
**Default** The widget shows the three buttons and no figure. The user opts in to each figure.
**Opt-in** The widget settings screen has one switch per figure, each off by default: "Money available" and "Spent this month". Each switch controls only its own figure. The figure block is hidden when both switches are off (FX-12). The switch text warns that anyone who sees the phone sees the figure.
**Preview** The preview shows the current state. It is legible in light and dark theme.
**Behaviour** Nothing is sent anywhere. The widget works with no signal.
**Accessibility** Each button is at least 48 dp high. Each button has a text label.

> The widget offers two figures, "Money available" and "Spent this month" (design doc 33 FX-12; prototype line 3976). Design doc 30 P1-48 names "Left to spend" instead. Design doc 33 ranks higher, so it wins. The user can show both, one or none.

## C-33 · Edit transaction
> Amended 2026-11-15 per D-22, P0-12, FX-29, FX-50, P-01. New section: doc 30 names doc 12 for edit, and doc 12 had no edit component.

Used by S-09 (a bottom sheet opened from S-08). It reuses the add sheet layout with the loaded values. Prototype lines 2112-2151.
**Scope** Every kind of row is editable: spent, received, moved, money came back (refund), correction, and grouped rows. Links are always kept.
**Patch, never rebuild** Edit changes fields on the existing row. These links always survive: the bill it pays, the split it belongs to, its group, the purchase a refund belongs to, and "exclude from typical". A refund or correction keeps its kind and its accounts. A grouped row (for example an EMI with interest) reloads its interest and re-saves exactly one interest row. Loans: deferred (D-03c).
**Warning before an amount change** If the row is linked (bill-matched, split, grouped or refunded) and the amount changes, a sheet titled "Change a linked amount?" names the linked records. Its choices: "Save the new amount" (the links stay), "Go back to the sheet", and, for a split, "Delete all N parts instead" (prototype lines 2416-2427).
**Blocks** The amount of a purchase cannot go below what has already come back. The sheet says "₹X of this has already come back, so the amount cannot be less than ₹X." A refund cannot exceed the room left on its purchase (prototype lines 2069-2083).
**States** loaded, changed, blocked, warning.
**Behaviour** Closing an edit sheet with no change shows no discard prompt. After a change the prompt appears (FX-29). An old row on an archived account can still be edited (FX-50).

## C-34 · Refund sheet ("Money came back")
> Amended 2026-11-15 per D-22, D-23, P1-43, P-01, BD-03, BD-18. New section: doc 30 names doc 12 for refund, and doc 12 had no refund component.

Opened from "Mark money came back" (or "More of it came back") on the detail of a spent row (S-08). It uses the C-18 order: figure → input → plain-language result → action. It has its own copy. Prototype lines 4539-4569.
**Anatomy**
- Figure: "Original amount", or "Left on this purchase, after ₹X already back".
- Input: "How much came back".
- **Account** the money returns to. The default is the original account. The user can change it (D-23).
- **Date** of the refund. The default is today. The purchase date, or any later date up to today, is allowed (D-23, BD-03).
- Result line: what the refund does, in plain words. It reduces that category's spending in the period of the refund date. It is never income.
- Actions: "Record ₹X came back", and "All of it — ₹X" when money remains.

**Rules** A refund cannot exceed what remains on the purchase. The sheet says "Money coming back can never exceed ₹X. Record the rest as money received instead." Part refunds are allowed, and more can come back later.
**Revised period** A refund dated in an earlier period flags that period as revised. The monthly review carries a note (doc 30 P1-43). A refund larger than that period's category spend shows an explanation for the negative category figure.
**Row** A refunded purchase shows the refunded badge in C-10.

> The revised-period flag is the chip "Revised". The monthly review note reads: "This month changed after it ended: money came back or an entry was added later." The owner approved this copy (BD-18).

---

## Reuse rules

1. A component may not compute a financial value; it renders what it is given.
2. Currency rendering happens in exactly one place — the formatting utility (doc 13 §9) — never ad hoc.
3. Any new surface must compose existing components before new ones are proposed.
4. Components must not encode tier logic; P1/P2 gating is decided by the caller.
5. Every state a component can enter must be representable in isolation for design review and snapshot testing.
