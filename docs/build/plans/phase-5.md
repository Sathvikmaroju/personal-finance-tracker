# Phase 5 "Planning" Implementation Plan

> Approved 2026-12-27 by the main thread after two adversarial reviews (opus); the re-review's MEDIUM and two LOW findings are applied in PL5-11, PL5-24, PL5-29 and the Task 5 and Task 12 tests. Drafted 2026-12-27 by the planner, after the planner's own adversarial pass (see "Planner's adversarial pass"). Revised the same day for the owner's answers P5-9 to P5-12 and an Opus adversarial review (findings H1-H4, M1-M8, L1-L7; every one is fixed, see "Revision 1" in that section). The main thread approves it under the owner's authorisation (PROGRESS "Awaiting owner" (e), extended by the owner's 2026-12-27 instruction to continue through Phase 10 with a browser check and an Opus senior review at each close). The owner answered G-45, G-46, G-47 and P5-1 to P5-8 before this plan (design doc 32 "Phase 5 owner decisions"). No merge to `main`.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. UI tasks also follow the phased frontend flow in "UI flow" below.

**Goal:** A person can enter the bills that repeat and the limits they want, and the app then says how much is really left to spend this month. Doc 28 Phase 5 "Done when": Left to spend reflects real obligations, and a paid bill is never double-counted in Promised. This phase builds regular bills (create, edit, turn off, price history), occurrences and matching (INV-08), the overdue line with Link a payment, Record it now and Skip this month (P5-5), Promised and Left to spend with card dues (M-12, M-13), the buffer, spending limits with progress, pace and suggested amounts (M-14, M-15, G-47), the set-aside line (P5-8), the Plan tab (S-22), the bills and limits screens (S-23 to S-26), the limits report (S-18) with its hub row, Left to spend on Home (BD-63), and the Phase 4 items carried here.

**Architecture:** The same four layers under `code/src/` (engineering doc 25 §11). **Occurrences are derived, not generated into storage** (PL5-1): the domain computes each bill's due dates from its schedule anchor (`commitments.next_due`) and resolves every status (upcoming, due now, overdue, matched, skipped) in one pure function, `resolveOccurrences`, over the bill, the candidate payments and the stored rows. `commitment_occurrences` stores only facts the domain cannot re-derive: a manual link, a skip, and how earlier occurrences ended when the user edits a bill (PL5-11). So a read never writes, an ordinary save writes nothing new, and a pending Undo is never broken by a read. The domain also gets card dues, Promised and Left to spend (M-12, M-13), limit progress and pace (M-14, M-15), per-category typical (P5-1) and suggestions (G-47), the set-aside, the monthly load and the price-change rule (G-46). The data layer gets three repositories and lean reads. The application layer gets one bill-state reader (`readBillState`, the only path to occurrence statuses), `CommitmentService`, `LimitService`, `PlanService`, and limit figures in `ReportService`; none of them does arithmetic (REPORT-ARITH extended). The screens come last, after the main thread approves one copy batch (gate G5).

**Tech Stack:** As Phase 4 (`docs/build/plans/phase-4.md` header): Expo SDK 58, React Native 0.88.2, React 19.3.0, TypeScript ~6.0.3 strict, Jest ~30.5.2 with `jest-expo ~58.0.18`, `@testing-library/react-native ^14.1.0`, `expo-sqlite ~58.0.20`, Node 22 `node:sqlite` in Jest, React Navigation (BD-29), `react-native-svg` 15.16.0 (BD-32), Expo web as a test tool only (react-dom, react-native-web, `@expo/metro-runtime`; owner decision 2026-12-27). **No new package in Phase 5.** Device testing stays in Expo Go (BD-42); the phase close adds the browser check on Expo web.

**Spec:** `docs/engineering/28_Implementation_Plan.md` Phase 5, read with engineering docs 03 (§5-§8, §10), 04 (§12, L206), 05 (INV-08, INV-09, INV-14), 15 (L11-13, §6 L83), 21 (§2), 22 (Group H, T-40, T-44, T-49, T-87, T-88, T-92), 23 (D-02, D-06, D-10, generator requirement 4), 25 (§3, §6, §7, §12), 26 (§5, §6); shared docs 06 (M-12 to M-15), 07 (§2, §3, §7, §9, §10), 08 (§4, §7), 09 (§1, §3), 11 (S-01, S-18, S-22 to S-26, S-31), 12, 18 (L38-42, L61); design doc 30 (P0-11, P1-12, P1-15, P1-29, P2-10, P2-14, P2-15), design doc 32 (D-05, D-08, D-20, Q-4, Q-7, Q-14, P1-12a, FX-06, FX-07, FX-17, FX-28, BD-01, BD-02, BD-07, BD-09, BD-20, BD-35, BD-37, BD-53, BD-63, BD-66, G-45, G-46, G-47, P5-1 to P5-8), design doc 33 (FX-06, FX-07, FX-08, FX-17, FX-18, FX-28, FX-46), `docs/shared/Requirements_Exceptions.md` (EX-07, EX-10), and the prototype `docs/design/prototype/Personal Finance App.dc.html` (cited by line). The inventory `docs/build/plans/phase-5-inventory.md` merges the two scout reports; the planner re-checked its load-bearing lines and lists its corrections at its top.

## Decided

| ID | Question | Decision | Used in |
|---|---|---|---|
| G-45 | Bill cadence | Monthly, Quarterly, Yearly (`annual`); due day ≤ 28; quarterly = the due month and every third month after it; no `custom_days`. Owner, 2026-12-27. | Tasks 4, 21 |
| G-46 | Price change | Presets kept (current, +10 %, −10 %, free entry); a change is recorded and shown only when it is ≥ 5 % and ≥ ₹100. Owner. | Tasks 4, 11, 22 |
| G-47 | Limit suggestions | Typical and 1.2 × typical only after 3 qualifying months; before that ₹5,000, ₹10,000 and custom; "Without a limit" list kept; the under-typical warning kept; repeating categories blocked. Owner. | Tasks 6, 13, 23 |
| P5-1 | Typical in Phase 5 | Only per-category typical and qualifying months, for limits. The rest of the baseline engine, M-18 and every "vs typical" line stay in Phase 6. Owner. | Tasks 6, 13 |
| P5-2 | Detection and Regular bills report | Both Phase 6 (F-24, S-39, T-113, r06/S-37, the T-111 notice). Owner. | Out of scope |
| P5-3 | Limit eligibility | Any non-repeating spending category, Must-pay included; "Without a limit" shows Flexible first. Owner. | Tasks 6, 13, 23 |
| P5-4 | Matching key | Payee, else category when the bill has no payee. Copy explains both. Owner. | Tasks 5, 10, 21 |
| P5-5 | Overdue | "Overdue" line on the bill and in the Plan tab with Link a payment, Record it now, Skip this month; link and skip undoable; not on Home. Owner. | Tasks 11, 16, 19, 20, 22 |
| P5-6 | First due date | The form asks the next due date (day ≤ 28); a first due date already passed this month is "due now", not overdue. Owner. | Tasks 4, 5, 21 |
| P5-7 | Overdue carry-over | An unpaid past bill stays in Promised as overdue until linked, recorded or skipped. Owner. | Tasks 5, 8 |
| P5-8 | Set-aside | Amount ÷ months until the next due date, on the bill and in the Plan tab. Owner. | Tasks 4, 14, 19, 22 |
| P5-9 | Turning a bill off | Drops its unpaid occurrences from Promised; matched and skipped ones stay in its history. Owner; it overrides T-112's wording (Spec conflict 28). | Task 11 |
| P5-10 | Edits and earlier unpaid occurrences | Earlier unpaid occurrences keep their old amount and stay in Promised as overdue until handled; only the current and later periods use the new values. Owner. | Tasks 5, 11 |
| P5-11 | Archiving an account an active bill uses | Refused: "This account pays a regular bill. Move or turn off the bill first.", with a link to the bill. Owner. | Tasks 10, 12 |
| P5-12 | Card amount due | What the card owes at the end of D − 1; card payments dated D − 5 to D − 1 are not netted out, so an early payment still matches; plus unpaid card-paid bills due by D (bounded to the period, PL5-30). Owner; the reading confirmed by the owner 2026-12-27. | Task 5 |
| BD-09 | Card-paid line | In the Left to spend explanation, as prototype 2481 ("A bill paid by card is counted once, when the card is due."). Settles the Phase 4 Deferred "FX-07 vs BD-09" item. | Tasks 10, 17 |
| BD-35, BD-66, PL4-1 | Plan tab | Arrives now. Tab order Home, Transactions, Reports, Plan, Settings (doc 09 §1). | Task 27 |
| PL4-2 | Limits report | Arrives now, with the hub row "Limits" (PL4-5's rule: a row arrives with its screen). | Tasks 14, 24 |
| BD-63, PL4-3 | Left to spend on Home | Arrives now, with T-49 and T-92. | Tasks 14, 17 |
| PL5-1 | Occurrence storage | **Derived.** `resolveOccurrences` (Task 5) computes every occurrence and status at read time. `commitment_occurrences` stores only facts the domain cannot re-derive: a manual link (`matched` + transaction), a skip (`skipped`), an automatic match frozen by an edit or a turn-off (`matched` + transaction), and an open occurrence of an earlier schedule (`upcoming`: once the schedule changes, its date and amount are facts; its shown status is still derived). The word `overdue` is never stored (boundary 6; M4). No read writes; no ordinary save writes a row; `transactions.commitment_id` stays null in P0. Sources: doc 15 L13 and L83 (match status derived, manual link stored), project boundary 6 (no derived value persisted), and Undo safety (a write on read bumps `canonical_version` and refuses the pending Undo). Doc 03 §7 "generated lazily" is read as "generated in memory"; Spec conflicts 1, 20, 25. Planner. | Tasks 5, 9, 11-14 |
| PL5-2 | Schedule anchor | `commitments.next_due` stores the anchor: the date the user picked (P5-6), and after a terms edit the form's new "Next due" (PL5-11). Due dates are anchor + k × 1, 3 or 12 months (k ≥ 0), never before the anchor. The anchor never moves on a read or a payment; only a terms edit or turning the bill on sets it. `created_at` marks the first occurrence as "due now" when its date is before the creation date. Planner. | Tasks 4, 5 |
| PL5-3 | Status timing | `upcoming` while due ≥ today; `overdue` from the day after the due date (prototype 1761) unless matched or skipped; `dueNow` for an unpaid occurrence dated before the bill's creation date, until the end of the period that holds the creation date, then `overdue` (P5-6, P5-7); the rule reads `created_at` and the occurrence's date, not the anchor, so it survives a freeze. A payment still matches up to 7 days after the due date and turns an overdue occurrence `matched`. A `dueNow` occurrence offers the same three actions as an overdue one (P5-5), worded "due now". A stored `upcoming` row shows `overdue` once its date has passed, unless the due-now rule above applies. Planner. | Tasks 5, 19, 22 |
| PL5-4 | Matching algorithm | One deterministic function over **every** bill, never a subset (a subset can give a different greedy result: H4). Stored `matched` and `skipped` rows apply first; their transactions leave the candidate pool. Then two passes, each in due-date order (ties by commitment id). **Pass 1:** bills with a payee, and move bills. **Pass 2:** bills with no payee; they take only rows with no payee, or with a payee that no active bill names, so a category bill never takes another bill's payment (H3). In each pass an open occurrence (derived, or a stored `upcoming` row at its stored amount under the bill's current keys: M4) takes the unassigned candidate with the smallest day distance, then the smallest amount difference, then the earliest date, then the lowest id. Eligible: kind `out` (never `back` or a correction) with the bill's payee, or with its category when the bill has no payee (P5-4); `|date − due| ≤ 7` days and `|amount − expected| × 100 ≤ 20 × expected`, both inclusive; dates across the period border (FX-08). One transaction, one occurrence (INV-08). Planner, from doc 07 §7, Q-4, FX-08. Trade-off (re-review): a bill with no payee never auto-matches a payment whose payee another active bill names; "Link a payment" is the way out, and the P5-4 copy and the overdue sheet say so (Gate G5). | Task 5 |
| PL5-5 | Move bills (G-02) | A `move` bill matches a `move` into its `to_account_id` from any other account, in the same window and band (Q-4 outranks the prototype's "any move in the period", 1759). A move bill to Outside matches moves into `outside` the same way. A move bill to a credit card uses the card test instead (PL5-29). Link a payment covers a miss. Planner. | Task 5 |
| PL5-6 | Card dues | A card due exists for each active credit card with a due day and no active `move` bill to it. Its date is the card's due day inside the current period, with 29-31 clamped to the month's last day (BD-01; the prototype's 28 cap at 1774 is a defect). Amount due for the 20 % test (P5-12) = owed at the end of D − 1, with moves into the card dated D − 5 to D − 1 added back, plus unpaid card-paid occurrences dated from the period start to D. Paid = one `move` into the card dated D − 5 to D + 7 within 20 % of the amount due (P1-12a, FX-06). Not paid: counts `max(0, live owed) + unpaid card-paid occurrences dated from the period start to D`. One function, `cardAmountDue`. Planner, P5-12. | Tasks 5, 8 |
| PL5-7 | Card-paid bill | A `kind = 'out'` bill whose `account_id` is an active (not archived) credit card. Counted only inside its card's due, never at its own date (D-20). On a card that has a `move` bill, it is covered by that move bill. Planner, from doc 06 M-12, prototype 1795-1808. | Tasks 5, 8 |
| PL5-8 | "₹X a month" (C-08) | The monthly load = Σ over active bills of expected ÷ 1, 3 or 12, each term rounded half up to the paise, shown with the money formatter. Move bills and card-paid bills count (they are obligations); card dues do not (they are not bills). Label "a month" (P2-10 accept line "₹X a month, next: Rent in 3 days"). "Next" = the earliest upcoming or due-now occurrence on or after today. Planner, from design doc 30 P2-10, P2-14 (above the prototype 3513 and doc 06 M-20). | Tasks 4, 14, 19 |
| PL5-9 | Set-aside rounding | Quarterly and yearly active bills only. Months = max(1, the month index of the period that holds the next **unresolved** occurrence − the current period's), so a yearly bill already paid this period sets aside over the months to next year's date (L3). Per month = amount ÷ months, **rounded up to the whole rupee** (rounding down would leave a shortfall on the due date). The Plan figure is the sum. Planner, from P5-8. | Tasks 4, 14 |
| PL5-10 | Price history | Creating a bill writes its first history row (amount, effective today). An amount edit appends a row only when `|new − last recorded| × 100 ≥ 5 × last recorded` and `|new − last recorded| ≥ 10,000` paise (G-46), so small rises that add up are caught against the last recorded figure. Other edits change the amount and write no row. History is display only; it never changes matching. Planner. | Tasks 4, 11, 22 |
| PL5-11 | Terms edits never rewrite the past | Terms = amount, repeats, next due date, payee, category, "Moves to" and "Paid from". A rename alone changes nothing else. A terms edit does three things in one write. **(1) Resolve** every bill under the old terms. **(2) Freeze** each occurrence of this bill that is due before today, is already matched or skipped, or is unpaid in the current period whatever its date (H2: by date, not by period; re-review LOW: the same edit gives the same result on any day of the period). An automatic match becomes a stored `matched` row. An unpaid one becomes a stored `upcoming` row at the old amount (P5-10); an unpaid one in the current period takes the new amount (P5-10 "the current period uses the new values") and is dropped instead when the new schedule has an occurrence in the current period (the user re-dated this month's bill). Stored rows are never re-dated, copied or deleted (M2). **(3) Re-anchor:** `next_due` = the form's "Next due". It must be ≥ today, later than every stored row of the bill, after the current period's end when this period's occurrence is matched or skipped, and at most today + 12 months (or the prefill, if later). The form prefills "Next due" with the first old-schedule date on or after today that is not matched or skipped. Old unresolved occurrences in later periods are dropped; the new schedule replaces them. So no never-due date comes back (H1) and no unpaid month is lost (H2). Planner, P5-10. | Tasks 4, 5, 11, 21 |
| PL5-12 | Turn off and on (T-112, P5-9) | Off, in one write: every matched occurrence, up to today and including this period's early payment (M6), becomes a stored `matched` row; skips stay; the bill's stored `upcoming` rows are deleted and every unpaid occurrence is dropped (P5-9); derived occurrences stop. On: anchor = the first old-schedule date on or after today that is later than every stored row. No delete action exists (prototype and doc 26 offer none). Planner. | Task 11 |
| PL5-13 | Buffer | Default 0 (schema; the prototype's ₹2,000 is sample data, G-68). Presets 0, ₹1,000, ₹2,000, ₹5,000, ₹10,000 (prototype 2526). Set from the Plan tab; the Preferences row (3882) waits for the Preferences screen S-30. Planner (G-34 has no decision). | Tasks 13, 19 |
| PL5-14 | Promised and Left to spend drill | Promised = the exact sum of its items (each bill and move occurrence, each unpaid card due); panel `promised` lists them with dates and status (doc 06 M-12 drill). The Left to spend sheet keeps the prototype lines (2467-2482: Money available, "Bills still to come", each move bill, each card, buffer, result), which sum exactly; its "Bills still to come" line opens the `promised` panel. Plan's "Bills still to come" row opens the panel too, not the bills list (prototype 3568; Spec conflict 23); the "Regular bills" row opens S-23. Planner. | Tasks 8, 14, 17, 19 |
| PL5-15 | "N left" (FX-07) | On each surface, N counts exactly the items inside the amount it sits beside. Planner. | Tasks 8, 17, 19 |
| PL5-16 | "I don't know your bills yet" | Only when there is no active bill and no card owing (doc 06 M-12 minimum data). With every bill paid, Promised is ₹0 and the maths sentence shows (prototype 4673's condition is a defect: it says something untrue). Planner. | Tasks 8, 17 |
| PL5-17 | Limit eligibility and list | Eligible: a spending category that is not repeating and not a system category (P5-3). "Without a limit" lists **every** eligible category without an active limit (not the prototype's first 6, 3593: with Must-pay included it would hide categories, and no other route sets a limit), Flexible first, then Must-pay, A-Z within each (BD-47). One active limit per category: `set` updates it; a second create is refused `limit_exists` (T-110). Planner. | Tasks 6, 13, 23 |
| PL5-18 | Limit spend and pace | Spend = `inCategoryMetrics` rows of the period (a back under its purchase's category; corrections out, INV-09), with PL4-9's archived rule. Elapsed days include today (`elapsedDays`). Pace from day 5. Warning ("Ahead of pace") per Q-7 in integer maths: `spend × days × 100 > 125 × limit × elapsed`, day > 10, `round(spend × days ÷ elapsed) − limit ≥ 30,000` paise, not already over. No "Behind pace": doc 06 M-15 has no such label and Q-7 changes the prototype's 1.15/0.85 pair (3432), so labels are none, on pace, ahead. `LimitRow` carries `percent` and `markerAt` from the domain, so view models do no arithmetic (L2). The warning is a displayed state; no notification exists, so "one warning per limit per month" (doc 07 §10) needs no stored record. Planner. | Tasks 6, 23, 24 |
| PL5-19 | Typical for limits | Per category: median over the newest 6 qualifying months, keeping those in which the category had spend (doc 07 §3 M-17 input and P0-15b; prototype 1751; wording corrected at Task 6), looking back over the last 6 complete months (prototype 1593 `monthKeys(6)`; corrected at Task 6 from 12); shown only with ≥ 3 qualifying months overall and ≥ 3 non-zero months for the category (doc 07 §3, G-47). Rows matched to quarterly or yearly bills and rows with `exclude_from_typical` are left out (doc 07 §2, T-40). Even count: the two middles' mean, rounded half up (prototype 1580). Options: typical, 1.2 × typical rounded to the nearest ₹500, and ₹1,000 only when that rounds to ₹0 (prototype 2555 `|| 100000`; corrected at Task 6), ₹5,000, ₹10,000, deduplicated, then custom. The irregular guard (doc 07 §3) governs comparisons, not a suggestion: the median still shows. Planner. | Tasks 6, 13, 23 |
| PL5-20 | Eligibility on every path | Turning a category with an active limit into a repeating one is refused `category_has_limit`. Merging into a repeating category deletes the source's limit (fate `dropped`; the confirm sheet says so). Planner (T-109, doc 04 L206). | Task 12 |
| PL5-21 | Accounts used by bills | Deleting an account that any bill uses is refused `account_has_bills`. Archiving one that an active bill uses is refused `account_has_active_bills` with P5-11's message; the error carries the first such bill's id so the screen links to it. Planner, P5-11. | Tasks 12, 25 |
| PL5-22 | "Paid to" | Optional. Empty means "match by category" (P5-4). The prototype's "Same as name" default (3662) would defeat P5-4, so it is not built. Planner. | Tasks 11, 21 |
| PL5-23 | Link a payment | Candidates: rows of the bill's kind that no occurrence holds (stored or derived), with the bill's payee (else category) or, for a move bill, into its account; dated from due − 31 days to today (its own read, not `readBillState`'s window: M7); newest first; at most 20. Amount is not tested (a manual link is the user's call). Planner. | Tasks 5, 11, 16 |
| PL5-24 | Record it now | The add sheet opens with a preset that names the bill and the due date (P0-11: "set the bill on the draft"). On save, the same write stores a manual link when that occurrence is not yet matched; when it is, the sheet shows the BD-02 warning first and the row saves unlinked. Deleting a linked row removes its stored link in the same declared write (FX-46: "the bill will show as unpaid"): when the current schedule still derives that date, the row is deleted and the occurrence re-derives; when it does not (a date of an earlier schedule), the row turns `upcoming` with no transaction, so the old date stays open (M4); when the bill is off, the row is deleted instead (P5-9: off drops unpaid; re-review LOW-MEDIUM). Editing a linked row keeps the link unless its kind no longer fits the bill. The Writer refuses any change set that removes a transaction a stored row holds without declaring that row (M3). Planner. | Tasks 9, 12, 18, 26 |
| PL5-25 | Next due date input | Create: from the current period's start to today + 12 months. Terms edit: the PL5-11 range and prefill (`editDefaults`, Task 5). Days 29-31 cannot be picked. Planner, from P5-6, G-45. | Tasks 4, 5, 16, 21 |
| PL5-26 | Estimates | `MetricResult.isEstimate` becomes `boolean`; Promised and Left to spend are `true`. Every surface labels them as estimates and never adds them to an actual (T-49, T-92). Planner. | Tasks 2, 14, 17, 19, 31 |
| PL5-27 | Hub rows | "Limits" arrives now (subtitle 3138). "Regular bills" waits for its report in Phase 6 (P5-2 supersedes PL4-5's "Limits and Regular bills arrive in Phase 5"). Planner. | Task 24 |
| PL5-28 | Copy gate G5 | The main thread approves the Phase 5 copy and layout batch (Task 10, NC5/ND5), logs it as BD-70 in design doc 32, lists every item under "REVIEW WHEN AWAKE" in PROGRESS.md, then adds the approved error messages to `domain/errors.ts`. A main-thread check, not an owner wait. Main thread. | Task 10 |
| PL5-29 | Move bill to a credit card (M5) | Matched by the card test (P1-12a): one move into the card dated due − 5 to due + 7 within 20 % of `cardAmountDue` at D = the bill's due date. The band against the bill's own expected amount is not used, because a card bill varies each month. Unpaid, it counts its expected amount in Promised (the card then has no separate due, PL5-6). Re-review MEDIUM: an occurrence whose `cardAmountDue` ≤ 0 is settled (nothing is owed), and an earlier-period move-to-card occurrence is never carried into Promised, because the card's balance already carries it (as PL5-30). Tests in Task 5. Planner; the owner confirms later (Awaiting owner 2). | Tasks 5, 15 |
| PL5-30 | Card-paid occurrences (L1) | **Revised by BD-76 (design doc 32, with its addendum).** An unrecorded card-paid date is counted once: in the first card due on or after it, so the amount due at D holds the open dates in (previous due date, D]. With a move bill to the card, that bill's amount holds them. A card with no due day lists each open date up to today as its own Promised item. An open date stays in Plan's "Overdue" list with its actions until it is recorded or skipped. | Tasks 5, 8, 19 |
| PL5-31 | Drills for "₹X a month" and the set-aside total (L6) | Two panels, `monthlyLoad` and `setAside`: one line per bill with its term; the lines sum exactly to the figure. Planner, from the drill contract. | Tasks 2, 14, 19 |

**Awaiting owner (log in design doc 32 and PROGRESS "Awaiting owner"; build the default behind one switch, never block):**

1. **The Split pages' Revised chip** (carried from Phase 4, Deferred line 976). Default: not built (the Phase 4 brief is silent).
2. **A move bill to a credit card is matched by the card test** (PL5-29). Alternative: the bill's own 20 % band (Q-4 as written), which fails a card bill whose amount varies. Switch: `MOVE_TO_CARD_USES_CARD_TEST = true` in `src/domain/planning.ts`.

The first draft's items 1, 3, 4 and 6 are answered by the owner as P5-9, P5-11, P5-12 and P5-10. Its item 2 ("Behind pace") is dropped: Q-7 and doc 06 M-15 decide it (PL5-18).

**Needs owner (other points; design around, never decide):**

1. **EX-10 is answered by P5-1.** The overall typical (M-17, M-18) and T-55 stay with Phase 6, so T-55 is effectively a Phase 6 test. Task 2 step 0: the main thread updates EX-10 in `Requirements_Exceptions.md` to "answered: P5-1" and asks the owner to confirm that T-55 moves to P1 (doc 22 L74).
2. **`.claude/CLAUDE.md` gap table** now also lists G-45, G-46 and G-47 as undecided (decided 2026-12-27). The main thread may correct it with `claude-md-improver`; this plan does not edit it.
3. ~~P5-12's "not netted" reading~~ **Confirmed by the owner 2026-12-27.**

## Spec conflicts found while planning

Log each open conflict at the start of the task named, in `docs/shared/Requirements_Exceptions.md` or design doc 32 (main thread). Never fix a conflict with a silent edit to a requirement.

1. **Stored vs derived occurrences.** Doc 03 §7 ("generated lazily up to a 12-month horizon") and doc 15 L11 (occurrences canonical) vs doc 15 L13 and L83 (match status derived; a manual link stored on the occurrence) and project boundary 6. Resolved by PL5-1 (stored rows hold only user facts and frozen outcomes). Task 5 step 0 logs it in design doc 32.
2. **Bill due day vs BD-01.** G-45 caps a bill's due day at 28; BD-01 maps 29-31 to the month's last day. G-45 is newer and specific to bills; BD-01 stays for card due days. The prototype's 28 cap on card dues (1774) is a defect against BD-01. Task 4 step 0.
3. **Card-paid copy.** Doc 06 M-13 "Card-paid bills count when the card is due" vs prototype 2481. BD-09 picks the prototype.
4. **Left to spend drill lines.** Doc 06 M-13 lists each commitment as its own line; the prototype sheet aggregates plain bills (1813). The sheet follows the prototype (D-29); the aggregated line opens the per-item `promised` panel (PL5-14).
5. **"N left".** Prototype 3568 counts every pending bill while the amount holds card dues as well; FX-07 (design doc 33) requires one set. PL5-15.
6. **"I don't know your bills yet".** Prototype 4673 shows it whenever Promised is 0; doc 06 M-12 only when none are entered. The prototype line is untrue when every bill is paid: PL5-16.
7. **Amount sheet body.** Prototype 2628 "Changing this records a price change…" vs G-46. New copy in NC5.
8. **History on every change.** Doc 03 §6 "Appended whenever `expected_amount_paise` changes" vs G-46 ("recorded … only when"). Design doc 32 wins: PL5-10. Task 11 step 0.
9. **"₹X a month".** Doc 06 M-20 (matched sum), doc 08 §7 (normalised load), prototype 3513 (monthly bills only) and design doc 30 P2-10/P2-14 (normalised, separate label). Doc 30 §9 outranks the prototype: PL5-8.
10. **T-111 to T-113 timing.** Doc 28 lists them in Phase 5 (L51) and Phase 6 (L58). P5-2 puts detection (T-113) and the T-111 notice in Phase 6; T-111's history half and T-112 are built now (they are CRUD).
11. **Regular bills hub row.** PL4-5 "Limits and Regular bills arrive in Phase 5" vs P5-2. PL5-27.
12. **Loan wording.** Prototype 2473 (the Money available sheet body, "Loans and credit cards are not counted here"; not built yet, and any task that builds it drops "Loans and"), 2481 ("loan payments"), 2683 ("A loan, a card, …"), 3637 ("A loan EMI, …") vs D-03c and EX-07. The words go; the replacements are NC5 (gate G5).
13. **"Add a regular bill" FAB** (prototype 3024) vs D-08: an inline button on S-23; the FAB keeps one meaning.
14. **Period-bound matching** (prototype 1760, 1780-1788) vs Q-4 and FX-08: PL5-4 searches adjacent due dates across the border.
15. **"Without a limit" leaves out Must-pay** (prototype 3593) vs P5-3: P5-3 wins; PL5-17 also shows every eligible category.
16. **"Behind pace" 0.85** (prototype 3432) vs Q-7 ("Prototype uses 1.15 / 0.85: change") and doc 06 M-15 (no such label). Not built (PL5-18).
17. **Buffer default.** Schema 0 vs the prototype's sample ₹2,000: PL5-13.
18. **Move-bill matching.** Prototype 1759 vs Q-4: PL5-5. Task 5 step 0.
19. **Overdue carry-over.** Prototype 1761 (this period only) vs M-12 and P5-7: P5-7 wins.
20. **Write-time matching.** Doc 26 §5 "On every new `out`, the service attempts a match" vs doc 15 L83 ("Automatic matches are re-derived"): derived (PL5-1). The observable rule is the same; no row is written.
21. **A new yearly bill never falls due** (prototype 1771, no due month) vs P5-6: the next-due-date field fixes it.
22. **"Paid to" defaults to the name** (prototype 3662) vs P5-4: PL5-22.
23. **Plan "Bills still to come" target.** Prototype 3568 opens the bills list; doc 06 M-12 and the Phase 4 drill rule ("every figure drills to rows that sum to it") need the items. PL5-14; the layout is ND5 (gate G5).
24. **0 limits read "all on track"** (prototype 3577): a defect. The section shows its empty state (doc 18 L40).
25. **Record-now link storage.** Design doc 30 P0-11 "set `commitmentId` on the draft … keep it when saved" vs doc 15 L83 ("a manual link … is stored on the occurrence"). The preset names the bill (P0-11's intent) and the link is the occurrence row (doc 15); one place for one fact. PL5-24.
26. **Set-aside basis.** Design doc 30 P1-52/P2-14 ("against the chosen year start", example ÷ 12) vs P5-8 (months until the next due date). Design doc 32 wins.
27. **The prototype's two comments on private accounts** (1792-1794 vs 1815). D-05 decides: private accounts count in Promised and Left to spend; only their amounts are masked.
28. **Turning a bill off.** T-112 ("history retained") and P5-7 (unpaid stays until handled) vs P5-9 (turning off drops unpaid occurrences). Owner override: P5-9 wins. Task 11 step 0: the main thread logs it in `Requirements_Exceptions.md`.
29. **Move bill to a credit card.** Q-4's band against the bill's amount vs a card bill that varies each month: PL5-29 uses the card test (Awaiting owner 2). Task 5 step 0.
30. **P5-10's "current period uses the new values" vs freezing by date** (H2). An unpaid current-period occurrence due before today is kept (not lost) and takes the new amount; it is dropped only when the new schedule has its own occurrence in this period (PL5-11).

## Global Constraints

- **Design brief wins over task text for UI:** `docs/build/design/phase-2-ui-brief.md`, the Phase 3 and Phase 4 addenda, and the Phase 5 addendum `docs/build/design/phase-5-ui-brief.md` (Task 10) once gate G5 passes. Where a task describes a screen differently, build what the brief says.
- **Scope:** doc 28 Phase 5 plus PL4-1 to PL4-3, minus P5-1's and P5-2's Phase 6 items. No loan or lending copy (D-03c, EX-07, L-07).
- **Boundaries** (doc 25 §12; `npm run check` enforces B-SQL, B-DOMAIN, B-APP-DATA, B-FORMAT, NET, SQL-AGG and REPORT-ARITH): no financial arithmetic outside `domain/`; `PlanService`, `LimitService`, `CommitmentService`, `ReportService` and `readBillState` select, group and attach drills only; view models format and never add, subtract or divide money; SQL returns rows, never an aggregate of money · no SQL outside `data/` · no platform or framework type in `domain/` · `app/` never imports `data/` · no money or percent formatted outside `src/app/format/` · no derived value persisted (PL5-1) · no networking API · every write path re-asserts invariants, INV-08 included: Task 5 adds `assertOccurrenceRows`, and Task 9 makes the Writer run it whenever a change set touches `commitment_occurrences` or removes a transaction (delete, edit, Undo, the D-22 split cascade; M3). Task 2 extends `REPORT_ARITH_FILES` with `src/application/{planService,limitService,commitmentService,billState}.ts` and the new view models. Reviewers still read each diff for an operator on two Money values.
- **One function per figure** (doc 08 §8, FX-04): an occurrence's status comes only from `resolveOccurrences` through `readBillState`; Promised and Left to spend only from `promised()` and `leftToSpend()` (Task 8) through `PlanService`; a limit row only from `limitRow()` (Task 6) through `readLimitRows` (Task 13). Home and the Plan hero show the same Left to spend (FX-28); the limits list, the limits report, the Plan bars and the category screen show the same limit row.
- **Money:** branded integer paise; every operation asserts `Number.isSafeInteger`. Ratios (20 %, 5 %, 1.25, 0.85, 1.2) are integer comparisons (`a × 100 ≤ 20 × b`), never a float in an intermediate. Bar fills are plain layout numbers from the domain, not money.
- **Dates and periods:** every range comes from `periodRange(key, today, monthStartDay)` with the stored `month_start_day` (G-41 untouched). Due dates are calendar dates; the horizon is the current period's end.
- **No write on read.** No service read writes a row or bumps `canonical_version`. An ordinary save writes exactly what it wrote in Phase 4: the add-flow save pins in `code/perf/addFlow.perf.tsx` must not change (Tasks 9, 12).
- **Source precedence** (`.claude/CLAUDE.md`): design doc 32 > design doc 33 > design doc 30 §9 > the prototype > the spec. Build the fixed behaviour (FX-06, FX-07, FX-08, FX-17, FX-18, FX-28, FX-46), never the defect.
- **Undecided gaps:** none of the remaining ones (G-30, G-38, G-40, G-41, G-60) is touched. Any G-xx a task meets: stop, log it under "Awaiting owner", skip the task and continue with independent tasks.
- **Not built:** prototype scaffolding (G-67, G-68) and its sample bills and limits (1144-1160); detection and "Looks like a regular bill" (3602-3608); the Regular bills report (3510-3530) and its hub row; price-change banners and insight cards (4604-4625); reminders "Bills coming up" (3888, D-28; not in doc 28 Phase 5); the Preferences buffer row (S-30 not built); a bill delete action (no source offers one); `custom_days`.
- **Visual tokens and copy:** colours from the prototype CSS blocks through `useTheme()`; type tokens as FX-24 (Home card, Plan hero `--type-hero`); copy from the prototype unless design docs 32 or 33 or doc 30 §9 change it; every other line from the approved Phase 5 addendum. A negative Left to spend uses the attention colour (prototype 3563), never red text alone (doc 19). Targets ≥ 48 dp (FX-23).
- **Reload:** every new screen reloads on focus through `useReloadOnFocus` (`app/useReloadOnFocus.ts`) and on the write tick through `useReloadOnWrite`, with the latest-load guard. No screen keeps a financial value across a write (doc 26 §12).
- **Screen states:** every new screen renders FirstUse, Empty, Partial, Complete, Loading (skeleton after 300 ms) and Error with Retry through `ScreenState` (doc 25 §7, T-70). "Cannot compute" is a `dataState`, never a zero.
- **Masking** (D-05, D-05c, D-05e): private accounts count in every Phase 5 total; Received rows into a private account show dots in the link-payment picker; totals stay visible.
- **Real data:** the owner's phone holds real data. **No schema change, no migration** (inventory §9). A task that finds one necessary stops and asks: it would need a forward v2 migration that keeps every row, tested on a Phase 4 database dump.
- **Dependencies:** none new. Never `expo-updates`, `expo-dev-client`, `expo-constants`, analytics, crash reporting, ads or a network package. Read the docs of the installed version before any Expo, React Native or React Navigation API.
- **Test data and helpers:** seed `pf-tracker-v1`, anchor `2026-08-16`, `testClock(ANCHOR_TIMESTAMP)`, `seededIdGenerator(...)` (doc 23). Reuse `loadDataset(spec)`, the D-01, D-02, D-06, D-10, D-12, D-14 generators, `countingExecutor`, `reportWalk.ts`, and the Phase 3/4 helpers (`rupees()`, `month()`, `invariantsHold()`). Every test that opens `node:sqlite` starts with `/** @jest-environment node */`, or `/// <reference types="node" />` for an RNTL test. Expected figures are literal paise or come from an independent manifest, never from the code under test.
- **UI tests** assert rendered text, roles, accessible labels, state changes, handlers and error states, never pixel values, hex colours or style class strings. They use real services over `openNodeSqliteDatabase(':memory:')` where possible.
- **Shared files owned by the main thread:** `src/domain/errors.ts` (Task 10 step 4), `docs/build/PROGRESS.md`, `src/app/navigation/routes.ts` (Task 2 adds the types), `src/app/navigation/RootNavigator.tsx` (Task 27), `src/application/createServices.ts` (Task 14), `code/scripts/scan.js` (Task 2), and every entry in design doc 32 and `Requirements_Exceptions.md`. Agents never edit these files.
- **Git:** branch `feat/app-build`. Standing approval (docs/build/README.md "Task end"): commit and push once `npm run check` is green and the reviewers approve. Ask the owner first for a package, an unresolved review finding, merging to `main`, the EAS build, a schema change, or anything irreversible. Subagents never commit or push.
- **Tracker** (docs/build/README.md): write ahead (`[~]`) before each step; `[x]` with fresh command output after.
- **Agents:** at most **4 agents at once, reviewers included**; an inline task counts as one. A group's reviews run after its workers return, in task order, in waves that keep the total at 4 or fewer. A dispatched task touches at most 3 source files (tests excluded) unless the task says why. Dispatched workers run in their own git worktree (docs/build/README.md "Worktree agents", rules 1-4, including the node_modules junction rule); the main thread applies each diff in task-number order and runs C1 on the result.

### Close-out steps (referenced by every task as C0-C4)

- **C0 (first step):** copy `docs/build/tasks/_TEMPLATE.md` to `docs/build/tasks/P5-Tnn.md`. Fill Goal, Done when, Files, Mode. Mark it `[~]`. The main thread sets Task, Status `[~]` and Next action in `docs/build/PROGRESS.md`. Before Task 1, the main thread replaces the "Phase 4 tasks" checklist in PROGRESS.md with a "Phase 5 tasks" checklist (the 33 titles below; Phase 4 keeps one summary line) and sets the Phases table row 5 to "in progress".
- **C1:** in `code/`, run `npm run check` (scans, typecheck, tests, perf gate). Expected: exit 0. Quote `Tests: N passed, N total` and the exit code in the task log. A changed read count in a perf gate is re-pinned on purpose, with old and new values in the log.
- **C2:** mark the steps `[x]` in the task log with the evidence. The main thread marks the task `[x]` in PROGRESS.md, adds a "Last verified state" line and sets Next action.
- **C3:** `git add` exactly the task's files plus its task log (the main thread adds PROGRESS.md). Dispatch the reviewers with the diff (risk level in the task header: normal = one combined reviewer, sonnet, high effort; high = a spec reviewer and a quality reviewer as separate agents; the spec reviewer is opus, high, for Tasks 5, 8, 11 and 14, reason: they set the matching and Promised contract every later phase reads). Every reviewer checks "no money arithmetic outside `domain/`, none in SQL, no write on read" by reading the diff. Fix confirmed findings; re-run C1.
- **C4:** on a green C1 and reviewer approval, the main thread runs `git commit -m "<message>" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"` and `git push`, and records the hash in the task log. If any "ask the owner" condition holds, it writes the proposed message under "Awaiting owner" in PROGRESS.md and stops instead.

### UI flow (global rule F9, for Tasks 10, 16-27, 29, 33)

1. **Decide:** Task 10 writes the addendum with the `ui-ux-pro-max` skill (and `dataviz` as advice for the limit bars and the pace marker only). The prototype is the aesthetic authority (D-29); the addendum maps it and lists every new line and layout for gate G5.
2. **Build:** each screen task reads all four briefs and uses the `frontend-design` skill. It never re-decides direction.
3. **Polish:** Task 33 reviews every Phase 5 screen with `design-taste-frontend` (app-screen mode).
4. **Verify:** RNTL tests in every task; the browser check on Expo web at the phase close (Playwright); the owner's phone in Expo Go later.

Load one design skill per phase. A screen task loads only `frontend-design`.

## Review Focus

1. **One matching truth.** Every occurrence status on every surface (Plan, Home, bills list, bill screen, transaction detail, the typical exclusion) comes from `resolveOccurrences` through `readBillState`. Pinned in Tasks 5, 9, 31.
2. **Never double-counted** (doc 28 "Done when"). A matched or skipped occurrence is out of Promised; a card-paid bill counts once, inside its card's due; a card with a `move` bill has no separate due; Promised = Σ items to the paise; Left to spend lines satisfy `available − promised − buffer = left`; recording a bill's payment leaves Left to spend unchanged (P0-11). Pinned in Tasks 5, 8, 14, 31.
3. **No write on read; ordinary saves unchanged.** No read bumps `canonical_version`; the add-flow save pins do not move; a pending Undo survives opening every Phase 5 screen. Pinned in Tasks 9, 12, 14, 31.
4. **Edits never rewrite the past** (PL5-11, PL5-12): a terms edit freezes every occurrence due before today and re-anchors at or after today; no stored row is re-dated or copied; no never-due date comes back; no unpaid month is lost. Pinned in Tasks 5, 11, 31.
9. **Matching is fair and global.** Payee bills match before category bills, a category bill never takes a payment whose payee another bill names, and every caller resolves all bills (no subset). Pinned in Tasks 5, 9, 31.
5. **Integer maths in the domain only.** SQL-AGG and REPORT-ARITH (extended) fail the check; reviewers read the rest. Pinned in Task 2 and every task.
6. **Estimates are labelled and never summed with actuals** (T-49, T-92). Pinned in Tasks 14, 17, 19, 31.
7. **Limits honour INV-09, PL4-9 and eligibility on every path** (set, category flip, merge). Pinned in Tasks 6, 12, 13, 31.
8. **No screen is blank; every figure drills.** Each new screen renders all six states; every displayed figure carries a `DrillQuery` or an explanation whose lines sum to it (Promised and Left to spend included). Pinned in Tasks 14, 27, 31.

## File map

| Path (under `code/`) | Responsibility | Task |
|---|---|---|
| `src/app/screens/transactions/TransactionDetailScreen.tsx`, `src/app/viewmodels/addSheetModel.ts`, `src/app/screens/settings/CategoryEditorScreen.tsx`, `src/app/screens/transactions/TransactionsScreen.tsx` | Carried Phase 4 fixes | 1 |
| `src/domain/planning.ts` (new), `src/domain/entities.ts`, `src/domain/reports.ts`, `src/app/navigation/routes.ts`, `scripts/scan.js` | Phase 5 contracts and constants; estimate flag; route types; scan list | 2 |
| `src/domain/changeSet.ts`, `src/data/repositories/rowSnapshotRepository.ts` | Snapshots of occurrences and history (Undo) | 3 |
| `src/domain/commitments/schedule.ts` (new), `src/domain/commitments/amounts.ts` (new), `src/domain/validation/commitmentRules.ts` (new) | Due dates, due now, set-aside, monthly load, price change; bill validation | 4 |
| `src/domain/commitments/matching.ts` (new), `src/domain/commitments/cardDues.ts` (new), `src/domain/invariants.ts` | `resolveOccurrences`, freeze plan, link candidates; card dues; INV-08 for stored rows | 5 |
| `src/domain/metrics/limits.ts` (new), `src/domain/metrics/typical.ts` (new) | M-14, M-15, eligibility, options; per-category typical | 6 |
| `src/data/repositories/{commitmentRepository,limitRepository}.ts` (new), `src/data/repositories/preferencesRepository.ts` | Bills, history, stored occurrences; limits; buffer | 7 |
| `src/domain/commitments/promised.ts` (new) | Promised, Left to spend, sheet lines, N | 8 |
| `src/data/repositories/transactionRepository.ts`, `src/application/billState.ts` (new), `src/data/writer.ts` | Lean reads; the one bill-state reader; the Writer's INV-08 check | 9 |
| `docs/build/design/phase-5-ui-brief.md` (new); `src/domain/errors.ts` (main thread, after G5) | Addendum; error messages | 10 |
| `src/application/commitmentService.ts` (new) | Bills: create, edit, turn off/on, link, skip, candidates | 11 |
| `src/application/{transactionService,accountService,categoryService}.ts` | Record-now link, linked-row edit and delete; account and category rules | 12 |
| `src/application/limitService.ts` (new), `src/application/preferencesService.ts` | Limits, suggestions, `readLimitRows`; buffer setter | 13 |
| `src/application/planService.ts` (new), `src/application/reportService.ts`, `src/application/createServices.ts` | Plan and Home figures, panels; limits report, hub and category limit; wiring | 14 |
| `src/testfixtures/d02bills.ts` (new), `src/testfixtures/dataset.ts`, `src/testfixtures/load.ts` | D-02B with bills, limits and an independent manifest | 15 |
| `src/app/components/{LimitBar,DueDateSheet,OverdueSheet}.tsx` (new) | Shared Phase 5 parts | 16 |
| `src/app/screens/home/HomeScreen.tsx`, `src/app/viewmodels/homeModel.ts`, `src/app/components/LeftToSpendSheet.tsx` (new) | Home Left to spend and its sheet | 17 |
| `src/app/screens/add/AddSheet.tsx`, `src/app/viewmodels/addSheetModel.ts` | Bill preset and BD-02 warning | 18 |
| `src/app/screens/plan/PlanScreen.tsx` (new), `src/app/viewmodels/planModel.ts` (new), `src/app/screens/plan/BufferSheet.tsx` (new) | S-22 | 19 |
| `src/app/screens/plan/CommitmentsScreen.tsx` (new), `src/app/viewmodels/commitmentsModel.ts` (new) | S-23 | 20 |
| `src/app/screens/plan/CommitmentEditorScreen.tsx` (new), `src/app/viewmodels/commitmentEditorModel.ts` (new), `src/app/screens/plan/BillFieldSheets.tsx` (new) | S-24 new and edit form | 21 |
| `src/app/screens/plan/BillScreen.tsx` (new), `src/app/viewmodels/billModel.ts` (new), `src/app/screens/plan/BillAmountSheet.tsx` (new) | S-24 bill detail | 22 |
| `src/app/screens/plan/LimitsScreen.tsx` (new), `src/app/viewmodels/limitsModel.ts` (new), `src/app/screens/plan/LimitSheet.tsx` (new) | S-25, S-26 | 23 |
| `src/app/screens/reports/LimitsReportScreen.tsx` (new), `src/app/viewmodels/reportsHubModel.ts`, `src/app/screens/reports/ReportsHubScreen.tsx` | S-18 and the hub row | 24 |
| `src/app/screens/settings/SettingsScreen.tsx`, `src/app/screens/onboarding/OnboardingScreen.tsx`, `src/app/screens/accounts/AccountDetailScreen.tsx`, `src/app/components/DueDayPicker.tsx` | Settings rows, onboarding "Add a bill", card due-day hint | 25 |
| `src/app/screens/transactions/TransactionDetailScreen.tsx`, `src/app/viewmodels/transactionDetailModel.ts`, `src/app/screens/add/LinkedAmountSheet.tsx` | "Bill" row and linked-row warnings | 26 |
| `src/app/navigation/{RootNavigator,AppTabBar}.tsx`, `src/app/components/Icon.tsx`, `src/app/__tests__/screenStates.test.tsx` | Plan tab, stacks, six-state sweep | 27 |
| `code/perf/plan.perf.tsx` (new) | Plan, Home, bills and limits read gate | 28 |
| `src/app/screens/reports/CategoryReportScreen.tsx`, `src/app/viewmodels/categoryReportModel.ts` | FlatList (M4) and the limit section | 29 |
| `src/application/reportService.ts`, `src/data/repositories/transactionRepository.ts`, `code/perf/reports.perf.tsx` | Category read filter (M2) | 30 |
| `src/application/__tests__/acceptance.planning.test.ts` (new), `src/application/__tests__/planDrills.test.ts` (new) | Group H and friends; drill property | 31 |
| `src/app/screens/settings/CategoryEditorScreen.tsx`, `src/app/screens/reports/WhereItGoesScreen.tsx`, `src/app/screens/reports/OverviewScreen.tsx` | Re-render and reload polish (L5-L7) | 32 |
| `src/app/__tests__/a11y.test.tsx` | Phase 5 screens; polish review | 33 |

Tests live beside the code in `__tests__/` folders (scan tests in `code/scripts/__tests__/`).

## Order and parallel groups

Groups run in letter order. All tasks in one group start together and share no file. A group has at most 4 tasks; an inline task counts as one. High-risk tasks get both reviews before the next group starts.

**Gate G5.** UI Tasks 16-27 start only after the main thread approves the Task 10 addendum and adds the approved error messages (PL5-28). Task 10 runs in Group C, so G5 is a main-thread step before Group E's services (which return those error rules) and Group F.

| Group | Tasks | Why they can run together (dependencies already met) |
|---|---|---|
| A | 1 ∥ 2 (inline) ∥ 3 | Carried screen fixes vs contracts vs snapshot tables: no shared file |
| B | 4 ∥ 6 ∥ 7 | Schedule vs limits vs repositories; all need 2 only |
| C | 5 ∥ 8 ∥ 10 (inline) | Matching (imports Task 4's schedule functions, now landed: M1) vs Promised (pure over Task 2's `OccurrenceView` and `CardDue` types; its tests build them by hand) vs the addendum (docs) |
| D | 9 (alone) | Lean reads, `readBillState` and the Writer's INV-08 check (needs 5, 7) |
| E | 11 ∥ 12 ∥ 13 ∥ 14 (inline) | Bills service vs write-path rules vs limits service vs plan and report figures (all need 3, 7-9, G5); Task 14 takes `readLimitRows` after Task 13's diff lands and wires all services last |
| F | 15 ∥ 16 ∥ 17 ∥ 18 | D-02B (needs 11, 13) vs shared components vs Home (needs 14) vs the add-sheet preset (needs 12) |
| G | 19 ∥ 20 ∥ 21 ∥ 22 | Plan hub vs bills list vs bill form vs bill screen (need 14, 16; 22 needs 18) |
| H | 23 ∥ 24 ∥ 25 ∥ 26 | Limits screens vs limits report vs Settings/onboarding/card hint vs transaction detail |
| I | 27 (inline) ∥ 28 ∥ 29 ∥ 30 | Tab and stacks (needs 17-26) vs perf gate (needs 14, 15) vs CategoryReport (needs 14) vs category read filter (needs 14) |
| J | 31 ∥ 32 | Acceptance and drill property (tests only) vs L5-L7 polish |
| K | 33 (alone) | Polish and accessibility across Phase 5 screens |

## T-id coverage

| T-id | Task | Note |
|---|---|---|
| T-106 | 4, 31 | `scheduleDates` gives 12 monthly, 4 quarterly or 1 yearly dates from the anchor to today + 12 months. |
| T-107 | 5, 8, 31 | A matched occurrence (auto or manual) is out of Promised. |
| T-108 | 5, 8, 19, 20, 22, 31 | An overdue occurrence is in Promised and shows the overdue line with its three actions on the bill and in Plan, never on Home (P5-5). |
| T-109 | 6, 12, 13, 23, 31 | `set` on a repeating category returns `limit_on_repeating_category` with its message; the category flip and a merge cannot create the state. |
| T-110 | 13, 31 | A second create is refused `limit_exists`; `set` updates the one active limit. |
| T-111 (history half) | 4, 11, 22, 31 | A qualifying edit appends history; ₹649 → ₹549 reads "went down"; a ₹50 change appends nothing (P2-15). The notice is Phase 6. |
| T-112 | 11, 31 | Off: no future occurrence, matched and skipped history kept (this month's early payment included); unpaid dropped from Promised per P5-9 (an owner override of T-112's wording, Spec conflict 28); on: no back-dated overdue. |
| T-87, T-88 | 5, 31 | D-02B: two payments, one occurrence, the closer matches; paid 9 days early: overdue after the due date, Link a payment fixes it. |
| T-40 | 4, 6, 22, 31 | ₹12,000 yearly: set-aside on the bill and in Plan; its matched payment is out of the category typical. |
| T-44 | 6, 24, 31 | Day 3: progress only, no pace label. |
| T-49, T-92 | 14, 17, 19, 31 | Promised and Left to spend carry `isEstimate: true`, every surface labels them, and no figure adds an estimate to an actual. |
| T-70, T-72 | 27 | Every new screen non-blank on an empty database; Back from each Plan drill returns to its origin. |
| FX-08, FX-18, P0-11, P1-12, P1-15, P2-14, P2-15 | 5, 12, 18, 22, 23, 31 | Design accept lines (inventory §4). |

Not in Phase 5: T-111's notice and T-113 (P5-2); T-55, T-56 and the overall typical (P5-1; Needs owner 1).

## Carried items

| Phase 4 Deferred line | Where |
|---|---|
| 959 Duplicate on an archived account's row; 960 Move "From" = preselected "To"; 961 CategoryEditor month key; 962 TransactionsScreen `loadMore` period | Task 1 |
| 963 `category()` read (M2) | Task 30 (polish) |
| 965 CategoryReport ScrollView (M4) | Task 29 (polish) |
| 966 L5-L7 | Task 32 (polish) |
| 976 Split pages' Revised chip | Awaiting owner 1 |
| 997 `baselineSpend` and non-monthly bills | Task 6 (per-category typical); the overall baseline stays Phase 6 |
| 971 "Typical" in manifests | Task 15 (per-category); the overall typical stays Phase 6 |
| 999-1000 Left to spend on Home, card due-day hint, BD-09 copy, T-49, T-92, hub Limits row, buffer default, `isEstimate` | Tasks 2, 13, 14, 17, 24, 25 |
| PROGRESS: T-109 through a merge | Task 12 |

---

### Task 1: Carried Phase 4 fixes — dispatch (worker, sonnet, medium) · Group A

**Files:**
- Modify: `code/src/app/screens/transactions/TransactionDetailScreen.tsx` (or its view model, whichever holds the action list), `code/src/app/viewmodels/addSheetModel.ts`, `code/src/app/screens/settings/CategoryEditorScreen.tsx`, `code/src/app/screens/transactions/TransactionsScreen.tsx`
- Test: the existing tests beside each file
- Four files: four independent one-function fixes, each with its own RED test (the owner asked for them as the first task).

**Error rules:** none.

**Interfaces:**
1. **Duplicate on an archived account** (Phase 4 Deferred 959): TransactionDetail offers no "Duplicate to today" when the row touches an archived account (the service refuses it with `archive_account_selected`).
2. **Move "From" = preselected "To"** (960): while the user has not picked "To" themselves, picking a "From" that equals the preselected "To" re-runs the BD-68 "To" default (first active account that is not From). A flag records a user pick; a user-picked "To" is never replaced.
3. **CategoryEditor month key** (961): the "Spent" row captures the month key with `spent` at load and passes it to `CategoryReport`, not `'this'`.
4. **TransactionsScreen `loadMore`** (962): resolve period `'this'` to the loaded month key once per load; `loadMore` uses that key.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** (1) an archived account's row shows no Duplicate action, an active one does; (2) Move mode: To preselected B, pick From B → To becomes another account and Save is enabled; pick To = C by hand, then From = C → To stays C (Save blocked, as now); (3) the editor loaded on 31 Aug with the clock moved to 1 Sep: pressing "Spent" navigates with `{ month: '2026-08' }`; (4) list loaded on 31 Aug, clock moved to 1 Sep, `loadMore` still pages August.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest TransactionDetail addSheetModel CategoryEditor TransactionsScreen`. Expected: FAIL on the four new cases.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command, then `cd code && npm run check`.
- [ ] **Step 5: C1-C3.** Stage the files and tests.
- [ ] **Step 6: C4.** Message: `Fix four carried Phase 4 items: no Duplicate on archived rows, Move To default, month keys in the category editor and list paging (Phase 5 T01)`.

---

### Task 2: Phase 5 contracts, estimate flag, route types and scan list — inline (high risk) · Group A

**Files:**
- Create: `code/src/domain/planning.ts`
- Modify: `code/src/domain/entities.ts`, `code/src/domain/reports.ts`, `code/src/app/navigation/routes.ts` (types only), `code/scripts/scan.js`
- Test: `code/src/domain/__tests__/planning.test.ts`, `code/src/domain/__tests__/reports.test.ts`, `code/scripts/__tests__/scan.test.js`
- Five files, all types, constants or the scan list (mechanical).

**Error rules:** none (the error rules arrive with gate G5, Task 10 step 4).

**Interfaces:**

```ts
// domain/planning.ts (types and constants only; no platform type)
export type Cadence = 'monthly' | 'quarterly' | 'annual';            // G-45; 'custom_days' is never written
export const CADENCE_MONTHS: Readonly<Record<Cadence, 1 | 3 | 12>> = { monthly: 1, quarterly: 3, annual: 12 };
export const MAX_DUE_DAY = 28;                                        // G-45
export const HORIZON_MONTHS = 12;                                     // T-106
export const MATCH_WINDOW_DAYS = 7, MATCH_TOLERANCE_PCT = 20;         // doc 07 §7, Q-4
export const CARD_WINDOW_BEFORE_DAYS = 5, CARD_WINDOW_AFTER_DAYS = 7; // P1-12a
export const PRICE_CHANGE_MIN_PCT = 5, PRICE_CHANGE_MIN_PAISE = 10_000; // G-46
export const LINK_LOOKBACK_DAYS = 31, LINK_MAX = 20;                  // PL5-23
export const PACE_FROM_DAY = 5, WARN_AFTER_DAY = 10, WARN_PACE_PCT = 125, WARN_OVERRUN_PAISE = 30_000; // Q-7
export const TYPICAL_MONTHS = 6, TYPICAL_LOOKBACK_MONTHS = 6, TYPICAL_MIN_MONTHS = 3; // doc 07 §3, PL5-19
export const SUGGESTED_FIXED_PAISE = [500_000, 1_000_000] as const;   // G-47
export const BUFFER_PRESETS_PAISE = [0, 100_000, 200_000, 500_000, 1_000_000] as const; // prototype 2526
export const MOVE_TO_CARD_USES_CARD_TEST = true;                      // PL5-29, Awaiting owner 2

export interface Commitment {
  id: CommitmentId; name: string; kind: 'out' | 'move';
  payeeId: PayeeId | null; categoryId: CategoryId | null;             // category iff out
  accountId: AccountId | null; toAccountId: AccountId | null;         // toAccount iff move
  expected: Money; cadence: Cadence;
  anchor: IsoDate;                                                     // commitments.next_due (PL5-2)
  isActive: boolean; createdAt: IsoTimestamp; updatedAt: IsoTimestamp;
}
export interface AmountChange { id: string; commitmentId: CommitmentId; amount: Money; effectiveFrom: IsoDate; createdAt: IsoTimestamp }
export interface StoredOccurrence {                                    // only user facts and frozen outcomes (PL5-1)
  id: OccurrenceId; commitmentId: CommitmentId; dueDate: IsoDate; expected: Money;
  status: 'matched' | 'skipped' | 'upcoming';                         // 'upcoming' = an open date of an earlier schedule; 'overdue' is never written
  transactionId: TransactionId | null; matchedAt: IsoTimestamp | null;
}
export type OccurrenceStatus = 'upcoming' | 'dueNow' | 'overdue' | 'matched' | 'skipped';
export interface OccurrenceView {
  commitmentId: CommitmentId; dueDate: IsoDate; expected: Money; status: OccurrenceStatus;
  transactionId: TransactionId | null; paidAmount: Money | null; paidOn: IsoDate | null;
  stored: boolean; manual: boolean; cardPaid: boolean;
}
export interface MatchCandidate {
  id: TransactionId; kind: 'out' | 'move'; date: IsoDate; amount: Money;
  payeeId: PayeeId | null; categoryId: CategoryId | null; fromAccountId: AccountId | null; toAccountId: AccountId | null;
}
export interface CardDue { accountId: AccountId; dueDate: IsoDate; amountDue: Money; paid: { transactionId: TransactionId; date: IsoDate } | null; counted: Money }
export type PromisedItem =
  | { kind: 'bill' | 'move'; commitmentId: CommitmentId; dueDate: IsoDate; status: 'upcoming' | 'dueNow' | 'overdue'; amount: Money }
  | { kind: 'card'; accountId: AccountId; dueDate: IsoDate; amount: Money };
export interface Promised { total: Money; items: PromisedItem[]; known: boolean }   // known false: M-12 insufficient (PL5-16)
export interface LeftToSpend { available: Money; promised: Money; buffer: Money; left: Money }
export type PaceLabel = 'none' | 'on' | 'ahead';                     // no 'behind' (PL5-18)
export interface LimitRow {
  limitId: LimitId; categoryId: CategoryId; limit: Money; spent: Money; remaining: Money; over: boolean; pace: PaceLabel;
  percent: number;                                                     // round(spent × 100 ÷ limit), for "X of Y, Z per cent" (L2)
  fill: number; markerAt: number | null;                               // layout numbers 0..1; markerAt = elapsed ÷ days, null before day 5
}
export interface LimitOption { amount: Money; isTypical: boolean }
export interface SpendingLimit { id: LimitId; categoryId: CategoryId; amount: Money; isActive: boolean; createdAt: IsoTimestamp; updatedAt: IsoTimestamp }
```

- `entities.ts`: branded `CommitmentId`, `OccurrenceId`, `LimitId`; `Preferences` gains `bufferPaise: Money`.
- `reports.ts`: `isEstimate: boolean` in `MetricResult`; `okMetric` takes `options.estimate?: true`; `InsufficientReason` gains `'noAccounts' | 'noBills'`; `ExplainId` gains `'promised' | 'leftToSpend' | 'monthlyLoad' | 'setAside'` (PL5-31); an `ExplanationPanel` line gains optional `status?: 'paid' | 'due' | 'dueNow' | 'overdue'` and `ref?: 'available' | 'bills' | 'bill' | 'move' | 'card' | 'buffer' | 'left'`.
- `routes.ts`: `PlanRoutes = { Commitments: undefined; CommitmentEditor: { commitmentId?: string } | undefined; Bill: { commitmentId: string }; Limits: undefined }`. `PlanStackParamList = PlanRoutes & AccountRoutes & Pick<ReportRoutes, 'CategoryReport' | 'TransactionDetail' | 'DrillList'> & { Plan: undefined }`. `ReportsStackParamList` gains `LimitsReport: undefined; Limits: undefined`. `SettingsStackParamList` gains `PlanRoutes`. `RootTabParamList` gains `PlanTab` (registered in Task 27).
- `scan.js`: `REPORT_ARITH_FILES` gains `src/application/{planService,limitService,commitmentService,billState}.ts` and `src/app/viewmodels/{planModel,commitmentsModel,commitmentEditorModel,billModel,limitsModel}.ts`.

- [ ] **Step 0: C0.** Main thread: update EX-10 to "answered by P5-1" (Needs owner 1); log PL5-1 to PL5-31 in design doc 32 at the tasks named.
- [ ] **Step 1: Write the failing tests:** `CADENCE_MONTHS` covers exactly the three cadences; an estimate built with `okMetric(v, p, null, { estimate: true, explain: 'leftToSpend' })` has `isEstimate` true and survives `JSON.parse(JSON.stringify())`; `scan.test.js`: a planted `src/application/planService.ts` importing `addMoney` fails with REPORT-ARITH, the same import in `src/domain/x.ts` passes; the real tree passes.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest planning reports scripts/__tests__/scan`. Expected: FAIL.
- [ ] **Step 3: Implement.** Fix every compile error that `isEstimate: boolean` causes (no behaviour change).
- [ ] **Step 4: Run to verify they pass.** Same command, then `cd code && npm run check`.
- [ ] **Step 5: C1-C3.** Stage the files and tests.
- [ ] **Step 6: C4.** Message: `Add Phase 5 contracts, the estimate flag, Plan route types and the REPORT-ARITH list (Phase 5 T02, PL5-1, PL5-26)`.

---

### Task 3: Undo snapshots for occurrences and price history — dispatch (worker, sonnet, high) · Group A (high risk)

**Files:**
- Modify: `code/src/domain/changeSet.ts`, `code/src/data/repositories/rowSnapshotRepository.ts`
- Test: `code/src/domain/__tests__/changeSet.test.ts`, `code/src/application/__tests__/undo.test.ts` (or the nearest undo test)

**Error rules:** none.

**Interfaces:**
- `SnapshotTable` gains `'commitment_occurrences'` and `'commitment_amount_history'`. `INSERT_RANK`: commitments before both. `TX_DEPENDENT` gains `'commitment_occurrences'` (it references transactions), so on undo it is deleted before a transaction and inserted after one.
- `rowSnapshotRepository` reads and writes both tables with every column (the worker reads `v1.ts:223-250`).

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** `inverse` of a change set that inserts a transaction and an occurrence row linking it applies in FK-safe order both ways (occurrence after the transaction on insert, before it on delete); an undo of a write that inserted a history row and updated a commitment restores both exactly; a round trip leaves `canonicalDump` identical.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest changeSet undo`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command.
- [ ] **Step 5: C1-C3.** Stage the files and tests.
- [ ] **Step 6: C4.** Message: `Snapshot commitment occurrences and price history so Undo restores bill links (Phase 5 T03)`.

---

### Task 4: Schedule, amounts and bill validation — dispatch (worker, sonnet, high) · Group B

**Files:**
- Create: `code/src/domain/commitments/schedule.ts`, `code/src/domain/commitments/amounts.ts`, `code/src/domain/validation/commitmentRules.ts`
- Test: `code/src/domain/commitments/__tests__/schedule.test.ts`, `code/src/domain/commitments/__tests__/amounts.test.ts`, `code/src/domain/validation/__tests__/commitmentRules.test.ts`

**Error rules:** returns rule ids from Task 10's list (`bill_name`, `bill_amount`, `bill_cadence`, `bill_due_day`, `bill_next_due_range`, `bill_next_due_settled`, `bill_kind_fields`, `bill_accounts_distinct`, `bill_account_inactive`); until G5 lands, the worker uses these ids with the existing `validationError` helper and the main thread adds the messages.

**Interfaces:**

```ts
// schedule.ts (PL5-2, PL5-3, G-45, T-106)
export function scheduleDates(c: Pick<Commitment, 'anchor' | 'cadence'>, from: IsoDate, to: IsoDate): IsoDate[]; // anchor + k × months, k ≥ 0, inside [from, to]
export function firstDateOnOrAfter(c: Pick<Commitment, 'anchor' | 'cadence'>, date: IsoDate): IsoDate;
export function isDueNowWindow(c: Pick<Commitment, 'createdAt'>, due: IsoDate, today: IsoDate, monthStartDay: number): boolean;
// true only for due < date(createdAt) while today ≤ end of the period holding date(createdAt); independent of the anchor, so a frozen row keeps it
export function dayInPeriod(day: number, range: PeriodRange): IsoDate;   // card due date; 29-31 clamp to month end (BD-01)
// amounts.ts (G-46, P5-8, PL5-8, PL5-9, PL5-10)
export function isPriceChange(lastRecorded: Money, next: Money): boolean;          // |Δ|×100 ≥ 5×last and |Δ| ≥ 10,000
export type PriceDirection = 'up' | 'down';
export function priceChange(previous: Money, current: Money): { direction: PriceDirection; perYear: Money };   // |Δ| × 12, for "A year at the new price"
export function presetAmounts(expected: Money): { up: Money; down: Money };    // ±10 %, rounded half up to the rupee (prototype 2622)
export function monthlyLoad(active: readonly Pick<Commitment, 'expected' | 'cadence'>[]): Money;            // each term rounded half up to the paise
export function setAside(c: Pick<Commitment, 'expected' | 'cadence'>, nextDue: IsoDate, today: IsoDate, monthStartDay: number): { months: number; perMonth: Money } | null; // null for monthly; perMonth rounded up to the rupee
// validation/commitmentRules.ts
export interface CommitmentDraft { name: string; kind: 'out' | 'move'; categoryId: CategoryId | null; toAccountId: AccountId | null; payeeId: PayeeId | null; accountId: AccountId | null; expected: Money; cadence: Cadence; nextDue: IsoDate }
export function validateCommitment(d: CommitmentDraft, ctx: { nextDueMin: IsoDate; nextDueMax: IsoDate; settledUntil: IsoDate | null; accountsById: ReadonlyMap<AccountId, Account>; categoriesById: ReadonlyMap<CategoryId, Category> }): Result<CommitmentDraft>;
export function isTermsChange(before: Commitment, after: CommitmentDraft): boolean;  // PL5-11: every field but the name
```

- Validation: name 1-40 after trim; expected > 0, safe integer; cadence one of three; next due day ≤ 28; `nextDueMin ≤ nextDue ≤ nextDueMax` (`bill_next_due_range`; the caller passes the create range, or the edit range from Task 5 `editDefaults`, PL5-25); `nextDue > settledUntil` when set (`bill_next_due_settled`: this period's bill is already paid or skipped, PL5-11); `out` needs a spending category that is not `not_recorded`; `move` needs an active `toAccountId` (`outside` allowed, PL5-5); `accountId`, when set, active and not equal to `toAccountId`.

- [ ] **Step 0: C0.** Main thread logs Spec conflict 2 in design doc 32.
- [ ] **Step 1: Write the failing tests:** T-106: anchor 2026-08-05 monthly → 12 dates to 2027-08-04 (13 to 2027-08-05 inclusive, stated); quarterly anchor 2026-09-10 → Sep, Dec, Mar, Jun; yearly → one date; nothing before the anchor; leap year 2028-02-28 stays the 28th; `isDueNowWindow`: created 2026-08-16 with anchor 2026-08-05 → true on 16-31 Aug, false on 1 Sep; created with anchor 2026-08-20 → false; `dayInPeriod(31, Feb 2027)` = 2027-02-28, `dayInPeriod(30, period 25 Jan-24 Feb)` = 2027-01-30; `isPriceChange`: 2,000 → 2,100 (5 %, ₹100) true, 2,000 → 2,099 false, 649 → 549 true (down), 649 → 599 (₹50) false, 1,00,000 → 1,04,000 (4 %) false; `priceChange(649, 549)` = down, ₹1,200 a year; `monthlyLoad` of ₹22,000 monthly + ₹12,000 yearly + ₹900 quarterly = ₹23,300.00; `setAside(₹12,000 yearly, due in 4 months)` = 4 months, ₹3,000; due this period = 1 month, ₹12,000; ₹1,000 over 3 months = ₹334 (rounded up); L4 `presetAmounts(₹649)` = up ₹714, down ₹584, `presetAmounts(₹2,000)` = ₹2,200 and ₹1,800; validation: each rule, day 29 refused, a date below `nextDueMin` or above `nextDueMax` refused, a date on or before `settledUntil` refused, the range ends allowed; `isTermsChange`: a rename alone is false, an amount, cadence, date, payee, category, Moves to or Paid from change is true.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest schedule amounts commitmentRules`. Expected: FAIL.
- [ ] **Step 3: Implement.** Integer maths only; calendar helpers from `time.ts` and `periods.ts`.
- [ ] **Step 4: Run to verify they pass.** Same command.
- [ ] **Step 5: C1-C3.** Stage the files and tests.
- [ ] **Step 6: C4.** Message: `Add bill schedules, due now, set-aside, monthly load, the price-change rule and bill validation (Phase 5 T04, G-45, G-46, P5-6, P5-8)`.

---

### Task 5: Matching, card dues and INV-08 — dispatch (worker, sonnet, high) · Group C (high risk)

**Files:**
- Create: `code/src/domain/commitments/matching.ts`, `code/src/domain/commitments/cardDues.ts`
- Modify: `code/src/domain/invariants.ts`
- Test: `code/src/domain/commitments/__tests__/matching.test.ts`, `code/src/domain/commitments/__tests__/cardDues.test.ts`, `code/src/domain/__tests__/invariants.test.ts`

**Error rules:** `assertOccurrenceRows` throws the existing invariant error type with id `INV-08`.

**Interfaces:**

```ts
// matching.ts (PL5-1, PL5-3, PL5-4, PL5-5, PL5-7, PL5-11, PL5-12, PL5-23; doc 07 §7; INV-08; FX-08)
export interface ResolveInput {
  commitments: readonly Commitment[];                // EVERY bill (H4); active ones give derived occurrences, inactive ones only their stored rows
  stored: readonly StoredOccurrence[];
  candidates: readonly MatchCandidate[];
  accountsById: ReadonlyMap<AccountId, Account>;     // card-paid test (PL5-7)
  cardAmountDueAt: (cardId: AccountId, due: IsoDate, cardPaid: readonly OccurrenceView[]) => Money; // PL5-29, from cardAmountDue
  today: IsoDate; monthStartDay: number;
  to: IsoDate;                                        // last due date to produce (horizon or today + 12 months)
}
export function resolveOccurrences(i: ResolveInput): OccurrenceView[];   // sorted by dueDate, then commitmentId
export function nextUnresolved(occ: readonly OccurrenceView[], id: CommitmentId, today: IsoDate): OccurrenceView | null; // L3, PL5-11 prefill
export function editDefaults(c: Commitment, occ: readonly OccurrenceView[], stored: readonly StoredOccurrence[], today: IsoDate, period: PeriodRange):
  { prefill: IsoDate; min: IsoDate; max: IsoDate; settledUntil: IsoDate | null };                    // PL5-11, PL5-25
export interface FreezePlan { insert: StoredOccurrence[]; update: StoredOccurrence[]; remove: StoredOccurrence[] }   // update = an open stored row a payment now matches becomes `matched` in place (same id and due date; Task 5 amendment A1); never a re-date or a copy (M2)
export function freezeRows(i: {
  commitment: Commitment; occurrences: readonly OccurrenceView[];        // EVERY bill resolved under the OLD terms; this bill's rows are used
  stored: readonly StoredOccurrence[];                                   // this bill's stored rows
  next: { anchor: IsoDate; cadence: Cadence; expected: Money } | null;   // null = turning off
  period: PeriodRange; newId: () => OccurrenceId;   // today and now dropped at Task 5 (unused)
}): FreezePlan;
export function linkCandidates(c: Commitment, dueDate: IsoDate, candidates: readonly MatchCandidate[], held: ReadonlySet<TransactionId>, today: IsoDate): MatchCandidate[]; // PL5-23
// cardDues.ts (PL5-6, D-20, P1-12a, FX-06)
export function cardAmountDue(owedAtDayBefore: Money, paymentsInWindowBeforeD: Money, unpaidCardPaidToD: Money): Money; // P5-12: owed at D − 1 + payments D − 5..D − 1 added back + unpaid card-paid dated period start..D
export function cardDues(i: {
  cards: readonly Account[];                          // active credit cards with a due day
  moveBillTargets: ReadonlySet<AccountId>;            // cards with an active move bill: no due
  owedNow: ReadonlyMap<AccountId, Money>;             // live owed (positive = owes)
  owedAt: (accountId: AccountId, date: IsoDate) => Money; // owed at the end of a date, from the card's rows
  payments: readonly MatchCandidate[];                // moves into the cards, across the period border
  occurrences: readonly OccurrenceView[];             // for unpaid card-paid occurrences dated period start..D (PL5-30)
  commitments: readonly Commitment[];                 // A2: OccurrenceView has no account id
  period: PeriodRange;   // today dropped at Task 5 (unused)
}): CardDue[];
// invariants.ts
export function assertOccurrenceRows(rows: readonly StoredOccurrence[], heldTransactions: ReadonlyMap<TransactionId, { kind: string } | null>): void;
// unique (commitment, due); a transaction once; matched ⇔ transaction set; every held transaction exists (null = missing → INV-08)
```

- `resolveOccurrences` order of work: (1) derive dates per active bill from its anchor to `to` (Task 4 `scheduleDates`); (2) overlay stored rows on the same (commitment, due) and add stored rows with no derived date (frozen dates, inactive bills); (3) stored `matched` and `skipped` rows are resolved and their transactions leave the pool; (4) pass 1 (payee bills and move bills not to a card), pass 2 (no-payee bills, restricted to rows with no payee or a payee no active bill names: H3), pass 3 (move bills to a card, by the card test against `cardAmountDueAt`, after the card-paid occurrences they cover are resolved: PL5-29); open stored `upcoming` rows join their bill's pass at their stored amount (M4); derived occurrences use the bill's current amount; (5) status per PL5-3; `cardPaid` per PL5-7. `manual` = a stored `matched` row created by Link or Record it now (a frozen automatic match has `matchedAt` null; `manual` is false).
- `freezeRows` follows PL5-11 (edit) and PL5-12 (off) exactly. It inserts rows for occurrences not yet stored, updates in place an open stored row that a payment now matches (A1) and, with no re-date, this period's unlinked open row to the new amount (A6), and (turn-off only) removes the bill's unpaid stored `upcoming` rows. It never re-dates or copies a stored row, so `uq_occurrence` and `uq_occurrence_tx` cannot collide (M2).
- `editDefaults`: `prefill` = the first old-schedule date ≥ `min` (A4: so the prefill is always later than every stored row); `min` = max(today, the day after the latest stored or frozen date); `settledUntil` = the current period's end when this period's occurrence is matched or skipped, else null; `max` = max(today + 12 months, prefill).

- [ ] **Step 0: C0.** Main thread logs Spec conflicts 1, 18 and 29 in design doc 32.
- [ ] **Step 1: Write the failing tests** (literal dates and paise):
  - FX-08: rent due 2026-09-01 paid 2026-08-28 matches September; phone due 2026-08-28 paid 2026-09-03 matches August; 8 days off: no match; amount 20.00 % off matches, 20.08 % does not;
  - P5-4: a bill without a payee matches by category; a bill with a payee ignores a same-category row from another payee;
  - H3: Rent (payee Landlord, ₹22,000, due 2nd) and Maintenance (no payee, Home & Rent, ₹20,000, due 3rd); one Landlord payment of ₹22,000 on the 2nd → Rent matched, Maintenance unpaid (pass 2 skips a payee Rent names); a no-payee Home & Rent payment of ₹20,000 → Maintenance matched;
  - H4 (domain half): resolving all bills, then filtering to one bill, equals that bill's rows in the full result (the subset itself is never resolved alone);
  - T-87: two payments of ₹22,000 on 1 and 3 Aug for a bill due 2 Aug: one matches (the 1st: day distance 1 = 1, then amount equal, then earlier date), the other stays free; T-88: paid 9 days early → occurrence `overdue` from the day after the due date;
  - a payment can turn an overdue occurrence `matched` up to due + 7;
  - P5-6: a bill created 16 Aug with anchor 5 Aug: status `dueNow` until 31 Aug, `overdue` on 1 Sep; P5-7: an unpaid July occurrence is still `overdue` in September;
  - stored rows: a manual link to a transaction outside the window holds; that transaction is not used by any other occurrence; a `skipped` row is `skipped`; a stored `upcoming` row dated before today shows `overdue`, and a payment inside its window under the bill's current keys matches it at its stored amount (M4); a frozen `matched` row of an inactive bill appears;
  - PL5-29: a move bill to a card with expected ₹10,000 and a card owing ₹14,000 at D − 1: a ₹14,000 move on D − 2 matches (35 % off the bill, within 20 % of the amount due); a ₹5,000 move does not;
  - L3: `nextUnresolved` of a yearly bill paid early this period is next year's date;
  - a `back` or a correction never matches; a move bill matches a move into its account within the band and not a move out of it; a move bill to Outside;
  - card-paid: an `out` bill on an active card has `cardPaid` true; on an archived card false;
  - `freezeRows` and `editDefaults` (today 16 Aug, period = August): H1: quarterly anchor 10 Jan with Jan and Apr matched and Jul unpaid → monthly from 10 Sep: Jan and Apr stored `matched`, Jul stored `upcoming` at the old amount, and resolving with the new anchor gives no Feb, Mar, May or Jun occurrence; H2: monthly due 5th, August unpaid, next due moved to 5 Sep → 5 Aug stored `upcoming` at the new amount (current period, P5-10) and still overdue in Promised; moved to 25 Aug instead → 5 Aug dropped and 25 Aug derived (re-dated this month); P5-10: an unpaid July frozen at the old ₹2,000 after an amount edit to ₹2,500; paid early (14 Aug for 20 Aug) → 20 Aug stored `matched`, `settledUntil` = 31 Aug, prefill 20 Sep; M2: a manual link on 5 Aug and a skip on 5 Jul are left as they are, nothing is inserted on their dates, and the plan holds no update; off (P5-9, M6): every automatic match up to today, including 14 Aug's early payment, stored `matched`; skips kept; stored `upcoming` rows removed; unpaid dropped;
  - `editDefaults`: prefill = first unresolved old date ≥ today; min after the latest stored date; max at least the prefill;
  - `linkCandidates`: 31-day lookback, newest first, at most 20, excludes held transactions;
  - card dues (P5-12): the card owes ₹20,000 on D − 4 and is paid ₹20,000 on D − 3; owed at D − 1 is ₹0, the payment is added back, so the amount due is ₹20,000 and the payment matches (paid, counted 0); partial payment outside band (FX-06) → counted = live owed + unpaid card-paid; payment on day 29 of the previous period for a due on day 3 found; a card with a move bill → no due; due day 31 in a 30-day period → day 30; P1-12/L1: a card-paid bill due before the card's date in this period is in `counted`, one due after it is not, and one from last period is not;
  - `assertOccurrenceRows` throws on a duplicate (commitment, due), on one transaction twice, on `matched` without a transaction, and on a held transaction that no longer exists.
  - re-review: a move bill to a card whose owed balance at D − 1 is ₹0 is settled (counted 0, not overdue); the same bill unpaid in July and August counts only August's expected amount in Promised (July is not carried); an edit on 16 Aug and the same edit on 26 Aug of a bill with an unpaid occurrence due 25 Aug give the same stored rows and the same Promised.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest matching cardDues invariants`. Expected: FAIL.
- [ ] **Step 3: Implement.** Integer maths only; no `Date` arithmetic outside `time.ts` helpers.
- [ ] **Step 4: Run to verify they pass.** Same command.
- [ ] **Step 5: C1-C3.** Stage the files and tests.
- [ ] **Step 6: C4.** Message: `Resolve bill occurrences in one pure function, with card dues and INV-08 for stored rows (Phase 5 T05, doc 07 §7, Q-4, P5-4, P5-7, FX-08)`.

---

### Task 6: Limits and per-category typical — dispatch (worker, sonnet, high) · Group B

**Files:**
- Create: `code/src/domain/metrics/limits.ts`, `code/src/domain/metrics/typical.ts`
- Test: `code/src/domain/metrics/__tests__/limits.test.ts`, `code/src/domain/metrics/__tests__/typical.test.ts`

**Error rules:** none.

**Interfaces:**

```ts
// limits.ts (M-14, M-15, Q-7, P5-3, G-47; PL5-17, PL5-18, PL5-19)
export function isLimitEligible(c: Category): boolean;                         // spending, not repeating, not system
export function limitRow(l: SpendingLimit, spent: Money, range: PeriodRange, today: IsoDate): LimitRow;
export function onTrack(rows: readonly LimitRow[]): { ok: number; total: number; over: number };  // ok = not over and pace ≠ 'ahead' (3419)
export function limitOptions(typical: Money | null, current: Money | null): { options: LimitOption[]; customCurrent: Money | null };
export function isBelowTypical(amount: Money, typical: Money | null): boolean;
export function withoutLimitOrder(categories: readonly Category[], limited: ReadonlySet<CategoryId>): Category[]; // eligible, Flexible first, then Must-pay, A-Z
// typical.ts (doc 07 §2-§3, P0-15b, P5-1)
export function median(values: readonly Money[]): Money;                       // even: mean of the middles, half up
export interface TypicalMonth { month: string; qualifies: boolean; byCategory: ReadonlyMap<CategoryId, Money> }  // spend net of backs; excluded rows already left out
export function categoryTypicals(months: readonly TypicalMonth[]): { qualifying: number; typical: ReadonlyMap<CategoryId, Money> };
// uses the newest TYPICAL_MONTHS qualifying months; a category needs ≥ 3 of them with spend > 0; nothing at all below 3 qualifying months
```

- `limitRow`: `spent` is passed in (the service reads it with `inCategoryMetrics`, PL5-18); `pace` = `'none'` before day 5; `'ahead'` per the Q-7 warning test; else `'on'` (no `'behind'`, PL5-18); `over` = spent > limit; `percent` = round half up of spent × 100 ÷ limit; `fill` = min(spent ÷ limit, 1) and `markerAt` = elapsed ÷ days (null before day 5) as layout numbers (L2).

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** T-44: day 3 → pace `none`; day 5 → a label; P1-15: day 8 with pace 1.30 → not `ahead` (day ≤ 10); day 16 with pace 1.20 → `on`; day 11, pace 1.30, projected overrun ₹300 → `ahead`, ₹299 → `on`; over → `over` true and never `ahead`; pace 0.70 on day 16 → `on` (no behind label); `percent` of ₹4,500 against ₹6,000 = 75; `markerAt` on day 15 of 30 = 0.5; `onTrack` of 5 rows with one over → 4 of 5; eligibility: Home & Rent (repeating) false, Food & Groceries (Must-pay, not repeating) true (P5-3), Interest & charges false, a Money-in category false; `withoutLimitOrder` puts Flexible first; `limitOptions(null, null)` = ₹5,000, ₹10,000; `limitOptions(₹4,200, null)` = ₹4,200 (typical), ₹5,000 (1.2 × rounded to ₹500 = ₹5,000, deduplicated with the fixed ₹5,000), ₹10,000; `limitOptions(₹600, null)` gives ₹500 (₹1,000 only when the rounding gives ₹0) as the 1.2 × option (floor); `median([1,2,3,4])` rounds half up; `categoryTypicals`: 2 qualifying months → empty; 3 qualifying with a category spending in 2 of them → no typical for it; 7 qualifying → only the newest 6 count; a zero-spend month is left out of a category's median (P0-15b).
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest metrics/__tests__/limits typical`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command.
- [ ] **Step 5: C1-C3.** Stage the files and tests.
- [ ] **Step 6: C4.** Message: `Add limit progress, pace, eligibility and suggestions, and the per-category typical (Phase 5 T06, M-14, M-15, Q-7, G-47, P5-1, P5-3)`.

---

### Task 7: Bill, limit and buffer repositories — dispatch (worker, sonnet, medium) · Group B

**Files:**
- Create: `code/src/data/repositories/commitmentRepository.ts`, `code/src/data/repositories/limitRepository.ts`
- Modify: `code/src/data/repositories/preferencesRepository.ts`
- Test: `code/src/data/repositories/__tests__/commitmentRepository.test.ts`, `code/src/data/repositories/__tests__/limitRepository.test.ts`, the preferences repository test

**Error rules:** a bad row throws `RowDecodeError` (as every repository).

**Interfaces:**
- `commitmentRepository(ex)`: `list(): Commitment[]` (all, active first, then name); `get(id)`; `insert(c)`; `update(before, after)`; `history(id): AmountChange[]` (newest first); `insertHistory(h)`; `stored(commitmentIds?: readonly CommitmentId[]): StoredOccurrence[]`; `storedByTransactions(ids): StoredOccurrence[]` (chunked by 500); `insertStored`, `updateStored`, `deleteStored`; `usingAccount(accountId): { active: number; any: number }`. Decodes `cadence 'annual'` and rejects `custom_days` with `RowDecodeError` (never written, G-45).
- `limitRepository(ex)`: `listActive(): SpendingLimit[]`; `activeFor(categoryId)`; `insert`, `update`, `delete`.
- `preferencesRepository`: reads and writes `buffer_paise` into `Preferences.bufferPaise` through `paise()`.
- **No aggregate and no arithmetic in SQL** (SQL-AGG).

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** round trips for each table; `stored` filters by commitment; `storedByTransactions` over 1,200 ids reads in 3 statements; a hand-inserted `custom_days` row throws `RowDecodeError`; `usingAccount` counts paying and receiving references; the buffer round trip; the unique index refuses a second active limit for one category (the repository surfaces the SQLite error).
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest commitmentRepository limitRepository preferencesRepository`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command.
- [ ] **Step 5: C1-C3.** Stage the files and tests.
- [ ] **Step 6: C4.** Message: `Add the bill, limit and buffer repositories (Phase 5 T07, doc 03 §5-§8, §10)`.

---

### Task 8: Promised and Left to spend — dispatch (worker, sonnet, high) · Group C (high risk)

**Files:**
- Create: `code/src/domain/commitments/promised.ts`
- Test: `code/src/domain/commitments/__tests__/promised.test.ts`

**Error rules:** none.

**Interfaces:**

```ts
// promised.ts (M-12, M-13, D-20, FX-07, FX-28; PL5-14, PL5-15, PL5-16)
export function promised(i: { commitments: readonly BillKind[]; occurrences: readonly OccurrenceView[]; cardDues: readonly CardDue[]; horizon: IsoDate; activeBills: number; anyCardOwing: boolean }): Promised;
// items: bill and move occurrences with status upcoming|dueNow|overdue, not cardPaid, dueDate ≤ horizon (overdue from any earlier period: P5-7), plus each card due with counted > 0
// total = Σ items, exactly; known = activeBills > 0 || anyCardOwing
export function leftToSpend(available: Money | null, p: Promised, buffer: Money): LeftToSpend | null;  // null with no accounts (FX-28, checked first)
export interface SheetLines { bills: { amount: Money; count: number }; moves: { commitmentId: CommitmentId; dueDate: IsoDate; amount: Money; paidOn: IsoDate | null }[]; cards: { accountId: AccountId; dueDate: IsoDate; amount: Money; paidOn: IsoDate | null }[] }
export function sheetLines(p: Promised, occurrences: readonly OccurrenceView[], cardDues: readonly CardDue[], horizon: IsoDate, context: { commitments: readonly BillKind[]; periodStart: IsoDate }): SheetLines;
// BillKind = Pick<Commitment, 'id' | 'kind' | 'isActive'> over every bill (Task 8: OccurrenceView carries no kind; Task 14 passes BillState.commitments)
// prototype 1811-1815: bills = plain (not move, not card-paid) items; moves and cards list paid ones too with amount 0; Σ bills + moves + cards = p.total
```

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** T-107: a matched occurrence adds 0; T-108: an overdue July occurrence counts in September; a skipped one does not; an upcoming occurrence after the horizon does not; D-20/P1-12: a card-paid bill appears only inside its card's due and never as a bill item; L1/PL5-30: an unpaid card-paid occurrence from last period is not an item; a card with a move bill has no card item and its move bill counts its expected amount; `total` equals the sum of `items` for every case; FX-07/PL5-15: `sheetLines.bills.count` equals the number of plain items and `bills.amount + Σ moves + Σ cards = total`; PL5-16: no bills and no card owing → `known` false; every bill paid → `known` true, total 0; FX-28: `leftToSpend(null, …)` is null; signed: available ₹10,000, promised ₹14,000, buffer ₹1,000 → left −₹5,000 (never floored); private accounts' bills count (D-05).
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest promised`. Expected: FAIL.
- [ ] **Step 3: Implement.** `money.ts` operations only.
- [ ] **Step 4: Run to verify they pass.** Same command.
- [ ] **Step 5: C1-C3.** Stage the file and test.
- [ ] **Step 6: C4.** Message: `Add Promised and Left to spend with card dues counted once (Phase 5 T08, M-12, M-13, D-20, FX-07, FX-28)`.

---

### Task 9: Lean reads, the bill-state reader and the Writer's INV-08 check — dispatch (worker, sonnet, high) · Group D

**Files:**
- Modify: `code/src/data/repositories/transactionRepository.ts`, `code/src/data/writer.ts`
- Create: `code/src/application/billState.ts`
- Test: `code/src/data/repositories/__tests__/planReads.test.ts` (new), `code/src/application/__tests__/billState.test.ts` (new), `code/src/data/__tests__/writer.test.ts`

**Error rules:** none; an unstable read throws `ReportReadUnstableError` after one retry, as `ReportService`.

**Interfaces:**
- `transactionRepository`:
  - `billCandidates(q: { start: IsoDate; end: IsoDate; payeeIds: readonly PayeeId[]; categoryIds: readonly CategoryId[]; toAccountIds: readonly AccountId[] }): MatchCandidate[]`: `out` rows whose payee is in `payeeIds` or whose category is in `categoryIds`, plus `move` rows whose `to_account_id` is in `toAccountIds`; columns `id, kind, date, amount_paise, payee_id, category_id, from_account_id, to_account_id`; keyset chunks of 500 over `idx_tx_date`; bound placeholders; an empty list matches nothing.
  - `byIds(ids: readonly TransactionId[]): MatchCandidate[]`: the same columns for the transactions stored rows hold, chunked by 500, whatever their date (M7).
  - `rowsAfter(accountIds: readonly AccountId[], date: IsoDate)`: the balance-input columns of rows dated after `date` that touch the accounts (for `owedAt`).
  - `typicalRows(start: IsoDate, end: IsoDate, hideAccountIds: readonly AccountId[])`: `out` and `back` rows with `id, kind, date, amount_paise, category_id` (the purchase's for a back), `exclude_from_typical`; hidden-account clause as `reportRows` (PL4-9).
  - No aggregate, no arithmetic in SQL.
- `application/billState.ts`:

```ts
export interface BillState { commitments: Commitment[]; stored: StoredOccurrence[]; occurrences: OccurrenceView[]; candidates: MatchCandidate[] }
/** The only path to occurrence statuses (Review Focus 1). Reads, never writes. */
export async function readBillState(ex: SqlExecutor, deps: { clock: Clock; monthStartDay: number }, opts: { to: IsoDate; only?: readonly CommitmentId[] }): Promise<BillState>;
```
  It reads `canonical_version`, **every** bill, every stored row, the accounts, the held transactions by id (`byIds`), and `billCandidates` from the earliest open date (the earliest active anchor or open stored `upcoming` row) − 7 days to `opts.to` + 7 days (keys from the bills: payees; categories of bills with no payee; move targets), plus the card rows the card test needs (`rowsAfter`). It calls `resolveOccurrences` over all bills; `only` filters the **output** and never the input, so a subset always equals the full result (H4). Then it re-reads `canonical_version` and retries once if it moved. Link candidates are a separate read from due − 31 days (Task 11; M7).
- `writer.ts` (M3): when a change set touches `commitment_occurrences` or removes a transaction, the Writer (a) refuses the write with INV-08 when a stored row holds a removed transaction and the plan does not declare that row's update or delete (the FK `ON DELETE SET NULL` would otherwise leave a `matched` row with no transaction), and (b) after the statements run, reads back the stored rows of every commitment the change set touches and calls `assertOccurrenceRows` with the held transactions. The same check runs for an Undo's inverse change set. An ordinary save touches neither, so it issues no extra statement (the add-flow pins hold); a delete issues one lookup of held transactions, and any delete pin is re-pinned on purpose with old and new values in the log.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** `billCandidates` returns an `out` row by payee and by category, a `move` into a target, and never a `back`, a correction or a move out of the target; empty key lists return nothing; 1,200 rows read in 3 statements; `EXPLAIN QUERY PLAN` uses `idx_tx_date`; `typicalRows` returns a back under its purchase's category and carries `exclude_from_typical`; `readBillState` on a database with two bills gives the statuses `resolveOccurrences` gives for the same inputs; H4: with Rent and Maintenance competing (Task 5's H3 case), `readBillState({ only: [maintenance] })` equals the Maintenance rows of the full read; a manual link to a transaction dated a year before the window still shows its paid amount and date (`byIds`); Writer (M3): a plan that deletes a transaction a stored row holds without declaring that row is refused with INV-08 and changes nothing; with the row declared, it commits; an Undo that would restore a link to a missing transaction is refused; **it writes nothing** (`canonical_version` and `total_changes()` unchanged; a pending Undo still applies afterwards); a write between the two version reads triggers one retry.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest planReads billState`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command, then `cd code && npm run check` (the add-flow and report perf pins must not change).
- [ ] **Step 5: C1-C3.** Stage the files and tests.
- [ ] **Step 6: C4.** Message: `Add lean bill and typical reads, readBillState over every bill, and the Writer's INV-08 check (Phase 5 T09, PL5-1, INV-08)`.

---

### Task 10: Phase 5 UI brief addendum (decide phase) and gate G5 — inline · Group C

**Files:**
- Create: `docs/build/design/phase-5-ui-brief.md`
- Modify (main thread, step 4, after G5): `code/src/domain/errors.ts`

**Content (use the `ui-ux-pro-max` skill; `dataviz` as advice for the limit bars and pace marker; the prototype decides, the addendum maps):** the Phase 4 addendum's sections (contents, method, rules, components and glyphs, routes and entry points, screens, screen states, conflicts and questions, gate batch, gate decision), for Phase 5 screens only. Every line cites a prototype line or a decision ID.
- **Rules Phase 5 adds:** estimates always labelled (T-49, PL5-26) with the words of 2479 and 3568; a negative Left to spend in the attention colour plus its sign or "short" wording, never colour alone (doc 19); amounts with the money formatter; limit bars from the domain `fill`, the pace marker at the domain `markerAt` (doc 12 L103; prototype has none: ND5); "Overdue" in the attention colour with a text label; no loan words.
- **Home** (126-135, 4671-4676): the Left to spend card and its sub (both forms), the sheet (2467-2482) with the loan words removed (NC5) and BD-09's line; no accounts: "Add an account" (FX-28); never an overdue line on Home (P5-5).
- **Plan tab** glyph from the prototype tab bar; order Home, Transactions, Reports, Plan, Settings.
- **S-22** (3559-3584, P2-10): hero and note; an "Overdue" section when any (ND5) with rows opening the overdue sheet, card-paid ones with the PL5-30 note (NC5); "The maths" (PL5-14: "Bills still to come" opens the `promised` panel); "Regular bills" with the P2-10 row and its variants (none, overdue first, due today, tomorrow, in N days; NC5) opening S-23; a set-aside row (P5-8; NC5) when any quarterly or yearly bill exists; the monthly load and the set-aside total open their panels (PL5-31; ND5); "Spending limits" bars and "Manage limits"; empty states (doc 18 L40-41) and the FX-28 hero.
- **Buffer sheet** (2525-2527) exactly.
- **S-23** (3599-3620): rows and statuses; note; inline "Add a regular bill" (D-08); empty state; inactive bills listed after active ones with "Off" (NC5).
- **S-24 form** (3627-3654, 2636-2700): intro with one matching sentence for P5-4 and P1-29 (NC5, e.g. "A payment is matched to a bill when it has the same payee — or, for a bill with no payee, the same category — is within 7 days of the due date and within 20% of the amount."); kind subs without loan words (NC5); "Paid to" optional with its empty wording (PL5-22, NC5); "Next due date" with the date sheet (P5-6; NC5; ND5 for days 29-31 disabled); "Repeats" with the non-monthly sub (2672); "Add {name}" and its disabled reasons; the edit variant (title, "Save", "Next due" prefilled per PL5-11, the PL5-11 note when terms change and the `bill_next_due_settled` hint: NC5).
- **S-24 bill screen** (4151-4171, 2577-2628): hero; overdue line(s) with the three actions (P5-5; NC5, ND5); "Price history" with direction-aware rows (P2-15, PL5-10; NC5 for "went down"); set-aside line (P5-8; NC5); "Settings" rows; "Active" switch with its sub; "Matched payments" (first 6, manual links marked: NC5); "Record this payment now" and the BD-02 warning (NC5); the amount sheet with presets and the G-46 body (NC5).
- **Overdue sheet** (ND5): title "{name} · was due {date}", actions "Link a payment", "Record it now", "Skip this month"; the link step lists candidates (PL5-23) with an empty state that offers Record it now; undo toasts for link and skip (NC5, BD-53 extended by P5-5).
- **S-25, S-26** (3586-3596, 2550-2575): as built, with P5-3's list order and every eligible category (PL5-17); the repeating-category block (doc 18 L83 "Use a commitment instead"; NC5); the under-typical warning (2560).
- **S-18 and hub row** (3419-3440, 3138, 3156).
- **Category screen limit section** (3546). The Flexible page sentence "Limits only apply here" (4030) is **not** built (P5-3).
- **Settings rows** (3682, BD-07) with "{n} bills" and "{n} limits"; **onboarding** step 2 "Add a bill" button (BD-37; NC5); **card due-day hint** (4088) and picker body (2675).
- **Transaction detail** "Bill" row (4419; manual or matched wording NC5); linked-row warnings naming the bill (2087) and the FX-46 sentence (NC5).
- **Messages for gate G5** (with rule ids): `limit_on_repeating_category`, `limit_exists`, `limit_category_ineligible`, `category_has_limit`, `account_has_bills`, `account_has_active_bills` (P5-11's exact words, with a "See the bill" link), `bill_name`, `bill_amount`, `bill_cadence`, `bill_due_day`, `bill_next_due_range`, `bill_next_due_settled`, `bill_kind_fields`, `bill_accounts_distinct`, `bill_account_inactive`, `occurrence_resolved`, `occurrence_not_found`, `link_not_candidate`; the merge `dropped` wording for a repeating target (PL5-20).
- **States table** for every new screen; **PC5 table** (Spec conflicts 3-7, 12-16, 21-24); **ND5 table**; **OQ5** (any open question; defaults stated).

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the addendum.** Number new copy NC5-1… and new layouts ND5-1….
- [ ] **Step 2: Review.** A reviewer subagent (sonnet, high) greps every cited line against the prototype, checks that nothing re-decides direction, that no loan word remains, that P5-4's sentence and FX-07's "N" hold, and that no G-xx gap is touched.
- [ ] **Step 3: Gate G5 (main thread, PL5-28).** The main thread approves the NC5/ND5/OQ5 list under the owner's authorisation, logs it as BD-70 in design doc 32, lists every item under "REVIEW WHEN AWAKE" in PROGRESS.md, and marks G5 passed.
- [ ] **Step 4: Error messages (main thread).** Add the approved rules and messages to `code/src/domain/errors.ts` with a RED test in its test file (each rule maps to its approved message), then green.
- [ ] **Step 5: C1-C4.** C1 is `npm run check`. Message: `Add the Phase 5 UI brief addendum and its error messages (Phase 5 T10, gate G5)`.

---

### Task 11: CommitmentService — dispatch (worker, sonnet, high) · Group E (high risk)

**Files:**
- Create: `code/src/application/commitmentService.ts`
- Test: `code/src/application/__tests__/commitments.test.ts`

**Error rules:** `validateCommitment`'s rules; `occurrence_resolved`, `occurrence_not_found`, `link_not_candidate`; `notFound('commitment', id)`.

**Interfaces:**

```ts
export interface CommitmentCommand { name: string; kind: 'out' | 'move'; categoryId?: CategoryId; toAccountId?: AccountId; payeeName?: string | null; accountId?: AccountId | null; expected: Money; cadence: Cadence; nextDue: IsoDate }
export interface CommitmentSummary { commitment: Commitment; current: OccurrenceView | null; next: OccurrenceView | null; overdue: OccurrenceView[]; setAside: { months: number; perMonth: Money } | null; payeeName: string | null }
export interface CommitmentDetail extends CommitmentSummary { history: { amount: Money; since: IsoDate; change: { direction: PriceDirection; perYear: Money } | null }[]; matched: OccurrenceView[]; upcoming: OccurrenceView[] }
export interface CommitmentService {
  create(cmd: CommitmentCommand): Promise<Result<CommitmentId>>;                 // writes the first history row (PL5-10)
  update(id: CommitmentId, cmd: CommitmentCommand): Promise<Result<void>>;       // a rename writes only the name; a terms change freezes and re-anchors (PL5-11); history only on a qualifying change
  editDefaults(id: CommitmentId): Promise<{ prefill: IsoDate; min: IsoDate; max: IsoDate; settledUntil: IsoDate | null }>; // the form's "Next due" (PL5-11, PL5-25)
  setActive(id: CommitmentId, active: boolean): Promise<Result<void>>;           // PL5-12, P5-9, T-112
  list(): Promise<CommitmentSummary[]>;                                          // S-23
  detail(id: CommitmentId): Promise<CommitmentDetail | null>;                    // S-24; matched newest first, first 6 shown by the screen
  linkCandidates(id: CommitmentId, dueDate: IsoDate): Promise<MatchCandidate[]>; // PL5-23
  link(id: CommitmentId, dueDate: IsoDate, transactionId: TransactionId): Promise<Result<void>>;  // stored matched row; undoable (P5-5)
  skip(id: CommitmentId, dueDate: IsoDate): Promise<Result<void>>;               // stored skipped row; undoable
  billFor(transactionId: TransactionId): Promise<{ commitmentId: CommitmentId; name: string; dueDate: IsoDate; manual: boolean } | null>;
}
```

- Every read goes through `readBillState` (Task 9); every write goes through `writer.run` with every changed row declared in `otherRows` (commitments, history, stored occurrences, a new payee from `payeeName` through the payee resolve path), and calls `assertOccurrenceRows` over the commitment's stored rows after the change. `link` and `skip` register in the undo slot as the existing action entries do (the worker reads `undoService.ts`); create, update and setActive offer no Undo (BD-53).
- `update` and `setActive` resolve every bill under the old terms inside the write (`readBillState(tx, …)`), take `freezeRows` (Task 5), validate "Next due" against `editDefaults`, and write the bill, the frozen rows and any history row in one change set.
- `linkCandidates` reads `billCandidates` from due − 31 days to today on its own (M7), then applies Task 5 `linkCandidates` with every held transaction excluded.
- `link` refuses a resolved occurrence (`matched` or `skipped`) and a transaction outside `linkCandidates`. The occurrence may be derived (insert a `matched` row) or a stored `upcoming` row (update it to `matched`).
- No arithmetic here: dates, set-aside, history changes and statuses come from Tasks 4 and 5.

- [ ] **Step 0: C0.** Main thread logs Spec conflict 8 in design doc 32 and Spec conflict 28 (P5-9 overrides T-112's wording) in `Requirements_Exceptions.md`.
- [ ] **Step 1: Write the failing tests:** create a monthly bill → one history row, `list()` shows the current occurrence `upcoming`; create with an anchor earlier this month → `dueNow`; T-111 history half: ₹2,000 → ₹2,150 appends a row; ₹2,000 → ₹2,050 does not; ₹2,000 → ₹2,050 → ₹2,100 appends on the second edit (against the last recorded ₹2,000); PL5-11 (today 16 Sep): matched July and unpaid August, payee edited → July stays matched, August stays overdue at the old amount (P5-10), the new schedule starts at the prefilled date; H1: a quarterly bill (anchor 10 Jan) changed to monthly in August shows no Feb, Mar, May or Jun overdue; H1: a **rename** while the current occurrence is overdue writes only the name, freezes nothing and the occurrence stays overdue; H2: next due moved from an unpaid 5 Aug to 5 Sep (today 16 Aug) → August stays in Promised as overdue; M2: a bill with a manual link on 5 Aug and a skip on 5 Jul, then an amount edit → no unique-index error, the skip shows once, the link once; `editDefaults` after an early payment refuses a date in the current period (`bill_next_due_settled`); P5-9/T-112: off → no future occurrence in `detail().upcoming`, matched history kept including this month's early payment (M6), unpaid dropped from Promised; on → no back-dated overdue and no duplicate of a stored date; link: an overdue occurrence linked to a payment from 20 days earlier (before `readBillState`'s window) → `matched`, `manual` true; linking a stored `upcoming` row updates it; Undo → overdue again; skip → `skipped`, Undo → overdue; link refuses a matched occurrence and a non-candidate; `billFor` names the bill for an auto-matched and a manual row; **reads write nothing** (`canonical_version` unchanged after `list`, `detail`, `linkCandidates`, `billFor`); every write leaves `assertOccurrenceRows` true and `invariantsHold()`.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest application/__tests__/commitments`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command.
- [ ] **Step 5: C1-C3.** Stage the file and test.
- [ ] **Step 6: C4.** Message: `Add CommitmentService: bills, price history, turn off and on, link and skip with Undo (Phase 5 T11, F-11, G-46, P5-5, PL5-11)`.

---

### Task 12: Write-path rules for bills and limits — dispatch (worker, sonnet, high) · Group E (high risk)

**Files:**
- Modify: `code/src/application/transactionService.ts`, `code/src/application/accountService.ts`, `code/src/application/categoryService.ts`
- Test: `code/src/application/__tests__/transactions.test.ts`, `code/src/application/__tests__/accounts.test.ts`, `code/src/application/__tests__/categories.test.ts` (the nearest existing files)

**Error rules:** `account_has_bills`, `account_has_active_bills`, `category_has_limit`.

**Interfaces:**
- `RecordTransactionCommand` gains `bill?: { commitmentId: CommitmentId; dueDate: IsoDate }` (PL5-24). Inside the same `writer.run`: resolve the bills through `readBillState(tx, …, { only: [id] })` (every bill resolved, output filtered: H4); if the occurrence is not matched or skipped, insert a stored `matched` row, or update the stored `upcoming` row on that date to `matched` (declared), and assert INV-08; if it is, save the row unlinked (BD-02; the sheet has already warned). Without `bill`, `record` is unchanged: **the add-flow save pins must not move**.
- `delete` (single row, "Delete only this part" and "Delete all" of a D-22 group; re-review test: deleting a payment held by a stored `matched` row of a bill that is off deletes the row, and Promised does not change): for every removed row a stored link holds (`storedByTransactions`), declare the link's removal per PL5-24: delete the stored row when the current schedule still derives its date (the occurrence re-derives); otherwise update it to `upcoming` with no transaction (M4). No FK SET NULL is left to run undeclared; the Writer refuses it otherwise (Task 9). Undo restores both.
- `edit`: keep a stored link unless the new kind no longer fits the bill (`out` for an `out` bill, `move` into its account for a move bill), then treat as delete for the link.
- `accountService.delete`: refused `account_has_bills` when `usingAccount(id).any > 0`. `archive`: refused `account_has_active_bills` when `usingAccount(id).active > 0`, with P5-11's message and the first such bill's id in the error (PL5-21).
- `categoryService.update`: refused `category_has_limit` when it would set `repeatingDefault` on a category with an active limit (PL5-20). `merge` (and its preview): when the target is repeating, every source limit is deleted (fate `dropped`), never moved (T-109).

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** P0-11: record with `bill` for an upcoming occurrence → the occurrence is matched (manual) and, over the same database, Left to spend before and after are equal (call the domain `leftToSpend` over two `readBillState` results and the account summary); FX-18/BD-02: a second record with `bill` for the same occurrence saves unlinked; Undo of the first record removes the row and its link; deleting a manually linked row whose date the schedule derives → the stored row is deleted and the occurrence re-derives (overdue or matched to another payment); deleting one linked to a date of an earlier schedule → stored `upcoming` with no transaction (still in Promised, P5-7); M3: a split whose part is linked: "Delete only this part" and "Delete all" both remove the link in the same write, the Writer accepts them, and Undo restores the link; the writer accepts both deletes (no undeclared change) and Undo restores the link; edit amount keeps the link, edit to `in` drops it; account delete with a move bill to it → `account_has_bills` (no FK error); archive with an active bill → `account_has_active_bills` with P5-11's message and the bill's id; with only an inactive bill → archive allowed; category flip to repeating with a limit → `category_has_limit`; merge of a limited category into Home & Rent → the limit is deleted, preview says `dropped`; the add-flow perf pins unchanged (`npm run perf`).
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest application/__tests__/transactions application/__tests__/accounts application/__tests__/categories`. Expected: FAIL on the new cases.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command, then `cd code && npm run check`.
- [ ] **Step 5: C1-C3.** Stage the files and tests.
- [ ] **Step 6: C4.** Message: `Link Record-it-now payments, keep links in step on edit and delete, and guard accounts and categories used by bills and limits (Phase 5 T12, P0-11, BD-02, FX-46, T-109)`.

---

### Task 13: LimitService and the buffer setting — dispatch (worker, sonnet, medium) · Group E

**Files:**
- Create: `code/src/application/limitService.ts`
- Modify: `code/src/application/preferencesService.ts`
- Test: `code/src/application/__tests__/limits.test.ts`, the preferences service test

**Error rules:** `limit_on_repeating_category`, `limit_exists`, `limit_category_ineligible`.

**Interfaces:**

```ts
export async function readLimitRows(ex: SqlExecutor, deps: { clock: Clock; monthStartDay: number }, month: MonthKey): Promise<LimitRow[]>; // one reportRows read of the period (PL4-9 hide), inCategoryMetrics, limitRow()
export interface LimitsOverview { rows: LimitRow[]; onTrack: { ok: number; total: number; over: number }; withoutLimit: { categoryId: CategoryId; typical: Money | null }[] }
export interface LimitSheet { categoryId: CategoryId; current: Money | null; typical: Money | null; options: LimitOption[]; eligible: boolean }
export interface LimitService {
  overview(): Promise<LimitsOverview>;                   // S-25
  sheet(categoryId: CategoryId): Promise<LimitSheet>;    // S-26
  set(categoryId: CategoryId, amount: Money): Promise<Result<LimitId>>;   // create or update the one active limit
  create(categoryId: CategoryId, amount: Money): Promise<Result<LimitId>>; // refuses limit_exists (T-110; used by tests and imports)
  remove(categoryId: CategoryId): Promise<Result<void>>;
}
// preferencesService gains: setBuffer(amount: Money): Promise<Result<void>> (0 or more, safe integer)
```

- Typical (PL5-19): one `typicalRows` read over the last `TYPICAL_LOOKBACK_MONTHS` complete months; month quality from the existing Phase 4 path (`isQualifyingMonth`, the figure read); rows matched to quarterly or yearly bills (from `readBillState` over every bill, filtered) and `exclude_from_typical` rows left out; then `categoryTypicals`. Read once per `overview()` or `sheet()`.
- No arithmetic here.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** T-109: `set` on Home & Rent → `limit_on_repeating_category` with its message; P5-3: `set` on Food & Groceries succeeds; T-110: `create` twice → `limit_exists`, `set` twice updates one row; `remove` then `set` works; `overview()` lists every eligible category without a limit, Flexible first; typical appears only with 3 qualifying months, and a yearly bill's matched ₹12,000 in Health is left out of Health's typical (T-40); `readLimitRows` spent equals the category's Overview figure for the month (Phase 4 `reports.category`); `setBuffer(₹2,000)` round trip; a negative buffer is refused.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest application/__tests__/limits preferencesService`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command.
- [ ] **Step 5: C1-C3.** Stage the files and tests.
- [ ] **Step 6: C4.** Message: `Add LimitService with typical-based suggestions and the buffer setting (Phase 5 T13, F-12, G-47, P5-1, P5-3, T-109, T-110)`.

---

### Task 14: PlanService, limit figures in ReportService, and wiring — inline (high risk) · Group E

**Files:**
- Create: `code/src/application/planService.ts`
- Modify: `code/src/application/reportService.ts`, `code/src/application/createServices.ts` (main thread)
- Test: `code/src/application/__tests__/plan.test.ts`, `code/src/application/__tests__/reports.test.ts`

**Error rules:** none.

**Interfaces:**

```ts
export interface PlanHome { summary: AccountSummary; leftToSpend: MetricResult; promised: MetricResult; buffer: Money; billsKnown: boolean; period: PeriodRange }
export interface PlanReport extends PlanHome {
  promisedItems: PromisedItem[];                     // Σ = promised.value (PL5-14)
  overdue: OccurrenceView[];                         // P5-5
  bills: { active: number; monthlyLoad: Money; next: { commitmentId: CommitmentId; name: string; dueDate: IsoDate } | null; overdueCount: number };
  setAside: { total: Money; items: { commitmentId: CommitmentId; name: string; amount: Money; dueDate: IsoDate; months: number; perMonth: Money }[] };
  limits: LimitRow[]; limitsOver: number;
  names: ReadonlyMap<string, string>;                // commitment and card ids → names, for the view model
}
export interface PlanService {
  home(): Promise<PlanHome>;                          // one account summary read; Home uses it for Money available too (FX-28)
  plan(): Promise<PlanReport>;
  panel(id: 'promised' | 'leftToSpend' | 'monthlyLoad' | 'setAside'): Promise<ExplanationPanel>;   // lines sum exactly (PL5-14, PL5-31)
}
// ReportService gains:
//   limits(month: MonthKey): Promise<{ period: PeriodRange; day: number; rows: LimitRow[]; onTrack: { ok: number; total: number; over: number } }>   // S-18 via readLimitRows
//   hub(): HubReport gains limits: { total: number; over: number }
//   category(): CategoryReport gains limit: LimitRow | null
```

- `leftToSpend` and `promised` are `MetricResult`s with `isEstimate: true`, `basis: 'money'`, `explain` set and `drillQuery: null` (their rows are the panel lines). `leftToSpend` is `insufficient 'noAccounts'` with no accounts (checked first); `promised` is `insufficient 'noBills'` when `known` is false, and then Left to spend is computed from Money available and the buffer and `billsKnown` is false (doc 06 M-13).
- One read set per call: the account summary (Phase 4 path), `readBillState` to the horizon, the card rows after the earliest D − 6 (`rowsAfter`), and the buffer; `plan()` also reads `readLimitRows`, `home()` never does (M8). Card dues from Task 5, totals from Task 8. No arithmetic here.
- Panels: `leftToSpend` lines = `available`, `bills` (with `status`-less amount and the plain count), each `move` and `card` line with `status` `paid`/`due`, `buffer`, `left`; `promised` lines = each item with `ref`, `date` and `status`; `monthlyLoad` lines = each active bill's monthly term; `setAside` lines = each quarterly or yearly bill's per-month amount (PL5-31). A test asserts all four sums.
- `createServices`: adds `commitments`, `limits`, `plan` to `AppServices` (after the Task 11-13 diffs are applied, in task order).

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** on a hand-made database (bank ₹50,000, card owing ₹8,000 with due day 20, rent ₹22,000 due 5th paid, internet ₹1,000 due 25th card-paid, a SIP move bill ₹5,000 due 10th unpaid, buffer ₹2,000, today 16 Aug): Promised = card due ₹8,000 (the card-paid internet falls due on the 25th, after the card's 20th, so it is not in this due) + SIP ₹5,000 = ₹13,000 and `promisedItems` sum to it; Left to spend = 50,000 − 13,000 − 2,000 = ₹35,000; both panels' lines sum exactly; `isEstimate` true on both; no accounts → `noAccounts`; no bills and no card owing → `noBills`, `billsKnown` false, Left to spend = available − buffer; P0-11 end to end: record the SIP with `bill` → Promised falls by ₹5,000 and Left to spend is unchanged; `home().summary` equals `accounts.summary()`; `plan().limits` equals `reports.limits('this').rows` equals `limits.overview().rows` (one function); `reports.hub().limits` counts; `reports.category(m, food).limit` equals the Food row; the `monthlyLoad` and `setAside` panels sum to their figures; `home()` issues no limit read (a counting executor sees no `spending_limits` statement; M8); **no read writes** (`canonical_version` unchanged after `home`, `plan`, every panel, `limits`).
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest application/__tests__/plan application/__tests__/reports`. Expected: FAIL.
- [ ] **Step 3: Implement.** PlanService first; take `readLimitRows` once Task 13's diff is applied; wire `createServices` last.
- [ ] **Step 4: Run to verify they pass.** Same command, then `cd code && npm run check`.
- [ ] **Step 5: C1-C3.** Stage the files and tests.
- [ ] **Step 6: C4.** Message: `Add PlanService with Promised, Left to spend and their panels; limit figures in ReportService (Phase 5 T14, M-12, M-13, S-18, T-49, T-92)`.

---

### Task 15: D-02B: D-02 with four bills and two limits — dispatch (worker, sonnet, high) · Group F

**Files:**
- Create: `code/src/testfixtures/d02bills.ts`
- Modify: `code/src/testfixtures/dataset.ts` (`DatasetSpec` gains optional `commitments` and `limits`; `Manifest` gains bill and limit fields), `code/src/testfixtures/load.ts` (writes them through `services.commitments` and `services.limits` with the clock at the dataset start, then the transactions)
- Test: `code/src/testfixtures/__tests__/d02bills.test.ts`; every existing dataset test unchanged

**Interfaces:**
- `buildD02Bills(seed = DATASET_SEED): DatasetSpec` = `buildD02(seed)` plus four bills over D-02's fixed rows (doc 23 "4 commitments"; the worker reads `d02.ts` for their payees, days and amounts): rent (monthly, payee, its usual day), a utility whose amount varies (some months outside the band: doc 23 requirement 4), a subscription paid from the card (card-paid), and the card payment as a `move` bill to the card. At least one month's card payment differs from the move bill's expected amount by more than 20 % while within 20 % of the card amount due, so it matches by the card test (PL5-29, M5). Two limits on Flexible categories. Anchors at the first D-02 month; bills created at the dataset start.
- Manifest, from the generated rows with the fixture's own integer code (no import from `domain/commitments`): per bill per month, the matched transaction id or `null` (± 7 days, ± 20 %, payee bills before category bills, closest first; the move bill to the card by the card test, D − 5 to D + 7 within 20 % of owed at D − 1 with window payments added back); per category per month the spend net of backs; `categoryTypicalAt('2026-08-16')` per limited category (PL5-19); Promised items and total at `2026-08-16`.
- `D02_DUMP_SHA256` is untouched; `D02B_DUMP_SHA256` is pinned after reading the dump.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** four bills and two limits load; at least one month has the utility unmatched (requirement 4); for every bill and month, `commitments.detail()` matches the manifest exactly; `plan().promised` at the anchor equals the manifest; `limits.sheet()` typical equals the manifest; `D02_DUMP_SHA256` unchanged; two builds give identical D-02B dumps; T-86 form.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest d02bills`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Run: `cd code && npx jest testfixtures`. Record the D-02B hash.
- [ ] **Step 5: C1-C3.** Stage the files.
- [ ] **Step 6: C4.** Message: `Add D-02B with four bills, two limits and an independent matching manifest (Phase 5 T15, doc 23 D-02, requirement 4)`.

---

### Task 16: Shared Phase 5 components — dispatch (worker, sonnet, high) · Group F · gate G5

**Files:**
- Create: `code/src/app/components/LimitBar.tsx`, `code/src/app/components/DueDateSheet.tsx`, `code/src/app/components/OverdueSheet.tsx`
- Test: `code/src/app/components/__tests__/planParts.test.tsx`

**Interfaces:**
- `<LimitBar name amountText sub aside fill markerAt over warn onPress? accessibilityLabel />`: the bar of 3426-3433 with the pace marker (ND5); `fill` and `markerAt` come from the domain; label "X of Y, Z per cent" (doc 12 L99) built by the view model.
- `<DueDateSheet visible value min max onPick onClose />` on `BottomSheet`: a month calendar where days 29-31 and days outside `[min, max]` are disabled (PL5-25; the worker checks `DateSheet` and reuses its grid where it can).
- `<OverdueSheet visible occurrence title onLink onRecord onSkip candidates onPickCandidate onClose />`: step 1 the three actions (P5-5), step 2 the candidate list (rows as `TransactionRow`, masking as built) with its empty state offering Record it now.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** the bar announces name, amounts and per cent, and its aside; an over bar's label says "over"; a bar without `onPress` exposes no button; the date sheet disables the 29th to 31st and dates before `min`, and calls `onPick` with an ISO date; the overdue sheet shows the three actions, moves to the candidate step on "Link a payment", calls `onPickCandidate` with the row id, and shows the empty state with "Record it now".
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest planParts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command.
- [ ] **Step 5: C1-C3.** Stage the files and tests.
- [ ] **Step 6: C4.** Message: `Add the limit bar, the due-date sheet and the overdue sheet (Phase 5 T16, P5-5, P5-6)`.

---

### Task 17: Home: Left to spend and its sheet — dispatch (worker, sonnet, high) · Group F · gate G5

**Files:**
- Modify: `code/src/app/screens/home/HomeScreen.tsx`, `code/src/app/viewmodels/homeModel.ts`; `code/perf/addFlow.perf.tsx` (the Home gate re-pin only)
- Create: `code/src/app/components/LeftToSpendSheet.tsx`
- Test: `code/src/app/screens/home/__tests__/HomeScreen.test.tsx`, `code/src/app/viewmodels/__tests__/homeModel.test.ts`

**Interfaces:**
- Home reads `plan.home()` (one account summary; Money available and Owed now come from it) and `reports.home()`. The model adds `leftLine`, `leftWhy` (the maths sub, or "I don't know your bills yet — add them for a better picture" when `billsKnown` is false), `leftNegative`, `leftLabel` (estimate wording, T-49).
- The card (126-135) opens `LeftToSpendSheet`, built from `plan.panel('leftToSpend')`; its "Bills still to come" line opens the `promised` panel in the same sheet (PL5-14). No overdue line on Home (P5-5). No accounts: the existing "Add an account" state and no card (FX-28).
- The Home perf gate counts the new reads: re-pin statements, rows and cells at 1k and 10k on purpose (old and new values in the log) and keep "exactly one balance-input read".

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** with bills: the card shows the figure and the maths sub with the three amounts; negative → the attention style token and a "short" or minus wording in the label; no bills → the "I don't know your bills yet" sub with Money available minus buffer; no accounts → no card; the sheet's lines sum to the figure (raw values through the model) and carry BD-09's line and no loan word; "Bills still to come" opens the itemised list; T-49: the card's accessible label says it is an estimate; a save from the add sheet updates the card without leaving Home; no "Overdue" text anywhere on Home.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest HomeScreen homeModel`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command, then `cd code && npm run check`.
- [ ] **Step 5: C1-C3.** Stage the files and tests.
- [ ] **Step 6: C4.** Message: `Show Left to spend on Home with its explanation sheet (Phase 5 T17, BD-63, M-13, FX-28, T-49)`.

---

### Task 18: Add sheet: the bill preset and the BD-02 warning — dispatch (worker, sonnet, medium) · Group F

**Files:**
- Modify: `code/src/app/screens/add/AddSheet.tsx`, `code/src/app/viewmodels/addSheetModel.ts`
- Test: `code/src/app/screens/add/__tests__/AddSheet.test.tsx`, `code/src/app/viewmodels/__tests__/addSheetModel.test.ts`

**Interfaces:**
- `AddPreset` gains `bill?: { commitmentId: string; dueDate: IsoDate; alreadyPaid: boolean }` plus the prefill (kind `out` with amount, category, payee, account; or kind `move` with from, to and amount). The preset is applied atomically on open (P0-11: no `setTimeout`).
- With `alreadyPaid`, the sheet shows the BD-02 warning (NC5) above Save; Save still works and the command carries no `bill` (BD-02: "the second row is not linked"). Otherwise the record command carries `bill`.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** an `out` bill preset opens with amount, category, payee and account set, and Save sends `bill`; a `move` preset opens in Move mode with both accounts; `alreadyPaid` shows the warning and Save sends no `bill`; closing with the prefilled amount still asks "Discard this entry?" (G-43).
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest AddSheet addSheetModel`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command.
- [ ] **Step 5: C1-C3.** Stage the files and tests.
- [ ] **Step 6: C4.** Message: `Open the add sheet prefilled from a bill and warn when it is already paid (Phase 5 T18, P0-11, BD-02)`.

---

### Task 19: Plan hub (S-22) and the buffer sheet — dispatch (worker, sonnet, high) · Group G · gate G5

**Files:**
- Create: `code/src/app/screens/plan/PlanScreen.tsx`, `code/src/app/viewmodels/planModel.ts`, `code/src/app/screens/plan/BufferSheet.tsx`
- Test: `code/src/app/screens/plan/__tests__/Plan.test.tsx`, `code/src/app/viewmodels/__tests__/planModel.test.ts`

**Interfaces:**
- Layout per the brief (3559-3584, P2-10, PL5-14): hero and note; "Overdue" section (every overdue occurrence, card-paid ones with the card note; whether Promised counts one follows BD-76 as revised in design doc 32, so the note must not say it is left out; rows → `OverdueSheet`; Link uses `commitments.linkCandidates`/`link`, Record opens the add sheet with the bill preset, Skip calls `skip`; each shows its undo toast); "The maths" (Money available → `Accounts`; "Bills still to come" with "An estimate — N left this month…" (N = `promisedItems.length`, PL5-15) → the `promised` panel in an `ExplanationSheet`; "Buffer kept back" → `BufferSheet`; "Left to spend"); "Regular bills" (the P2-10 row → `Commitments`, its "₹X a month" opening the `monthlyLoad` panel; the set-aside row when any, opening the `setAside` panel: PL5-31); "Spending limits" (`LimitBar` rows → `Limits`; aside "N over" / "all on track"; empty state); "Manage limits".
- `BufferSheet`: the five presets (2525-2527), current one marked; calls `preferences.setBuffer`.
- States: no accounts (FX-28 hero), first use, Empty sections, Complete, Loading, Error. Reload on focus and write tick.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** on D-02B at the anchor: hero equals `plan().leftToSpend`, the maths rows equal the report and add up (raw values); "Bills still to come" opens the itemised panel whose lines sum to it; N equals the items; an overdue utility shows in "Overdue", Skip removes it and Undo brings it back, Link with a candidate matches it; the P2-10 row reads with the monthly load and the next bill; buffer ₹5,000 picked → hero falls by ₹5,000; 0 limits → empty state, not "all on track"; no accounts → "Add an account" hero; T-49/T-92: hero and "Bills still to come" carry estimate labels; each state renders non-blank; a write while focused reloads.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest Plan planModel`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command.
- [ ] **Step 5: C1-C3.** Stage the files and tests.
- [ ] **Step 6: C4.** Message: `Add the Plan hub with overdue actions, the maths, bills, set-aside, limits and the buffer sheet (Phase 5 T19, S-22, P2-10, P5-5, P5-8)`.

---

### Task 20: Regular bills list (S-23) — dispatch (worker, sonnet, medium) · Group G · gate G5

**Files:**
- Create: `code/src/app/screens/plan/CommitmentsScreen.tsx`, `code/src/app/viewmodels/commitmentsModel.ts`
- Test: `code/src/app/screens/plan/__tests__/Commitments.test.tsx`

**Interfaces:**
- Rows (3599-3620) from `commitments.list()`: name, "{Cadence} · {payee | category | moves to X}[ · paid | overdue | due {date}]", amount; overdue in the attention colour with its word; inactive bills after active ones marked "Off"; a row opens `Bill`. Note line. Inline "Add a regular bill" → `CommitmentEditor` (D-08). An overdue row also offers the `OverdueSheet` through a long-press-free button (brief).
- States: first use and Empty (doc 18 L41), Complete, Loading, Error. Reload on focus and write tick.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** D-02B rows match `list()` statuses; an overdue bill reads "overdue"; the add button opens the editor; no FAB variant (the "+" still opens the add sheet); the empty state; an inactive bill listed last with "Off".
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest Commitments`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command.
- [ ] **Step 5: C1-C3.** Stage the files and test.
- [ ] **Step 6: C4.** Message: `Add the Regular bills list (Phase 5 T20, S-23, D-08)`.

---

### Task 21: Bill form, new and edit (S-24) — dispatch (worker, sonnet, high) · Group G · gate G5

**Files:**
- Create: `code/src/app/screens/plan/CommitmentEditorScreen.tsx`, `code/src/app/viewmodels/commitmentEditorModel.ts`, `code/src/app/screens/plan/BillFieldSheets.tsx`
- Test: `code/src/app/screens/plan/__tests__/CommitmentEditor.test.tsx`

**Interfaces:**
- New (3627-3654) and edit: kind choice; name sheet with suggestions (2636-2650); category (spending categories, the existing picker) or "Moves to" (active accounts and Outside, no loan wording); amount sheet; "Repeats" (Monthly, Quarterly, Yearly, 2665-2672); "Next due date" (`DueDateSheet`, PL5-25; on edit prefilled from `commitments.editDefaults()` with its min, max and settled hint, PL5-11); "Paid to" (optional, payee suggestions; empty wording per PL5-22); "Paid from". Button "Add {name}" / "Save" with the disabled reasons (3651-3653). Editing terms shows the PL5-11 note (brief). Toast "{name} added as a regular bill".
- Calls `commitments.create` / `update`; shows each error rule's message inline.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** create a monthly rent with a payee → listed with its next due date; a yearly bill with a due date in March → falls due in March (fixes 1771); day 29 cannot be picked; a bill with no payee saves and its row names the category; the intro holds the P5-4 sentence; no loan word on the screen; edit the payee → the PL5-11 note shows before Save; the edit form prefills "Next due" with the next unpaid date and refuses a date in an already-paid month with the `bill_next_due_settled` message; a rename alone shows no note; the disabled reason for a missing name; a refused save shows its message.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest CommitmentEditor`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command.
- [ ] **Step 5: C1-C3.** Stage the files and test.
- [ ] **Step 6: C4.** Message: `Add the bill form with the next due date and optional payee (Phase 5 T21, S-24, G-45, P5-4, P5-6)`.

---

### Task 22: Bill screen (S-24 detail) and the amount sheet — dispatch (worker, sonnet, high) · Group G · gate G5

**Files:**
- Create: `code/src/app/screens/plan/BillScreen.tsx`, `code/src/app/viewmodels/billModel.ts`, `code/src/app/screens/plan/BillAmountSheet.tsx`
- Test: `code/src/app/screens/plan/__tests__/Bill.test.tsx`

**Interfaces:**
- From `commitments.detail(id)` (4151-4171): hero; overdue line(s) with the three actions (`OverdueSheet`); "Price history" (P2-15 wording from `history[].change`); set-aside line (P5-8, from the next unresolved occurrence: a yearly bill paid this month sets aside over 12 months, L3); "Settings" (Amount → `BillAmountSheet`, Repeats and the rest → `CommitmentEditor`); "Active" switch (`setActive`); "Matched payments" (first 6; manual marked); "Record this payment now" → add sheet with the bill preset (`alreadyPaid` when the current occurrence is matched).
- `BillAmountSheet` (2620-2628): presets Current, +10 %, −10 % from the domain `presetAmounts(expected)` (Task 4) plus free entry with the keypad; the G-46 body; toast "Unchanged" / "{name} now {amount}".

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** D-02B rent: matched payments listed newest first; T-111/P2-15: ₹649 → ₹549 reads "went down" with "₹1,200 less a year" (brief wording), a ₹50 change adds no history row; T-40: a ₹12,000 yearly bill due in 4 months shows ₹3,000 a month; "Record this payment now" on a paid month opens the add sheet with the warning; turning the bill off hides future dates and keeps matched payments; the overdue line's Skip and Undo; each state renders non-blank.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest Bill.test`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command.
- [ ] **Step 5: C1-C3.** Stage the files and test.
- [ ] **Step 6: C4.** Message: `Add the bill screen with price history, set-aside, overdue actions and Record this payment now (Phase 5 T22, S-24, G-46, P5-5, P5-8)`.

---

### Task 23: Spending limits list (S-25) and the limit sheet (S-26) — dispatch (worker, sonnet, high) · Group H · gate G5

**Files:**
- Create: `code/src/app/screens/plan/LimitsScreen.tsx`, `code/src/app/viewmodels/limitsModel.ts`, `code/src/app/screens/plan/LimitSheet.tsx`
- Test: `code/src/app/screens/plan/__tests__/Limits.test.tsx`

**Interfaces:**
- S-25 (3586-3596): intro; "{ok} of {n} limit(s) on track" when any; "Your limits" rows (sub "{spent} spent · {x} over|left", amount = limit) → `LimitSheet`; "Without a limit": every eligible category (PL5-17), sub "Typical ₹X" when known, action "Set"; button "Regular bills" → `Commitments`. Empty state (doc 18 L40).
- S-26 (2550-2575): title, body (typical form or "Pick a monthly amount."), options from `limits.sheet()`, "Enter a custom amount" with the keypad ("Current: ₹X"), "Remove this limit"; under-typical warning when a picked amount is below typical; toasts.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** P1-15: no "Set" row for Home & Rent; Food & Groceries offered (P5-3), after the Flexible ones; "4 of 5 limits on track" with one over; G-47: with 2 qualifying months the sheet offers ₹5,000, ₹10,000 and custom only; with D-02B it offers typical and 1.2 × typical; setting a custom ₹3,000 below a ₹4,200 typical shows the warning; remove works; each state renders non-blank.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest Limits.test`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command.
- [ ] **Step 5: C1-C3.** Stage the files and test.
- [ ] **Step 6: C4.** Message: `Add the spending limits list and the limit sheet with typical-based suggestions (Phase 5 T23, S-25, S-26, G-47, P5-3)`.

---

### Task 24: Limits report (S-18) and the hub row — dispatch (worker, sonnet, medium) · Group H · gate G5

**Files:**
- Create: `code/src/app/screens/reports/LimitsReportScreen.tsx`
- Modify: `code/src/app/viewmodels/reportsHubModel.ts`, `code/src/app/screens/reports/ReportsHubScreen.tsx`
- Test: `code/src/app/screens/reports/__tests__/LimitsReport.test.tsx`, `code/src/app/screens/reports/__tests__/ReportsHub.test.tsx`

**Interfaces:**
- S-18 (3419-3440) from `reports.limits('this')`: intro; on-track note; "This month" `LimitBar`s with subs and asides ("Ahead of pace" / "On pace", no "Behind pace"; nothing before day 5, T-44) → `CategoryReport`; button "Change limits" → `Limits`. Each bar's spent drills through `CategoryReport` (its rows sum to it, Phase 4 contract).
- Hub: a "Limits" row after "Overview" with the 3138 subtitles, opening `LimitsReport`. No "Regular bills" row (PL5-27).

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** T-44: on day 3 no pace label; on day 16 the labels follow the rows; "Change limits" opens Limits; hub subtitle "No limits set" / "1 of 2 limits over" / "All 2 limits within the amount"; no "Regular bills" row; states.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest LimitsReport ReportsHub`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command.
- [ ] **Step 5: C1-C3.** Stage the files and tests.
- [ ] **Step 6: C4.** Message: `Add the limits report and its Reports hub row (Phase 5 T24, S-18, PL4-2, T-44)`.

---

### Task 25: Settings rows, onboarding "Add a bill", card due-day hint — dispatch (worker, sonnet, medium) · Group H · gate G5

**Files:**
- Modify: `code/src/app/screens/settings/SettingsScreen.tsx`, `code/src/app/screens/onboarding/OnboardingScreen.tsx`, `code/src/app/screens/accounts/AccountDetailScreen.tsx`, `code/src/app/components/DueDayPicker.tsx` (body copy only)
- Test: their existing tests
- Four files: two of them are one-line copy additions (mechanical).

**Interfaces:**
- Settings (BD-07, 3682): "Regular bills" ("{n} bills") and "Spending limits" ("{n} limits") rows in the prototype's group, opening `Commitments` and `Limits` on the Settings stack.
- Onboarding step 2 (BD-37, 3935-3940): an "Add a bill" button (NC5) opening `CommitmentEditor`; bills added show in the step's list.
- Archive refused for an account an active bill uses: the screen shows P5-11's message with a "See the bill" link to `Bill` (PL5-21). Account detail of a card (4088): "Payment due day" with "Counted in Left to spend on this day each month"; the due-day picker body (2675).

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** the two Settings rows with counts open their screens; onboarding step 2's button opens the editor and a saved bill appears in the step; a card's detail shows the hint, a bank's does not; the picker shows its body.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest SettingsScreen Onboarding AccountDetail DueDayPicker`. Expected: FAIL on the new cases.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command.
- [ ] **Step 5: C1-C3.** Stage the files and tests.
- [ ] **Step 6: C4.** Message: `Add the bills and limits Settings rows, onboarding "Add a bill" and the card due-day hint (Phase 5 T25, BD-07, BD-37, FX-17)`.

---

### Task 26: Transaction detail "Bill" row and linked-row warnings — dispatch (worker, sonnet, medium) · Group H · gate G5

**Files:**
- Modify: `code/src/app/screens/transactions/TransactionDetailScreen.tsx`, `code/src/app/viewmodels/transactionDetailModel.ts`, `code/src/app/screens/add/LinkedAmountSheet.tsx`
- Test: their existing tests

**Interfaces:**
- Detail (4419): a "Bill" row from `commitments.billFor(id)` ("{name} · {due date}", manual or matched wording), opening `Bill` where the stack has it.
- "Change a linked amount?" (doc 11 S-09 L59) names the bill; the delete sheet names "the {bill} bill it pays" (2087) and adds the FX-46 sentence.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** an auto-matched rent row shows the Bill row; a manual link shows its wording; an unmatched row shows none; the amount sheet and the delete sheet name the bill and the FX-46 sentence; deleting from the detail then opening the bill shows it unpaid (or overdue for an earlier month).
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest TransactionDetail LinkedAmountSheet`. Expected: FAIL on the new cases.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command.
- [ ] **Step 5: C1-C3.** Stage the files and tests.
- [ ] **Step 6: C4.** Message: `Name the bill on a matched transaction and in its linked-row warnings (Phase 5 T26, FX-46)`.

---

### Task 27: Plan tab, stacks and the screen-state sweep — inline · Group I

**Files:**
- Modify: `code/src/app/navigation/RootNavigator.tsx`, `code/src/app/navigation/AppTabBar.tsx`, `code/src/app/components/Icon.tsx` (the Plan glyph from the prototype; mechanical), `code/src/app/navigation/__tests__/RootNavigator.test.tsx`, `code/src/app/__tests__/screenStates.test.tsx`

**Interfaces:**
- Tabs: Home, Transactions, Reports, Plan, Settings (doc 09 §1; BD-35). Plan stack: `Plan`, `PlanRoutes`, `Accounts` and its children, `CategoryReport`, `TransactionDetail`, `DrillList`. Reports stack gains `LimitsReport`, `Limits`. Settings stack gains `PlanRoutes`. Tab re-tap as the other tabs.
- `screenStates.test.tsx` adds every Phase 5 screen: T-70 on an empty database (non-blank, no screen returns null), Loading (nothing before 300 ms, a skeleton after), Error with Retry, Complete; T-72: Plan → Regular bills → Bill → a matched transaction → Back ×3 lands on Plan; Reports → Limits → Category → Back lands on Limits; Settings → Spending limits → Back lands on Settings; L5: Onboarding (on the Settings stack) → "Add a bill" → CommitmentEditor → Back lands on Onboarding.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** flip the four-tab assertion (`RootNavigator.test.tsx:138-142`) to five with Plan fourth; the sweep above.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest RootNavigator screenStates`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command, then `cd code && npm run check`.
- [ ] **Step 5: C1-C3.** Stage the files and tests.
- [ ] **Step 6: C4.** Message: `Add the Plan tab and stacks; every Phase 5 screen renders all six states (Phase 5 T27, BD-35, T-70, T-72)`.

---

### Task 28: Plan read gate — dispatch (worker, sonnet, medium) · Group I

**Files:**
- Create: `code/perf/plan.perf.tsx`

**Interfaces:**
- Pattern of `code/perf/reports.perf.tsx`. Data: D-14 at 1k and 10k plus seven constructed bills **created and anchored at the dataset's first month**, so every derived date since then is resolved (M8): two monthly by payee, one by category, one with no payee on the dataset's largest category, one card-paid, one move bill to a card, one yearly; two cards with due days; three limits; all written through the services. `plan.home()` must issue no limit read (asserted). Pin statements, rows and cells for `plan.home()`, `plan.plan()`, `commitments.list()` and `limits.overview()`. Print a wall-clock table under "desktop proxy (node:sqlite, test renderer); not the reference phone". Budgets for the table (never failing the check): Home 150 ms (the existing Home line), Plan and the lists 120 ms at 10k (doc 21 has no Plan line; R-01's is the nearest).

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the gate;** run it. Run: `cd code && npm run perf`. Expected: PASS after pinning; read each count before pinning and record it in the task log.
- [ ] **Step 2: C1-C3.** Stage the file.
- [ ] **Step 3: C4.** Message: `Gate the Plan, Home, bills and limits reads at 1k and 10k (Phase 5 T28, doc 21)`.

---

### Task 29: CategoryReport as a FlatList, with the limit section — dispatch (worker, sonnet, medium) · Group I (polish)

**Files:**
- Modify: `code/src/app/screens/reports/CategoryReportScreen.tsx`, `code/src/app/viewmodels/categoryReportModel.ts`
- Test: `code/src/app/screens/reports/__tests__/CategoryReport.test.tsx`

**Interfaces:**
- Phase 4 Deferred M4 (965): rows in a `FlatList` with the hero, columns and the new limit section as the header (DrillList's settings).
- Limit section (3546) from `CategoryReport.limit`: "Limit ₹X", "₹Y over" / "₹Y left", a `LimitBar`; absent when the category has no limit.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** the rows render through a FlatList (a test that only the first window mounts for 200 rows); every existing CategoryReport test still passes; the limit section shows for a limited category and not otherwise; its spent equals the hero.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest CategoryReport`. Expected: FAIL on the new cases.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command.
- [ ] **Step 5: C1-C3.** Stage the files and test.
- [ ] **Step 6: C4.** Message: `Move the category screen to a FlatList and show its limit (Phase 5 T29, Phase 4 M4)`.

---

### Task 30: Category read filter (M2) — dispatch (worker, sonnet, high) · Group I (polish)

**Files:**
- Modify: `code/src/application/reportService.ts` (`category()` only), `code/src/data/repositories/transactionRepository.ts` (`reportRows` gains an optional `categoryIds`), `code/perf/reports.perf.tsx`
- Test: `code/src/application/__tests__/reports.test.ts`, `code/src/data/repositories/__tests__/reportRead.test.ts`

**Interfaces:**
- Phase 4 Deferred M2 (963): `category()` reads only that category's rows (own or the purchase's for a back) for the column window, and the shown month separately when it lies outside the window. Same results. Pin `category()` for the oldest month in `reports.perf.tsx` at 1k and 10k. Doc 21 has no S-32 line: the table uses 120 ms and the task log states it as an assumption (Phase 4 Deferred asked the owner).

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** a characterization test: `category()` results for every D-02 category and month equal the stored Phase 4 results (computed before the change, written into the test as literals); `reportRows` with `categoryIds` returns a back of a Food purchase and no other category; the new perf pin.
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest application/__tests__/reports reportRead && npm run perf`. Expected: the characterization passes before the change; the filter test and the pin fail.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command; the characterization is unchanged.
- [ ] **Step 5: C1-C3.** Stage the files and tests.
- [ ] **Step 6: C4.** Message: `Read only the shown category in the category screen and pin its cost (Phase 5 T30, Phase 4 M2)`.

---

### Task 31: Planning acceptance and the drill property — dispatch (worker, sonnet, high) · Group J

**Files:**
- Create: `code/src/application/__tests__/acceptance.planning.test.ts`, `code/src/application/__tests__/planDrills.test.ts`

**Interfaces:**
- Expected values from the D-02B manifest (Task 15) or literal paise; never from the code under test.
- **Acceptance:** T-106, T-107, T-108 (the line and its actions on the bill and in Plan, none on Home), T-109 (set, category flip, merge), T-110, T-111 history half, T-112, T-87, T-88 (D-02B), T-40, T-44, T-49, T-92, FX-08 (four cases), FX-18/BD-02, P0-11 (Left to spend unchanged after recording a bill), P1-12 (card due once), P1-15, P2-14, P2-15; the revision's cases over D-02B with constructed bills: H1 (quarterly → monthly revives nothing; a rename leaves an overdue occurrence alone), H2 (moving an unpaid month's date keeps it in Promised), H3 (a category bill never takes a payee bill's payment), H4 (every surface's subset equals the full resolve), P5-9 (turn off), P5-10 (old amount kept), P5-11 (archive refused with the bill link), P5-12 and PL5-29 (an early card payment matches), M3 (split part delete keeps INV-08); **no write on read** (open every service read; `canonical_version` unchanged; a pending Undo still applies).
- **Drill property** (`planDrills.test.ts`): over D-02B, D-06 and D-10 each with constructed bills, at five "today" dates per dataset (period start, day 3, day 16, last day, the day after a card due): `promisedItems` sum to Promised; the `leftToSpend` panel lines satisfy `available − promised − buffer = left`; the `promised` panel lines sum to Promised; every limit row's spent equals the drill total of `{ range, scope: 'spent', categoryIds: [c] }`; the four limit surfaces agree; no matched or skipped occurrence is an item; no card-paid bill is an item. Report the number of figures checked in the task log.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the tests;** run them. Run: `cd code && npx jest acceptance.planning planDrills`. Expected: PASS. A failure is a defect to report, never a test to loosen (C7).
- [ ] **Step 2: C1-C3.** Stage the files.
- [ ] **Step 3: C4.** Message: `Add planning acceptance and prove Promised and Left to spend drill exactly (Phase 5 T31, Group H, T-87, T-88, T-40, T-44, T-49, T-92)`.

---

### Task 32: Re-render and reload polish (L5-L7) — dispatch (worker, sonnet, medium) · Group J (polish)

**Files:**
- Modify: `code/src/app/screens/settings/CategoryEditorScreen.tsx`, `code/src/app/screens/reports/WhereItGoesScreen.tsx`, `code/src/app/screens/reports/OverviewScreen.tsx` (and `SpendCalendar` memo only if the fix needs it; then say so)
- Test: their existing tests

**Interfaces:**
- Phase 4 Deferred L5-L7 (966): the category editor reloads once per change (the write tick; an explicit reload only on failure); Where it goes caches `monthsWithData()` by data version and today; opening a panel does not re-render all of Overview (stable `onOpen`, memoised calendar).

- [ ] **Step 0: C0.**
- [ ] **Step 1: Write the failing tests:** a counting service spy: one `category` load per edit; one `monthsWithData` call across three chip taps with no write; opening a panel renders the calendar zero extra times (a render counter in the test).
- [ ] **Step 2: Run to verify they fail.** Run: `cd code && npx jest CategoryEditor WhereItGoes Overview`. Expected: FAIL on the new cases.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run to verify they pass.** Same command.
- [ ] **Step 5: C1-C3.** Stage the files and tests.
- [ ] **Step 6: C4.** Message: `Cut extra reloads and re-renders in the category editor, Where it goes and Overview (Phase 5 T32, Phase 4 L5-L7)`.

---

### Task 33: Polish and accessibility review — dispatch (reviewer, sonnet, high), fixes inline or by a worker · Group K

**Files:**
- Modify: `code/src/app/__tests__/a11y.test.tsx` (add the Phase 5 screens); only the screens a confirmed finding names (each fix its own small commit)

**Interfaces:**
- `a11y.test.tsx` adds: Home's Left to spend card and sheet, Plan, the buffer sheet, the bills list, the bill form and its sheets, the bill screen, the overdue sheet, the limits list and sheet, the limits report, the category limit section, the transaction detail Bill row. Same assertions as Phase 4: roles, labels, signed or worded money labels, estimate wording, headers, no literal font sizes; bars have "X of Y, Z per cent" labels (doc 12 L99); disabled date cells are announced as unavailable.
- The reviewer uses `design-taste-frontend` (app-screen mode) with the four briefs: 360 × 640, 320 dp and 200 % text (amounts never truncate), targets ≥ 48 dp, attention colour never alone, copy against the approved addendum, no loan word.

- [ ] **Step 0: C0.**
- [ ] **Step 1: Extend and run the a11y test.** Run: `cd code && npx jest src/app/__tests__/a11y`. Fix gaps until it passes.
- [ ] **Step 2: Dispatch the reviewer.** Fix confirmed findings; list checks that need the phone.
- [ ] **Step 3: C1-C4.** Message: `Polish and accessibility fixes for Phase 5 screens (Phase 5 T33)`.

---

## Phase close (docs/build/README.md "Phase end"; owner rule 2026-12-27)

1. **Whole-phase review.** A reviewer subagent (opus, high; reason: Phase 5 sets the matching and Promised contract every later phase reads) reviews the phase against this plan and doc 28 Phase 5 "Done when": the Task 31 property and acceptance, the T-70 sweep (Task 27). It checks that each T-id in the coverage table maps to a passing test; that every occurrence status comes from `readBillState`; that no read writes (grep every Phase 5 read path for a writer call); that SQL-AGG and REPORT-ARITH hold and no other money arithmetic exists outside `domain/`; that the six "Awaiting owner" switches sit where the plan says; and that every Deferred item tagged Phase 5 landed or is re-deferred below with a reason.
2. **Checks.** `cd code && npm run check && npx expo-doctor`. Quote the output, the test count and every re-pinned read count.
3. **Senior review.** One agent, model **opus**, high effort, briefed as a senior engineer expert in Expo SDK 58, React Native, SQLite and strict TypeScript (owner rule 2026-12-27: Opus replaces fable). It reviews the Phase 5 diff (`git diff 1b093d5..HEAD -- code/`) for the correctness of `resolveOccurrences`, the freeze rules and card dues; the cost of `readBillState` for a bill with years of history at 10k rows on a modest phone; Undo safety of every Phase 5 write; and re-render cost of the Plan tab. HIGH findings are fixed (with tests) before sign-off; others go to Deferred.
4. **Browser check of Phases 1-5 on Expo web.** `cd code && npx expo start --web`, driven with Playwright (`mcp__plugin_playwright_playwright__*`) at 360 × 760. Re-run the Phases 1-4 checks from `docs/build/tasks/P4-close.md`, then Phase 5: create a monthly bill with a payee, a bill with no payee, a yearly bill and a move bill to the card; record a matching payment from the add sheet and see the bill turn paid and Left to spend stay the same; record from "Record this payment now" twice (BD-02 warning); create a bill whose next due date is earlier this month (it shows "due now", with the same actions as overdue: PL5-3) and Link, Skip and Undo it (the overdue state itself is proved by Tasks 5, 19 and 31 with a test clock); edit a bill's amount and its next due date and check that earlier months keep their state and no extra month appears; try to archive an account a bill pays from (P5-11 message and link); pay a card a few days before its due day and see it count as paid; edit a bill's payee and check earlier months; turn a bill off and on; set the buffer; set a limit on a Flexible and a Must-pay category, see "Home & Rent" missing, see the sheet's options; open the limits report and the hub row; the Plan tab's maths and the itemised panel; the card due-day hint; Settings rows; onboarding "Add a bill". A REAL failure (also wrong on Android) is fixed with a RED test first, re-reviewed and re-checked; a web-only issue is logged only (owner, 2026-12-27). Two failed attempts at one failure: stop and report.
5. **Quiet perf re-measure.** On a quiet machine, `npm run perf`; record Home full load, Plan, the bills list and the limits overview at 10k against the budgets in Task 28.
6. **Sign-off.** Under the owner's authorisation, Phase 5 counts as signed off once every task passes check and review, the browser check passes and the reviews' HIGH findings are fixed. Record it in PROGRESS.md, with the six "Awaiting owner" items and the NC5/ND5 batch under "REVIEW WHEN AWAKE". **No merge to `main`.**
7. **Later, with the owner:** the phone check in Expo Go and one EAS build (APK ≤ 25,000,000 bytes, BD-25, BD-42). Phone items: the Plan tab at 200 % text on 360 dp; the due-date sheet; the overdue sheet; Left to spend after a save on the owner's own data.
8. Then write `plans/phase-6.md`: it picks up P5-1's and P5-2's Phase 6 items, the owner's answers to "Awaiting owner", and the Deferred list.

## Deliberately out of scope

Every loan and lending behaviour and word (D-03c, EX-07) · bill detection, "Looks like a regular bill", T-113 (P5-2; Phase 6) · the Regular bills report r06/S-37 and its hub row (P5-2) · price-change notices, banners and insights, T-111's notice (P5-2, F-30) · the overall typical M-17, M-18, every "vs typical" line, T-55, T-56, the hub closing note (P5-1; Phase 6) · reminders "Bills coming up" (D-28; not doc 28 Phase 5) · `custom_days` (G-45) · a bill delete action (no source) · the Preferences screen and its buffer row (S-30) · one-off flagging and manual month exclusion (Phase 6) · a schema change or migration of any kind · G-30, G-38, G-40, G-41, G-60.

## Deferred (one line each; move to the phase that owns them)
- (Phase 5 close, whole-phase review, carried LOW) `commitmentService.detail` (~522-527) reads the price history and payee name outside the bill-state snapshot (a concurrent edit can tear the bill screen); a card due's line status stays `'due'` after D passes unpaid (planService.ts ~189, ~234; cosmetic, the Promised panel says "due" for an overdue card due); TransactionDetail reloads on a data change only, not a day change, though `billFor` depends on today.
- (Phase 5 close, senior review, carried LOW) `readCandidateRows.ts:26` makes one `getDetail` per candidate (up to 20), and `billCandidates` has no SQL `LIMIT`; commitment `update` takes no `expectedUpdatedAt` (accounts and categories do); the snapshot / READ_ATTEMPTS loop is copied in four services and the bill routes are registered on five stacks (extract `stableRead()` and one route fragment).
- (Phase 5 close, senior review) Fix before the Phase 7 import: an upper bound on user-entered amounts (Task 23 LOW). Ask the owner for the doc-15 rollup-cache decision at the Phase 6 intake. The `previousDueDate` day 29-31 case cannot happen (bill due days are capped at 28, commitmentRules.ts:56); only the quarterly look-back remains.
- (Phase 5 close) Done, not marked earlier: the Task 26 H3 line (acceptance.planning.test.ts, Task 31) and the Task 16 "clear message on link" line (PlanScreen.tsx).
- (Task 28, added 2026-12-28) **Task 28b, bounded bill-state reads**, before the Phase 5 close: the Task 28 gate found `readBillState` reading all history (Home 21,720 rows at 10k; billFor 11,566 per transaction detail). Design and tasks T1-T7: docs/build/tasks/P5-T28b-design.md. Results must stay identical (characterization first). Starts after Task 26 lands (both touch matching.ts and commitmentService.ts). Owner question carried: going below the balance-read floor (10,004 rows on Home at 10k) needs the doc-15 rollup cache.
- (Task 32 review, LOW, older than this phase) RenameCategorySheet's refusal path never reloads, so after a `stale_write` its `updatedAt` stays stale until the next focus or write. Reload on refusal.
- (Task 26 review, LOW, for Task 31) `hasBillKey` skips the H3 "named payee" exclusion: a payment held by a category bill that gets a payee another bill names stays pinned to the category bill, while plain matching would give it to the payee bill. Add the H3 case to the acceptance tests; apply the `named` check in both the freeze and the release.
- (Task 30 review, for Task 28 or later) With any active limit, `category()` still reads every category's rows for the shown month through `limitService` (~83, `readLimitRows`); the D-14 perf pins have no limits, so this is unmeasured. Filter the limit read to the shown category, or pin a limited dataset.
- (Task 26 review, for Task 27) TransactionDetail is on the Home, Transactions, Reports, Settings and Plan stacks, so all five register `Bill` and `CommitmentEditor` (Bill's Edit opens it), with route types and a per-stack test. The detail's Bill row is a button everywhere.
- (Task 26) `commitments.billFor` adds a full bill-state read to every transaction detail load: measure it in Task 28. **Done in T28b:** the read is bounded and takes no card read for a row that is not a move (10k: 11,566 to 313 rows).
- (Task 26) The delete sheet keeps NC5-89a only (brief §5.16); the plan's "the {bill} bill it pays" for delete mis-cites prototype 2087, which feeds only the amount sheet.
- (Task 25 review, for Task 27) Register `Bill` and `CommitmentEditor` on the Home and Reports stacks too (AccountEditor lives there; its "See the bill" navigates to `Bill`), with `routes.ts` types and a test; also `Commitments`, `Limits`, `CommitmentEditor` and `Bill` on Settings. Run the full `npm test`: the Task 25 jest pattern misses Settings.test.tsx and polishPart3.test.tsx.
- (Task 25) The card due-day row opens the account editor, whose inline grid picks the day; no separate day sheet. Prototype 4088 is in `scr_editaccount` (the plan cited the detail screen; `scr_account` has no such row).
- (Task 23, LOW, for Task 31 or a later fix) `services.limits.set`/`create` and bill amounts have no upper bound below Number.MAX_SAFE_INTEGER; the limit sheet caps typed digits with `typedDigitCap` (the bill amount sheet gains the same cap in the Task 23 fix round). A huge value written another way could make pace arithmetic throw MoneyIntegrityError in reads. Consider a shared domain maximum for all user-entered amounts.
- (Task 23) For Task 27: `Limits` is also on the Reports stack (brief §4); that stack has no `Commitments`, so register the bill routes there too or hide the "Regular bills" button on that stack.
- (Task 17) For Task 28: the Home "exactly one balance-input read" gate holds on D-14 but a move-to-card bill adds a second (cards-only) read in billState.ts ~88; fold it into the first. Home full load p95 127 ms at 10k (desktop) is inside the 150 ms Home budget but over doc 21's 120 ms refresh-after-save: re-measure quietly at the close. **Balance read done in T28b:** `plan.home()` passes its balances, so there is one read with a move-to-card bill too (pinned in `plan.perf`). The p95 re-measure at the close stays open.
- (Task 17 review) OWNER QUESTION, not blocking: NC5-90 "except earlier months' bills paid by card" is loose since BD-76 (copied exactly from the brief).
- (Main thread, 2026-12-28) ServicesContext WRITE_SCOPES gains `commitments` (create, update, setActive, link, skip), `limits` (set, create, remove) and `preferences.setBuffer`, so screens refresh after those writes. `preferences.setHideAll` and `setOnboardingDone` are still not in the table (older; screens reload themselves); not changed.
- (P5-T14b re-review, LOW) billState.ts ~101 calls `previousDueDate(dueDate)` with the move bill's own clamped day: with an anchor day of 29-31, February's window (Jan 28, Feb 28] overlaps January's by Jan 29-31, and a quarterly move bill looks back one month only. It affects only the card-test match target, never Promised. Fix by passing the anchor day (Task 31 or a later fix task).
- (P5-T14b re-review, accepted) A card due-day change between statements double counts or drops one window once; a card added mid-cycle looks back one month at most.
- (Task 16 review) OWNER QUESTION, not blocking: the overdue sheet's skip sub "Removes it from your overdue bills" (NC5-42) is untrue for a due-now date; it is omitted for due-now dates until the owner approves a line.
- (Task 16 review) For Task 19: clear the OverdueSheet `message` in `onLink`, else a stale skip error shows on step 2 and hides the loader.
- (Task 18 review) OWNER QUESTION, not blocking: a non-bill preset with a prefilled amount (e.g. the archive guided move) closes silently (Phase 2 case, addSheetModel.test.ts:197), while G-43's text and the prototype ask on any digits. Kept as built.
- (Task 18 review) For Task 22: pass the next UNRESOLVED date to the bill preset (OQ5-6 "else the next date" could name a date already paid early or skipped, and NC5-80/81 would read "this month"), and map a settled date (A3: matched, no transaction) to `alreadyPaid`, or it saves unlinked with no warning.
- (P5-T14b) For Task 19: render the new `carried` sheet line (`ref:'bill'`, outside "bills"); the PL5-30 / Task 19 note that older card-paid dates are "not counted in Promised" is superseded by BD-76.
- (Task 14 review) Main thread wires `commitments` into createServices when Tasks 11 and 14 are both merged.
- (Task 14 review) Test gaps for Task 31: service-level cases with month start day ≠ 1 and a December–January card window; an archived card and a private account in `available`; a settled move-to-card bill end to end.
- (Task 14 review, NIT) `plan()` runs `readBillState` twice (in `read()` and inside `readLimitRows`), and a nested unstable-read error escapes the outer retry; speed only. Task 28 perf gate. **Done in T28b:** `readLimitRows` reads no bill state today, and with balances passed in `readBillState` has no inner retry, so no nested error escapes the outer one.
- (Task 14 review) ANSWERED 2026-12-28, BD-76: an unpaid card-paid bill from an earlier period counts in Promised until linked or skipped. Fix task P5-T14b (domain `unpaidCardPaid` and its Promised/sheet lines; RED test first) runs before the Group F screens.
- (Task 12 review) "Delete only this part" (P0-13/14a, prototype 2509) applies to split transactions, which are not built (engineering doc 22 lists splits as P2). When splits are built, the single-part delete must release the bill link by row id (`planBillRelease` already does) and D-24 (link on the first part only) applies.
- [fixed in Task 12] (Task 12 review, LOW) Record with `bill` on an off bill with no stored row returns `occurrence_not_found` and saves nothing; the spec says save unlinked. Reachable only if the bill is turned off or re-dated while the sheet is open. Fix with a test in Task 18 (the add-sheet preset).
- (Task 9 review) Undo order limit, not an INV-08 case: release-then-insert or delete-then-take on the same link cannot be undone (rolls back safely). No planned path does it; if one appears, change `applyOrder` (domain/changeSet.ts ~105) to release before taking.
- (Task 9 review, NIT) `billCandidates` key lists and `rowsAfter` account ids are not chunked and `rowsAfter` is not paged (bounded by bill and card counts); Task 28 perf: add a `typicalRows` test past 500 rows.
- (Task 9 review) Until Task 12 declares occurrence links, a service delete of a transaction held by a stored row fails INV-08; no app code creates such rows before Task 12.
- (Task 9) Tasks 11 and 14: call `readBillState` with `to` = today + 13 months (not 12), or a yearly bill paid early has no `nextUnresolved`; add a test there.
- [done at Task 13: the purchase's flag governs, BD-73] (Task 9) Task 13: `typicalRows.excludeFromTypical` on a money-back row is the row's own flag, not the purchase's; decide from doc 07 §2 which governs and test it.
- (Task 9) Tasks 11 and 12: the Writer does not refuse a forward write that moves a link to a new row in update-then-insert order (Undo would fail on the unique index); never build one (see the Task 3 line).
- (Task 5 re-review) Task 12: the write path must enforce `editDefaults().settledUntil`; a stored open row matched in place this period makes the period settled, so an edit cannot re-date into it (else the month counts twice). Task 12 test: edit with a this-period date after an in-place match → `bill_next_due_settled`.
- (Task 5 re-review, LOW) Tasks 12 and 13: a turn-on must not revive a settled stored `upcoming` row of an off bill (PL5-12, PL5-24 should mean none exist); add a test.
- **Task 5 amendments (main thread, 2026-12-27; these override the lines they name):** A1 `FreezePlan.update`: an open stored row (upcoming, dueNow, overdue) that a payment now matches becomes `matched` in place on a terms edit (PL5-11) and on turn-off; turn-off deletes only the unpaid stored `upcoming` rows (PL5-12 amended). Task 11 writes and declares `update` rows as before/after updates. A2 `cardDues` also takes `commitments`. A3 "Settled" (nothing owed up to this period, or an earlier-period move to a card, PL5-29) is `matched` with `transactionId` null: derived, never stored, never sets `settledUntil`; a current-period one is frozen as `upcoming` on an edit. Consumers: Task 11 `detail` matched history skips settled rows (else they show as paid); record-now on a settled date saves unlinked (check NC5 wording). A4 `editDefaults.prefill` = first schedule date ≥ `min`. A5 (BD-72): a re-dating edit whose new schedule has a date in this period removes the bill's unlinked stored `upcoming` row in this period (no double count after two edits). A stored open row on a turned-off bill is never open. A6: with no re-date, this period's unlinked stored open row takes the new amount in place (PL5-11). A7: an edit removes a stored row that a card settled in an earlier period (Moves to changed from a card).
- [done at G5] (Task 4 review) Task 10 / G5: add all nine `bill_*` messages to errors.ts AND delete the `??=` stand-ins in commitmentRules.test.ts (`beforeAll`), so a missing message fails a test. Until then `validateCommitment` throws on a failure; no production caller exists before Task 10.
- (Task 4 review, applied) `priceChange(previous, current, cadence)` scales by payments a year (BD-71); Task 22's "A year at the new price" amount uses current × 12 ÷ CADENCE_MONTHS. `isTermsChange(before, after, prefill)` takes the form's prefill; Tasks 11 and 21 pass `editDefaults().prefill`.
- (Task 2 reviews) Task 19: add `code/src/app/components/ExplanationSheet.tsx` to its Files: the four Plan panels' copy from the G5 batch, their line labels and status; restore `Record<ExplainId, Copy>` (drop the `Partial` and the `?? ''` titles, lines ~156 and ~222). The Plan ids are served by the plan service; `ReportService.explain` takes `ReportExplainId` only (main thread, compile-time guard).
- (Task 1 review, LOW) Polish task: a reducer test that a preset To (or a loaded edit's To) survives a matching From pick (addSheetModel.ts ~304); a 'last' variant of the Transactions month-end paging test (TransactionsScreen.tsx ~120).
- (Task 3 worker) Tasks 9, 11, 12: a change set applies inserts before updates and deletes, so one write must never move a payment link or a (bill, due date) key from an existing occurrence row to a newly inserted one (the unique indexes would fail). Update the existing row in place, or delete it in an earlier write. Test it.

- Phase 6: detection, the Regular bills report and hub row, price-change notices (from `commitment_amount_history` and the newest matched amount, doc 07 §9), T-111 notice, T-113, the overall typical and T-55/T-56 (P5-1, P5-2, Needs owner 1).
- Phase 6: one-off flagging (`exclude_from_typical` is honoured by the per-category typical but has no UI yet) and manual month exclusion.
- Phase 8 (perf) unless the phone check fails earlier: `readBillState` derives from each bill's anchor, so a bill with many years of history reads more candidates each load; if Task 28 or the phone shows it over budget, re-anchor a bill at its first unresolved occurrence after storing earlier outcomes (PL5-11's freeze already gives the rows).
- Phase 8 (perf, carried from Phase 4 M3): Overview and Home read 7 months although 3 qualifying months settle `spendComparison`.
- Any phase (carried from Phase 4 L8): turn on `noUncheckedIndexedAccess`.
- Owner questions carried from Phase 4: "Revised" misses category-setting edits (with Phase 4 Awaiting owner 5); the 2-month comparison against an empty last month; a 120 ms budget for the category report (Task 30 assumes it).
- When the owner answers Phase 5 Awaiting owner 1-2, or changes P5-12's reading: build the Split Revised chip, flip `MOVE_TO_CARD_USES_CARD_TEST`, or change `cardAmountDue`; each is one switch plus its tests.
- When the Preferences screen (S-30) is built: the "Buffer kept back" row (3882) over `preferences.setBuffer`.
- `transactions.commitment_id` stays null in P0 (PL5-1, PL5-24); drop or use it when Phase 6 detection is planned.
- Phase 2 Deferred "one-time due-day prompt for cards without one": no such card can exist since FX-17 was enforced in Phase 2; drop unless an import path (Phase 7) can create one.

## Planner's adversarial pass

One deliberate attempt to break this plan (2026-12-27): the flaw that would fail it, the case it misses, the interface it assumes. What it found and what changed:

1. **Generating occurrences on read would break Undo.** The first draft stored generated `upcoming` rows lazily, as doc 03 §7 reads. Any screen open would then bump `canonical_version`, refuse the pending Undo (`stale_write`) and retry report reads; stored `overdue` also breaks boundary 6. **Changed:** PL5-1 derives every occurrence; `readBillState` is read-only, with a test that a pending Undo survives it (Tasks 9, 11, 14, 31).
2. **Derived matching made history fragile.** With statuses derived from the bill's current fields, editing a payee, the amount (past the 20 % band) or the schedule would turn every old paid month overdue, and P5-7 would then pile them into Promised. Turning a bill off would erase its matched history. **Changed:** PL5-11 and PL5-12 store how earlier periods ended in the same write as the edit; `freezeRows` is one pure function with its own tests (Task 5).
3. **A schedule edit inside a paid month double-counted.** Paid on the 3rd for a due on the 5th, then the due moved to the 10th: the payment was held by the old date and the new date counted again. **Changed (first draft):** a carry rule. **Superseded in Revision 1:** the paid occurrence is frozen as it is and the new "Next due" must fall after the settled period (PL5-11, `settledUntil`).
4. **"Record it now" could not match an overdue bill.** A payment recorded today for a bill due 20 days ago is outside the 7-day window, so derived matching alone would leave it overdue. **Changed:** PL5-24 stores a manual link in the same write (Task 12), with the BD-02 rule.
5. **Deleting a linked payment would fail in the Writer.** `matched_transaction_id ON DELETE SET NULL` is an undeclared change. **Changed:** Task 12 declares the link's removal (or its turn to `overdue`) and tests Undo; Task 3 adds the snapshot tables Undo needs.
6. **Accounts and categories could reach invalid states.** An account delete with a move bill hit an FK RESTRICT; a category with a limit could become repeating; a merge could move a limit onto a repeating category. **Changed:** PL5-20, PL5-21 and Task 12.
7. **The prototype's "Without a limit" cap hid categories.** With P5-3 adding Must-pay categories, the first 6 would leave some with no route to a limit. **Changed:** PL5-17 lists every eligible category.
8. **"Limits only apply here" would become false.** The scout proposed restoring it; P5-3 makes it untrue. **Changed:** not built (inventory correction 3).
9. **Promised had no rows that sum to it.** The prototype's Plan row opens the bills list, which includes paid bills. **Changed:** PL5-14 adds the `promised` panel and a property test (Tasks 14, 31).
10. **Home would read the balances twice.** Home's Money available and Left to spend each needed the account summary. **Changed:** `plan.home()` returns the summary once and Home uses it for both (Task 17 keeps "exactly one balance-input read").
11. **"Paid to: Same as name" defeated P5-4.** A payee named after the bill rarely matches real payees, so the category fallback would never run. **Changed:** PL5-22.
12. **The card amount due was undefined after a payment.** The live owed balance already falls by the payment, so a full payment would fail its own 20 % test. **Changed:** the first draft used owed at D − 6; the owner then decided P5-12 (owed at D − 1 with window payments added back), now in PL5-6.
13. **Set-aside rounding down left a shortfall.** **Changed:** PL5-9 rounds up to the rupee.
14. **Typical was inflated by yearly bills.** A yearly insurance payment in Health would lift Health's suggested limit. **Changed:** PL5-19 leaves out rows matched to quarterly or yearly bills (T-40, Task 13).
15. **Carried items were spread across tasks.** **Changed:** the "first task" items are Task 1; M2, M4 and L5-L7 are the polish Tasks 29, 30 and 32; the rest are scope items mapped in "Carried items".
16. **Error messages had no source before the services needed them.** **Changed:** gate G5 (Task 10, Group C) approves them and the main thread adds them before Group E.
17. **Two tasks would have edited `transactionRepository.ts` in one group** (lean reads and the M2 filter). **Changed:** Task 9 in Group D, Task 30 in Group I.
18. **The record-now command field would not exist when the add sheet needed it.** **Changed:** Task 12 (Group E) adds it; the add-sheet preset is Task 18 (Group F).

### Revision 1 (2026-12-27): owner answers and the Opus review

Owner answers P5-9 to P5-12 replace Awaiting owner 1, 3, 4 and 6; the old item 2 ("Behind pace") is dropped (Q-7, M-15). Each review finding and the change made:

- **H1** a terms edit kept the anchor and revived never-due dates. Now every terms edit freezes and re-anchors at or after today (PL5-11); the form prefills "Next due"; Task 5 and Task 11 test quarterly → monthly and a rename while overdue.
- **H2** freezing by period lost an unpaid current month when its date moved. Now freezing is by date (due before today); an unpaid current-period occurrence is kept at the new amount unless the new schedule re-dates it inside the same period (PL5-11, Spec conflict 30); tested.
- **H3** a category bill could take a payee bill's payment. Now two passes, and pass 2 skips payees that an active bill names (PL5-4); Rent/Maintenance test.
- **H4** a subset resolve could differ from the full one. `readBillState` always resolves every bill; `only` filters the output (Task 9 test).
- **M1** Task 5 imported Task 4 in the same group. Task 5 moves to Group C; groups are now A-K.
- **M2** carrying stored rows duplicated them. `freezeRows` never re-dates or copies a stored row (it may update an open one in place to `matched`: A1); tests with a manual link and a skip.
- **M3** INV-08 is now checked by the Writer for any change set that touches occurrences or removes a transaction, Undo included (Task 9); split "Delete only this part" and "Delete all" tests (Task 12).
- **M4** stored `overdue` was a derived word. Open dates are stored as `upcoming`, shown overdue by rule, and they auto-match in their window; a deleted link deletes the row when the schedule derives the date, else leaves it `upcoming` (PL5-1, PL5-24).
- **M5** a move bill to a card now matches by the card test (PL5-29, Awaiting owner 2); D-02B gets a > 20 % month.
- **M6** turning off freezes this period's early payment too (PL5-12).
- **M7** held transactions are read by id; link candidates have their own read from due − 31 (Tasks 9, 11).
- **M8** the perf gate creates bills at the dataset's first month and adds a no-payee bill on the largest category; `plan.home()` reads no limits (Tasks 14, 28).
- **L1** card-paid occurrences in a card due are bounded to one statement. Revised 2026-12-28 by BD-76 and its addendum (design doc 32): see PL5-30.
- **L2** `LimitRow` carries `percent` and `markerAt`. **L3** set-aside uses the next unresolved occurrence. **L4** `presetAmounts` is tested. **L5** the onboarding route to the bill form is tested (Task 27). **L6** panels for "₹X a month" and the set-aside total (PL5-31). **L7** prototype 2473 joins Spec conflict 12.

Rejected: none.

### Adversarial pass on the revised contract (PL5-1, 2, 4, 11, 12; Tasks 4, 5, 9, 11, 12)

1. **A freeze erased "due now".** The first version of the due-now rule needed `due === anchor`, so freezing a new bill's first date turned it overdue at once. **Changed:** the rule reads `created_at` and the date only (PL5-3, Task 4 `isDueNowWindow`).
2. **Record it now on an old open date would insert a second row** on a date that already has a stored `upcoming` row (`uq_occurrence`). **Changed:** the record path updates that row (Task 12); `link` does the same (Task 11).
3. **A move bill to a card needs card-paid statuses before its own test.** **Changed:** pass 3 resolves move bills to a card after passes 1-2 (Task 5).
4. **The Writer's new check could slow ordinary saves.** **Checked:** it runs only when occurrences are touched or a transaction is removed; the add-flow pins stay, and a delete pin is re-pinned on purpose (Task 9).
5. **An open date of an old schedule could steal a payment from the new schedule.** **Checked:** both are in the same pass in due-date order, and a payment matches only within 7 days of a date, so an old date takes only payments near it.
6. **The prefill could fail its own maximum** (a yearly bill paid early: next date beyond today + 12 months). **Changed:** max = max(today + 12 months, prefill) (`editDefaults`).
7. **Turn off and on the same day clears an overdue month.** **Accepted:** that is P5-9's intended effect; T-112's wording is overridden (Spec conflict 28).

Inventory claims checked and corrected: see the eight corrections at the top of `docs/build/plans/phase-5-inventory.md`.
