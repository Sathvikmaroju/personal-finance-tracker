# Phase 5 inventory (scouts, read-only, 2026-12-27)

Scope: doc 28 Phase 5 "Planning" (L46-52: F-11, F-12; commitment CRUD, occurrence generation, matching INV-08, overdue prompts, price history; limits with progress, pace, eligibility and suggested amounts; annual set-aside; screens S-23 to S-26 and the Plan hub; tests Group H, T-106 to T-113), plus the items Phase 4 moved here (PL4-1 Plan hub S-22, PL4-2 limits report, PL4-3 Promised and Left to spend, BD-63, T-44, T-49, T-92, T-87, T-88 by BD-57) and the Phase 5 owner decisions (design doc 32 L218-232: G-45, G-46, G-47, P5-1 to P5-8).
Repo state read: branch `feat/app-build`, HEAD `1b093d5`; only `docs/design/32_Decisions_Log.md` is modified (the Phase 5 owner decisions, uncommitted). Paths are relative to the repo root; `code/src` is shortened to `src/`.
Two scouts read the spec, design docs, prototype and code. The planner merged them and re-checked the load-bearing lines: prototype 126-135, 1577-1581, 1741-1836, 2467-2482, 2525-2527, 2550-2560, 3010-3024, 3419-3440, 3559-3600; doc 03 §5-§8; doc 06 M-12 to M-15 (L88-129); doc 07 §2, §3, §7, §9, §10; doc 09 §1 and §3; doc 15 L11-13, L83; doc 18 L38-42; doc 21 §2; doc 22 L61-101, L110-112; doc 26 §5-§6; doc 28 L46-59; design doc 30 P0-11, P1-12, P1-15, P1-29, P2-10, P2-14, P2-15; design doc 32 L135-232; `Requirements_Exceptions.md` EX-10; `src/data/schema/v1.ts:100-180`; `src/domain/changeSet.ts:1-66`; `src/data/writer.ts:38-52`; `src/application/accountService.ts:363-388`; `src/application/categoryService.ts:84-130, 293-351`; `src/domain/reports.ts:20-115`; `src/app/navigation/routes.ts`; `src/app/navigation/RootNavigator.tsx:195-225`; `src/domain/entities.ts:87-96`; `code/scripts/scan.js:23-27, 94-126`; `src/testfixtures/dataset.ts:102-109`; `src/testfixtures/d02.ts:1-12`; `code/perf/reports.perf.tsx:40-80`.
"(inferred)" = a reading, not a quoted source. Prototype = `docs/design/prototype/Personal Finance App.dc.html` (bare numbers are its lines).

**Planner corrections to the scout reports** (each is applied in the tables below):
1. Spec scout C-01, C-09, C-10, C-11, C-15, G-01, G-03, G-04 and G-06 were marked "[OWNER]". The owner has answered all of them (design doc 32 P5-1 to P5-8, 2026-12-27). They are decisions now, not gaps.
2. Spec scout item 15: the tab order is not inferred. Doc 09 §1 lists it: Home, Transactions, Reports, Plan, Settings.
3. Spec scout item 19 ("restore the Flexible sentence 'Limits only apply here'", NC4-12, prototype 4030): wrong under P5-3. Must-pay categories may now have a limit, so the sentence would be false. It stays out.
4. Spec scout C-07 inferred "append history on every change, show only qualifying ones". G-46 says a price change is "recorded and shown only when" the thresholds hold. The planner reads it as: append only a qualifying change (plan PL5-10).
5. Code scout risk 9 says "masking/private-account rules apply to these totals too (prototype 1793)". The prototype comment at 1792-1794 contradicts its own line 1815 ("D-05: private accounts count"). Design doc 32 D-05 decides: private accounts always count in totals; masking hides amounts only.
6. Code scout "DueDayPicker needs a max-28 prop": P5-6 replaces the bill due-day field with a next-due-date picker. `DueDayPicker` keeps days 1-31 for cards (BD-01) and gains only its body copy.
7. Code scout risk 5 suggested "derive upcoming and overdue, persist only matched and skipped". The plan adopts it, with one refinement: an edit of a bill stores how earlier occurrences ended, including unpaid ones, so an edit never rewrites history (plan PL5-1, PL5-11).
8. The prototype's limit sheet rounds 1.2 × typical to ₹500 with a floor of ₹1,000 (2555: `Math.round(med * 1.2 / 50000) * 50000 || 100000`). The scout row is right; the median rounds half up on an even count (1580).

