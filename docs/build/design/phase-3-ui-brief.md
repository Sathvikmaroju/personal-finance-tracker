# Phase 3 UI design brief addendum (decide phase, plan Task 4)

Status: draft for the Task 4 review (a reviewer greps every cited line). Written 2026-12-26 on branch `feat/app-build`. `docs/build/PROGRESS.md` ("Awaiting owner") records that the owner approved the Phase 3 copy batch in advance and reads this file later.

This addendum adds Phase 3 screens to `phase-2-ui-brief.md` ("the Phase 2 brief"). It decides no style, palette, font or layout. The prototype is the aesthetic authority (D-29). Screen tasks (15, 19, 20, 22-26) read both files. Where this file is silent, the Phase 2 brief applies.

Prototype = `docs/design/prototype/Personal Finance App.dc.html`. A bare number is a line in that file. Decision IDs are from `docs/design/32_Decisions_Log.md`. "Plan" is `docs/build/plans/phase-3.md`.

## 0. Contents

1. Method and skill record
2. Rules Phase 3 adds
3. Components and glyphs
4. Routes and entry points
5. Screens and sheets
6. Error messages
7. Conflicts, gaps, new copy, new design, not built
8. Owner batch

IDs: **PC3** prototype-versus-spec conflict, **NC3** new copy, **ND3** new layout, **OQ3** owner question, **MT3b** item for the main thread.

## 1. Method and skill record

The `ui-ux-pro-max` skill ran in decide phase (searches: error validation, destructive action and undo, React Native bottom sheet). Its output is advice. The prototype wins where they differ.

| Skill advice | Treatment |
|---|---|
| Error beside the field, announced with role `alert` | Adopted. It matches Phase 2 brief §2.6. |
| Move focus to an error summary | Not adopted. Each sheet has one input, so the inline line is enough. |
| Keep the keyboard off the sheet content (`KeyboardAvoidingView`) | Adopted as an engineering rule. Check the RN 0.88 docs first. |
| Confirm an irreversible action | Not needed here. The balance fix and the refund both offer Undo (D-02, BD-58). |
| Show a brief success message | Already the prototype toast (969-973). |

## 2. Rules Phase 3 adds

All Phase 2 brief §2 rules apply: tokens, spacing, motion, accessibility, copy tone, money display, tests.

| Rule | Build |
|---|---|
| Sheet order for balance check and refund | Figure box, input, status box, actions (745-766; C-18, C-34). |
| Figure box | `sunken`, radius `md`, padding 16. Label `caption` `n600`; value `figureLg` (749 is 28 sp, snapped up). |
| Sheet input | One `TextInput`, min height 52, `title` size, system decimal keyboard (753, 2981, 4550). Not the add-sheet keypad. |
| Status box | `posBg`/`pos`, `attBg`/`att` or `critBg`/`crit` (2988, 4558). Polite live region (756). The words carry the meaning, not the colour. |
| Disabled first action | `sunken` fill, `n500` text, the reason is the label (2971, 4560). |
| Amounts | `formatMoneyRow(x, 'none')` in figures, lines, buttons and toasts (prototype `money()` drops `.00`, 1293). Balances use `formatBalance`, so overdrawn and in-credit read correctly. Exception: the check sheet figure (§5.1). |
| Masking | D-05c: corrections, money back and moves stay visible. An account's own balance is masked. See §5.1 for the check sheet. |
| Undo | No timer (D-02). Toast Undo for a refund and a balance **fix**. A matched check offers none (3005). |
| Dirty close | The check and refund sheets close silently (2322-2329 checks the add sheet only). G-43 is not touched (PC3-6). |

## 3. Components and glyphs

| Doc 12 | Build | Task | Prototype |
|---|---|---|---|
| C-18 Balance-check sheet | `BalanceCheckSheet` on `BottomSheet`, `TextField`, `Button` | 19 | 745-767, 2962-3006 |
| C-34 Refund sheet | `MoneyBackSheet` on the same parts plus two field rows and `DateSheet` | 15 | 4539-4569 |
| C-10 refunded badge | Text pill on `TransactionRow` (ND3-4) | 24 | none |
| C-11 Account row | "checked" suffix (3691) | 22 | 3691 |
| C-19 Bottom sheet | Label sheet text field; Settings account chooser | 20, 23 | 564-575, 721-743 |

