# Phase 4 UI design brief addendum (decide phase, plan Task 5)

Status: draft for the Task 5 review and gate G4 (PL4-13). A reviewer greps every cited line. Written 2026-12-27 on branch `feat/app-build`.

This addendum adds the Phase 4 screens to `phase-2-ui-brief.md` and `phase-3-ui-brief.md`. It decides no style, palette, font or visual direction. The prototype is the aesthetic authority (D-29). Screen tasks (11, 15-22, 26) read all three briefs. Where this file is silent, the Phase 2 brief applies. Where a plan task describes a screen differently, build what this brief says.

Prototype = `docs/design/prototype/Personal Finance App.dc.html`. A bare number is a line in that file. Decision IDs are from `docs/design/32_Decisions_Log.md`; FX IDs from `docs/design/33_Phase2A_Fix_List.md`; "P1-nn" and "P2-nn" from `docs/design/30_Mobile_Design_Change_List.md`. "Plan" is `docs/build/plans/phase-4.md`.

## 0. Contents

1. Method and skill record
2. Rules Phase 4 adds
3. Components and glyphs
4. Routes and entry points
5. Screens
6. Screen states
7. Conflicts, held slots, open questions, not built, main-thread items
8. Gate G4 batch

IDs: **PC4** source conflict, **NC4** new or changed copy, **ND4** new layout or behaviour, **OQ4** open question, **MT4** item for the main thread.

## 1. Method and skill record

The `ui-ux-pro-max` skill ran in decide phase (chart searches: category bars, calendar heatmap; UX search: empty states). The `dataviz` skill was read as advice for bars, columns and the calendar. Both are advice. The prototype wins where they differ.

| Skill advice | Treatment |
|---|---|
| Label each bar with its category and value; never colour alone | Adopted. The prototype rows do this (283-301). |
| Sort category bars in descending order | Adopted. "Not recorded" is last (1738). |
| A distinct colour for each bar | Not adopted. Prototype fills: must-pay `acc600`, flexible `acc500` (3360). Doc 13 §6. |
| Data table behind each chart | Adopted for the calendar and columns. The bar list is its own table (ND4-7). |
| Print values in heatmap cells | Not adopted. The selected day prints below the grid (441; P1-23). |
| Run the palette validator; hover tooltips; legend | Not adopted. No new palette, no hover on a phone, one series per chart. The 16-pair token audit checks contrast (D-04). |
| Empty state: a message and an action | Adopted. It matches the prototype banners (3357, 3399). |

## 2. Rules Phase 4 adds

All Phase 2 brief §2 rules apply: tokens, spacing, motion, accessibility, copy tone, masking, tests.

| Rule | Build |
|---|---|
| Money in heroes, rows and bars | `formatMoneyRow`. The sign argument is `'−'` when the value is negative, else `'none'`. `formatMoneyRow(x, 'none')` alone **drops the minus** (MT4-3). Reuse the `figure` helper pattern of `transactionListModel.ts`. |
| "Kept" | Sign `+` above zero, `−` below zero, none at zero (3347). |
| Transaction rows | The built `TransactionRow`, signed as D-13. |
| Percents | `formatPercent` only (plan Task 10). Format: OQ4-1. |
| Figure type | Report hero `hero` (260, FX-24). Home "Spent this month" `figureMd` (24/30, line 141). No literal size. |
| Bars | 8 dp track, `radiusFull`, `sunken` (290). Width from `widthRatios` (4296-4303). A positive value shows at least a small sliver (prototype minimum 2 %, 4300). Zero or negative shows none. |
| "Not recorded" bar | Hatched with the `hatch` token at its value width: 45° stripes, 1.5 dp every 6 dp (line 40). Never an empty track. |
| Decreases | Neutral, not green (FX-22). Phase 4 draws no change figure with a colour. |
| Labels | No "k" (FX-13, P2-09, D-07). Amounts never truncate (doc 19 §2). |
| Targets | 48 dp for calendar cells, month columns, chips and rows (FX-23). Narrow phones: ND4-8, ND4-9. |
| Charts | Each has a caption (NC4-8 to NC4-10) and a table form of every value (C-13, doc 19 §8). |
| Ratios and steps | No money division in a view. Bar widths, column heights and calendar steps start from domain ratios (MT4-2). |
| Periods | Labels "Aug 2026", or the range when the month starts on another day (D-15, 1336). |
| Reload | Every report screen reloads on focus and on the write tick. |
| `FX-35` | Its line (4246) is the Seasons screen, which Phase 4 does not build (MT4-6). |

### Masking (D-05c, D-05e)

| Surface | Under Hide all, or a private account |
|---|---|
| Home "Spent this month", all report heroes, rows, bars, shares, calendar, columns, panels, drill header totals | Visible. Totals stay visible (D-05e). Spending, money back, moves and corrections stay visible (D-05c). |
| "Money received", "Received but not recorded", "Kept", Kept % | Visible. They are totals. |
| A Received row in the drill list into a private account (any account under Hide all) | `₹•••••`, label "Amount hidden", no digit (BD-46). The header total stays exact. |