---

## 1. Scope items

Status key: BUILT / PARTIAL / MISSING (code under `src/`).

| # | Item | Spec sources | Decisions | Prototype | Status in code |
|---|---|---|---|---|---|
| 1 | Commitment CRUD (`out`, `move`) | doc 03 §5; doc 26 §5; doc 10 F-11; doc 11 S-23, S-24 | G-45, P5-6, D-08, D-03c | list 3599-3620, new 3627-3654, bill 4151-4171, bill sheet 2577-2596, field sheets 2636-2700 | MISSING: no entity type, repository or service. Table only (`v1.ts:123-160`) |
| 2 | Occurrences (12-month horizon) | doc 03 §7 ("generated lazily"); doc 15 L11, L13, L83; T-106 | G-45, P5-6 | `occurrences`/`dueIn` 1754-1771 (computed per period, never stored) | MISSING. Table `v1.ts:237-250`, unique indexes `:402-404` |
| 3 | Matching INV-08 | doc 07 §7; doc 05 INV-08; doc 15 L83 (auto derived, manual stored); doc 26 §5 | Q-4, P5-4, FX-08, P0-11, P1-29 | `autoMatch` 1777-1791 (period-bound: a defect against FX-08) | MISSING. `transactions.commitment_id` column exists (`v1.ts:174`); every create path writes null |
| 4 | Overdue, Link a payment, Skip, Record it now | doc 11 S-24 ("Link a payment"); doc 26 `linkManually`; T-108 | P5-5, P5-7, BD-02, FX-18, FX-46 | status only 1761; "Record this payment now" 2588-2590, 4169 | MISSING. No prototype UI or copy for link or skip |
| 5 | Price history and the change rule | doc 03 §6; doc 07 §9 | G-46, P2-15 | price history 4158-4162; amount presets 2620-2628 | MISSING (table only). Price-change alerts are Phase 6 (F-30) |
| 6 | Promised M-12 with card dues | doc 06 L88-104 | D-20, P1-12a, FX-06, FX-07, FX-17, BD-09, D-05 | `cardDues`, `dueLines`, `promised` 1796-1815 | MISSING |
| 7 | Left to spend M-13 and its sheet | doc 06 L106-116 | D-20, FX-07, FX-28, BD-63, PL4-3 | Home card 126-135; sheet 2467-2482; `leftToSpend` 1817 | MISSING (`HomeScreen.tsx:34` comment) |
| 8 | Buffer | doc 03 §10; doc 11 S-30 | G-34 (doc 31; no decision) | sheet 2525-2527; Preferences row 3882 | PARTIAL: `preferences.buffer_paise` default 0 (`v1.ts:297`); not in `Preferences` (`entities.ts:87-96`) |
| 9 | Limit CRUD, one active per category | doc 03 §8; doc 26 §6; T-109, T-110 | P5-3, Q-14 | limits 3586-3596; sheet 2550-2575 | MISSING. Table `v1.ts:255`, index `:406`; merge already moves limits (`categoryService.ts:84-130`) |
| 10 | Limit progress and pace M-14, M-15 | doc 06 L118-129; doc 07 §10 | Q-7 | `limitRows` 1819-1835; R-03 3419-3440 | MISSING |
| 11 | Suggested amounts and typical per category | doc 07 §3; doc 26 §6 `suggestAmount` | G-47, P5-1, EX-10 | sheet 2550-2560; `catTypicalOk` 1741-1744; `median` 1577-1581 | MISSING. `BASELINE_MONTHS`, `isQualifyingMonth` exist (`domain/metrics/comparison.ts`) |
| 12 | Set-aside for quarterly and yearly bills | doc 08 §7; T-40 | P5-8, P2-14 | none | MISSING |
| 13 | Plan tab and hub S-22 | doc 09 §1, §3; doc 11 S-22 | BD-35, BD-66, PL4-1, P2-10 | 3559-3584 | MISSING: four tabs (`RootNavigator.tsx:211-214`); no `tab_plan` glyph |
| 14 | Limits report R-03 (S-18) and hub row | doc 08 §4; doc 11 S-18 | PL4-2, PL4-5 | 3419-3440; hub row 3156, subtitle 3138 | MISSING (`reportsHubModel.ts`) |
| 15 | Home "Left to spend" | doc 09 L89; doc 11 S-01 | BD-63, FX-28 | 126-135, 4671-4676 | MISSING |
| 16 | Category screen limit section | (PL4-2) | P5-3 | 3546 | MISSING |
| 17 | Settings rows "Regular bills", "Spending limits" | doc 09 §3 | BD-07, BD-36 | 3682 | MISSING |
| 18 | Onboarding step 2 "Add a bill" | doc 11 S-31 | BD-37 | 3935-3940 | PARTIAL: placeholder (`OnboardingScreen.tsx:28,39`) |
| 19 | Card due-day hint and picker body | doc 03 §1 | FX-17, BD-01 | 4088, 2675 | PARTIAL: due day required and editable (`accountRules.ts:71-72`); no hint |
| 20 | Linked-row warnings naming the bill | doc 11 S-09 L59, L62 | FX-46 | 2087 (`linkedRecords`) | PARTIAL: bill line omitted (`LinkedAmountSheet.tsx:20-23`) |
| 21 | Transaction detail "Bill" row | doc 11 S-09 L56 | — | 4419 | MISSING |
| 22 | Eligibility on every path (category flip, merge) | doc 04 L206; T-109 | P5-3, Q-14 | 4131-4143 | PARTIAL: a category with a limit can become repeating (`categoryService.ts` update); merge can move a limit onto a repeating category (PROGRESS Deferred, P2-T23) |
| 23 | Not in Phase 5 | doc 28 L57-59 | P5-1, P5-2 | detection 3602-3608, Regular bills report 3510-3530, insights 4604-4625 | Phase 6: detection F-24 and T-113, price alerts F-30 and the T-111 notice, the Regular bills report r06/S-37 and its hub row, the baseline engine beyond per-category typical |