No new glyph. A money-back row uses the built `back` icon (4318, 1373). A correction row uses the `not_recorded` icon (BD-45). A "Somewhere else" row uses the built `move` icon (BD-12). The sheets use no icon.

## 4. Routes and entry points

One new route: `Outside` in the Home stack, header "Somewhere else" (3106). The main thread registers it (Task 25). The check, refund and chooser surfaces are sheets, not routes. Opening any sheet clears the Undo toast (FX-03).

| Entry point | Opens |
|---|---|
| Account detail "Check this balance" (3805) | Balance-check sheet |
| Settings "Balance check" | Account chooser, then the balance-check sheet |
| Account editor, under the locked starting balance | Balance-check sheet |
| Transaction detail "Mark money came back" / "More of it came back" (4436) | Refund sheet |
| Accounts row "Money put somewhere untracked" (3702) | `Outside` |
| `Outside` button "Put money somewhere untracked" (3964) | Add sheet, Moved, To = Outside |

## 5. Screens and sheets

### 5.1 S-14 Balance-check sheet · Task 19

Template 745-767; `balanceVals` 2962-2991; `recordCheck` 2992-3006.

| Element | Text | Source |
|---|---|---|
| Title | "Check {account}" | 2484 |
| Figure label | "App thinks you have" / "App thinks you owe" | 2980 |
| Figure value | The plain row amount (`formatMoneyRow(x, 'none')`), e.g. "₹3,000". An owed account never reads "owed ₹3,000" here: the label already says "owe". Only a card in credit ("₹X in credit") and an overdrawn asset ("−₹X") use the `formatBalance` form. | 2982 |
| Figure label, card in credit | "App thinks the card has" with "₹X in credit" | NC3-1 |
| Input label (visible) | "What is actually there" / "What you actually owe" | 2981 |
| Placeholder; accessible label | "Count it and type the amount"; "Actual amount counted" | 2981 |
| Hint under the input, card in credit only | "If the card still shows credit, close this sheet. A credit amount cannot be entered yet." | NC3-2, OQ3-2 |

States, by the typed value:

| State | Status line | Status body | Actions |
|---|---|---|---|
| Empty or not readable | none | none | "Enter what you counted", disabled (2971) |
| Matched | "That matches exactly" (2984), `pos` | "Your record is keeping up with reality." (2985) | "Mark as checked" (NC3-3) |
| Asset, less | "₹X less than expected" (2984), `att` | "Most likely some spending never got recorded. I can log it as “Not recorded” so your balance is true again — it shows as its own line, never inside a category." (2986) | "Record ₹X of spending I missed" (2975); "Not now — I will look for it" (2976) |
| Asset, more | "₹X more than expected" (2984), `att` | "More money is here than recorded. I can log it as “Not recorded” money in, so your balance is true again." (2987) | "Record ₹X I forgot to add" (2975); "Not now — I will look for it" |
| Owed, owes more | "₹X more owed than recorded" (2984), `att` | Same body as asset less (2986) | "Record ₹X of spending I missed"; "Not now — I will look for it" |
| Owed, owes less | "You owe ₹X less than recorded" (NC3-4) | NC3-5 | "Record ₹X less owed" (NC3-6); "Not now — I will look for it" |

- The loan body in 2986 is not built (D-03c).
- An asset accepts a leading minus, so an overdrawn balance can be typed (P1-36). The keyboard must offer a minus key on Android: check this in the RN docs and on the phone. An owed account does not accept a minus (plan Task 19).
- "Not now" closes and writes nothing (T-67).
- Toasts: "{account} matched" without Undo; "Recorded ₹X" with Undo (3005).
- `stale_write` shows its message inline, then the sheet reads the figure again. The typed text stays.
- A failed read on open shows "This could not be loaded. Try again." (BD-54).

**Masked account** (private, or Hide all on). D-05a allows a reveal only by switching off, and the prototype draws no masked sheet. So the sheet shows the figure label, "₹•••••" (spoken "Amount hidden"), the message NC3-7, and no input and no action (ND3-9, OQ3-3). The model checks masking first. "Undo this fix" still works.