No report has a reveal control (D-05a).

## 3. Components and glyphs

| Doc 12 | Build | Task | Prototype |
|---|---|---|---|
| C-13 Horizontal bar | `CategoryBar` (name, value, track, sub, aside). One button per row when it has an action; plain text otherwise (P2-08). | 11 | 283-301, 4296-4303 |
| C-13 Columns | `MonthColumns` (6 months) | 19 | 305-318 |
| C-13 Calendar | `SpendCalendar` (7 columns, Monday first) | 17 | 425-443, 3240-3273 |
| C-30 Explanation panel | `ExplanationSheet` on `BottomSheet` with a `sunken` key-value box | 11 | 577-590, 2467-2482 |
| C-31, C-12 Hub row | Row group with title, sub, chevron | 16 | 3146, 3154 |
| Banner | Title, body, underlined action; `infoBg`/`info` or `attBg`/`att` | 16-18 | 519-529 |
| Period chips | `radiogroup` "Period"; 48 dp pills; selected `acc100` fill, `acc600` border and text, weight 600 | 18 | 264-269, 3393 |
| Revised chip | `RevisedChip` with `InlineAlert` | 11 | none (BD-18, ND4-2) |

One new glyph: the Reports tab, path of line 3031, 21 dp, stroke 1.7 (555). Bars, hub rows and summary rows have no category icon. Chevrons use the built glyph.

Colours: calendar day with spending = `acc600` over `surface` at four steps, 15/25/35/45 % light and 12/19/27/35 % dark (3252, 3264). No `color-mix` in React Native: draw an `acc600` layer with that opacity under the text. A day with no spending is `sunken`. The selected day has a 2 dp `n900` ring and weight 600 (3265).

## 4. Routes and entry points

Tabs: **Home, Transactions, Reports, Settings** (3029-3033; BD-35; Plan joins in Phase 5). Tab label "Reports" (3031). Report screens register on both the Home and Reports stacks (FX-14).

| Route | Header title | Source |
|---|---|---|
| `ReportsHub` (tab root) | "Reports" | 3089 |
| `Overview { month }` | "Overview" | 3099 |
| `WhereItGoes { month }` | "Where it goes" | 3099 |
| `Split { month, essential }` | "Must-pay" / "Flexible" | 3103 |
| `CategoryReport { month, categoryId }` | the category name | 3100 |
| `DrillList { query, title }` | the `title` param (§5.7) | ND4-5 |
| `About` | "About" | 3103 |
| `Limitations` | "What this cannot do" | 3106 |

| Entry point | Opens |
|---|---|
| Home "Spent this month" (4686) | `Overview { month: 'this' }` on the Home stack |
| Home and hub "Check a balance" (1855; held behind G-40) | `Accounts` |
| Hub row "Overview" | `Overview { month: 'this' }` |
| Overview row "Where it goes" (ND4-1) | `WhereItGoes`, same month |
| Overview and Where it goes: category bar | `CategoryReport` |
| "Not recorded" bar, "Balance fixes" row, "not recorded" summary rows | Panel |
| "Must-pay" / "Flexible" rows | `Split` |
| "Money received", "Money spent" rows; selected-day line; panel lines with a drill | `DrillList` |
| Settings "About" (3683), then "What this cannot do" (3914) | `About`, `Limitations` |
| Category editor "Spent" (4121) | `CategoryReport { month: 'this' }` |

Back returns to the screen that opened the current one (T-72).

## 5. Screens

### 5.1 S-01 Home additions · Task 15

Template 102-170; `homeVals` 4655-4693. Order: label and date · hero · Owed line · reliability line and prompt (G-40 seam) · **Spent this month** card · first-use card. "Left to spend" (126-135, PL4-3) and the insight card (148-161, G-38) are absent, with no placeholder.

| Element | Text | Source |
|---|---|---|
| Card label | "Spent this month" | 140 |
| Card value | the month's Spent, `figureMd`, `n900`; may be negative | 141, 4676 |
| Comparison, 0 or 1 qualifying months | NC4-1 | 4579, FX-34 |
| Comparison, 2 qualifying months | "₹X more than last month by day {n}" / "₹X less than last month by day {n}" | 4582 |
| Comparison, 2 months, no difference | NC4-2 | NC4-2 |
| Comparison, 3 or more qualifying months | no line (PL4-4, EX-10) | — |
| Card spoken label | NC4-3 | NC4-3 |
| Reliability line, state "starting" (held: G-40) | "Just starting — after a month of recording I can start comparing" | 1839 |
| Reliability line, state "gaps" (held: G-40) | "A few things may be missing — check your balance?" | 1847 |
| Reliability line, state "ok" (held: G-40) | "Your spending picture looks reliable" | 1848 |
| Prompt button, "gaps" only (held: G-40) | "Check a balance" | 121 |
| First-use card (built) | "Add your first expense to see where your money goes." / "Record something" | 165-166 |