---

## 2. Screens and copy (map for the Phase 5 brief)

Screen IDs (doc 09): S-22 Plan hub, S-23 Regular bills, S-24 bill editor, S-25 Spending limits, S-26 limit sheet, S-18 limits report.

- **S-22 Plan hub** (3559-3584): hero "Left to spend this month" (attention colour when negative) and note "After {promised} of bills still to come and a {buffer} buffer you asked me to keep back."; "The maths": Money available (opens Accounts), "Bills still to come" with sub "An estimate — {N} left this month, at the amounts you gave me", "Buffer kept back" (buffer sheet), "Left to spend". "Regular bills" section (aside "{n} set up") with the P2-10 row "₹X a month, next: Rent in 3 days" in place of the stub row. "Spending limits" (aside "{n} over" / "all on track") with bars "{x} over {limit}" / "{x} left of {limit}"; button "Manage limits". With no accounts the prototype has no guard (FX-28 needs "Add an account"). With 0 limits it prints "all on track" (a defect; show the empty state).
- **Left to spend sheet** (2467-2482): title "Left to spend"; body "A rough guide, not a rule. Bills, loan payments and card dues still to come are estimates, at the amounts you gave me, so this figure is never added to your actual spending anywhere. A bill paid by card is counted once, when the card is due." ("loan payments" is loan copy, D-03c.) Rows: Money available; "Bills still to come" (plain bills, "{N} left this month"); each move bill "{name} · due {date}" / "· paid {date}" ("Paid"); each card "{account} · due {date}" / "· paid {date}"; "Buffer kept back"; "Left to spend".
- **Home** (126-135, 4671-4676): card "Left to spend"; sub "{avail} available, {promised} of bills and dues still to come, {buffer} buffer kept back" or "I don't know your bills yet — add them for a better picture" (doc 18 L61). No accounts: "Add an account" (FX-28).
- **Buffer sheet** (2525-2527): "Buffer kept back"; "Held out of “left to spend” so a surprise does not put you at zero."; "No buffer" ("Show the full amount available"), ₹1,000, ₹2,000, ₹5,000, ₹10,000.
- **S-23 Regular bills** (3599-3620): rows "{Cadence} · {payee | moves to X}[ · paid | overdue | due {date}]" (overdue in attention colour); note "Bills are a memory aid. The app matches them to transactions you record — it never creates a payment on your behalf."; inline button "Add a regular bill" (D-08; the FAB variant 3024 is removed). Empty: "Add your regular bills so I can tell you what's coming." (doc 18 L41).
- **S-24 new bill** (3627-3654): intro (holds the matching sentence, "same payee", to update for P5-4); Kind "A bill you pay" / "Money you move every month" (sub "A loan EMI, a card payment, a SIP or RD somewhere else": loan copy); "Name this bill", "Category" or "Moves to", "Amount" ("A typical month — fine to be a rough figure"), "Repeats", "Due day" (replaced by the next due date, P5-6), "Paid to" ("Same as name"), "Paid from"; button "Add {name}"; toast "{name} added as a regular bill". Field sheets 2636-2700 ("Where does it go?" body "A loan, a card, or somewhere the app does not track, like a SIP or RD.": loan copy).
- **S-24 existing bill** (4151-4171): hero; "Price history" rows and "A year at the new price" (needs direction-aware text, P2-15); "Settings" (Amount, Repeats, "Active" / "Off keeps history but stops matching"); "Matched payments" (first 6); "Record this payment now". Amount sheet (2620-2628): "Expected amount", body "Changing this records a price change, so the old figure stays in the history." (false under G-46), presets Current / +10 % / −10 % plus free entry (D-10). Bill sheet 2578-2596: "Turn this bill off/on" ("Keeps history, stops reminders").
- **S-25 Spending limits** (3586-3596): intro "Set a limit and the app will show pace from day 5 onward. It never blocks a transaction."; note "{ok} of {n} limit(s) on track" (3419); "Your limits"; "Without a limit" (first 6; filter excludes `essential`, against P5-3), sub "Typical ₹X", action "Set"; button "Regular bills". Empty: "Set a limit on a category you'd like to watch." (doc 18 L40).
- **S-26 limit sheet** (2550-2560): title "{Category} limit"; body "A typical month is ₹X. Setting a limit below that will show you as over pace most months." or "Pick a monthly amount."; options typical ("Your typical month"), 1.2 × typical, ₹5,000, ₹10,000 (deduplicated), "Enter a custom amount" ("Current: ₹X"), "Remove this limit".
- **S-18 limits report** (3419-3440): intro "Limits are a target you set, not a rule the app enforces. Nothing is blocked."; on-track note; "This month" bars; aside "{x} over" / "" (before day 5) / "Ahead of pace" / "Behind pace" (pace < 0.85) / "On pace"; button "Change limits". Hub subtitle (3138): "No limits set" / "{over} of {n} limit(s) over" / "All {n} limit(s) within the amount".
- **Other:** category screen limit bar (3546) "Limit ₹X", "₹Y over" / "₹Y left"; account detail "Payment due day" / "Counted in Left to spend on this day each month" (4088); due-day picker body "What the card owes, plus card bills charged before this day, is counted once in Left to spend." (2675); delete warning "the {bill} bill it pays" (2087); transaction detail row "Bill" (4419).
- **No copy in any source** (the brief drafts it, gate G5): the overdue line and its three actions (P5-5), the link-payment picker, skip and its undo toast, the next-due-date field (P5-6), the set-aside line (P5-8; doc 08 example "₹12,000 due in March — about ₹1,000 a month" uses ÷ 12, which P5-8 replaces), BD-02 "already paid this month", the FX-46 sentence, the repeating-category block, the account-in-use block, Plan empty states, the "₹X a month, next: …" variants, onboarding "Add a bill", loan-word replacements, the G-46 amount-sheet body, the P5-4 matching sentence.