Accessibility: the status box announces the line and body once per change. The input keeps focus while the box changes. Actions are buttons at least 48 dp high.

### 5.2 Account detail (S-12) · Task 22

Order: hero and note, "Check this balance", "Undo this fix", "Recent activity", then the Phase 2 buttons. An archived account shows neither new button (BD-48).

| Element | Text | Source |
|---|---|---|
| Note, never checked | "You have never checked this account against reality." | 3803 |
| Note, matched | "Last checked {date} — it matched." | 3803 |
| Note, fixed | "Last checked {date} — a gap of ₹X was recorded." | 3803 |
| Note, fix undone or deleted | "Last checked {date} — the gap was not recorded." | NC3-8 |
| Primary button | "Check this balance" | 3805 |
| Secondary button, only while the latest check is fixed | "Undo this fix" | NC3-9 (doc 30 P1-36, BD-58) |
| Toast after it | "Fix undone" (no Undo) | NC3-10 |

Date form: "16 Aug", with the year when it is not the current year (`formatDate`, not relative). The note is `caption` `n600` under the hero value. The gap stays visible on a private account (D-05c). `check_superseded` shows inline.

### 5.3 Accounts list (S-11) · Tasks 22, 25

- Asset row sub: "{Private · }{subtype} · checked {date}" or "… · never checked" (3691). It wraps to two lines and is never cut.
- Owed row sub: the subtype only (3700).
- New section after "What you owe", before "Add an account": heading "Somewhere else"; row "Money put somewhere untracked", sub "Investments, savings elsewhere", chevron, **no amount** (3702; EX-06, P1-34). It always shows, as in the prototype.
- The lending section and closing note (3701, 3704) stay unbuilt (D-03c).

### 5.4 "Somewhere else" screen · Task 25

Template source: `scr_outside`, 3952-3967.

| Element | Text | Source |
|---|---|---|
| Heading, no figure | "Put in, somewhere untracked" | 3956, without the total (ND3-6) |
| Note under it | "What you put in, not what it is worth now. This app never values anything." | NC3-11 (3956 cut before "and this figure joins no total") |
| Section title | the label, or "Untitled" | 3958, 1862 |
| Section aside | "₹X put in" or "fully withdrawn" | 3958 |
| Row title | "Put in" / "Taken back out" | 3960 |
| Row icon | the built `move` arrow | BD-12 |
| Row sub; right side | "Moved · {date} · {tracked account}"; the amount, chevron | 3960-3961, BD-12 |
| Button | "Put money somewhere untracked" | 3964 |
| Closing note | "Money sent here is never spending and never income. Taking it back out is not income either." | 3965 |
| Empty | "Nothing has been put somewhere untracked yet." | NC3-12 |

- No total across labels anywhere (MT-5, EX-06).
- "Fully withdrawn" means net ≤ 0. Only the aside loses its amount. The rows keep theirs, because they are history (T-85).
- No account is in view here, so BD-12 applies in full (the exception to D-13): no sign, an arrow icon and the word "Moved". The prototype row (3960) has no icon and no "Moved".
- Section order: largest "put in" first, withdrawn labels last (1870).
- Empty state: heading, note, empty line, button, closing note.
- A row is a button with one spoken label: "{title}, Moved, ₹X, {date}, {account}".

### 5.5 Outside label sheet and the Moved pickers (S-03) · Task 20

| Element | Text | Source |
|---|---|---|
| Field row | "What for"; empty "Give it a label" | 2898 |
| Title | "What is it for?" | 2763 |
| Body | "Money sent somewhere untracked is recorded at what you put in. It is never valued and never counted as spending." | 2763; lending sentence dropped (D-03c) |
| Presets | "Mutual fund", "Savings elsewhere", "Something else" | 2762, BD-56 |
| Typed field: visible label; placeholder | "Your own label"; "Or type one, e.g. Gold scheme" | NC3-13, NC3-14 |
| Confirm button | "Use this label" | NC3-15 |
| Outside row in a picker | "Somewhere else (not tracked)", sub "Untracked" | 1054, 2608 |
| Picker titles | "Paid from" (From), "Into which account?" (To) | 2611 |

