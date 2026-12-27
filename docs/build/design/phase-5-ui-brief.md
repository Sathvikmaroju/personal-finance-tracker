# Phase 5 UI design brief addendum (decide phase, plan Task 10)

Status: draft for the Task 10 review and gate G5 (PL5-28). A reviewer greps every cited line. Written 2026-12-27 on branch `feat/app-build`.

This addendum adds the Phase 5 screens to `phase-2-ui-brief.md`, `phase-3-ui-brief.md` and `phase-4-ui-brief.md`. It decides no style, palette, font or visual direction. The prototype is the aesthetic authority (D-29). Screen tasks (16-27, 29, 33) read all four briefs. Where this file is silent, the earlier briefs apply. Where a plan task describes a screen differently, build what this brief says.

Prototype = `docs/design/prototype/Personal Finance App.dc.html`. A bare number is a line in that file. Decision IDs are from `docs/design/32_Decisions_Log.md`; FX IDs from `docs/design/33_Phase2A_Fix_List.md`; "P0-nn", "P1-nn" and "P2-nn" from `docs/design/30_Mobile_Design_Change_List.md`; "PL5-nn" and "Plan" from `docs/build/plans/phase-5.md`.

## 0. Contents

1. Method and skill record
2. Rules Phase 5 adds
3. Components and glyphs
4. Routes and entry points
5. Screens
6. Screen states
7. Conflicts, questions, not built, main-thread items
8. G5 copy batch (for main-thread approval, BD-70)
9. G5 layout batch
10. Gate G5 decision

IDs: **PC5** source conflict, **NC5** new or changed copy, **ND5** new layout or behaviour, **OQ5** open question, **MT5** item for the main thread.

## 1. Method and skill record

The `ui-ux-pro-max` skill ran in decide phase (chart search: progress over a limit; UX searches: colour-only status, empty states). The `dataviz` skill was read as advice for the limit bars and the pace marker only. Both are advice. The prototype wins where they differ.

| Skill advice | Treatment |
|---|---|
| A ratio against a limit is a meter; a list of them is name, bar and figure per row | Adopted. The prototype rows do this (283-301, 3427-3434). |
| A target or reference line is drawn in an ink colour, never a series colour | Adopted for the pace marker (ND5-1). |
| Status never by colour alone | Adopted. "over", "Ahead of pace" and "overdue" are words. |
| Unfilled track from the same colour ramp | Not adopted. The track stays `sunken` (291). |
| Gauge or waffle chart for a proportion | Not adopted. The prototype draws horizontal bars. |
| Empty state: a message and an action | Adopted. |
| Run the palette validator; hover tooltips; legend | Not adopted. No new palette, no hover on a phone, one series. The 16-pair token audit checks contrast (D-04). |

## 2. Rules Phase 5 adds

All Phase 2 brief §2 and Phase 4 brief §2 rules apply: tokens, spacing, motion, accessibility, copy tone, masking, tests.

| Rule | Build |
|---|---|
| Estimates | Promised and Left to spend are always labelled as estimates (T-49, T-92, PL5-26, INV-13), with the words of 2481 and 3568. Visible tag: ND5-4. The spoken label says "an estimate". Never add an estimate to an actual figure. Computed monthly figures say "about" (doc 13 §12). One exception: the Plan bills row keeps "₹X a month", the exact words of P2-10 (design doc 30 line 872: "₹X a month, next: Rent in 3 days"). |
| Negative Left to spend | `att` colour (3563, 3570, 4672) **and** the minus sign. The spoken label says "short by". Never colour alone (doc 19). |
| Money | The one formatter. `formatMoneyRow(x, '−')` for negatives and for the "Bills still to come" and "Buffer kept back" rows (3568, 3569); zero has no sign. |
| Signs on rows | Bill, limit and summary amounts are expected or total figures: unsigned (Phase 4 OQ4-5). Transaction rows (matched payments, link candidates) are signed as built (D-13, BD-12). |
| Limit bars | Width = the domain `fill` (spent ÷ limit), never spent ÷ largest spend (PC5-A). Zero or negative: no fill. A positive value shows at least the 2 % sliver (4300). |
| Pace marker | At the domain `markerAt`; absent when null (before day 5, T-44) (doc 12 L103; ND5-1). |
| Limit labels | None, "On pace" or "Ahead of pace" (3431, PL5-18, Q-7). No "Behind pace". |
| Overdue | `att` colour **and** the word "overdue" (3613-3614, doc 19). A first date that has passed reads "due now" (PL5-3). |
| Words | No loan or lending words (D-03c, EX-07). The object is a "regular bill" (3101, 3106), never a "commitment". |
| Dates | "16 Aug", with the year when it is not this year (`formatDate`). |
| One figure, one function | Home, Plan and the sheets show the same Left to spend (FX-28). The four limit surfaces show the same limit row (Plan "One function per figure"). |
| "N left" | N counts exactly the items inside the amount beside it (FX-07, PL5-15). |
| Targets | 48 dp for rows, buttons, date cells and chips (FX-23). No button inside another button. |
| Reload | Every Phase 5 screen reloads on focus and on the write tick. No screen keeps a figure across a write. |

### Masking (D-05, D-05c, D-05e)

| Surface | Under Hide all, or a private account |
|---|---|
| Money available, Left to spend, Bills still to come, buffer, limits, bill amounts, monthly and set-aside figures | Visible. Private accounts count in every total. |
| A card due line (Left to spend sheet, "Bills and dues still to come" panel) for a masked card | `₹•••••`, label "Amount hidden", no digit. The total stays exact (OQ5-1). |
| Matched payments, link candidates | Visible. These rows are spending or moves (D-05c). |
| Account names | Visible. |

No Phase 5 screen has a reveal control (D-05a).

## 3. Components and glyphs

| Component | Build | Task | Prototype |
|---|---|---|---|
| `LimitBar` (doc 12 C-14) | Name and value, 8 dp track, marker, sub and aside. With `onPress` it is one button; without it, plain text. | 16 | 283-301, 3427-3434 |
| `DueDateSheet` | `BottomSheet` with the built date grid; days 29-31 and days outside the range disabled | 16 | none (P5-6, ND5-5) |
| `OverdueSheet` | `BottomSheet`: three actions, then the candidate list | 16 | none (P5-5, ND5-3) |
| `LeftToSpendSheet` | `BottomSheet`, body, key-value box (`sunken`), total last at weight 600 | 17 | 2475-2481 |
| `BufferSheet` | `BottomSheet` with option rows; the current one is marked | 19 | 2525-2527 |
| `BillAmountSheet` | Option rows, then "Enter a custom amount" with a decimal text field | 22 | 2620-2627, 2562-2573 |
| `LimitSheet` | Option rows, then the custom amount field | 23 | 2550-2575 |
| Explanation panels | The built `ExplanationSheet`; four new copy entries; no percent line; line labels and status of §5.12 | 19 | 577-590 |
| BD-02 warning | `InlineAlert` above Save | 18 | none (ND5-10) |

One new glyph: the Plan tab, path on line 3032, 21 dp, stroke 1.7 (555). "Without a limit" rows use the built category icons (3593). Other Phase 5 rows have no icon.

Colours: bar fill `acc600`; `att` when over (all surfaces) or ahead of pace (limits report only, 3429). Plan and category bars turn `att` only when over (3546, 3579).

## 4. Routes and entry points

Tabs: **Home, Transactions, Reports, Plan, Settings** (3029-3033; BD-35; PL4-1). Tab label "Plan" (3032). The add button keeps one meaning everywhere: "Add a transaction" (D-08; the FAB variant on 3024 is not built).