---

## 3. Formulas and invariants

- **INV-08** (doc 05): one occurrence, one state (`upcoming`, `matched`, `overdue`, `skipped`); at most one transaction per occurrence and one occurrence per transaction. DB: `uq_occurrence(commitment_id, due_date)`, `uq_occurrence_tx`. The CHECK is one-way: `matched` with a NULL transaction is legal.
- **Match rule** (doc 07 §7, Q-4, P5-4): same payee, else the same category when the bill has no payee; |date − due| ≤ 7 days; |amount − expected| ≤ 20 % of expected. A manual link is canonical and is never overwritten; automatic matches are re-derived (doc 15 L83).
- **Card due** (doc 06 M-12, doc 07 §7, P1-12a, FX-06): paid when one payment to the card is within 20 % of the amount due, dated from 5 days before to 7 days after the due day, searched across the period border. Not paid: counts the live owed amount plus card-paid bills due by the card's due date. A card with a `move` bill to it gets no separate due.
- **M-12** = Σ expected of upcoming or overdue, not card-paid, due ≤ horizon + Σ card dues ≤ horizon. Horizon = end of the current period. No commitment and no owed balance → `insufficient` "I don't know your bills yet — add them for a better picture"; never zero.
- **M-13** = M-02 − M-12 − `buffer_paise`, signed, never floored. No accounts → `insufficient` "Add an account" (checked first). No commitments → M-02 and buffer alone, labelled.
- **M-14** = category spend in the period ÷ limit (corrections out, INV-09). **M-15** = (spend ÷ limit) ÷ (elapsed ÷ days), from day 5. Warning: pace > 1.25 and day > 10 and projected overrun ≥ ₹300 and not already over (Q-7; prototype 1832-1833).
- **Typical per category** (doc 07 §3, P0-15b, G-47, P5-1): median over the last 6 qualifying months with non-zero spend; needs ≥ 3 qualifying months overall and ≥ 3 non-zero months for the category. Non-monthly commitments, `exclude_from_typical` rows and corrections are left out (doc 07 §2).
- **Cadence** (G-45): monthly, quarterly (the due month and every third month after it), yearly (`annual` in the schema); due day ≤ 28; no `custom_days`.
- **Price change** (G-46, doc 07 §9): recorded and shown only when the move is ≥ 5 % and ≥ ₹100.
- **Set-aside** (P5-8): amount ÷ months until the next due date.
- **Derived, never stored** (doc 15 L13): match status, limit progress and pace, baselines. Canonical: commitments, occurrences, limits (doc 15 L11).