The `{n}` in NC4-1 is `2 − qualifying months`: 2 or 1, never 0. The card is one button with a chevron (137-146). The reliability line is a polite status (119). With `RELIABILITY_RULE = null` the line and the prompt render nothing and take no space.

First use shows the card with "₹0" and NC4-1. The template does not condition the card (137), unlike the first-use card (163). With no accounts there is no card (FX-28).

### 5.2 S-15 Reports hub · Task 16

`scr_reports` 3144-3169, template 252-262.

| Element | Text | Source |
|---|---|---|
| Intro | "Reports read your own numbers back to you. Nothing here is advice." | 3149 |
| Banner title, "gaps" (held: G-40) | "A few things may be missing — check your balance?" | 1847, 3151 |
| Banner body, "gaps" (held: G-40) | "A balance check finds anything that was not recorded." | 3151 |
| Banner action, "gaps" (held: G-40) | "Check a balance" | 3151 |
| Note, other states (held: G-40) | the state line of §5.1 | 3151 |
| Banner title, last month has no spending | "Reports fill in as you record" | 3152 |
| Banner body | "Balances and totals are exact from day one. Comparisons wait until there is enough of your own history to be honest about." | 3152 |
| Section | "Reports" | 3154 |
| Row title; sub | "Overview"; "₹X spent so far" | 3155, 3137 |

Order: intro, reliability slot, "fill in" banner, "Reports" section. One row only (PL4-5). The row is never disabled (C-31). Absent: monthly review banner, PDF button (3165, BD-06), closing note (3166).

### 5.3 R-01 Overview, month view · Task 17

`scr_r01` 3282-3379, month branch only. Section order below.

**Hero** (3334-3336)

| Element | Text | Source |
|---|---|---|
| Label, current period | "Spent so far in {period}" | 3335 |
| Label, past period | "Spent in {period}" | 3335 |
| Value | Spent; may be negative | 3335 |
| Note, current, under 3 qualifying months | NC4-1, or the last-month line of §5.1 | 4579-4582 |
| Note, current, 3 or more | no note (PL4-4) | — |
| Note, past period with rows | "Across {period}." | 3336 |
| Note, no rows | "Nothing recorded in this period yet." | 3336 |
| Revised chip and note, past period | "Revised"; "This month changed after it ended: money came back or an entry was added later." | BD-18, ND4-2 |

**Summary** (3342-3350, ND4-4 for the taps)

| Element | Text | Source |
|---|---|---|
| Section title | "The month so far" (current); "{period}" (past) | 3343 |
| Row, `pos` amount → drill | "Money received" | 3345 |
| Row → drill | "Money spent" | 3346 |
| Row → Kept panel | "Kept" | 3347 |
| Kept sub, normal | "{pct} of what came in" | 3347 |
| Kept sub, above 100 % | "{pct} of what came in — money came back, so spending is lower than what you paid out" | 3347 |
| Kept sub, no income | "No income recorded" | 3347 |
| Row when non-zero, `att` → panel | "Spent but not recorded"; sub "Found by a balance check" | 3348 |
| Row when non-zero, `pos` → panel | "Received but not recorded"; sub "Found by a balance check" | 3349 |

A negative Kept keeps the sign and reads "{pct} of what came in" with a negative percent (plan conflict 19). Kept amount colour: `pos` at zero or above, `att` below (3347).

**Empty banner** (no spending rows, 3357)

| Element | Text | Source |
|---|---|---|
| Title | "Nothing recorded in this period yet" | 3357 |
| Body | "Add a few expenses and this fills with your own categories, biggest first." | 3357 |
| Action → add sheet, Spent | "Record something" | 3357 |

**Every category** (3358-3361)

| Element | Text | Source |
|---|---|---|
| Section title; aside (current only) | "Every category"; "to day {n}" | 3359 |
| Caption | NC4-8 | NC4-8 |
| Bar sub | "{pct} of spending" (signed) | 3360 |
| Bar sub, "Not recorded" | "Spending found by a balance check" | 3360 |
| Bar aside | "Must-pay" / "Flexible"; none on "Not recorded" (PC4-14) | 3360 |
| Negative category, under the sub | NC4-5 | P1-43 |
| No percentages (categorised total ≤ 0), once, under the caption; bar subs then empty | NC4-4 | NC4-4 |
| Link row under the bars → Where it goes | "Where it goes"; sub NC4-7 | 3099, NC4-7 |

**Must-pay and flexible** (3362-3369; section absent when there is no category row)