| Route | Header title | Source |
|---|---|---|
| `Plan` (tab root) | "Plan" | 3032, 3089 |
| `Commitments` | "Regular bills" | 3101 |
| `CommitmentEditor` (new) | "New regular bill" | 3106 |
| `CommitmentEditor` (edit) | NC5-62 | new |
| `Bill { commitmentId }` | "Bill" | 3106 |
| `Limits` | "Spending limits" | 3100 |
| `LimitsReport` | "Limits" | 3099 |

`PlanRoutes` live on the Plan stack and the Settings stack. `LimitsReport` and `Limits` also live on the Reports stack.

| Entry point | Opens |
|---|---|
| Home "Left to spend" card (126) | `LeftToSpendSheet` |
| Sheet or Plan "Bills still to come" | `promised` panel (PL5-14) |
| Plan "Money available" (3567) | `Accounts` |
| Plan "Buffer kept back" (3569) | Buffer sheet |
| Plan "Regular bills" row (3575); Limits button (3594); Settings row (3682) | `Commitments` |
| Plan monthly and set-aside entries | `monthlyLoad`, `setAside` panels (PL5-31, ND5-7) |
| Plan limit bar and "Manage limits" (3579, 3581); Settings row (3682); report "Change limits" (3436) | `Limits` |
| Hub row "Limits" (3156) | `LimitsReport` |
| Report bar (3433) | `CategoryReport` |
| Bills list row (3615); onboarding list row (3937) | `Bill` |
| "Add a regular bill"; onboarding "Add a bill" | `CommitmentEditor` |
| Transaction detail "Bill" row (4419) | `Bill` (ND5-13) |

Back returns to the screen that opened the current one (T-72).

## 5. Screens

### 5.1 S-01 Home: Left to spend · Task 17

Order: hero block, reliability slot, **Left to spend** card (126-135), then "Spent this month" (137). No overdue line on Home (P5-5). No insight card (G-38 not touched).

| Element | Text | Source |
|---|---|---|
| Card label | NC5-1 | 129, T-49 |
| Value | Left to spend, `figureMd` (24/30, as 130); negative in `att` with its minus sign | 130, 4671-4672 |
| Sub | "{avail} available, {promised} of bills and dues still to come, {buffer} buffer kept back" | 4674 |
| Sub, no bills and no card owing | "I don’t know your bills yet — add them for a better picture" (value = available − buffer) | 4675, PL5-16 |
| Card spoken | NC5-2; negative NC5-3 | new |
| No accounts | no card; the built "Add an account" state | FX-28 |

The card is one button with a chevron (133). The sub shows the maths sentence whenever bills are known, also when Promised is ₹0 (PL5-16).

### 5.2 Left to spend sheet · Task 17

Built from `plan.panel('leftToSpend')`.