---

## 4. Tests

| ID | P | Doc 22 meaning | Code today | Phase 5? |
|---|---|---|---|---|
| T-106 | P0 | occurrences to a 12-month horizon | missing | yes |
| T-107 | P0 | matched occurrence excluded from Promised | missing | yes |
| T-108 | P0 | overdue occurrence in Promised, with a prompt | missing | yes (P5-5 decides the prompt) |
| T-109 | P0 | limit on a repeating category blocked with explanation | missing | yes, plus the category-flip and merge paths |
| T-110 | P0 | two active limits on one category prevented | DB index only | yes |
| T-111 | P1 | price change appends history and raises a notice | missing | history half only; the notice is Phase 6 (P5-2) |
| T-112 | P1 | deactivated commitment drops future occurrences, keeps history | missing | yes (turning a bill off is CRUD) |
| T-113 | P1 | detected commitment needs confirmation | missing | no: Phase 6 (P5-2) |
| T-87 | P1 | two payments, one occurrence: only one matches (D-02) | missing | yes (BD-57) |
| T-88 | P1 | paid 9 days early: unmatched, overdue prompt (D-02) | missing | yes (BD-57) |
| T-40 | P1 | annual ₹12,000: out of baselines; set-aside shown | missing | set-aside, and the per-category typical exclusion |
| T-44 | P0 | limit on day 3: progress only | missing | yes (PL4-2) |
| T-49 | P0 | estimate labelled, never summed with actuals | missing | yes (PL4-3) |
| T-92 | P0 | actuals and an estimate never one unlabelled figure (D-02) | missing | yes |
| T-55 | P0 | three qualifying months: typical unlocks | missing | no: P5-1 keeps the overall typical in Phase 6 (EX-10 answered) |
| T-70, T-72 | P0 | non-blank first use; Back returns to origin | Phase 4 sweep | extended to the new screens |