| Element | Text | Source |
|---|---|---|
| Section | "Must-pay and flexible" | 3363 |
| Row → Split | "Must-pay"; sub "Rent, food, bills, health" | 3364 |
| Row → Split | "Flexible"; sub "Everything you choose month to month" | 3365 |
| Row when non-zero → panel | "Balance fixes"; sub "Spent but not recorded, found by a balance check" | 3366 |
| Row, weight 600 → drill | "Money spent"; sub "These lines add up to it" | 3367 |

**Daily spending** (3372; calendar 3240-3273, template 425-443)

| Element | Text | Source |
|---|---|---|
| Section title | "Daily spending" | 3372 |
| Caption | NC4-9 | NC4-9 |
| Card header | "{period}" and the period's Spent | 428-429 |
| Weekday letters (hidden from screen readers) | M T W T F S S | 3272, 433 |
| Cell text | the day number; "{d Mon}" on the first cell and on every 1st | 1618 |
| Cell spoken, past | "{d Mon}, ₹X spent" / "{d Mon}, nothing spent" | 3266 |
| Cell spoken, future (disabled) | "{d Mon}, not yet" | 3258 |
| Line below, nothing selected | "Tap a day to see what was spent." | 3273 |
| Line below, selected | "{d Mon}: ₹X spent" / "{d Mon}: nothing spent" | 3273 |
| Table toggle | "View as table" / "Hide the table" | 3235, ND4-7 |
| Table columns | "Day"; "Spent" | 3236, 2868 |

A tap selects the day and prints the line (3267, 3273; P1-23). The line is a polite status. When the day's figure is not zero, the line is also a button that opens `DrillList` for that day (ND4-6). Future cells: `sunken` with `n500` text, at least 3:1 contrast (doc 19; if the token audit fails a pair, use `n600`, as line 2257).

Absent, held for G-30: period chips (989-995), net cash flow (3338), stat tiles (3353-3354), trend (3370), breakdown rows (3374), month strips (3373). The two seam slots render nothing. Also absent: review banner (3341), PDF (3375), closing note (3376).

### 5.4 R-02 Where it goes · Task 18

`scr_r02` 3381-3410.

| Element | Text | Source |
|---|---|---|
| Chips, months with data, newest first | "This month" (first, always), then "{Mon YYYY}" | 3391-3393 |
| Chip group label | "Period" | 265 |
| Hero label | "Top three categories in {period}" | 3397 |
| Hero value | "{pct}", or "—" when there is no top-three figure; tap → panel | 3397 |
| Hero note | "{names} make up ₹X of ₹Y categorised spending." (names joined by ", ") | 3397 |
| Hero note with balance fixes | "… categorised spending (₹S spent in all, with ₹C found by a balance check)." | 3397 |
| Hero note, one category only | NC4-28 | NC4-28 |
| Hero note, no rows | "Nothing recorded yet." | 3397 |
| Hero note, rows but no percentages | NC4-4 | NC4-4 |
| Empty banner title | "No spending in this period" | 3399 |
| Empty banner body; action | "Pick another month above, or record something to start the breakdown."; "Record something" | 3399 |
| Section; aside | "Every category"; "to day {n}" (current) or "full month" (past) | 3400 |
| Bars | as §5.3, including NC4-4, NC4-5 and NC4-8 | 3400 |
| Section and rows | "Must-pay and flexible" with the four rows of §5.3 | 3401-3405 |
| Footer note | "Shares are of categorised spending. Anything found by a balance check is shown hatched and left out of the percentages." | 3407 |

A chip replaces the month in place (3390). The Revised chip shows under the hero for a past month. With no category row, the "Every category" section is absent (ND4-10); the must-pay rows stay (3401).

### 5.5 Must-pay and Flexible pages · Task 18

`scr_split` 4025-4033. Two pages. No stacked bar, no toggle.

| Element | Text | Source |
|---|---|---|
| Hero label | "Must-pay in {period}" / "Flexible in {period}" | 4030 |
| Must-pay note | NC4-11 | 4030, OQ4-2 |
| Flexible note | NC4-12 | 4030, OQ4-3 |
| Section | "Categories" | 4031 |
| Bar sub → `CategoryReport` | "{pct} of all spending" | 4031 |
| No category in the group | NC4-13 | NC4-13 |
| Caption | NC4-8 | NC4-8 |

Bars are `acc600` with no aside and no hatch (4031, 4301). The percent is the share of categorised spending, the same number as on Overview. With no percentages, the sub is empty and NC4-4 shows once.

### 5.6 S-32 Category screen · Task 19

`scr_category` 3533-3557. No payee level (G-53). No limit section (3546, PL4-2).

| Element | Text | Source |
|---|---|---|
| Hero label | "{category} in {period}" | 3544 |
| Hero value | the category's figure; may be negative | 3544 |
| Hero note | none (PL4-4, PC4-12) | — |
| Negative category | NC4-5 | P1-43 |
| Column label | "Aug" (month of the period start) | 3549 |
| Column top | the full amount, only when it fits; never "k" | 3549, FX-13 |
| Column spoken | NC4-27 | NC4-27 |
| Caption | NC4-10 | NC4-10 |
| Table toggle and columns | "View as table" / "Hide the table"; "Month"; "Spent" | 3235, 3236, 2868 |
| List title | "1 transaction" / "{n} transactions" | 3554 |
| Rows | built `TransactionRow` (PC4-13) | 3554 |
| No rows | NC4-14 | NC4-14 |
| More pages | NC4-16 | NC4-16 |