- Layout: the preset list, then the text field and button (771 pattern, ND3-5). The button is disabled while the text is blank. The field takes at most 40 characters (BD-56). It is filled when the current label is not a preset.
- A preset or the button sets the label and closes the sheet.
- The "What for" row shows when either side is Outside.
- Moved offers Outside in **From and To**, never on both sides at once (P1-34). Received never offers it.

**Label grouping rule (owner approval, OQ3-1).** Two labels are one group when they match after three steps: trim the ends, ignore letter case, and collapse inner spaces to one. The group shows the spelling of its newest entry, trimmed and collapsed. Entries with no label form the group "Untitled" (a typed "Untitled" joins it). So "Mutual fund" and " mutual  FUND " are one group. A spelling difference such as "Mutual funds" is a separate group. The prototype (1862) groups by the exact string; this default departs from it (PC3-13).

### 5.6 C-34 Refund sheet · Task 15

Opened from the detail action. `refundVals` 4539-4564, `recordBack` 4565-4569.

Order: figure box, amount input, "Into" row, "When" row, status box, actions.

| Element | Text | Source |
|---|---|---|
| Title | "Money came back" | 2486 |
| Figure label | "Original amount" / "Left on this purchase, after ₹X already back" | 4548 |
| Input label; placeholder; accessible label | "How much came back"; "Type the amount that came back"; "Amount that came back" | 4550 |
| Account row | "Into" and the account name | 2892 (ND3-1) |
| Account picker title | "Into which account?" | 2611 |
| No account to choose | "Add an account" in the row | 2886 |
| Date row; accessible label | "When"; "Date, {date}. Change" | 653, 2929 (ND3-1) |
| Date sheet | "When was it?", "Today", "Yesterday" | 2838, 2274 |
| Status line | "₹X back into {account}" | 4552 |
| Body, full remainder | "This reduces {category} spending in {period}. It is never counted as income." | 4557 |
| Body, part | "Part of it. ₹Y stays as {category} spending, and you can record more coming back later." | 4556 |
| Over the remainder (`crit`) | "That is more than the purchase" / "Money coming back can never exceed ₹X. Record the rest as money received instead." | 4552, 4554 |
| Actions | "Record ₹X came back" or disabled "Enter an amount"; "All of it — ₹X" | 4560-4561 |
| Toast, with Undo | "₹X came back from {payee or category}" | 4568 |

- `{account}` is the chosen account (D-23). `{period}` is the period of the chosen **date**: "Aug 2026" (1336), or the range when the month start day is not 1 (D-15).
- Default account: the purchase's account when active, else the first active asset (plan Task 15). Default date: today. No time field (PL-3).
- The earliest day is the purchase date (BD-03). Earlier days are disabled and read "not available" (2255). "Yesterday" is disabled when it is before the purchase. A tap on a day before the purchase shows `back_before_parent`, "Money back cannot be dated before the purchase". The prototype's "Choose today or an earlier date" (2259) is for future dates only.
- "All of it" uses the chosen account and date.
- A refused write shows its message inline and keeps the sheet open.
- Refunds stay visible on a private account (D-05c).

### 5.7 Transaction rows and detail · Task 24

List row:

| Row | Text | Source |
|---|---|---|
| Money back: title | the purchase's payee, else its category | 4566, 4568 |
| Money back: sub | "Came back · {category} · {account}" | 4311 |
| Correction: title; sub | "Not recorded"; "Not recorded · found by a balance check · {account}" | 4308, 4312 (built) |
| Purchase with refunds: badge | "Came back in full" / "Came back in part" | 4422 words; new place (ND3-4; C-10, P1-43) |

The badge sits on its own line under the sub: `caption`, `n600` on `sunken`, `radiusFull`. The row's spoken label ends with the badge words.

Detail: the refund rows, linked card and actions are built or follow Phase 2: "Came back in full" / "in part", "Still counted as spending" (4422-4423), "Money that came back" / "This came back from" (4432), "Mark money came back" / "More of it came back" (4436). The refund action is primary and "Edit" is secondary on a Spent row (4437). The action hides when nothing is left.

Correction explanation (T-69). Four rows in the Phase 2 row table (ND3-7), after "Into" or "Paid from". No list of transactions.