Design accept lines with fixed cases: FX-08 (rent due 1 Sep paid 28 Aug matches; phone due 28 Aug paid 3 Sep matches; 8 days or 20.08 % does not), FX-18 and BD-02 (second record warns and stays unlinked), P0-11 (record from the bill: paid for the month, Promised falls by the amount, Left to spend unchanged), P1-12 (card due counted once), P1-15 (no "Set" row for Rent; day 8 no warning; pace 1.20 not "Ahead"), P2-14 (set-aside line), P2-15 (₹649 → ₹549 "went down"; a ₹50 change records nothing).

---

## 5. Datasets

| Dataset | Doc 23 | In code | Phase 5 use |
|---|---|---|---|
| D-01 | L10-14 | yes | T-70 on the new screens; Promised `insufficient`; no typical |
| D-02 | L16-20 ("4 commitments", rent ₹22,000, "exercises limits") | yes; the 4 commitments are left out (`d02.ts:5-6`) | a new D-02B = D-02 plus 4 bills over its fixed rows (rent, a utility, a subscription, the card payment as a `move` bill) and 2 limits; D-02's own hash stays |
| D-06 | L39-45 | yes | card dues: full, partial and overpaid months; FX-06 border payments |
| D-10 | L65-69 | yes | `move` bills to a card and to Outside |
| D-12 | L77-81 | yes | backdated payments re-match on read |
| D-04 | L28-31 | **no** | suggestion gating needs only constructed cases (T-56 is Phase 6) |
| D-14 | perf only | yes | perf gate with constructed bills and limits added |

Generator requirement 4 (doc 23 L112): commitments land inside the ±7-day and ±20 % windows in most months and outside them sometimes. The D-02B manifest computes each month's match with its own integer code.

---

## 6. Code that Phase 5 reuses

- **Schema:** all four tables, the buffer column, the INV-08 and one-active-limit indexes exist. `canonicalDump` includes them (`data/dump.ts:12-15`). No migration runner exists (`data/bootstrap.ts` creates v1 and refuses a newer version).
- **Writer** (`data/writer.ts:38-52`): `WritePlan { touchedAccountIds, insertedTransactions, updatedTransactions?, deletedTransactions?, otherRows? }`. Row counts include FK actions, so every CASCADE or SET NULL must be declared.
- **Change sets** (`domain/changeSet.ts:4-66`): `SnapshotTable` has `commitments` and `spending_limits` but **not** `commitment_occurrences` or `commitment_amount_history`; `TX_DEPENDENT` holds only `balance_checks`.
- **Category service:** merge moves commitments and limits (Q-14, `categoryService.ts:84-130, 293-351`); delete is blocked by commitments and limits (usage count, `:253`).
- **Account service:** `delete` (`accountService.ts:363-388`) checks transactions and balance checks only. A `move` bill to the account fails with an FK RESTRICT; a paying account would be an undeclared SET NULL.
- **Reports:** `MetricResult`, `okMetric`, `insufficientMetric`, `ExplanationPanel` (`domain/reports.ts:20-115`; `isEstimate: false` typed literal); `ReportService` read rules (one read per report, `canonical_version` before and after, PL4-9 hidden archived rows); `periodRange`, `elapsedDays`, `completeMonthsBefore` (`domain/periods.ts`); `isQualifyingMonth`, `BASELINE_MONTHS` (`domain/metrics/comparison.ts`); `inCategoryMetrics` (`domain/listing.ts`); `widthRatios` (`domain/metrics/shares.ts`); account totals (`domain/metrics/accountTotals.ts`).
- **App:** `useReloadOnFocus` (`app/useReloadOnFocus.ts`), `useReloadOnWrite`, `ScreenState`/`matchState`, `LoadingSkeleton`, `Banner`, `BottomSheet`, `ConfirmSheet`, `OptionList`, `SwitchRow`, `TextField`, `Keypad`, `CategoryGrid`, `CategoryBar`, `RowGroup`, `ScreenParts`, `EmptyState`, `InlineAlert`, `ExplanationSheet`, `DueDayPicker` (days 1-31), `DateSheet`; `AddSheetHost.open(preset)` with `AddPreset`; formatters `formatMoney`, `formatMoneyRow`, `formatOwed`, `formatPercent`, dates.
- **Scan** (`code/scripts/scan.js`): B-DOMAIN, B-APP-DATA, B-SQL, SQL-AGG, REPORT-ARITH (an explicit file list at `:23-27`), B-FORMAT, NET, B-NODE, B-FIXTURES, SRC-CHARS.
- **Fixtures:** `DatasetSpec` holds accounts, transactions and a manifest only (`testfixtures/dataset.ts:102-109`); `loadDataset` writes through a recording Writer (`load.ts:28-45`).
- **Perf:** `code/perf/reports.perf.tsx` pins `home`, `overview`, `whereItGoes` at 1k and 10k (budgets 150 / 120 / 120 ms); `addFlow.perf.tsx` pins the save and the Home gate.

