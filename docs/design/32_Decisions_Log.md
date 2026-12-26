# Decisions Log

Product-owner answers to the open decisions in `30_Mobile_Design_Change_List.md` (section 3) and the new questions in `31_Prototype_vs_Spec_Gaps.md` (section F). Stack is React Native, Android, offline, India/INR. Each entry lists the answer, the follow-ups answered, and what it changes. Items not listed here are still open.

Status key: DECIDED = answered by the product owner. Consequences marked [Certain], [Likely] or [Guessing] are the assistant's, not the owner's.

## Batch 1 (2026-11-01)

| ID | Decision | Answer | Consequence for the design |
|---|---|---|---|
| D-02 | Undo: 5 s toast vs no timed response | **No timer. Undo stays until the next action.** Also available for balance check. | [Certain] Toast must not auto-dismiss at 5 s. Affects P1-21, P1-36, P1-20, P0-05, P1-28. |
| D-03 | Is lending in v1? | **Keep the full lending module in v1.** | [Certain] Spec docs 02/04/05 and non-goals need amending. Loans, repayments, interest accrual, write-off stay. Superseded for the P0 release by D-03c (2026-11-10). |
| D-03a | Write-off treatment | **Separate loss line, not in Spent.** | [Certain] Prototype currently adds write-off to Spent (+Rs 10,000): change it. Written-off loans must stop counting and stop accruing. |
| D-03b | Receivables in "What you have" | **No. Show a separate "Owed to you" line.** | [Certain] Prototype currently counts lent principal in "What you have": change it. |
| D-04 | Palettes | **Ship all 8** (switcher stays in Preferences). | [Certain] All 8 palettes x light/dark = 16 pairs must pass WCAG AA (doc 19). Ink currently 1.14:1 on white-on-accent. Dark-mode white-on-accent fails for 7 palettes (2.28-3.07:1). |
| D-05 | Private accounts | **Hide on screen only; always count in totals.** User chooses which accounts are private, can turn it on or off at any time. | [Certain] Home available must be exact (Rs 51,200 in the seed, not Rs 3,550). Fixes the FIN-2/FIN-3 findings. Search never matches masked amounts. |
| D-05a | Private: how to switch and reveal | **Toggle per account plus one global "hide all" switch.** | [Likely] Reveal method not specified yet: see open follow-up below. |
| D-05b | Private: what is hidden | **Balance and amounts only.** Account name and transactions stay visible. | [Certain] Amounts show as dots on Home, lists, detail and reports. |

### Open follow-ups from batch 1
- D-03: spec amendments (docs 02, 04, 05, v1.1 non-goals) must be listed once all lending questions are done (vocabulary: "principal", "write off", "receivable").

## Batch 2 and 3 (2026-11-01)