| Key | Value | Source |
|---|---|---|
| "Checked on" | the check date | NC3-16 |
| "App figure then" | the app's figure at that check (`formatBalance`) | NC3-17 |
| "You entered" | the figure the user typed (`formatBalance`) | NC3-18 |
| "Counts as" (owed-less only) | "Not spending or money received" | NC3-19 (D-18a) |

- The two figures are the check as made. An amount edit changes the correction, not these figures (EX-05).
- On a private account, or with Hide all, both figures show "₹•••••" (they are balances: D-05c, engineering doc 04 §11.1).
- A correction with no check, or a reverted one, shows none of these rows.
- No "Found by a balance check" note is stored (PL-2).

Editing: the kind chip of a correction reads "Balance fix" (2867). A money-back row and a correction row both show a read-only account row with no chevron: "Into" (2892) for money back, "Account" (2894) for a correction. Both keep their account (BD-54, C-33, `editRules.ts`, ND3-8, PC3-12, MT3b-1). The account for money back is chosen only in the refund sheet (D-23).

### 5.8 Settings and account editor · Task 23

| Element | Text | Source |
|---|---|---|
| Settings row in "Your money", after "Categories" | "Balance check" | NC3-20 (S-19, P2-02) |
| Row sub | "Compare an account with what is really there" | NC3-21 |
| Chooser sheet title | "Check which account?" | NC3-22 |
| Chooser rows | name, subtype sub, icon; no balance | 721-743 (ND3-2) |
| Chooser, no account | button "Add an account" | 3703 |

The chooser lists active user accounts only. A masked account is listed; its sheet shows the masked state (§5.1).

Account editor: under the `start_locked` notice, a secondary button "Check this balance" (3805, ND3-3; S-13 says the field is replaced by a link). An archived account shows no button (BD-48).

### 5.9 Archive (S-13) · Task 12

Banner, body, "Move it somewhere" and the disabled "Archiving needs a zero balance" are unchanged (4090-4091). The amount uses the formatter and masking as built.

The add sheet opens on Moved with both sides set. The sign of the balance decides the direction (P1-32):

| Balance | From | To |
|---|---|---|
| Below zero (card with debt, overdrawn account) | counter account | this account |
| Above zero (money in an account, card in credit) | this account | counter account |

The counter account is the first other active, non-system asset account in display order. With none, one side stays empty. The app does not archive on its own after the move (PC3-5).

## 6. Error messages

Text comes from `code/src/domain/errors.ts`. No message holds an amount, a name or a code.

| Rule | Message | Where | Review |
|---|---|---|---|
| `back_before_parent` | "Money back cannot be dated before the purchase" | refund sheet, edit sheet | Keep (NC3-23) |
| `parent_after_back` | now: "The date cannot be later than money that already came back" · proposed: "The date cannot be after the day money came back" | edit sheet | Change (NC3-24, OQ3-4): the current text compares a date with money |
| `check_superseded` (Task 7 adds it) | "A newer balance check replaced this one, so this fix cannot be undone" | account detail, toast | Keep (NC3-25) |
| `start_locked` | "The starting balance can only change before other entries exist. Use a balance check instead" | account editor, with the new button | Keep (NC3-26, queued) |
| `stale_write` | "This changed while you were looking at it. Nothing was saved. Try again." | sheets, toast | Keep (NC3-27, queued) |

Plan "Error rules": Task 3 lists the first two; Task 7 lists `check_superseded`; Task 6 adds none. Phase 3 also reuses built messages (`back_exceeds_parent`, `system_account`, `account_archived`, `archive_account_selected`, `undo_empty`, `not_found`, `account_required`). A broken check link uses `startup_check_failed`. `merge_kind_mismatch`, `merge_into_system` and `class_change` are still queued from Phase 2 and are not part of this batch.

## 7. Conflicts, gaps, copy and design notes

### 7.1 Prototype-versus-spec conflicts (PC3)