---

## 7. Undecided gaps and OPEN lines

| Gap | Phase 5 status |
|---|---|
| G-45, G-46, G-47 | **Decided** 2026-12-27 (design doc 32 L222-224). Doc 03 §5 still says G-45 is undecided and keeps `custom_days` in the CHECK: harmless, never written. |
| G-34 (buffer default; doc 31 only, not one of the 14 gaps) | No decision. Precedence settles it: schema default 0; the prototype's ₹2,000 is sample data (G-68). |
| G-41 | Not touched: periods use the stored month start day. |
| G-60 | Not touched. |
| G-30, G-38, G-40 | Not touched by Phase 5. |
| `.claude/CLAUDE.md` gap table | Stale: still lists G-32, G-33, G-35, G-43, G-45, G-46, G-47, G-61, G-65 as undecided. Still undecided: G-30, G-38, G-40, G-41, G-60. |

---

## 8. Conflicts found by the scouts

Precedence: design doc 32 > design doc 33 > design doc 30 §9 > prototype > spec. The plan's "Spec conflicts" section holds the resolutions.

1. Stored occurrences (doc 03 §7 "generated lazily", doc 15 L11) vs derived match status (doc 15 L13, L83) and project boundary 6; a write on read also breaks a pending Undo.
2. Bill due day ≤ 28 (G-45) vs BD-01 (29-31 → last day). The prototype caps card due days at 28 too (1774), against BD-01.
3. Card-paid copy: doc 06 M-13 "Card-paid bills count when the card is due" vs prototype 2481 (BD-09 picks the prototype).
4. Left to spend drill: one line per commitment (doc 06 M-13) vs one aggregated "Bills still to come" line (prototype 1813).
5. "N left" (prototype 3568 counts every pending bill while the amount includes card dues) vs FX-07.
6. "I don't know your bills yet" whenever Promised is 0 (prototype 4673) vs only when none are entered (doc 06 M-12).
7. Amount sheet body (prototype 2628) vs G-46.
8. History on every amount change (doc 03 §6) vs G-46.
9. "₹X a month": doc 06 M-20 vs doc 08 §7 vs prototype 3513 vs design doc 30 P2-10/P2-14 (normalised, separate label).
10. T-111 to T-113 in doc 28 Phase 5 (L51) and Phase 6 (L58) (P5-2: detection Phase 6).
11. Regular bills report and hub row: PL4-5 "arrive in Phase 5" vs P5-2 (Phase 6).
12. Loan wording at prototype 2473 (Money available sheet body, "Loans and credit cards are not counted here"), 2481, 2683, 3637 vs D-03c.
13. FAB "Add a regular bill" (3024) vs D-08.
14. Period-bound matching (prototype 1760, 1780-1788) vs Q-4 and FX-08.
15. "Without a limit" leaves out Must-pay categories (prototype 3593) vs P5-3.
16. "Behind pace" below 0.85 (prototype 3432) vs Q-7's note "Prototype uses 1.15 / 0.85: change" (no lower value given). Settled in the plan revision: doc 06 M-15 has no "behind" label and Q-7 changes the prototype's pair, so no "Behind pace" is built (plan PL5-18).
17. Buffer default: schema 0 vs prototype sample ₹2,000.
18. Move-bill matching: any move into the target in the period (prototype 1759) vs Q-4's window and band; a move bill to Outside.
19. Overdue carry-over: the prototype counts only this period's occurrences (1761) vs M-12 and P5-7.
20. Doc 26 §5 "on every new `out`, the service attempts a match" (a write) vs doc 15 L83 (derived).
21. A new yearly bill never falls due (prototype 1771, no due month) vs P5-6.
22. "Paid to" defaults to the bill name (prototype 3662) vs P5-4's category fallback.
23. Plan "Bills still to come" opens the bills list (prototype 3568) vs the drill rule (doc 06 M-12 "list of upcoming and overdue items with dates").
24. Prototype 0 limits "all on track" (3577): a defect.
25. Design doc 30 P0-11 "set `commitmentId` on the draft" vs doc 15 L83 "a manual link is stored on the occurrence".
26. Set-aside "against the chosen year start" (P1-52, P2-14) vs P5-8.