- Columns: up to six months that hold history, **ending at the current month**, whatever month is shown (3541, 1347). This differs from plan Task 8 (MT4-7).
- Column fill `acc600`. The current month is `acc100` (3550) with a 1 dp `acc600` border (ND4-9). The shown month has a weight-600 label and `accessibilityState.selected`.
- A column tap opens that month as a new screen, as the prototype does (3551). Back returns to the previous month, then to the origin (PC4-19).
- The Revised chip shows under the hero for a past month.

### 5.7 Drill list · Task 20 (ND4-5)

The prototype has no such screen. It reuses the list summary line (4389) and the built rows.

| Element | Text | Source |
|---|---|---|
| Header title from a summary row | "Money received" / "Money spent" | 3345, 3346 |
| Header title from a day or a panel line | "{d Mon}" or the category name | 1618, 3544 |
| Sentence | NC4-15 | NC4-15 |
| Total line, spending | "{n} transaction(s) · ₹X spent", plus " (net of ₹Y came back)" when Y is not zero | 4389, P1-14 |
| Total line, received | "{n} transaction(s) · ₹X in" | 4389 |
| Day headers and rows | as S-07 (built) | 4355-4359 |
| Empty | "No transactions in this period yet."; "Record something" | 4392-4393 |
| More pages | NC4-16 | NC4-16 |

The total line is a polite live region. The count and the came-back sum need a source in the service (MT4-1).

### 5.8 Explanation panels (C-30) · Tasks 11, 17, 18 (ND4-3)

One bottom sheet: title · definition (`body` `n600`, line 578) · key-value box (`sunken`, radius `md`, 581-590) with the total row last at weight 600 (2472) · "Period" row · data-state line. A line with a drill is a button with a chevron. A line without one is plain text.

| Panel | Title | Definition | Lines; total | Source |
|---|---|---|---|---|
| Spent but not recorded | "Spent but not recorded" (3348) | NC4-17 | one per balance check: NC4-18, its amount; a check with no date reads "Balance fix" (2867). Total "Spent but not recorded". No drill (T-69). | 3348, doc 08 §9 |
| Received but not recorded | "Received but not recorded" (3349) | NC4-19 | as above; total "Received but not recorded" | 3349 |
| Kept (also Kept %) | "Kept" (3347) | NC4-20 | "Money received" (drill), "Money spent" (drill), NC4-21 percent; total "Kept" | 3345-3347 |
| Top three | "Top three categories" (3397) | NC4-23 | three categories (each drills), total NC4-24; percent row NC4-25 | 3397 |

| Shared element | Text | Source |
|---|---|---|
| Period row key | NC4-29 | NC4-29 |
| Data state, normal | NC4-26 | NC4-26 |
| Kept, no income | NC4-22 (percent row reads "—") | NC4-22 |
| Kept above 100 % | "Money came back, so spending is lower than what you paid out" | 3347 |
| Top three, no figure | NC4-4 | NC4-4 |

### 5.9 About and "What this cannot do" · Task 21

`scr_about` 3909-3918; `scr_limitations` 4269-4280. Settings gains "About" in the App group (3683).

| Element | Text | Source |
|---|---|---|
| Settings row; sub | "About"; "Version 1.0 · offline only" | 3683 |
| Intro | "A manual, offline money tracker. You record what you spend; it reads the numbers back to you honestly." | 3911 |
| Section | "Principles" | 3913 |
| Row | "No bank connection" / "Nothing leaves this device" | 3913 |
| Row | "No advice" / "It reports what happened, it never tells you what to do" | 3913 |
| Row | "No judgement" / "A high month is described, not scolded" | 3913 |
| Row | "Honest about gaps" / "If the record is thin, comparisons stay hidden" | 3913 |
| Button | "What this cannot do" | 3914 |
| Version note | NC4-30 | 3915 |
| List intro; section | "What this app cannot do. Stated here rather than discovered later."; "Known limits" | 4271-4272 |
| Limit 1 | "One currency" / "Rupees only" | 4273 |
| Limit 2 | "Money sent somewhere untracked is never valued" / "It is recorded at what you put in, not what it is worth now" | 4274 |
| Limit 3 | "Comparisons need three good months" / "Before that you get facts, not comparisons" | 4276 |
| Limit 4 (under 24 complete months) | "No seasons or year-on-year yet" / NC4-31 | 4277 |
| Limit 5 | "App lock is not encryption" / "It keeps people out of the app, not out of the file. The app cannot recover access." | 4278; doc 11 S-19 row 6 |
| Limit 6 | "A private balance is hidden on screen only" / "It still counts in every total. Turn the account's private switch, or Hide all, off to see the value again. Backups and CSV files hold the exact values." | doc 11 S-19 row 7 (D-05a, D-05d) |
| Limit 7 | "Completeness depends on you" / "Which is exactly what the balance check is for" | 4280 |