| ID | Conflict (plan number) | Prototype lines | Brief follows |
|---|---|---|---|
| PC3-1 | (2) The prototype gives "owes less" the income wording and counts it as money in; D-18a and P1-36 do not | 2975, 2984, 2987, 2999 | D-18a: NC3-4 to NC3-6 |
| PC3-2 | (3) "Great — mark as checked" congratulates | 2973 | Doc 30 P1-36 and P2-11: "Mark as checked" |
| PC3-3 | (7) Spec "Paid ₹X toward your card" (F-05) and "Took out ₹5,000 cash" (T-19) | 2180-2182 | Prototype: "Moved ₹X from A to B", as built |
| PC3-4 | (8) Spec "fully refunded", "₹0 left to refund", "This also deletes 1 refund" (T-07, T-08, T-32) | 4422, 4436, 2513-2520 | Prototype: "Came back in full", action hidden, built delete sheet |
| PC3-5 | (9) T-81 "Move the remaining ₹5,000 to…" and F-24 auto-archive | 4090 | Prototype banner, no auto-archive; direction per P1-32 |
| PC3-6 | C-19 warns on closing with unsaved input | 2322-2329 | Prototype: only the add sheet warns |
| PC3-7 | F-06 pre-fills the full amount | 4550, 4561 | Prototype: empty field plus "All of it" |
| PC3-8 | S-14, F-10 and doc 18 §6 word the check differently ("Fix it / Skip", "Checked on", "Not checked yet") | 2975-2976, 3803 | Prototype |
| PC3-9 | (4) Refund always to the original account, dated today | 4565-4568 | D-23, BD-03 |
| PC3-10 | (5) Cross-label total | 3702, 3954-3956 | EX-06, P1-34: none |
| PC3-11 | (6) Outside is not offered as a source | 2608 | P1-34: Moved From and To |
| PC3-12 | Editing money back or a correction opens an account picker | 2892, 2894 | BD-54: read-only account row |
| PC3-13 | Outside labels group by exact string | 1862 | Trim, ignore case, collapse spaces (OQ3-1, owner may choose exact) |

### 7.2 Gaps and owner questions

No G-xx gap is decided here. G-40 stays closed: no reliability sentence and no "Check a balance" prompt (121, 3151) until Phase 4. G-61 stays as built (no running balance).

| ID | Question | Built by default | Other choice |
|---|---|---|---|
| OQ3-1 | Outside label grouping rule (§5.5) | As stated | Exact spelling only (the prototype behaviour, 1862) |
| OQ3-2 | A card in credit whose statement still shows credit cannot be checked. Typing 0 or an owed amount records a gap. | **Recommended (plan default):** reported owed amount 0 or more, with hint NC3-2 | Accept a leading minus when the app figure is in credit; the hint becomes "If the card still shows credit, type it with a minus". This departs from prototype 2966, doc 30 P1-36 (leading minus for asset accounts only) and plan Tasks 4 and 19. |
| OQ3-3 | Balance check on a masked account | Blocked, NC3-7 (follows D-05a) | Show the figure inside the sheet |
| OQ3-4 | `parent_after_back` wording (§6) | Proposed text | Keep the current text |

### 7.3 Items for the main thread (no owner needed)

| ID | Item |
|---|---|
| MT3b-1 | Resolved: plan Deferred assigns Task 20 to lock the account row for corrections and money-back rows. |
| MT3b-2 | Plan Task 12 says "negative or owed" moves counter to account. A card in credit is owed with a positive balance, so this adds credit. Use the sign rule in §5.9. |
| MT3b-3 | The plan has no masking rule. Tasks 19 and 24 need tests for §5.1 and §5.7 masked states. |
| MT3b-4 | The editor shows `start_locked` as soon as the field is locked, not only after a save. Task 23 puts the button under that notice. |
| MT3b-5 | If NC3-24 is approved, change `errors.ts` (main thread file). |

### 7.4 New copy with no exact prototype line (NC3)

Listed once in §8 with the text. Basis: NC3-1, 2, 7, 12-15 pattern of 2980, 2763, 771; NC3-3 doc 30 P2-11; NC3-4 to 6 D-18a, P1-36, pattern of 2975 and 2987; NC3-8 to 10 pattern of 3803, P1-36, BD-58; NC3-11 cut of 3956; NC3-16 to 19 T-69, D-18a; NC3-20 to 22 S-19, P2-02; NC3-23 to 27 errors.