---

## 9. Schema impact

**None expected.** Every Phase 5 fact fits schema v1: `commitments.next_due` holds the schedule anchor, `created_at` marks the first "due now" occurrence, `commitment_occurrences` holds manual links, skips and frozen outcomes (stored as `matched`, `skipped` or `upcoming`; the plan revision never writes `overdue`, a derived word, boundary 6), `commitment_amount_history` holds recorded price changes, `preferences.buffer_paise` holds the buffer. `transactions.commitment_id` stays null in P0. If a task finds a schema change necessary, it stops: the owner's phone holds real data, so the change needs a forward v2 migration that keeps every row, with a test on a Phase 4 database dump, and owner approval (BD-34's amend-in-place no longer applies).

---

## 10. Items carried into Phase 5

From `docs/build/plans/phase-4.md` "Deferred" (lines 959-1001) and `docs/build/PROGRESS.md` "Deferred":
1. "Phase 5 first task": Duplicate offered on an archived account's row (959); Move "From" equal to the preselected "To" blocks Save (960); `CategoryEditorScreen.tsx:289` month key (961); `TransactionsScreen` `loadMore` re-resolves `'this'` (962).
2. "Phase 5 (first task) or Phase 8": `category()` reads every category from the oldest shown month (M2, 963).
3. "Phase 5 polish": CategoryReportScreen in a ScrollView (M4, 965); double reload in the category editor, `monthsWithData()` per chip tap, Overview re-render on panel open (L5-L7, 966).
4. Owner question: Split pages' Revised chip (976).
5. `baselineSpend` and non-monthly bills (997): applies to the per-category typical (P5-1); the overall baseline stays Phase 6.
6. Phase 5 scope items (999-1000): Left to spend on Home with the card due-day hint; FX-07 vs BD-09 copy (BD-09); T-49, T-92; the hub Limits row (the Regular bills row is Phase 6, P5-2); the buffer default; `isEstimate` widens to `boolean`.
7. "Typical" in dataset manifests (971): per-category typical in D-02B; the overall typical stays Phase 6 (P5-1).
8. PROGRESS Deferred: T-109 through a merge onto a repeating category (P2-T23).
9. PROGRESS Deferred (Phase 2): acceptance tests for "new card without due day rejected" and the one-time due-day prompt: the first exists (`accountRules.ts:71`); the prompt has no legacy card to prompt (FX-17 holds since Phase 2), so it stays deferred.