| Element | Text | Source |
|---|---|---|
| Title | "Left to spend" | 2481 |
| Body | NC5-4 (loan words removed; BD-09's card line kept) | 2481 |
| Line | "Money available" | 2476 |
| Line, button → `promised` panel | "Bills still to come"; sub "{N} left this month" (ND5-6). When a counted plain bill is dated before this period, the sub is NC5-11 (OQ5-2). | 1814, FX-07 |
| Line per move bill | "{name} · due {d Mon}" / "{name} · paid {d Mon}"; overdue NC5-5; due now NC5-6 | 1815 |
| Line per card due | "{card} · due {d Mon}" / "{card} · paid {d Mon}" | 1816 |
| Line values | "−₹X", or "Paid" | 2477 |
| Line | "Buffer kept back" | 2478 |
| Total, weight 600 | "Left to spend" | 2479 |
| State line | NC5-7 | new |

The lines add up to the total exactly (PL5-14). The plain "Bills still to come" line counts no move bill and no card-paid bill (1813-1814). When bills are unknown, the bills, move and card lines are absent and the sub of §5.1 shows above the box.

### 5.3 S-22 Plan hub · Task 19

`scr_plan` 3559-3584. Order: hero, "Overdue" (when any), "The maths", "Regular bills", "Spending limits", "Manage limits".

**Hero**

| Element | Text | Source |
|---|---|---|
| Label | NC5-8 | 3563, T-49 |
| Value | Left to spend, `hero` token (36/42, the list hero that S-22 uses, 260); `att` when negative | 260, 3563 |
| Note | "After ₹X of bills still to come and a ₹Y buffer you asked me to keep back." | 3563 |
| Note, buffer ₹0 | NC5-9 | new |
| Note, bills unknown | the line of 4675 | 4675 |
| No accounts | "Add an account to see your money." with "Add an account"; no figure, no maths | FX-28; Phase 2 NC-1 |

**Overdue** (ND5-2). One row for each overdue and due-now occurrence, oldest first. A row opens the overdue sheet.

| Element | Text | Source |
|---|---|---|
| Section title | NC5-12; only due-now rows: NC5-13 | P5-5, PL5-3 |
| Row | name; sub NC5-14 (`att`) or NC5-15; amount | new |
| Card-paid row, second sub | NC5-16 (it is not in "Bills still to come") | PL5-30 |

**The maths** (3566-3571)

| Element | Text | Source |
|---|---|---|
| Row → `Accounts` | "Money available" | 3567 |
| Row → `promised` panel | "Bills still to come"; sub "An estimate — {N} left this month, at the amounts you gave me"; "−₹X" | 3568, PL5-14 |
| Sub, an item dated before this period | NC5-11 | OQ5-2 |
| Sub, N = 0 | NC5-10 | new |
| Bills unknown | amount "—"; sub is the line of 4675 | 4675, doc 18 §3 |
| Row → buffer sheet | "Buffer kept back"; "−₹X" | 3569 |
| Row, weight 600 | "Left to spend"; `att` when negative | 3570 |

N = the number of items in `promisedItems`, card dues included (PL5-15).

**Regular bills** (3573-3576; P2-10)

| Element | Text | Source |
|---|---|---|
| Section; aside | "Regular bills"; "{n} set up" (active bills; no aside at 0) | 3574 |
| Row title → `Commitments`, first match wins | NC5-20 (one overdue), NC5-21 (more), NC5-22, then NC5-17, NC5-18, NC5-19, else NC5-23 | P2-10, P5-5, PL5-8 |
| Row sub | NC5-99 | 3575 |
| All bills off | title NC5-24, same sub | new |
| Text button → `monthlyLoad` panel | NC5-25 (ND5-7) | PL5-31 |
| Row → `setAside` panel, only with a quarterly or yearly active bill | NC5-26; sub NC5-27 | P5-8, ND5-7 |
| No bills | NC5-30 and button "Add a regular bill" | doc 18 L41; 3024 |

"Next" is the earliest upcoming or due-now occurrence on or after today (PL5-8).

**Spending limits** (3577-3581)

| Element | Text | Source |
|---|---|---|
| Section; aside | "Spending limits"; "{n} over" | 3578 |
| Aside, none over | "all on track" only when no limit is ahead of pace; else NC5-28 | 3578, PC5-B |
| Bar → `Limits` | name; value = spent; sub "{x} over {limit}" / "{x} left of {limit}" | 3579 |
| Button | "Manage limits" | 3581 |
| No limits | NC5-29 and button "Set a limit"; no aside, no "Manage limits" | doc 18 L40; 4600 |

The prototype prints "all on track" with no limits (3578). Do not build that.

### 5.4 Buffer sheet · Task 19

`sheet buffer`, 2525-2527. Exactly as the prototype.

| Element | Text | Source |
|---|---|---|
| Title | "Buffer kept back" | 2527 |
| Body | "Held out of “left to spend” so a surprise does not put you at zero." | 2527 |
| Options | "No buffer" (sub "Show the full amount available"), ₹1,000, ₹2,000, ₹5,000, ₹10,000 | 2526 |

The current value is marked. A tap saves and closes. There is no toast. The default is ₹0 (PL5-13).

### 5.5 S-23 Regular bills · Task 20

`scr_commitments` 3599-3620.

| Element | Text | Source |
|---|---|---|
| Section | "Every regular bill" | 3610 |
| Row title; amount | name; expected amount | 3613, 3615 |
| Row sub | "{Cadence} · {payee}" or "{Cadence} · moves to {account}" | 3613 |
| Row sub, no payee | NC5-31 | P5-4 |
| Status suffix, this period | "paid", "overdue", "due {d Mon}"; NC5-32, NC5-33 | 3613, PL5-3 |
| Bill off | listed after active bills; suffix NC5-34 | ND5-14 |
| Under an overdue or due-now row | text button NC5-35 → overdue sheet (ND5-8) | P5-5 |
| Note | "Bills are a memory aid. The app matches them to transactions you record — it never creates a payment on your behalf." | 3618 |
| Button → `CommitmentEditor` | "Add a regular bill" (inline, D-08) | 3024 |
| Empty | NC5-30 and the button | doc 18 L41 |

The overdue sub is `att` (3614). A bill with no date in this period has no suffix (3613). "Looks like a regular bill" (3603-3609) is not built (P5-2).

### 5.6 S-24 Bill form, new and edit · Task 21

`scr_newcommitment` 3627-3654; field sheets 2637-2701.

| Element | Text | Source |
|---|---|---|
| Intro, lead | "A regular bill is a memory aid, not a payment — the app never pays anything for you. For a bill that changes, like electricity, treat the amount as a rough estimate." | 3633 |
| Intro, match rule, bill you pay | NC5-49 then NC5-45 | 3633, 985, P5-4, P1-29 |
| Intro, match rule, move | NC5-51; target is a card: NC5-52 | PL5-5, PL5-29 |
| Section "Kind" (new bill only, ND5-17) | "A bill you pay" / "Rent, electricity, a subscription"; NC5-98 / NC5-53; "Chosen" | 3636-3637 |
| Section | "What & how much" | 3639 |
| Name row | "Name this bill" / "Tap to name it" | 3640 |
| "Category" or "Moves to" | value or "Choose" | 3641 |
| "Amount" | NC5-97; value or "Set" | 3642 |
| Section | "When & how" | 3644 |
| "Repeats" | Monthly, Quarterly, Yearly | 3645 |
| Next due row (replaces "Due day", 3646) | NC5-56 (new and edit); value "{d Mon YYYY}" or "Choose" | P5-6 |
| "Paid to" (bill you pay only) | "Merchant name, used to match transactions"; empty value NC5-55 | 3647, PL5-22 |
| "Paid from" | account name; preselected: the first account that is not a system, archived or loan account, which can be a card | 3624-3625, 3648 |
| Button, ready | "Add {name}"; edit "Save" | 3651 |
| Button, not ready | NC5-60 / NC5-61 | 3651 |
| Toast | "{name} added as a regular bill"; edit NC5-66 | 3675 |

**Field sheets**

| Sheet | Copy | Source |
|---|---|---|
| Name | "What is this bill?"; "e.g. Electricity"; chips Electricity, Water, Internet, Phone, Gym, Insurance, Subscription; "Save" | 2640-2647 |
| Paid to | "Who do you pay?"; "e.g. City Power"; "Save"; empty is allowed. Built payee suggestions (G-33). | 2642-2647 |
| Amount | "Typical amount"; body NC5-64, then the match rule: NC5-49 (a bill you pay), NC5-51 (a move) or NC5-52 (a move to a card); "e.g. 2000"; "Save" | 2652-2665 |
| Category | "Category": the built full picker, spending categories, A-Z (BD-47) | 2667-2671 |
| Moves to | "Where does it go?"; body NC5-54; options: active cards (sub-label) and the built "Somewhere else (not tracked)" with sub "Untracked" (PC5-C) | 2681-2682; S-03 |
| Repeats | "How often?"; sub for non-monthly "Left out of typical-month comparisons" | 2685-2689 |
| Next due date | title NC5-56; calendar; days 29-31 and days outside the range disabled; note NC5-58; disabled cell spoken NC5-59 | P5-6, PL5-25, ND5-5 |
| Paid from | "Paid from"; own active accounts (2699). The "Moves to" account is refused by the rule `bill_accounts_distinct`; the prototype does not exclude it. | 2697-2699; `bill_accounts_distinct` |

Rules:
- A name chip sets the name only. It does not set "Paid to" (2646 does; PL5-22 drops it).
- The new-bill next due date starts empty ("Choose") (OQ5-3).
- Edit: "Next due date" is prefilled from `editDefaults` with its min and max (PL5-11).
- When a term changes (all but the name), NC5-63 shows above "Save".
- When this period is settled, hint NC5-65 shows under "Next due date".
- A refused save shows the rule's message (§8.1) under its field.
- Back with typed input leaves without a prompt. G-43 covers the add sheet only.
- The detected-bill note and dismiss button (3650, 3652) are not built.

### 5.7 S-24 Bill screen · Task 22

`scr_editcommitment` 4151-4171.

| Element | Text | Source |
|---|---|---|
| Hero label; value | name; expected amount | 4156 |
| Note, monthly bill | "{Cadence}, due on day {n}, paid from {account}." (leave out "paid from" when none) | 4156 |
| Note, quarterly or yearly | NC5-67 | P5-6 |
| Note, move | NC5-68, in the NC5-67 form: the date has its month for quarterly and yearly bills | PL5-5 |
| Note, off | the note without a date, then NC5-69 | P5-9 |
| Overdue lines (one per date) | NC5-14 or NC5-15, amount; a button → overdue sheet; card-paid: NC5-16 | P5-5, ND5-9 |
| Set-aside line (quarterly, yearly, active) | NC5-70 | P5-8, P2-14 |
| "Price history" (2 or more records) | newest first; amount; sub NC5-71 / NC5-72 on the newest, "Since {d Mon}" between, "Before that" on the oldest | 4158-4160, G-46, P2-15 |
| Year row | "A year at the new price"; sub NC5-73 / NC5-74; amount = current × payments in a year (12, 4 or 1) | 4161, BD-71 |
| Section "Settings" row → amount sheet | "Amount" | 4163-4164 |
| Row → editor | "Repeats" (PC5-K) | 4165, PL5-11 |
| Row → editor | NC5-75 | ND5-9 |
| Switch | "Active"; sub NC5-76; "On" / "Off" | 4166, 4294, P5-9 |
| Toast on the switch | "{name} turned off" / "{name} turned on" | 2593 |
| "Matched payments" (first 6, newest first) | date; sub payee or category; amount signed; a manual link adds NC5-78; a row opens `TransactionDetail` | 4168, PL5-1 |
| No matched payment | NC5-77 | new |
| Button (hidden when off) | "Record this payment now" → add sheet with the bill preset | 4169, P0-11 |

The switch needs no confirm and offers no Undo (BD-53). The bill sheet at 2577-2596 has no opener in the prototype and is not built (PC5-G).

**Amount sheet** (2620-2627)

| Element | Text | Source |
|---|---|---|
| Title | "Expected amount" | 2626 |
| Body | NC5-79 | 2626, G-46 |
| Options | current (sub "Current"), +10 %, −10 % (rounded to the rupee) | 2622 |
| Free entry | "Enter a custom amount"; decimal field; "Save" | 2557, 2571, D-10 |
| Toast | "Unchanged" / "{name} now ₹X" | 2624 |

### 5.8 Overdue sheet · Tasks 16, 19, 20, 22 (ND5-3)

The prototype has no such sheet (P5-5).

| Element | Text | Source |
|---|---|---|
| Title | NC5-5; due now NC5-6 | P5-5 |
| Action 1 | NC5-38; sub NC5-39 | P5-5 |
| Action 2 → add sheet with the bill preset | NC5-40; sub "Opens the keypad pre-filled" | P5-5, 2588 |
| Action 3 | A date in the current period: NC5-41. An older overdue date: NC5-101. Sub NC5-42. | P5-5, BD-70 |
| Link step title | NC5-38 | P5-5 |
| Link step body, bill / move | NC5-43 / NC5-44; a bill with no payee adds NC5-45 | PL5-4, PL5-23 |
| Candidates | built `TransactionRow`, newest first, at most 20; a tap links and closes | PL5-23 |
| No candidate | NC5-46; button NC5-40 | P5-5 |
| Toasts, with "Undo" | NC5-47; NC5-48 | P5-5, BD-53 |

Link and skip offer Undo with no timer (D-02). "Record it now" saves through the add sheet and its own Undo.

### 5.9 Add sheet: bill preset · Task 18

| Element | Text | Source |
|---|---|---|
| Preset, bill | Spent; amount, category, payee, "Paid from" set on open | 2588-2590, P0-11 |
| Preset, move | Moved; from, to, amount, payee | 2589 |
| Already paid this month | `InlineAlert` NC5-80 above Save; Save works; no link | BD-02, FX-18 |
| This period was skipped | NC5-81 (OQ5-4) | PL5-24 |
| Save toast when the link is stored | the built toast plus " · matched to {name}" (OQ5-5) | 2182 |

"Record it now" on the overdue sheet records that row's own date: the sheet passes its date. The bill screen button "Record this payment now" names one date: the oldest overdue or due-now date; else this period's date; else the next date (OQ5-6). Closing the prefilled sheet asks "Discard this entry?" as built (G-43, design doc 32).

### 5.10 S-25 Spending limits · Task 23

`scr_limits` 3586-3596.

| Element | Text | Source |
|---|---|---|
| Intro | "Set a limit and the app will show pace from day 5 onward. It never blocks a transaction." | 3589 |
| Note (1 or more limits) | "{ok} of {n} limit(s) on track" (not over, not ahead) | 3419, 3591 |
| "Your limits" row → limit sheet | name; sub "{spent} spent · {x} over" (`att`) / "{x} left"; amount = limit | 3592 |
| No limits | NC5-29 in place of "Your limits" | doc 18 L40 |
| "Without a limit" row → limit sheet | name, icon; sub "Typical ₹X" when known; "Set" | 3593, PL5-17 |
| Button → `Commitments` | "Regular bills" | 3594 |

"Without a limit" lists every eligible category: Flexible first, then Must-pay, A-Z in each (P5-3, BD-47). No 6-row cap. No repeating or system category (T-109, P1-15).

### 5.11 S-26 Limit sheet · Task 23

`sheet limit` and `limitamt`, 2550-2575.

| Element | Text | Source |
|---|---|---|
| Title | "{category} limit" | 2559 |
| Body, typical known | "A typical month is ₹X. Setting a limit below that will show you as ahead of pace most months." | 2559 ("over pace" changed at G5 for one pace term, BD-70), G-47 |
| Body, under 3 qualifying months | "Pick a monthly amount." | 2559 |
| Options | typical (sub "Your typical month"), 1.2 × typical, ₹5,000, ₹10,000; no repeats; current marked | 2555-2556 |
| Custom row | "Enter a custom amount"; sub "Current: ₹X" when it is not an option | 2557 |
| Remove row (limit exists) | "Remove this limit" | 2558 |
| Custom step | "{category} limit"; "Type any monthly amount."; "e.g. 5000"; "Save" | 2567-2571 |
| Custom amount below typical | NC5-82, under the field, before "Save" (ND5-12) | G-47 |
| Toasts | "{category} limit set to ₹X" / "Limit removed" | 2850 |
| A category that now repeats (stale list or link) | the `limit_on_repeating_category` message of §8.1, inline; no list offers a repeating category | doc 18 L83, T-109 |

Before 3 qualifying months there is no typical option: ₹5,000, ₹10,000 and custom only (G-47).

### 5.12 Explanation panels · Tasks 17, 19

The built `ExplanationSheet`. Plan panels have no percent line. A line is plain text.

| Panel | Title; definition | Lines; total | Source |
|---|---|---|---|
| `promised` | NC5-89; NC5-90 | "{name} · due {d Mon}" (NC5-5 overdue, NC5-6 due now); "{card} · due {d Mon}"; every promised item, no filter; total NC5-89 | PL5-14, 1815-1816 |
| `leftToSpend` | NC5-91; NC5-4 | the lines of §5.2 (it shows as the sheet of §5.2) | 2475-2481 |
| `monthlyLoad` | NC5-92; NC5-93 | "{name}" with its monthly term; total NC5-92 | PL5-8, PL5-31 |
| `setAside` | NC5-94; NC5-95 | "{name} · due {d Mon}" with its per-month amount; total NC5-94 | P5-8, PL5-31 |

"Period" row as built. State line: `promised` and `leftToSpend` NC5-7; `monthlyLoad` and `setAside` NC5-96. Each panel's lines add up to its total exactly.

### 5.13 S-18 Limits report and hub row · Task 24

`scr_r03` 3420-3438.

| Element | Text | Source |
|---|---|---|
| Intro | "Limits are a target you set, not a rule the app enforces. Nothing is blocked." | 3423 |
| Note (1 or more limits) | "{ok} of {n} limit(s) on track" | 3425 |
| Section | "This month" | 3427 |
| Bar → `CategoryReport` | name; value = spent; sub "{x} over your {limit} limit" / "{x} left of {limit}" | 3428-3433 |
| Aside | "{x} over" / "Ahead of pace" / "On pace"; none before day 5 unless over | 3431, T-44 |
| Button → `Limits` | "Change limits" | 3436 |
| No limits | NC5-29 and button "Set a limit" | doc 18 L40 |
| Hub row (after "Overview") | "Limits"; "No limits set" / "{over} of {n} limit(s) over" / "All {n} limit(s) within the amount" | 3156, 3138 |

No "Regular bills" hub row (PL5-27).

### 5.14 S-32 Category screen: limit section · Task 29

| Element | Text | Source |
|---|---|---|
| Section (categories with a limit only) | "Limit" | 3546 |
| Bar | "Limit ₹X"; value = spent; sub "₹Y over" / "₹Y left"; marker | 3546, ND5-1 |

The section follows the hero and precedes the columns. The bar has no action. The Flexible page sentence "Limits only apply here" (4030) is **not** restored (P5-3).

### 5.15 Settings, onboarding and card due day · Task 25

| Element | Text | Source |
|---|---|---|
| Settings "Your money" rows, after "Categories" | "Regular bills" / "{n} bills" ("1 bill"); "Spending limits" / "{n} limits" ("1 limit") | 3682, BD-07 |
| Onboarding step 2 intro (built) | "… What repeats every month? Rent, phone, anything you already know. The app never pays or assumes these — it only reminds you." | 3935 |
| Section (1 or more bills) and rows | "Bills you have told me about"; name, "{Cadence} · day {n}", amount | 3937 |
| Button (ND5-11) | NC5-83, above "Next — record one thing" | BD-37 |
| Card account row | "Payment due day"; "Counted in Left to spend on this day each month"; "Day {n}" | 4088 |
| Card that a move bill pays | the sub is NC5-85 (OQ5-7) | PL5-6 |
| Due-day picker body | NC5-84 | 2676, FX-17 |
| Archive refused | the P5-11 message (§8.1) with link NC5-86 → `Bill` | P5-11, PL5-21 |

The picker keeps days 1-31 and no "Not set" (FX-17, BD-01; the list on 2675 is not built).

### 5.16 Transaction detail and linked rows · Task 26

| Element | Text | Source |
|---|---|---|
| Detail row, after "Kind" | "Bill"; value NC5-87; manual NC5-88; opens `Bill` (ND5-13) | 4419 |
| "Change a linked amount?" list item | "the {name} bill it pays" | 2087, 2426 |
| Delete sheet, added line | NC5-89a | 2087, 2520, FX-46 |

A row that pays no bill shows none of these.

## 6. Screen states

Loading for every screen with a read: nothing for 300 ms, then a skeleton in the shape of the final layout, spoken label "Loading" (built). Error: the message below with "Retry" (built). Never a zero in place of an unknown value. On a failed reload, show Error; do not keep a stale figure.

| Screen | First use | Empty | Partial | Complete | Error |
|---|---|---|---|---|---|
| Home card | available − buffer, sub of 4675 | same | 4675 sub | figure and maths sub | "Home could not be loaded." (BD-54) |
| Left to spend sheet | available, buffer, total | same | no bill lines, sub of 4675 | all lines | "This could not be loaded. Try again.", in the sheet |
| Plan | hero, 4675 note, bills "—", NC5-30, NC5-29 | each section shows its own empty block | bills unknown, or no limits | all sections | "This could not be loaded. Try again." |
| Buffer sheet | ₹0 marked | — | — | current marked | a failed save shows "This could not be saved. Nothing was changed" (built) |
| S-23 | NC5-30 and button | same | bills all off | rows and note | "This could not be loaded. Try again." |
| S-24 form | empty draft | — | button not ready (NC5-60, NC5-61) | ready | rule message inline; failed read as above |
| S-24 bill | new bill: no history, NC5-77 | — | off; no history | all sections | "This could not be loaded. Try again." |
| Overdue sheet | — | link step: NC5-46 | — | candidates | rule message inline |
| S-25 | NC5-29 and "Without a limit" | same | no typical: no sub | rows | "This could not be loaded. Try again." |
| S-26 | ₹5,000, ₹10,000, custom | — | "Pick a monthly amount." | typical options | rule message inline |
| S-18 | NC5-29 and button | same | before day 5: no marker, no pace word | bars | "This could not be loaded. Try again." |
| Category limit section | absent | absent | before day 5: no marker | bar | with the screen |
| Settings rows | "0 bills", "0 limits" | same | — | counts | built |
| Onboarding step 2 | intro and button | same | — | list and button | built |
| Account due-day row | built | — | — | sub | built |
| Detail "Bill" row | absent | absent | — | row | built |
| Panels | cannot open with no figure | — | — | lines and total | "This could not be loaded. Try again.", in the sheet |

## 7. Conflicts, questions and notes

### 7.1 Source conflicts (PC5)

Numbers in brackets are the plan's "Spec conflicts".

| ID | Conflict | Lines | Brief follows |
|---|---|---|---|
| PC5-3 | (3) Doc 06 M-13 card-paid wording against the prototype | 2481 | Prototype (BD-09) |
| PC5-4 | (4) Doc 06 M-13 lists each bill; the sheet sums plain bills | 1813-1814 | Prototype, plus the `promised` panel (PL5-14) |
| PC5-5 | (5) "N left" counts other items than the amount | 3568 | FX-07 (PL5-15) |
| PC5-6 | (6) "I don’t know your bills yet" whenever Promised is 0 | 4673-4675 | Only when bills are unknown (PL5-16) |
| PC5-7 | (7) "Changing this records a price change" | 2626 | G-46: NC5-79 |
| PC5-12 | (12) Loan words | 2473, 2481, 2682, 3637 | Removed (D-03c); 2473's sheet is not built |
| PC5-13 | (13) "Add a regular bill" FAB | 3024 | D-08: inline button |
| PC5-14 | (14) Matching confined to one period | 1760, 1780-1788 | Q-4, FX-08. No UI text depends on it. |
| PC5-15 | (15) "Without a limit" drops Must-pay | 3593 | P5-3 |
| PC5-16 | (16) "Behind pace" below 0.85 | 3431 | Not built (PL5-18) |
| PC5-21 | (21) A new yearly bill never falls due | 1771 | P5-6: next due date |
| PC5-22 | (22) "Paid to" defaults to the name | 2646, 3647, 3671 | PL5-22 |
| PC5-23 | (23) Plan "Bills still to come" opens the bills list | 3568 | The `promised` panel (PL5-14) |
| PC5-24 | (24) "all on track" with no limits | 3578 | Empty block |
| PC5-A | Limit bars are scaled to the largest spend, not to the limit | 4296-4303, 3427 | Doc 12 C-14 and M-14: `fill` (ND5-16). **Departs from the prototype: G5 must accept it.** |
| PC5-B | Plan says "all on track" while the report counts an ahead-of-pace limit as not on track | 3578, 3419 | One meaning: NC5-28 |
| PC5-C | "Moves to" lists owed accounts and Outside; Plan Task 21 says all active accounts and Outside | 2681 | Prototype (D-29): cards and Outside. OQ5-8. |
| PC5-D | Plan Tasks 22-23 say "keypad" for custom amounts; the prototype uses a text field | 2562-2573, 2652-2665 | Prototype |
| PC5-E | "A rough monthly figure" is wrong for a quarterly or yearly bill | 2657 | NC5-64 |
| PC5-F | Picker body says bills charged "before this day"; the rule includes the due day | 2676 | PL5-6: NC5-84 |
| PC5-G | The bill sheet `commit` has no opener | 2577-2596 | Not built |
| PC5-H | The plan asks for masked Received rows in the link picker; candidates are never Received rows | PL5-23 | Nothing to mask there |
| PC5-I | Doc 18 says "commitment" (L83 "Use a commitment instead") and "Create limit" (L40) | 3101, 4600 | "regular bill" (§8.1); "Set a limit" |
| PC5-J | The delete sheet names no bill. FX-46 says "will show as unpaid", which is untrue for a bill that is off | 2509-2520 | FX-46 intent: NC5-89a |
| PC5-K | The bill screen "Repeats" row opens a cadence sheet and changes the value at once. A terms edit needs a new next due date (PL5-11) | 4165, 2629-2635 | Departs from the prototype: the row opens the editor |
| PC5-L | The prototype save toast adds "matched to {name}" on a plain save that matches by itself, too | 2149, 2182 | Show it only when Save stores the link (OQ5-5) |
| PC5-M | Three prototype strings say "month" for quarterly and yearly bills | 3575, 3637, 3642 | NC5-97, NC5-98, NC5-99 (doc 32 change, BD-70) |

Spec conflicts 1, 2, 8-11, 17-20 and 25-30 need no UI choice beyond §5.

### 7.2 Gap rows these screens touch

No gap is decided here.

| Gap | Where | State |
|---|---|---|
| G-32 | Category sheet on the bill form | Answered in design doc 32; reused as built. Listed as answered in `.claude/CLAUDE.md` (MT5-1). |
| G-33 | "Paid to" suggestions | Answered in design doc 32; reused as built (MT5-1). |
| G-35 | Account sub-labels in "Moves to" and "Paid from" | Answered in design doc 32; reused as built (MT5-1). |
| G-43 | Closing the prefilled add sheet | Answered in design doc 32; built (MT5-1). |
| G-61 | Account detail gains only the due-day sub | Answered in design doc 32; history untouched. |
| G-30, G-38, G-40 | — | Undecided. Not touched: no trend, insight card or reliability line is added. |
| G-41 | Periods and limit days | Undecided. The stored month start day is used; no control changes. |
| G-60 | Amount text | Undecided. The formatter is unchanged. |

### 7.3 Open questions (OQ5)

| ID | Question | Recommended default | Why |
|---|---|---|---|
| OQ5-1 | A card due line shows what a private card owes (2471 masks private balances) | Mask the line; keep the total | D-05c masks the balance. The exact total lets a reader derive a masked due; D-05e allows that. |
| OQ5-2 | "{N} left this month" (3568, 1814) also counts older overdue plain bills (P5-7) | NC5-11 in that case only, on Plan and on the Left to spend sheet | The prototype sentence would be untrue. |
| OQ5-3 | Does a new bill preselect a next due date? The prototype preselects day 1 (3625) | Start empty | P5-6: the form asks. A silent date makes a wrong schedule. |
| OQ5-4 | BD-02 names "already paid"; a skipped date is also not linked (PL5-24) | NC5-81 | "Already paid" would be untrue. |
| OQ5-5 | The prototype save toast adds "· matched to {name}" (2182). Matching is derived (PL5-1). | Show it only when Save stores the link from a bill preset. No extra read on a plain save. | The add-flow read pins must not move. Plan Task 18 does not list it. |
| OQ5-6 | Which date does "Record this payment now" on the bill screen name? "Record it now" on an overdue row names that row's date. | Oldest overdue or due now; else this period; else the next | An early payment of a yearly bill must link. |
| OQ5-7 | A card with a move bill has no separate due (PL5-6); line 4088 then misleads | NC5-85; one extra read on the account screen | The other choice keeps 4088 unchanged. |
| OQ5-8 | Should a savings account be a "Moves to" target (an RD)? The domain allows it. | No (prototype 2681) | D-29. |
| OQ5-9 | "Skip this month" (P5-5) on an older overdue date | Current period: the owner's words. Older date: NC5-101 | "This month" would be untrue for an older date. |
| OQ5-10 | P5-11 says "This account pays a regular bill" also for the card a move bill pays into | Keep the owner's words | P5-11 gives them exactly. |

### 7.4 Not built in Phase 5

Loans and lending (D-03c); bill detection and "Looks like a regular bill" (3603-3609, 3650-3652); the Regular bills report and hub row; price-change banners and insight cards; reminders; a bill delete action; "Turn this bill off" sheet (2577-2596); the Preferences buffer row (S-30); "Behind pace"; typical comparisons outside limits (P5-1); the Money available sheet (2473).

### 7.5 Items for the main thread (MT5)

| ID | Item |
|---|---|
| MT5-1 | Done: `.claude/CLAUDE.md` now records G-32, G-33, G-35, G-43 and G-61 as answered (commit 246a367). |
| MT5-2 | Plan "Rules Phase 5 adds" cites line 2479 for the estimate words; they are on 2481. |
| MT5-3 | Plan Task 21 "active accounts and Outside" (PC5-C) and Tasks 22-23 "keypad" (PC5-D) differ from this brief. |
| MT5-4 | Plan Task 19 lists "every overdue occurrence"; due-now occurrences join the section (PL5-3). `PlanReport.overdue` must carry both. |
| MT5-5 | Step 4: add the §8.1 messages to `errors.ts` and remove the stand-ins in `commitmentRules.test.ts` (Plan "Deferred"). `errors.test.ts` forbids digits in messages. |
| MT5-6 | Task 18 (OQ5-4, OQ5-5): the preset needs a "skipped" flag beside `alreadyPaid`, and the bill's name. |
| MT5-7 | Task 25 (OQ5-7): the account screen needs to know whether a move bill pays the card. |
| MT5-8 | Task 16 (G5-b): the overdue sheet needs to know whether its date is before the current period. |
| MT5-9 | Plan "Visual tokens and copy" says `--type-hero` for the Home card; G5-c supersedes it. |

### 7.6 Decided at G5 by the main thread (BD-70)

| ID | Decision |
|---|---|
| G5-a | The sheet row "Bills still to come" opens a panel titled for its content. The `promised` panel is titled "Bills and dues still to come" (NC5-89) and lists every promised item. It is not filtered. |
| G5-b | "Skip this month" (P5-5) keeps the owner's words for a date in the current period. On an older overdue date the action reads "Skip {Month}" (NC5-101). **REVIEW WHEN AWAKE.** |
| G5-c | Type tokens: the Home card figure follows prototype 130 (`figureMd`). The Plan hero uses `hero`, as the S-22 hero does (260, 3563). This supersedes "`--type-hero`" for the Home card in the plan's "Visual tokens and copy". |
| G5-d | Accepted: PC5-A, ND5-4, PC5-C, PC5-D and OQ5-1 to OQ5-10 (with the changes above). |

## 8. G5 copy batch (for main-thread approval, BD-70)

"new" = no prototype string. A line number is the pattern or the string it changes.

Merged ids, not reused: NC5-36 into NC5-5, NC5-37 into NC5-6, NC5-50 into NC5-45, NC5-57 into NC5-56.

| ID | Screen | String | Prototype line or "new" | Reason |
|---|---|---|---|---|
| NC5-1 | Home card | "Left to spend · estimate" | 129 | T-49, INV-13 |
| NC5-2 | Home card, spoken | "Left to spend, about ₹X, an estimate. {sub}. Opens how it is worked out." | new | Estimate and action |
| NC5-3 | Home card, spoken, negative | "Left to spend, short by about ₹X, an estimate. {sub}. Opens how it is worked out." | new | Not colour alone |
| NC5-4 | Left to spend sheet and panel | "A rough guide, not a rule. Bills, regular moves and card dues still to come are estimates, at the amounts you gave me, so this figure is never added to your actual spending anywhere. A bill paid by card is counted once, when the card is due." | 2481 | Loan words removed |
| NC5-5 | Sheet and panel line; overdue sheet title | "{name} · was due {d Mon}" | 1815 | Overdue carry-over (P5-7), P5-5 |
| NC5-6 | Sheet and panel line; overdue sheet title | "{name} · due now" | 1815 | P5-6, PL5-3 |
| NC5-7 | Sheet and panel state line | "An estimate, from your balances and bills." | new | The built line says "exact" |
| NC5-8 | Plan hero | "Left to spend this month · estimate" | 3563 | T-49 |
| NC5-9 | Plan hero note | "After ₹X of bills still to come." | 3563 | No "₹0 buffer" sentence |
| NC5-10 | Plan bills sub | "An estimate — nothing left to pay this month" | 3568 | N = 0 |
| NC5-11 | Plan bills sub | "An estimate — {N} still to pay, including overdue, at the amounts you gave me" | 3568 | OQ5-2 |
| NC5-12 | Plan section | "Overdue" | new | P5-5 |
| NC5-13 | Plan section | "Due now" | new | PL5-3 |
| NC5-14 | Overdue row and line | "Overdue · was due {d Mon}" | new | P5-5 |
| NC5-15 | Due-now row and line | "Due now · {d Mon}" | new | P5-6 |
| NC5-16 | Card-paid overdue row | "You pay this by card. Record it to add it to what {card} owes" | new | PL5-30 |
| NC5-17 | Plan bills row | "₹X a month, next: {name} today" | new | P2-10; "₹X a month" from P2-10 |
| NC5-18 | Plan bills row | "₹X a month, next: {name} tomorrow" | new | P2-10; "₹X a month" from P2-10 |
| NC5-19 | Plan bills row | "₹X a month, next: {name} in {n} days" | new | P2-10 accept line; "₹X a month" from P2-10 |
| NC5-20 | Plan bills row | "₹X a month, overdue: {name}" | new | P5-5; "₹X a month" from P2-10 |
| NC5-21 | Plan bills row | "₹X a month, {n} bills overdue" | new | P5-5; "₹X a month" from P2-10 |
| NC5-22 | Plan bills row | "₹X a month, {name} is due now" | new | PL5-3; "₹X a month" from P2-10 |
| NC5-23 | Plan bills row | "₹X a month, nothing coming up" | new | No next date; "₹X a month" from P2-10 |
| NC5-24 | Plan bills row | "All your bills are turned off" | new | P5-9 |
| NC5-25 | Plan button | "How the monthly figure is worked out" | new | PL5-31 |
| NC5-26 | Plan set-aside row | "Set aside about ₹X a month" | new | P5-8 |
| NC5-27 | Plan set-aside sub | "For quarterly and yearly bills" | new | P5-8 |
| NC5-28 | Plan limits aside | "{n} ahead of pace" | new | PC5-B |
| NC5-29 | Limits empty | "Set a limit on a category you’d like to watch." | new (doc 18 L40) | Empty state |
| NC5-30 | Bills empty | "Add your regular bills so I can tell you what’s coming." | new (doc 18 L41) | Empty state |
| NC5-31 | Bills list sub | "{Cadence} · {category}" | 3613 | No payee (P5-4) |
| NC5-32 | Bills list status | "due now" | 3613 | PL5-3 |
| NC5-33 | Bills list status | "skipped" | 3613 | P5-5 |
| NC5-34 | Bills list status | "Off" | 3613 | P5-9 |
| NC5-35 | Bills list button | "Choose what to do" | new | P5-5 |
| NC5-38 | Overdue sheet action and title | "Link a payment" | new (P5-5) | Owner's words |
| NC5-39 | Action sub | "Pick one you already recorded" | new | Says what happens |
| NC5-40 | Overdue sheet action | "Record it now" | new (P5-5) | Owner's words |
| NC5-41 | Overdue sheet action | "Skip this month" | new (P5-5) | Owner's words |
| NC5-42 | Action sub | "Removes it from your overdue bills" | new | Says what happens |
| NC5-43 | Link step body, bill | "Pick the payment that paid this bill. These are recent payments with the same payee, or the same category when the bill has no payee." | new | P5-4, PL5-23 |
| NC5-44 | Link step body, move | "Pick the move that paid this. These are recent moves into {account}." | new | PL5-5 |
| NC5-45 | Link step body and bill form intro, no payee | "A bill with no payee does not match a payment that names another bill’s payee. Link that payment yourself." | new | PL5-4 trade-off |
| NC5-46 | Link step empty | "No payment fits this bill yet." | new | Empty state |
| NC5-47 | Toast | "{name} marked as paid" | new | Link, with Undo |
| NC5-48 | Toast | "{name} skipped for {d Mon}" | new | Skip, with Undo |
| NC5-49 | Bill form intro and amount sheet, bill you pay | "A payment is matched to a bill when it has the same payee (or, for a bill with no payee, the same category), is within 7 days of the due date and within 20% of the amount." | 985, 3633 | P5-4, P1-29 |
| NC5-51 | Bill form intro and amount sheet, move | "A move is matched when money goes into that account within 7 days of the due date and within 20% of the amount." | 985 | PL5-5 |
| NC5-52 | Bill form intro and amount sheet, move to card | "A card payment is matched when it is made from 5 days before to 7 days after the bill’s due date, within 20% of what the card owes." | new | PL5-29, P1-12a |
| NC5-53 | Kind sub | "A card payment, a SIP or RD somewhere else" | 3637 | Loan words removed |
| NC5-54 | "Moves to" sheet body | "A card, or somewhere the app does not track, like a SIP or RD." | 2682 | Loan words removed |
| NC5-55 | "Paid to" empty value | "Match by category" | 3647 | PL5-22 |
| NC5-56 | Form row (new and edit) and date sheet title | "Next due date" | 3646 | P5-6, PL5-11 |
| NC5-58 | Date sheet note | "Days 29 to 31 cannot be chosen. Repeats follow this date." | new | PL5-25 |
| NC5-59 | Disabled date cell, spoken | "{d Mon}, not available" | new | Doc 19 |
| NC5-60 | Form button | "Name it, pick a category, an amount and a date" | 3651 | Date is required |
| NC5-61 | Form button | "Name it, pick where it goes, an amount and a date" | 3651 | Date is required |
| NC5-62 | Edit screen title | "Edit bill" | 3106 | Edit variant |
| NC5-63 | Edit form note | "These changes apply from this month on. Unpaid bills from earlier months keep their old amount." | new | PL5-11, P5-10 |
| NC5-64 | Amount sheet body, new bill | "For a bill that changes, like electricity, enter a rough figure for one payment." | 2657 | PC5-E |
| NC5-65 | Edit form hint | "This month’s bill is already paid or skipped, so choose a date after {d Mon}." | new | PL5-11 |
| NC5-66 | Toast | "{name} updated" | new | Edit saved |
| NC5-67 | Bill hero note | "{Cadence}, next due {d Mon}, paid from {account}." | 4156 | A day alone is unclear |
| NC5-68 | Bill hero note, move | Monthly: "{Cadence}, due on day {n}, moves to {to}, paid from {from}." Quarterly or yearly: "{Cadence}, next due {d Mon}, moves to {to}, paid from {from}." | 4156 | Move bill |
| NC5-69 | Bill hero note suffix | "Turned off." | new | P5-9 |
| NC5-70 | Bill set-aside line | "₹X due {d Mon} — about ₹Y a month" | new | P5-8, P2-14 |
| NC5-71 | Price history, newest | "Since {d Mon} · went up" | 4159 | P2-15 |
| NC5-72 | Price history, newest | "Since {d Mon} · went down" | 4159 | P2-15 |
| NC5-73 | Price history, year row | "₹X more a year than before" | 4161 | BD-71 |
| NC5-74 | Price history, year row | "₹X less a year than before" | 4161 | P2-15 |
| NC5-75 | Bill settings row | "Edit details" | new | Reaches the editor |
| NC5-76 | "Active" switch sub | "Off keeps history, stops matching and drops unpaid dates" | 4166 | P5-9 |
| NC5-77 | Matched payments empty | "No payments matched yet." | new | Empty state |
| NC5-78 | Matched payment mark | "Linked by you" | new | PL5-1 |
| NC5-79 | Expected amount sheet body | "A price change is recorded when the amount moves by at least 5% and at least ₹100. Unpaid bills from earlier months keep their old amount." | 2626 | G-46, P5-10 |
| NC5-80 | Add sheet warning | "{name} is already paid this month. You can still save; this payment will not be linked to the bill." | new | BD-02 |
| NC5-81 | Add sheet warning | "{name} is skipped this month. You can still save; this payment will not be linked to the bill." | new | OQ5-4 |
| NC5-82 | Limit custom step | "This is below your typical ₹X, so it will show as ahead of pace most months." | 2559 | G-47 |
| NC5-83 | Onboarding button | "Add a bill" | new | BD-37 |
| NC5-84 | Due-day picker body | "What the card owes, plus card bills charged up to this day, is counted once in Left to spend. If a regular bill moves money to this card, Left to spend counts that bill instead." | 2676 | PC5-F, PL5-6 |
| NC5-85 | Card due-day sub | "A regular bill moves money to this card, so Left to spend counts that instead" | 4088 | OQ5-7 |
| NC5-86 | Archive refusal link | "See the bill" | new | P5-11, PL5-21 |
| NC5-87 | Detail "Bill" value | "{name} · due {d Mon}" | 4419 | Names the date |
| NC5-88 | Detail "Bill" value, manual | "{name} · due {d Mon} · linked by you" | 4419 | PL5-1 |
| NC5-89 | `promised` panel title and total | "Bills and dues still to come" | 4674 | The panel holds every promised item (BD-70) |
| NC5-89a | Delete sheet line | "The {name} bill for {d Mon} will no longer count this payment." | new | FX-46, PL5-24; also true for a bill that is off |
| NC5-90 | `promised` panel definition | "An estimate of what is still to pay before this period ends: bills, regular moves and card dues. Overdue ones are included, except earlier months’ bills paid by card and regular payments into a card. A bill paid by card counts when the card is due." | new | PL5-14, PL5-29, PL5-30 |
| NC5-91 | `leftToSpend` panel title | "Left to spend" | 2481 | Definition is NC5-4 |
| NC5-92 | `monthlyLoad` panel title | "Bills each month" | new | PL5-31 |
| NC5-93 | `monthlyLoad` panel definition | "What your active bills add up to in a month. A quarterly bill counts a third of its amount and a yearly bill a twelfth. Card dues are not bills, so they are left out." | new | PL5-8 |
| NC5-94 | `setAside` panel title | "Set aside each month" | new | PL5-31 |
| NC5-95 | `setAside` panel definition | "For quarterly and yearly bills, the amount shared over the months left before it is due, rounded up to the next rupee." | new | P5-8, PL5-9 |
| NC5-96 | Panel state line | "An estimate, from your bill amounts." | new | The built line says "exact" |
| NC5-97 | Bill form, "Amount" sub | "One payment; a rough figure is fine" | 3642 | Doc 32 change (BD-70): "a typical month" is untrue for quarterly and yearly bills |
| NC5-98 | Bill form, kind title | "Money you move regularly" | 3637 | Doc 32 change (BD-70): "every month" is untrue for quarterly and yearly bills |
| NC5-99 | Plan bills row sub | "View, add or edit what repeats regularly" | 3575 | Doc 32 change (BD-70): "each month" is untrue for quarterly and yearly bills |
| NC5-100 | Merge confirm sheet, repeating target | " {target} repeats, so the ₹X limit on {source} is dropped." | 2463 | PL5-20; not an `errors.ts` message |
| NC5-101 | Overdue sheet action, older overdue date | "Skip {Month}" (for example "Skip July") | new | BD-70; REVIEW WHEN AWAKE |

### 8.1 Error and refusal messages (go into `errors.ts`)

| Rule | Screen | Message | Prototype line or "new" | Reason |
|---|---|---|---|---|
| `bill_name` | Bill form | "Give this bill a short name" | new | Empty or over 40 characters |
| `bill_amount` | Bill form, amount sheet | "Enter an amount for this bill" | new | Zero or unsafe amount |
| `bill_cadence` | Bill form | "Choose monthly, quarterly or yearly" | new | G-45 |
| `bill_due_day` | Bill form | "Choose a day from the first to the twenty-eighth" | new | G-45; no digits |
| `bill_next_due_range` | Bill form | "Choose a date the calendar allows, no more than a year ahead" | new | PL5-25 |
| `bill_next_due_settled` | Bill form | "That date is already paid or skipped. Choose a later date" | new | PL5-11; true for any cadence (G5) |
| `bill_kind_fields` | Bill form | "Choose a category for a bill you pay, or where the money goes for a regular move" | new | Kind and fields disagree |
| `bill_accounts_distinct` | Bill form | "Paid from and Moves to must be different accounts" | new | Same account twice |
| `bill_account_inactive` | Bill form | "That account is archived or cannot be used. Choose another one" | new | Archived or system account |
| `occurrence_resolved` | Overdue sheet | "This bill date is already paid or skipped" | new | Second link or skip |
| `occurrence_not_found` | Overdue sheet | "That bill date is no longer there. Open the bill again" | new | Schedule changed |
| `link_not_candidate` | Overdue sheet | "That payment does not fit this bill. Pick another one" | new | PL5-23 |
| `limit_on_repeating_category` | Limit sheet | "This category repeats, so it cannot have a limit. Add it as a regular bill instead" | new (doc 18 L83) | T-109 |
| `limit_exists` | Limit sheet | "This category already has a limit. Change that one instead" | new | T-110 |
| `limit_category_ineligible` | Limit sheet | "A limit can be set on your spending categories only" | new | System or income category |
| `category_has_limit` | Category editor | "This category has a limit. Remove the limit before marking it as repeating" | new | PL5-20 |
| `account_has_bills` | Account delete | "A regular bill uses this account, so it cannot be deleted. Change the account on the bill first" | new | PL5-21 |
| `account_has_active_bills` | Account archive | "This account pays a regular bill. Move or turn off the bill first." | new (P5-11, exact) | Owner's words |

## 9. G5 layout batch

| ID | Layout or behaviour | Source |
|---|---|---|
| ND5-1 | Pace marker: a 2 dp `n900` tick, 2 dp above and below the 8 dp track, with a 1 dp `surface` halo, at `markerAt`. Hidden from screen readers; the bar speaks "{name}, ₹S of ₹L, P per cent" plus "₹Y over" or the pace word | NEW (doc 12 L99, L103) |
| ND5-2 | "Overdue" section on Plan, above "The maths" | NEW |
| ND5-3 | Overdue sheet: actions, then the candidate step in the same sheet | NEW |
| ND5-4 | The visible word "estimate" in the Left to spend label on Home and Plan | NEW |
| ND5-5 | Due-date calendar sheet with disabled days | NEW |
| ND5-6 | "Bills still to come" is a button on the sheet and on Plan, with "{N} left" on the sheet; opens the `promised` panel in a sheet | NEW |
| ND5-7 | Text button for the monthly figure under the bills row; separate set-aside row | NEW |
| ND5-8 | Text button under an overdue row on the bills list (no long press) | NEW |
| ND5-9 | Overdue lines, set-aside line and "Edit details" row on the bill screen | NEW |
| ND5-10 | BD-02 warning above Save | NEW |
| ND5-11 | "Add a bill" as a secondary button in onboarding step 2 | NEW |
| ND5-12 | Below-typical line under the custom amount field | NEW |
| ND5-13 | The detail "Bill" row is a button | NEW (4419 is plain) |
| ND5-14 | Bills that are off sit after active bills | NEW |
| ND5-15 | Panels use the built explanation sheet with status in the line label | NEW (pattern 577-590) |
| ND5-16 | Limit bars fill to spent ÷ limit | Changes 4296-4303 (PC5-A) |
| ND5-17 | The edit form has no "Kind" section; a bill's kind is fixed | NEW |

## 10. Gate G5 decision

**Approved by the main thread, 2026-12-27 (BD-70)**, after an adversarial review (CHANGES NEEDED, all applied) and a main-thread re-read. Two last changes at the gate: the limit-sheet body says "ahead of pace" (one pace term), and `bill_next_due_settled` reads "That date is already paid or skipped. Choose a later date" (true for any cadence). The §8.1 messages are in `code/src/domain/errors.ts`. Flagged REVIEW WHEN AWAKE for the owner: NC5-101 "Skip {Month}" on an older overdue date (G5-b).