### 7.5 New design with no prototype layout (ND3)

All use existing patterns and tokens (BD-52). Listed in §8.

### 7.6 Not built in Phase 3

Loans and lending (2978, 2986, 2997, 3701, 3704); reliability banner and Home prompt (G-40); balance-check nudge setting (3889); "Revised" chip, monthly-review note and negative-category note (P1-43, BD-18; Phase 4); "Mark as a one-off" and split (4438-4439); any Outside total; the "Moving your own money isn't spending" line (F-05; no prototype line).

## 8. Owner batch

### Copy

| ID | Text | Where |
|---|---|---|
| NC3-1 | "App thinks the card has" (figure "₹X in credit") | check sheet, card in credit |
| NC3-2 | "If the card still shows credit, close this sheet. A credit amount cannot be entered yet." | check sheet hint |
| NC3-3 | "Mark as checked" (already decided: doc 30 P1-36, P2-11; not an owner question) | check sheet, matched |
| NC3-4 | "You owe ₹X less than recorded" | check sheet status line |
| NC3-5 | "I can log it as “Not recorded” so what you owe is true again. It does not count as spending or money received." | check sheet status body |
| NC3-6 | "Record ₹X less owed" | check sheet action |
| NC3-7 | "This balance is hidden. Turn off private or Hide all to check it." | check sheet, masked |
| NC3-8 | "Last checked {date} — the gap was not recorded." | account detail note |
| NC3-9 | "Undo this fix" (already decided: doc 30 P1-36, BD-58; not an owner question) | account detail button |
| NC3-10 | "Fix undone" | toast |
| NC3-11 | "What you put in, not what it is worth now. This app never values anything." | Somewhere else, note |
| NC3-12 | "Nothing has been put somewhere untracked yet." | Somewhere else, empty |
| NC3-13 | "Your own label" | label sheet field label |
| NC3-14 | "Or type one, e.g. Gold scheme" | label sheet placeholder |
| NC3-15 | "Use this label" | label sheet button |
| NC3-16 | "Checked on" | correction detail |
| NC3-17 | "App figure then" | correction detail |
| NC3-18 | "You entered" | correction detail |
| NC3-19 | "Counts as" / "Not spending or money received" | correction detail, owed-less |
| NC3-20 | "Balance check" | Settings row |
| NC3-21 | "Compare an account with what is really there" | Settings row sub |
| NC3-22 | "Check which account?" | chooser sheet title |
| NC3-23 | "Money back cannot be dated before the purchase" | error |
| NC3-24 | "The date cannot be after the day money came back" | error (replaces the current text) |
| NC3-25 | "A newer balance check replaced this one, so this fix cannot be undone" | error |
| NC3-26 | "The starting balance can only change before other entries exist. Use a balance check instead" | error (queued) |
| NC3-27 | "This changed while you were looking at it. Nothing was saved. Try again." | error (queued) |

### Layouts

| ID | Layout | Where |
|---|---|---|
| ND3-1 | "Into" and "When" field rows between the input and the status box | refund sheet |
| ND3-2 | Account chooser built from option rows | Settings |
| ND3-3 | Button under the locked starting-balance notice | account editor |
| ND3-4 | Refunded badge as a pill on its own line | transaction row |
| ND3-5 | Text field and button under the preset list | label sheet |
| ND3-6 | Screen heading with no figure | Somewhere else |
| ND3-7 | Check rows in the detail row table | correction detail |
| ND3-8 | Read-only account row, no chevron ("Into" or "Account") | money-back edit, correction edit |
| ND3-9 | Masked state with no input and no action | check sheet |
| ND3-10 | "Undo this fix" as a secondary button under "Check this balance" | account detail |

### Decisions

| ID | Text | Where |
|---|---|---|
| OQ3-1 | Outside labels group by trimmed text, ignoring case, inner spaces collapsed; the newest spelling shows | label sheet, Somewhere else |
| OQ3-2 | Card in credit: keep "0 or more" with hint NC3-2 (recommended, plan default), or accept a leading minus | check sheet |
| OQ3-3 | A hidden balance cannot be checked until private or Hide all is off | check sheet |
| OQ3-4 | Use the new `parent_after_back` text | error |