Seven rows. The loan row (4275) is hidden (D-03c). Rows are plain text, not buttons (P2-08).

### 5.10 Category month figures in Settings · Task 22

| Element | Text | Source |
|---|---|---|
| List row, right side, spending category | this month's Spent | 3817 |
| List row, income category | nothing | 3817 |
| Row spoken | NC4-32 | NC4-32 |
| Editor section; row → `CategoryReport` | "This month"; "Spent" | 4121 |

No "A typical month" row (4121, PL4-4). The section title is "This month" even with a custom start day.

## 6. Screen states

Loading for every screen with a read: nothing for 300 ms, then a skeleton in the shape of the final layout (doc 18 §4), spoken label "Loading" (built). Error: the message below with a "Retry" button (built). Never a zero in place of an unknown value.

| Screen | First use | Empty (history, none here) | Partial | Error |
|---|---|---|---|---|
| Home | "₹0", NC4-1, first-use card (165) | "₹0" and the comparison line | NC4-1 | "Home could not be loaded." (BD-54) |
| Hub | intro, "fill in" banner (3152), row "₹0 spent so far" (3137) | row "₹0 spent so far" | — (facts only) | "This could not be loaded. Try again." |
| Overview | hero "₹0", note (3336), empty banner (3357), calendar | same | "No income recorded" (3347); NC4-1 | same |
| Where it goes | "—", "Nothing recorded yet." (3397), banner (3399) | banner (3399) | works from day one; NC4-4 | same |
| Split page | NC4-13 | NC4-13 | NC4-4 | same |
| Category | "₹0", "0 transactions", NC4-14 | same | — | same |
| Drill list | "No transactions in this period yet." (4392) | same | — | same |
| Panel | cannot open with no figure | — | NC4-22 or NC4-4 | same, inside the sheet |
| About | static | — | — | none (no read) |
| Limitations | row 4 shows | — | — | same |
| Category list and editor | built states; amount "₹0" | — | — | built |

The built Home loading and error states stay (Phase 2 brief S-01). On a failed reload of a report screen, show Error; do not keep a stale figure.

## 7. Conflicts, questions and notes

### 7.1 Source conflicts (PC4)

| ID | Conflict | Lines | Brief follows |
|---|---|---|---|
| PC4-1 | (6) Doc 08 §3 stacked bar and toggle | 3401-3406, 4025-4033 | Two pages (Q-11, D-29) |
| PC4-2 | (7) Must-pay by row (doc 06 M-08) or by category; note says "on any transaction" | 3288-3289, 4027, 4030 | Category flag (PL4-7); note NC4-11 |
| PC4-3 | (8) Spec shows the reliability line only when not Reliable | 118-123 | Prototype, behind G-40 |
| PC4-4 | (9) Doc 07 "Just starting" wording | 1839 | Prototype |
| PC4-5 | (10) Doc 09 routes "Check a balance" to the check sheet | 1855 | Accounts |
| PC4-6 | (11) "Once you've used this another month" (doc 08, doc 18) and the typical count (4579) | 4579 | FX-34: NC4-1 |
| PC4-7 | (13) Doc 18 "Past figures updated" | — | BD-18 |
| PC4-8 | (16, 17) Monthly review card and PDF | 3341, 3375 | Not built (P1; BD-06) |
| PC4-9 | (19) Doc 06 "You spent ₹X more than came in" | 3347 | Signed Kept |
| PC4-10 | (21) Month chips are hard-coded | 3391 | Months with data |
| PC4-11 | Doc 18 §2 first-use lines for the hub, This month and Where it goes | 3152, 3357, 3399 | Prototype |
| PC4-12 | "Not enough history to compare yet." would be false with long history, because Phase 4 computes no typical | 3544 | No note |
| PC4-13 | Category rows unsigned | 3554 | D-13: built rows |
| PC4-14 | The prototype labels "Not recorded" "Flexible"; it is in neither group | 3360, 3289 | No aside |
| PC4-15 | Plan Task 17 opens the drill on a day tap | 3267, 3273 | Prototype and P1-23: select, then the line opens it |
| PC4-16 | Plan Task 17 spoken label uses a colon | 3266 | Prototype comma |
| PC4-17 | Seasons row mentions trends that P0 does not draw | 4277 | NC4-31 |
| PC4-18 | Prototype private-balance row names Accounts as a reveal | 4279 | Doc 11 S-19 (D-05a) |
| PC4-19 | Plan Task 19 replaces the params on a column tap | 3551 | Prototype: push |
| PC4-20 | Plan Task 8 ends the six columns at the shown month | 3541 | Prototype: the current month |