| ID | Decision | Answer | Consequence for the design |
|---|---|---|---|
| D-05a | Private: how to reveal a hidden value | **Reveal only by turning the account's private switch off** (or the global "hide all" switch off). | [Certain] No tap-to-reveal, no biometric prompt. [Likely] Fast to build; slower for users who peek often. |
| D-06 | Onboarding steps | **Prototype steps: accounts, bills, record one expense.** | [Certain] Spec flow F-01 and screen S-31 need amending (they list format, first account, categories). |
| D-06a | Where Skip appears | **Skip on every step.** | [Certain] The app must work with no accounts, bills or entries; every empty state needs a real design. |
| D-07 | Amount abbreviation | **Full value everywhere below Rs 1 crore.** | [Certain] Matches doc 13 section 9. Fix the broken "Rs 0k" chart label (UX-44 / FIN-27). |
| D-08 | Add button (FAB) | **Bottom-right, one meaning: add transaction.** | [Certain] Remove the "Add a regular bill" variant of the FAB. Spec tab-bar drawing needs amending. |
| D-09 | Time of day | **Date and time both under "More", optional.** | [Likely] Helps fix the add sheet overflow (793 vs 691 px, Save below the fold). Keep the clock picker only if time stays. |
| D-10 | Stub flows that need real design | **Category rename; preset-only amounts (starting balance, bill edit, due day); passcode set-up.** Account naming ("(yours)") NOT selected: stays as is. | [Certain] Passcode set-up needs create, confirm and change screens. |
| D-12 | Type sizes (36 hero, 19 stats vs doc 13's 32/40) | **Add 36 and 19 to the type tokens.** | [Certain] Doc 13 section 3 must be amended. |
| D-13 | Sign prefix on money rows | **Every money row shows + or minus.** | [Certain] Fix the wrong minus on a Moved row detail (VFIN-4). Colour is never the only signal. |
| D-14 | Where "how much money I have" lives | **Move Accounts under Home.** | [Certain] Settings keeps account set-up only. Removes the cross-tab jump from Home and its Back bug. Affects P1-06. |
| D-15 | Period name with a custom start day | **Show the date range, e.g. 25 Jul - 24 Aug.** | [Likely] Longer labels: check at 320 dp and 200% text. Affects P1-16. |
| D-16 | Financial year in year views | **User chooses the year start; default Jan to Dec.** Details (which start months, fate of the rolling "1 Year" chip) are in the next batch. | [Certain] Prototype has no FY view today. |
| D-17 | Tax tagging | **None. Leave it to CSV export (spec).** | [Certain] Interest stays a normal expense. No tags or tax flags. |
| D-18 | Balance check when you owe LESS than recorded | **An adjustment entry; not Spent and not Received.** | [Certain] Fixes the case the spec does not define. Related to FIN-25 / P1-36. |
| D-19 | Corrections vs "typical" | **Leave corrections out of both sides** (actual and baseline). | [Certain] Departs from spec M-04, which counts a correction in Spent: doc 06 needs amending. Fixes the lopsided comparison (FIN-17, P0-15, P1-13). |
| D-16a | Year start choices and the "1 Year" chip | **January or April only; default January; keep "1 Year" too.** Chips: This year, Last year, 1 Year. April start labels read "FY 2026-27". | [Certain] Monthly views still honour the month-start day (D-15). Affects P1-16, P2-14. |
| D-20 | Card-paid bills in Promised / Left to spend | **Count at the card's due date; do not count the bill again.** | [Certain] Promised must include card dues (today it omits them). Affects P1-12. |
| D-21 | Future dates on an entry | **Today and earlier only.** | [Certain] Matches the prototype. Spec (allows tomorrow) needs amending. Affects P1-04. |
| D-22 | Edit on refund, correction, grouped rows | **Everything editable; links always preserved.** | [Certain] Fixes TL-2 (P0-12): edit must keep bill, split, group and refund links. Linked rows warn before an amount change. |
| D-23 | Refund account and date | **Original account by default, changeable; any date after the purchase.** | [Certain] Matches requirements v1.1 "refund months later". Affects P1-43. |
| D-24 | Split-part inheritance | **Bill link on the first part only; "exclude from typical" on every part.** | [Certain] Fixes TL-3 (P0-13): the bill link is copied to every part today. |
| D-25 | Amount search | **Digit match as built** (searching 340 finds 340, 3,400, 340.50). | [Certain] Doc 17 (exact match plus range chip) needs amending. Masked private amounts are never matched (D-05). Affects P1-41. |
| D-26 | Drift definition | **Rupee difference from typical, as built.** | [Certain] Doc 06 metric M-23 (share change in percentage points) needs amending. Affects P1-17. |
| D-27 | Widget default content | **No figures by default; user opts in.** Default shows quick-add buttons only. | [Certain] Prototype widget shows a balance; change the default. Affects P1-26, P2-10. |
| D-28 | Reminders default | **Off until the user turns them on; ask notification permission at that moment.** Cap stays at 4 a month. | [Certain] Prototype defaults to on; change it. Affects P1-39. |
| D-30a | App lock method | **Biometric with the phone's own PIN or pattern as fallback. The app stores no PIN.** | [Certain] Removes the fixed 1234 and any app-PIN screens. CONFLICTS with D-10 (passcode set-up screen): see open items. Doc 20 line 43 (6-digit PIN) needs amending. Affects P0-17. |
| D-30b | Encrypt the file at rest | **Not in v1; remove the toggle.** | [Certain] Matches the spec's P2. |
| D-10a | Passcode set-up (resolves D-10 vs D-30a) | **A "Turn on app lock" flow; no PIN screens.** | [Certain] Replaces the passcode set-up item from D-10. The flow checks the phone has a screen lock or biometric and asks to confirm once. Needs a "phone has no lock set" state. |
| D-31 | OLED true-black variant | **Designed dark grey only (#14171B).** | [Certain] No true-black option. Affects P1-40. |
| D-29 | Default winner for spec vs prototype differences | **Prototype wins; the spec docs get amended.** (Confirmed after re-asking, because the first answer followed a wrong claim by the assistant.) Covers Reports hub, Plan hub, limitations text, widget screen, PDF/export sheets, "Your data" screen. | [Certain] Also settles Q-8, Q-10, Q-11. The change list must name each doc to amend (docs 09, 11, 12 and the S-15, S-22, S-27 to S-29, S-42 screens). |
| Q-1 | Daily spending calendar | **Ship it; amend the spec.** | [Certain] Spec ban on calendar heatmaps needs a carve-out. Fix near-invisible future-day cells (1.15-1.22:1). |
| Q-2 | "Erase everything" | **Ship it, with a typed confirmation and a backup prompt.** | [Certain] Fix the blank-app bug after erase (VUX-1): show a proper empty state. Spec screens S-27 to S-29 need amending. |
| Q-3 | Seasonal categories and year-to-date compare | **Ship both with the prototype rules** (at least Rs 500, 25%, at least 2 samples). | [Certain] Spec needs amending. Stays hidden until 24 months of history. |
| Q-4 | Bill matching rule | **Automatic: within 7 days of the due date and within 20% of the amount** (spec doc 07 section 7). | [Certain] Prototype has no window and never matches new payments (FIN-4, TL-13): fix, including the "Record this payment now" button. Affects P0-06 / P0-14 and related. |
| Q-5 | Calculator precedence | **Standard maths (BODMAS).** 340+120x2 = 580. | [Certain] Matches spec doc 12 C-05. Prototype goes left to right (920): fix. Brackets support: asked next. |
| Q-6 | Text search fields | **Payee, note and category name.** | [Certain] Doc 17 (payee and note only) needs amending. With D-25 (digit match). Masked private amounts never match (D-05). |
| Q-7 | Limit pace warning thresholds | **Spec: 25% ahead of pace and Rs 300 over, only after day 10.** | [Certain] Prototype uses 1.15 / 0.85: change. Affects the limit rows (FIN pace items). |
| Q-9 | Accepting a detected regular bill | **Open a pre-filled bill editor to review, with Dismiss.** | [Certain] Prototype adds in one tap and re-tags history: change. Nothing in history changes until Save. |
| Q-5a | Brackets in the amount box | **No brackets.** x and / before + and - only. | [Certain] Keypad stays small. |
| Q-12a | Loan interest | **Optional simple interest; the user types the yearly rate.** | [Certain] Prototype offers only 0%, 12% and 20% of the payment: change. |
| Q-12b | Deleting a loan | **Delete only if nothing was repaid; otherwise mark settled or archive.** | [Certain] Prototype deletes the loan and its linked transactions with no list: change. |
| Q-13 | "Not useful" on an insight | **Delegated to the assistant. Decided: hide that insight type from now on (spec type-level suppression); "Mark as a one-off" lets the user pick the transaction.** | [Likely] Revisit if you want only the single insight hidden. |
| Q-14 | Category merge and the limit | **Delegated to the assistant. Decided: the merged category keeps the target's limit, or takes the source's if the target has none; merge asks for confirmation; Undo restores category, limit and transactions.** | [Certain] Prototype silently deletes the source limit and Undo leaves 12 orphaned transactions (VUX-2, FIN-26). |
| Q-8, Q-10, Q-11 | Add prototype-only actions to the spec; PDF/export and "Your data" screens; Reports hub, What changed, Plan hub, Regular bills layouts | **Settled by D-29: the prototype wins; the spec docs get amended.** | [Certain] Spec screens affected: S-15, S-22, S-27 to S-29, S-42 and the actions in G-13 to G-17. |
| D-11 | Smallest screen and text size | **Delegated to the assistant; "clear on any Android phone or tablet".** Decided: min 320 x 568 dp portrait; text scale up to 200%; tablets (600 dp and wider) show the phone layout in a centred column, max 560 dp wide; landscape must not break. No separate tablet layout. | [Likely] The 2.0x tab-bar failure and Save-below-fold items become P0-level acceptance tests. Revisit if a real tablet layout is wanted. |

## Phase 1 follow-ups (2026-11-02, after Claude Design applied the P0 items)

| ID | Decision | Answer | Consequence |
|---|---|---|---|
| D-11 (revised) | Smallest screen | **Minimum raised to 360 x 640 dp.** 320 dp wide must still not break (no clipped or hidden controls). Replaces the earlier 320 x 568 decision. | [Certain] At 320 x 568 the add sheet had to hide its title row and cut "Paid from" by about 20 px. Text scale up to 200% and tablet column (max 560 dp) unchanged. |
| P0-15a | Unusual-spending card with month-to-date comparison | **Keep month-to-date logic; adjust the sample data so the card shows on Home by default.** | [Certain] Logic stays like-for-like. Only the seed data changes. |
| P0-15b | Zero-spend months in a category median | **Exclude them: the median is over months that had spending in that category.** | [Certain] Matches "qualifying months" in doc 07. Claude Design left this undone (the Change line did not ask); it is now an explicit request. |
| P0-13/14a | Deleting one part of a split | **Ask: delete all parts or only this part.** | [Certain] Replaces "always delete every part". The single-part option must warn that the split total changes. |
| P0-17a | App lock delay | **Default 1 minute; choices: immediately, 1, 5, 15 minutes** (as built). | [Certain] Matches what Claude Design implemented. |
| P0-11 (doc fix) | Accept line | Left to spend **stays the same** after a matched bill payment (available and Promised both fall by the payment). Test date must be today or earlier (D-21). | [Certain] Corrected in the change list. The earlier "rises" and "on the 19th" were errors in the doc. |

## Phase 2A follow-ups (2026-11-10, after independent verification)

| ID | Decision | Answer | Consequence |
|---|---|---|---|
| P1-08a | Path to "Where it goes" | **Add a direct link on Overview or the Reports hub.** | [Certain] Meets the 3-tap Accept line. |
| P1-12a | When a card due counts as paid | **A payment within 20% of the amount due, in the same window (5 days before to 7 days after the due day).** | [Certain] Fixes VQ-5: a Rs 500 payment cleared a Rs 30,000 due. Mirrors the bill-match rule (7 days, 20%). |
| P0-15c | Baseline for the unusual-spending check | **Use the same months-with-spending median everywhere.** | [Certain] `unusual()` stops using all months. Spec M-21 needs amending. Home and the category screen then agree. |
| D-11a | Add sheet at 320 x 568 | **Add a scroll cue** (a partly visible row or a fade) so users can see "Paid from" and "More" below the fold. | [Certain] 360 x 640 already fits with no scrolling (verified). 320 dp wide must not break. |
| P1-19a | Darker Warm and Midnight accents (light mode) | **Accepted.** Warm #95542A, Midnight #7F6220. | [Certain] Add the new tokens (--n500, --on-accent, --on-crit, --type-hero 36, --type-stat 19) to doc 13. |
| P1-06a | Accounts in two places until P1-51 | **Accepted as an interim state.** | [Certain] P1-51 (phase 2B) finishes the move. |
| VB-6 | Undo toast covering sheet buttons | **Clear the Undo toast when any sheet or dialog opens.** | [Certain] Opening a sheet counts as "the next action" for D-02. Undo is no longer offered after that. |
| FX-07 | Left to spend with card-paid bills | **Keep Rs 44,302; show the rule on screen** ("Card-paid bills count when the card is due"). The user can change a card's due day in Edit account. | [Certain] Follows D-20. Seed Left to spend becomes Rs 44,302 (was Rs 43,653 in the change list). |
| FX-10 | Erase everything | **Clear everything, as the copy says** (accounts, bills, limits, transactions). | [Certain] After erase the app shows the empty first-run state (Q-2: typed confirmation, backup prompt). |
| FX-11 | Early-stage sample data | **Fix the sample data so balances are sensible; no logic change.** | [Certain] Prototype-only fix for "First week only" and "Nothing recorded" (negative balances, Left to spend -Rs 1,86,543). |
| FX-17 | Credit card due day | **Required when a card is added; editable later in Edit account.** | [Certain] Remove the "Not set" option from the card due-day picker. Existing cards without one are prompted once. Per D-10 the picker should accept any day, not only presets. |
| FX-24 | Type sizes in use | **Home hero 40; report heroes 36; stats 19; apply the tokens** (--type-hero 36, --type-stat 19 are defined but unused today). | [Certain] Matches doc 13 for Home and D-12 for reports. |
| FX-28 | Left to spend with zero accounts | **No Left to spend; show "Add an account" instead.** | [Certain] Replaces the -Rs 2,000 buffer figure. |
| FX-31 | "All other categories" row on What changed | **Keep the current wording.** | [Certain] No change requested. The verifier's concern (remainder hides the median gap) is accepted as is. |
| FX-45 | Paise rounding rule | **Totals are exact; rows round for display.** Reword the P0-06 Accept to say so. | [Certain] A Rs 1 difference between rows and total is expected when paise are off. |

## Lending follow-ups (2026-11-10, build Phase 0, task T06)

These answers settle gaps G-04 to G-09, G-18 and G-19 and the D-03 vocabulary.

| ID | Decision | Answer | Consequence |
|---|---|---|---|
| L-01 | How lending is modelled (G-18) | **A separate system "Money lent" account, as in the prototype.** Each loan is a record per borrower. Lending is a Move from the paying account to this account. | [Certain] Amends doc 04 (lending was a Move to Outside), docs 02/03 (new account class and a `loans` table), T-30. The account's balance is the outstanding amount lent and appears only in "Owed to you" (D-03b), never in "What you have" (G-19 resolved). |
| L-02 | Interest and repayments (G-05) | **Keep the prototype rules.** Simple interest = amount still owed x yearly rate x days / 365, never compounded. Repayments settle interest first, then the amount lent. Repayments are capped at what is owed. Interest counts as Received only when it is repaid. A repaid amount lent is never income. | [Certain] The rate is typed by the user (Q-12a). G-08 resolved: a system income category for interest earned is needed. |
| L-03 | Interest rounding | **Show to the paisa; round only that.** The calculation keeps the exact value; the shown and stored figure is the nearest paisa. Nothing is rounded to rupees. | [Certain] INV-15 holds (whole paise in every stored amount). [Guessing] Tie rule: half up. It is the assistant's call; confirm in the group A amendment review. |
| L-04 | Day count | **Always 365 days, leap years included. Interest starts the day after the lending date; the repayment day counts.** | [Certain] Example: lent 1 March, repaid 31 March = 30 days. |
| L-05 | Statuses (G-06) | **Keep the prototype set:** Active, Partially repaid, Fully repaid, Overdue, Written off, and the optional "Expected back by" date. Overdue = the date has passed and money is still owed. | [Certain] "Written off" is shown to users as "Won't get back" (L-07). |
| L-06 | Write-off (G-07, D-03a) | **Only the whole remainder; the loss is the amount lent still owed, not the unpaid interest.** It shows as its own line in Overview for the month of the write-off. It is not in Spent, Received or Kept. | [Certain] The loan closes, stops counting in every total, and stops accruing interest. Unpaid interest is dropped. Earlier repayments stay. No partial write-off. |
| L-07 | Lending vocabulary (D-03 open terms) | **Plain set:** principal → "Amount lent" (or "Still owed" for what is left); write off → "Won't get back"; receivable → "Owed to you". | [Certain] Closes the D-03 vocabulary question. "Net worth" stays banned in copy (P1-33). |
| L-08 | Undo a write-off | **Undo until the next action (D-02), and "Reopen loan" on the loan detail later.** | [Certain] Reopening restores the outstanding amount and resumes interest from the reopen date. [Guessing] Interest for the written-off period is not charged; confirm in the group A review. |
| L-09 | Where "Owed to you" appears | **On Home, as a line under Money available, and in Accounts. Tapping it lists the loans.** | [Certain] It is never added into Money available or "What you have" (D-03b). |

Already decided elsewhere and unchanged: delete only when nothing was repaid, otherwise "Mark settled" or "Archive" (Q-12b, G-09); an "already lent earlier" path that creates an opening amount owed with no account movement, plus a lending-date picker (P1-33).

## Other Phase 0 follow-ups (2026-11-10, after the amendment inventory)

| ID | Decision | Answer | Consequence |
|---|---|---|---|
| D-18a | Record for "owe less than recorded" | **The existing `correction` kind, category "Not recorded", counted in no total** (not Spent, Received, Kept or baselines). Undo works as for other balance checks. | [Certain] No new record kind. Docs 02, 04 and 06 get the rule. |
| D-19a | Corrections in the Spent total | **Only comparisons exclude corrections.** M-04 keeps corrections as a separate line, as specified. "vs typical", baselines, anomalies and shares exclude them. | [Certain] Doc 06 M-04 formula stays. Doc 07 and the comparison metrics get the exclusion. |
| D-03c | Loans in the P0 release | **Defer all loans to after the polish phase:** money lent, borrowing (including from a friend), and bank loans/EMIs. Credit cards stay. No dedicated lending path in P0. | [Certain] Overrides D-03 ("keep the full lending module in v1") for the P0 release only. Overrides engineering doc 28 ("Phase 3 may not be cut") for its loan parts; logged as EX-07. The assistant advised keeping bank loans/EMI (fully specified); the owner chose to defer them. The draft and open questions are parked in design doc 34. L-01 to L-09 stay valid for later. |
| Q-3a | Base for seasonal categories | **The prototype base: the median over all complete months, zero months included.** | [Certain] A seasonal-only exception to P0-15c (months-with-spending median). Doc 06 M-25 and doc 07 §14 state it. Phase 6. |
| D-05c | Which private amounts are masked | **The balance and every Received amount into the private account.** Spending, money back and moves stay visible. | [Certain] Replaces the prototype rule (recurring income only) and narrows D-05b ("amounts"). Doc 04 §11.1. |
| D-05d | Masking in files | **Never mask files.** Backups and CSV hold exact values. | [Certain] Keeps T-73 and T-75. [Likely] PDF export follows the same rule (the assistant's reading of "files"); confirm when PDF export is built. |
| D-05e | Totals when "Hide all" is on | **Follow the prototype.** Confirmed by the owner on 2026-11-15 ("use the prototype base"). | [Certain] The prototype has no Hide-all switch; its nearest behaviour shows totals (Money available) in full even with private accounts. So with Hide all on, per-account balances and Received amounts are dotted, and totals stay visible. Start amounts and corrections stay visible (owner, 2026-11-15). |
| P-01 | Amendments with no existing spec section; wrong references in design doc 30 §9 | **Add new marked sections in the right spec doc, and add a short "corrected references" note to design doc 30 §9.** | [Certain] Locations are in `docs/build/tasks/P0-T05-inventory.md`. |

## Build Phase 0 follow-ups (2026-11-15, T10 screen and design amendments)

| ID | Decision | Answer | Consequence |
|---|---|---|---|
| BD-01 | Due day 29-31 in a shorter month | **The last day of that month** (31 → 30 June, 28/29 Feb). | [Certain] Bills and card dues keep the intended day; bill matching centres on that date. |
| BD-02 | Second "Record this payment now" in a month (FX-18) | **Warn "already paid this month"; the user can still save; the second row is not linked.** | [Certain] Promised cannot double count. |
| BD-03 | Refund on the purchase day | **Allowed: purchase date up to today.** | [Certain] Reads D-23 "after" as "on or after". |
| BD-04 | Amount search and paise (D-25) | **Match whole rupees and the full text:** "340", "34050" and "340.50" all find ₹340.50. Commas are ignored. | [Certain] Replaces the prototype rounding (340.50 → 341). |
| BD-05 | Erase everything confirmation | **The user types "erase everything".** | [Certain] Backup prompt and disabled button as P1-54. |
| BD-06 | PDF export | **After the P0 release.** No PDF rows or buttons in the first build. | [Certain] D-29 kept the sheets; they return later. Phase 7 stays backup and CSV. |
| BD-07 | Settings contents | **D-14 for Accounts (balances live under Home; Settings keeps account set-up), the prototype for bills and limits** (Settings also lists Regular bills and Spending limits). | [Certain] Owner chose after a conflict with D-14 was flagged. |
| BD-08 | "Where it goes" link (P1-08a) | **As in the prototype: on Overview** (each month row opens Where it goes, prototype line 3324). | [Certain] — |
| BD-09 | Card-paid bills line (FX-07) | **In the Left to spend explanation, as in the prototype** (line 2481). | [Certain] — |
| BD-10 | Category merge targets (FX-49) | **All other categories of the same kind.** | [Certain] Replaces the prototype limit of 5. |
| BD-11 | Sign on an owed balance row (D-13) | **The word "owed", no sign**, as in the prototype (line 3928). | [Certain] Exception to D-13: a balance row is not a transaction. |
| BD-12 | Moved row with no account in view | **No sign; an arrow icon and the word "Moved".** | [Certain] Exception to D-13. |
| BD-13 | Dark page colour (D-31) | **Each palette keeps its own dark tint.** D-31 means "no true black". | [Certain] — |
| BD-14 | Palette names | **Colour names only:** Sage, Warm, Plum, Emerald, Gold on dark, Berry, Ink, Slate. | [Certain] — |
| BD-15 | Category name length | **At most 40 characters.** | [Certain] Rows may wrap; amounts never truncate (doc 19). |
| BD-16 | Where the "Hide all" switch lives | **Both: Settings > Preferences (S-30) and the Accounts screen header.** One switch, two places. | [Certain] — |
| BD-17 | "Turn on app lock" screen 2 copy | **Approved draft:** "Your phone's unlock protects this app" / "The app uses your fingerprint, face, PIN or pattern — the same as your phone." / "It keeps no PIN of its own." / "If you can't unlock your phone, nobody can get you back into the app." / "Backups you save are not locked." | [Certain] — |
| BD-18 | Revised past month copy | **Approved draft:** chip "Revised"; note "This month changed after it ended: money came back or an entry was added later." | [Certain] — |
| BD-20 | Default category flags | **The prototype's flags, spending categories only** (prototype lines 1056-1066, D-29): essential = Food & Groceries, Home & Rent, Bills & Utilities, Health, EMI & Loans, Interest & charges; repeating = Home & Rent, Bills & Utilities, Subscriptions, EMI & Loans, Interest & charges. Salary carries no flag. | [Certain] "Repeating" exists only for spending (doc 03 CHECK), so the prototype's repeating Salary is not stored. Doc 03 §2 seed line is amended. |
| BD-21 | "EMI & Loans" category with loans deferred | **Keep it seeded.** An EMI can be recorded as ordinary spending until loans ship. | [Certain] Not linked to any loan account in P0 (D-03c). |
| BD-22 | Packages for Phase 1 | **Approved when the plan's check shows they are needed:** `@types/node` as a direct devDependency; `expo-crypto` via `npx expo install` only if Hermes lacks `crypto.randomUUID`. | [Certain] Both are offline; no networking. |
| BD-23 | Savings and "Money available" (part of gap G-35) | **A new Savings account does not count as available by default; the user can switch it on.** Other asset accounts default on (doc 03). | [Certain] Follows design doc 30 P1-35. The subtype labels part of G-35 stays undecided. |
| BD-24 | Outdated SDK 58 packages (expo-doctor) | **Update now with `npx expo install --fix`** (expo ~58.1.5, expo-status-bar, react-native, jest-expo), before the senior review and the phone test. | [Certain] Patch updates within SDK 58; re-run every test and expo-doctor after. |
| BD-25 | App size | **Release APK for one ABI (arm64) at most 25 MB.** Checked on every local or EAS build from Phase 2. | [Certain] The 25 MB figure is the assistant's proposal that the owner accepted; revise if a needed native module pushes past it. |
| BD-26 | Reference phone for performance | **All doc 21 budgets are measured on a modest Android phone: 3-4 GB RAM, Android 10 or later, not a flagship.** | [Certain] Owner wants the app light and smooth. |
| BD-27 | Smooth motion | **60 fps for all motion (sheets, tab switches, charts, list scroll) on the reference phone; reduce-motion honoured (doc 19).** | [Certain] Extends doc 21 (list scroll only). |
| BD-28 | When speed checks are enforced | **From Phase 2 onward**, as doc 28 says: add-sheet open and save timing gated from Phase 2; full benchmark suite in Phase 8. | [Certain] |
| BD-29 | Navigation library | **React Navigation** (bottom tabs + native stack, declared in code, typed routes); deep linking left off (doc 25 §8, doc 09 §6: internal routes only). Install packages with `npx expo install`. | [Certain] Owner, 2026-12-25. Expo Router rejected: file-based routes would clash with the `src/app/` layer and it registers a URL scheme by default. |
| G-32 | Category picker + inline create | **Prototype:** 4-column category grid in the add sheet; full picker sheet with "+ Create a new category"; search added once there are more than 12 categories (spec S-04). | [Certain] Owner, 2026-12-25 (Phase 2 intake). |
| G-33 | Payee chips; category on first use | **Prototype:** up to 6 recent payee chips on an empty payee field; picking a payee fills its last-used category from the first use (user can change it); usual category updates to the last one used. | [Certain] Owner, 2026-12-25 (Phase 2 intake). |
| G-35 | Account subtype labels; savings | **Prototype labels:** Bank account (bank), Cash (cash), Wallet (upi_wallet), Savings (savings), Credit card (card). Loan hidden while loans are deferred (D-03c). Savings not available by default (BD-23). | [Certain] Owner, 2026-12-25 (Phase 2 intake). |
| G-43 | Discard prompt on add sheet | **Build as prototype:** closing the add sheet with digits, an expression, a payee or a note asks "Discard this entry?" / "What you typed has not been saved." (Discard / Keep). An empty sheet closes silently. Doc 31 note was stale. | [Certain] Owner, 2026-12-25 (Phase 2 intake). |
| G-61 | Account detail history | **Prototype:** "Recent activity" = last 12 non-start entries + "See all in Transactions" + balance check; no running balance. Spec's archived read-only banner and Edit/Archive actions kept. | [Certain] Owner, 2026-12-25 (Phase 2 intake). |
| G-65 | Transactions filter set | **Prototype + spec:** kind chips (incl. "Came back"), account, payee, period, category. No amount-range filter (amount search per BD-04/D-25). | [Certain] Owner, 2026-12-25 (Phase 2 intake). |
| BD-30 | Card opened "in credit" | **No.** A new card takes "Amount owed right now" ≥ 0 only; credit arises from an overpayment or refund entry (T-18). openingBalanceFor keeps rejecting a negative owed amount. | [Certain] Owner, 2026-12-25 (Phase 2 intake). |
| BD-31 | `out`/`in` with Not recorded | **No.** not_recorded is for `correction` only: hidden from the add-sheet picker and rejected by the validator for `out`/`in` (protects INV-09 and shares/limits/baseline exclusions). | [Certain] Owner, 2026-12-25 (Phase 2 intake). |
| BD-32 | Icon drawing package | **Approve `react-native-svg`** (A1): draws the prototype's own SVG icon paths unchanged; offline; in Expo Go. | [Certain] Owner, 2026-12-25 (Phase 2 plan questions). |
| BD-33 | Post-write INV-01 check speed (Q1) | **Lean read summed in `domain/` first** (amount and account columns only). If too slow, fall back to a SQL total used only inside the writer assertion (never a user-visible figure, so doc 30 line 13 is not breached). | [Certain] Owner, 2026-12-25 (Phase 2 plan questions). |
| BD-34 | Schema fixes (Q2) | **Amend schema v1 in place** (no released data): category names up to 40 characters (BD-15) and `preferences.onboarding_done`. The owner's dev-phone database is erased once. | [Certain] Owner, 2026-12-25 (Phase 2 plan questions). |
| BD-35 | Tabs in Phase 2 (Q3) | **Three tabs now** (Home, Transactions, Settings); Reports and Plan added in Phases 4 and 5. No placeholder tabs. | [Certain] Owner, 2026-12-25 (Phase 2 plan questions). |
| BD-36 | Settings rows (Q4) | **Only working rows** (Account set-up, Categories, Getting started); each later row arrives with its phase; About in Phase 4. | [Certain] Owner, 2026-12-25 (Phase 2 plan questions). |
| BD-37 | Onboarding (Q5) | **Three steps as the prototype**; step 2 (bills) shows its intro, an empty list and Skip; "Add a bill" arrives in Phase 5. | [Certain] Owner, 2026-12-25 (Phase 2 plan questions). |
| BD-38 | Home in Phase 2 (Q6) | **Omit Left to spend and Spent this month** until Phases 4/5. Home shows Money available, Owed line, first-use prompt, "Add an account" state, FAB. | [Certain] Owner, 2026-12-25 (Phase 2 plan questions). |
| BD-39 | Calculator result (Q7) | **Cap a result like typed input** (9 rupee digits for Spent/Received, 12 for Moved). Divide by 0 copy: "Can't divide by 0. That step was skipped." | [Certain] Owner, 2026-12-25 (Phase 2 plan questions). |
| BD-40 | Period filter (Q8) | **This month, Last month, All time, Choose month**; single select, as the prototype. | [Certain] Owner, 2026-12-25 (Phase 2 plan questions). |
| BD-41 | Default account (Q9) | **Last used** (account of the most recent entry of that chip), else the first asset account in display order. No new storage. | [Certain] Owner, 2026-12-25 (Phase 2 plan questions). |
| BD-42 | Builds (Q10a) | **No local Android toolchain setup for now.** Day-to-day device testing stays in Expo Go. The BD-25 APK size check uses a local release build only if a toolchain is already set up; otherwise **one EAS cloud build** at Phase 2 close. No `expo-dev-client`. | [Certain] Owner, 2026-12-25; supersedes the same-day "local setup" answer. |
| BD-43 | Owner's device (Q10b) | **Owner's phone is the reference phone:** 3-4 GB RAM class, Android 14+. Note: newer than BD-26's Android 10 floor, so older-Android behaviour is not device-tested. | [Certain] Owner, 2026-12-25 (Phase 2 plan questions). |
| BD-44 | Savings account icon | **Reuse the bank glyph** (`accountIconForSubtype('savings')` → `bank`). The prototype draws no Savings glyph. | [Certain] Owner, 2026-12-25 (P2-T09). |
| BD-45 | System category icons (conflict) | Doc 03 §14 seeds `interest` and `not_recorded` with icon `tag`; the prototype draws them with their own `interest` and `not_recorded` glyphs. **The prototype wins (D-29):** seed those two rows with icons `interest` and `not_recorded`. Applied in P2-T11 (schema v1 amendment, BD-34) with a deliberate D-02 re-pin. Doc 03 §14 to be amended then. | [Certain] Resolved by source precedence; found in the P2-T09 review. |
| BD-46 | Screen-reader label for a masked amount (PC-7a) | **"Amount hidden"** (doc 04 §11.1, as the formatter builds it). Exception to the prototype's "Amount private" (line 4320). | [Certain] Owner, 2026-12-25 (P2-T10 brief review). |
| BD-47 | Order of categories in the full category picker (PC-14, OQ-3) | **One alphabetical list (A–Z) of all spending categories, default and user-made mixed.** The add sheet's quick grid keeps its own ranking (Task 16 quick categories). | [Certain] Owner, 2026-12-25 (P2-T10 brief review). |
| BD-48 | Archived account edits | **Read-only except the Private switch**, as the prototype's archived screen (lines 4079-4091) shows; everything else needs "Bring this account back" first. Message for a refused edit: `account_archived` "This account is archived. Bring it back to change it." (prototype 4079, 4091). | [Certain] Owner, 2026-12-25 (P2-T17 review); narrows S-12 "read-only". |
| BD-49 | Calculator result over the cap | **Keep the sum as typed and show a note: "That's more than the amount box can hold."** (like the divide-by-0 note). The prototype has no cap on a result (FX-30 c). | [Certain] Owner, 2026-12-25 (P2-T19 review). |
| BD-50 | Typed digit cap and decimals | **The cap counts rupee digits only; paise may still be typed after 9 (12 for Moved) rupee digits**, per BD-39's wording. Deliberate difference from the prototype (line 2030 also blocks the decimals). | [Certain] Resolved by BD-39; found in the P2-T19 review. |
| BD-51 | New UI text not in the prototype (brief NC-1..NC-14) | **Approved as written** in docs/build/design/phase-2-ui-brief.md §7 (NC-1..NC-14). | [Certain] Owner, 2026-12-25. |
| BD-52 | Layouts the prototype does not draw (brief ND-1..ND-9) | **Build from the prototype's existing patterns and tokens** (rows, sheets, calendar cells); no new style. | [Certain] Owner, 2026-12-25. |
| BD-53 | Which actions offer Undo in P0 | **Transaction save, edit, delete, duplicate (and category merge, Task 23).** Account add/archive/rename and category create show no Undo, as in the prototype (lines 3870, 4072, 4103, 4129). | [Certain] Reading of C-21 + D-29, from the P2-T18 spec review. |
| BD-19 | Payee merge undo | **Yes, like category merge:** confirm first; Undo restores both payees and their transactions. | [Certain] Undo follows D-02 (until the next action). |
| BD-54 | Phase 2 Awaiting-owner questions (13) | **All accepted as built.** Archived-only rows stay hidden in the Transactions list and summary (doc 17). New copy kept as written: "Your accounts could not be loaded.", "This could not be loaded. Try again.", "Home could not be loaded.", the add-sheet load-failure line, "Archived", "That account could not be found", "Type", "A bill or limit still uses this category. Merge it instead.", "{name} deleted", "+ Add an account", "Add {name}", "Filter by account", "Every account", "Clear search", "1 payment", "Spending" / "Money in", "N suggestions". The Savings "Counts in Money available" switch stays on edit. Private amounts stay masked in edit. Edit stays hidden on start rows. Money-back and correction rows keep their accounts (C-33). The date calendar keeps 7 columns on narrow phones. The 10k-row phone timing moves to Phase 8 (no in-app test-data loader). | [Certain] Owner, 2026-12-26 (Phase 2 sign-off). |
| BD-55 | "Interest & charges" in the Spent picker (Phase 3, T-12/T-13) | **Shown in the full Spent category list** (A–Z, BD-47) so card fees and interest can be recorded. It cannot be renamed or deleted; it joins the quick grid only by use. The prototype hides it; this decision overrides D-29 here. | [Certain] Owner, 2026-12-26 (Phase 3 plan questions). |
| BD-56 | Outside destination labels (Phase 3, T-30) | **The 3 prototype presets plus a typed label** (up to 40 characters, the schema limit). | [Certain] Owner, 2026-12-26 (Phase 3 plan questions). |
| BD-57 | Phase 3 test scope | **T-83 (needs G-40), T-87, T-88 (Phases 5-6) and T-92, T-95 (Phase 4 reports) move to the phase that builds their feature.** G-40 is asked when Phase 4 starts. Loan tests T-23…T-27 and T-82 stay deferred (EX-07). | [Certain] Owner, 2026-12-26 (Phase 3 plan questions). |
| BD-58 | Balance-check fix Undo (D-02 vs docs 04, 26) | **Both:** the usual Undo toast (until the next action, D-02), plus an "Undo this fix" action on the account screen that stays until the next balance check of that account. | [Certain] Owner, 2026-12-26 (Phase 3 plan questions). |
| BD-59 | A balance check that matches (doc 26 §7 vs doc 18 §6, prototype 3803, BD-58) | **Stored as a `balance_checks` row with difference 0, outcome `ignored`, no transaction.** Doc 26 §7 says "Matched writes no record", but "Last checked … it matched" (doc 18 §6, prototype 3803) and BD-58 ("until the next balance check") need a stored check. No schema change (schema v1 allows it). | [Certain] Main thread, 2026-12-26 (Phase 3 plan MT-1, approved with the plan by the owner). |
| BD-60 | Phase 3 new copy and layouts (brief NC3, ND3, PC3) | **Approved in advance by the owner** (2026-12-26, overnight: "approve that signoff"), as written in `docs/build/design/phase-3-ui-brief.md`; gate G1 passed. Defaults built for OQ3-1 (labels group by trimmed, case-folded, space-collapsed text; newest spelling shown), OQ3-2 (card in credit: reported owed amount 0 or more, with hint NC3-2), OQ3-3 (a hidden balance cannot be checked until private or Hide all is off, D-05a), OQ3-4 (new `parent_after_back` text). The owner reviews the brief later; any line can change. | [Certain] Owner, 2026-12-26 (advance approval); defaults by the main thread, open to owner revision. |
| BD-61 | Archive guided flow (doc 22 T-81, shared doc 10 F-24 vs prototype 4090) | **Prototype wins (D-29):** banner "Move the remaining ₹X first" with "Move it somewhere"; no automatic archive after the move. The Moved preset sets both sides by the balance SIGN (positive: account → counter account; negative: counter → account), with doc 30 P1-32's direction fix; counter account = first other active asset account (BD-41 fallback). | [Certain] Resolved by source precedence (Phase 3 plan conflict 9; sign rule from the Phase 3 brief §5.9). |

## Status after the walk-through

- All decisions D-02 to D-31 and questions Q-1 to Q-14 are answered or settled by D-29.
- Two decisions were delegated to the assistant (D-11, Q-13, Q-14); marked above and open to revision.
- Spec amendments implied by the answers (list for the change list): docs 02, 04, 05 and v1.1 non-goals (lending in v1); 06 (M-04 corrections, M-23 drift); 07 (baseline); 09, 11, 12 (hub, Plan hub, widget, export and Your data screens, FAB position, calendar carve-out); 13 (type tokens 36 and 19, 8 palettes); 17 (search fields and digit match); 19/20 (Undo with no timer, lock method, no encryption in v1, future dates today-only); F-01 and S-31 (onboarding).
- Not yet done: fold these decisions into `30_Mobile_Design_Change_List.md` (remove the decisions section, update blocked-by fields, add new change items from the answers).