Spec conflicts 20 (hub note, 3166) and 1-5, 12, 14, 15, 18, 22 need no UI choice beyond §5.

### 7.2 Held for owner

No trigger, threshold or copy is written for these.

| Gap | Slot | State in this brief |
|---|---|---|
| G-30 | Overview period chips, net hero, stat tiles, trend, breakdown rows, month strips | held for owner; empty seams |
| G-38 | Home insight card; onboarding step-3 banner | held for owner; not built |
| G-40 | Home reliability line and prompt; hub banner or note | held for owner: the triggers. The three state lines are prototype strings behind `RELIABILITY_RULE = null`. |

The plan's four "Awaiting owner" defaults (PL4-4, PL4-7, PL4-8, PL4-9) are used as planned. This brief does not decide them.

### 7.3 Open questions (OQ4)

| ID | Question | Recommended default | Why |
|---|---|---|---|
| OQ4-1 | Percent format. Line 1317 and doc 13 §9 show one decimal below 10 %. PL4-8 and plan Task 10 use whole percents. | Whole percents; a non-zero share that rounds to 0 reads "under 1%" (NC4-6). Record the departure in design doc 32. | Shown shares must add to 100 (T-35, INV-09). Mixed precision cannot promise that. **This departs from the source order, so G4 must accept it explicitly.** The other choice (prototype format) changes plan Tasks 2 and 10. |
| OQ4-2 | The must-pay note says "on any transaction" (4030). Under PL4-7 that changes nothing. | NC4-11 | The app must not state a control that does not work. Revisit with Awaiting owner 5. |
| OQ4-3 | The Flexible note says "Limits only apply here" (4030). Limits arrive in Phase 5. | NC4-12; restore the sentence in Phase 5 | It names a feature that does not exist yet. |
| OQ4-4 | About: seasons row trends clause (4277), and "Comparisons need three good months" (4276) while no three-month comparison exists. | NC4-31; keep the comparisons row | The first is false today. The second stays true: no typical comparison shows before three months. |
| OQ4-5 | D-13 says every money row has a sign. The prototype report totals have none. | Aggregates unsigned, except "Kept" and negative values; transaction rows signed | A total is not a money movement. Built day totals do the same. |
| OQ4-6 | Visible chart captions (doc 13 §6, doc 19 §8); the prototype draws none. | Visible, `caption` `n600` | Spec requirement, additive. The other choice is screen-reader only. |
| OQ4-7 | 48 dp calendar cells cannot fit 7 columns below 360 dp. | Keep 7 columns and shrink below 360 dp | BD-54 accepted this for the date calendar. |
| OQ4-8 | A day where more came back than was spent reads "−₹500 spent" (3266). | Keep | Prototype form; new wording is not required. |

### 7.4 Not built in Phase 4

Loans (D-03c); Plan tab and hub, Left to spend, limits (PL4-1 to PL4-3); typical comparisons, "A typical month", the closing note (PL4-4); insight cards (G-38); reliability triggers (G-40); multi-month Overview and trends (G-30); payee screen (Q-11); What changed, Regular bills, Drifting, Seasons; PDF (BD-06); "Past figures updated" toast; Home "?" button (109).

### 7.5 Items for the main thread (MT4, no owner needed)

| ID | Item |
|---|---|
| MT4-1 | `MetricResult` and `TransactionPage` carry no row count and no came-back sum. §5.6 and §5.7 need both from the service (Tasks 8, 19, 20). No view may add them. |
| MT4-2 | `OverviewReport.daily` and `CategoryReport.months` have no ratio. Add domain `widthRatios` to both (Task 8), or Tasks 17 and 19 would divide money in a view. |
| MT4-3 | `formatMoneyRow(x, 'none')` drops the minus of a negative value. Plan Tasks 5 and 15-22 must pass `'−'` for negatives. |
| MT4-4 | Plan Task 17: a day tap selects; the line opens the drill (PC4-15). The spoken label uses a comma (PC4-16). |
| MT4-5 | The plan cites line 1846 for the "ok" reliability line; the string is at 1848. |
| MT4-6 | FX-35 names the Seasons screen (4246). Phase 4 has no "so far" bar; §5.6 covers the current-month column. |
| MT4-7 | Plan Task 8 tests "six entries ending with `m`". The prototype ends at the current month and skips months before the first entry (3541, 1347). |
| MT4-8 | Plan Task 19: a column tap pushes (PC4-19). |

## 8. Gate G4 batch

"NEW" = no prototype string. A line number beside it names the pattern or the string it changes.

| ID | String or layout | Source |
|---|---|---|
| NC4-1 | "Keep recording — a comparison with last month starts after {n} more complete month of recording" (n = 1) / "… {n} more complete months of recording" (n = 2) | NEW (changes 4579; FX-34) |
| NC4-2 | "The same as last month by day {n}" | NEW (pattern 4584) |
| NC4-3 | "Spent this month, ₹X. {comparison line}. Opens the month." (no middle part when there is no line) | NEW (pattern 4668) |
| NC4-4 | "Percentages are not shown, because categorised spending in this period is ₹0 or less." | NEW |
| NC4-5 | "More came back here than was spent in this period." | NEW (P1-43) |
| NC4-6 | "under 1% of spending" / "under 1% of all spending" | NEW (changes 3360, 4031; OQ4-1) |
| NC4-7 | "The categories that take the biggest share" | NEW |
| NC4-8 | "Compare categories to see where the money went." | NEW |
| NC4-9 | "See which days cost the most." | NEW |
| NC4-10 | "Compare this category month by month." | NEW |
| NC4-11 | "The things you would struggle to skip. You can change what counts as must-pay for each category in Settings." | NEW (changes 4030) |
| NC4-12 | "What you choose month to month." | 4030, cut |
| NC4-13 | "Nothing in this group in {period}." | NEW |
| NC4-14 | "Nothing recorded under {category} in {period}." | NEW |
| NC4-15 | "The entries that add up to this figure: {period}." | NEW |
| NC4-16 | "Load more" | NEW |
| NC4-17 | "Money left an account without an entry for it. A balance check found the gap, so there are no entries to list." | NEW |
| NC4-18 | "Found on {date}" | NEW (doc 08 §9) |
| NC4-19 | "An account held more money than was recorded. A balance check added it, so there are no entries to list." | NEW |
| NC4-20 | "Money received minus money spent. The percentage is that amount out of the money received." | NEW |
| NC4-21 | "Out of money received" | NEW |
| NC4-22 | "No income recorded, so there is no percentage." | NEW (3347) |
| NC4-23 | "Your three biggest categories, out of categorised spending." | NEW |
| NC4-24 | "Categorised spending" | NEW (words of 3397) |
| NC4-25 | "Share of the top three" | NEW |
| NC4-26 | "An exact figure from your entries and balance checks." | NEW |
| NC4-27 | "{Month YYYY}: ₹X" (column spoken label) | NEW (pattern 3273) |
| NC4-28 | "{name} makes up ₹X of ₹Y categorised spending." | NEW (changes 3397) |
| NC4-29 | "Period" (panel row key) | NEW (word of 265) |
| NC4-30 | "Version 1.0 · Built for Android" | 3915, "Data format 3" cut (schema is v1) |
| NC4-31 | "That needs 24 complete months — {n} to go." | 4277, cut |
| NC4-32 | "{name}, {Must-pay or Flexible}, ₹X spent this month"; a repeating category adds ", repeats" after Must-pay or Flexible (amended 2026-12-27, P4-T22 review: it was spoken before, WCAG 1.3.1) | NEW (pattern 4668) |
| ND4-1 | "Where it goes" link row under "Every category" (PL4-6, FX-15) | NEW layout |
| ND4-2 | "Revised" chip under the hero note; tap shows the note inline; past periods only | NEW layout |
| ND4-3 | Explanation panel on the bottom sheet | NEW (pattern 577-590) |
| ND4-4 | Summary and must-pay rows are buttons with chevrons (prototype rows 3345-3367 have no action except the split rows) | NEW behaviour |
| ND4-5 | Drill list screen: sentence, total line, day-grouped rows, "Load more" | NEW layout |
| ND4-6 | Selected-day line is a button to the drill list | NEW behaviour |
| ND4-7 | "View as table" on the calendar and columns; the bar list is its own table | NEW (pattern 3235) |
| ND4-8 | Calendar at 360 dp: the card reaches 12 dp from the screen edge with no inner side padding, so seven cells are 48 dp; narrower phones shrink (OQ4-7) | NEW layout |
| ND4-9 | Month columns: six touching 48 dp hit areas with inset bars; horizontal scroll when they do not fit; current month bordered; shown month bold | NEW layout |
| ND4-10 | "Every category" section absent when it has no bar (Where it goes) | NEW behaviour |
| ND4-11 | Category screen with no typical note and no limit section | NEW layout |

## 9. Gate G4 decision

- **2026-12-27, main thread, under the owner's overnight authorisation (PL4-13).** Approved: NC4-1 to NC4-32 and ND4-1 to ND4-11 as written, and every OQ4 recommended default (OQ4-1 whole percents with "under 1%", a departure from prototype 1317 and doc 13 §9; OQ4-2/3 notes reworded or cut; OQ4-4; OQ4-5 aggregates unsigned except Kept and negatives; OQ4-6 visible chart captions; OQ4-7; OQ4-8).
- Checked: NC4-11's Settings claim holds (the category editor sets Must-pay / Flexible).
- The MT4 items are applied to the plan tasks they name (plan "G4 notes"). The owner reviews this batch on waking (PROGRESS "REVIEW WHEN AWAKE").
