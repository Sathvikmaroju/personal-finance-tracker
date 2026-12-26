# Phase 3 inventory (scout, read-only, 2026-12-26)

Scope: doc 28 Phase 3 minus loans (F-10, loan accounts, interest split and `group_id`, loan balance-check drift, T-23..T-27, T-82, D-07: all excluded, D-03c / EX-07).
Repo state read: branch `feat/app-build`, HEAD `a1b9ad1`, Phase 2 signed off. Paths are relative to the repo root. `code/src` is shortened to `src/`.
"(inferred)" = my reading, not a quoted source. Prototype = `docs/design/prototype/Personal Finance App.dc.html` (line numbers below).

Source IDs used: doc 04 = `docs/engineering/04_Financial_Domain_Logic.md`; doc 22 = acceptance suite; doc 23 = datasets; doc 26 = service contracts; doc 30 = `docs/design/30_Mobile_Design_Change_List.md`; doc 32 = decisions log; doc 33 = fix list.

---

## 1. Scope items

Status key: BUILT / PARTIAL / MISSING (code under `code/src`).

| # | Item | Spec sources | Decisions | Prototype lines and exact copy | Status in code |
|---|---|---|---|---|---|
| 1 | **F-08 Refunds via `back`** (`recordMoneyBack`) | doc 04 §4; doc 26 §1 (`recordMoneyBack`); doc 10 F-06 and F-07; doc 12 C-34; doc 11 S-08; INV-06, INV-11 | D-22, D-23, BD-03, C-33, C-34, FX-09, FX-19; doc 30 P1-43 | Sheet case 2486; `refundVals` 4539-4564; `recordBack` 4565-4569 (always today, to `p.from`: replaced by D-23). Copy: title "Money came back"; "Original amount" / "Left on this purchase, after ₹X already back"; "How much came back"; placeholder "Type the amount that came back"; "That is more than the purchase"; "Money coming back can never exceed ₹X. Record the rest as money received instead."; "Record ₹X came back"; "All of it — ₹X"; toast "₹X came back from <payee or category>". Detail actions 4436: "Mark money came back" / "More of it came back"; rows 4422-4423 "Came back in full" / "Came back in part", "Still counted as spending"; linked 4432 "Money that came back" / "This came back from" | PARTIAL. Built: validator `back` rules (`src/domain/validation/transactionValidator.ts:157-165`); `back` edit keeps parent (`editRules.ts:52-55`); `below_refunded` (`editRules.ts:111`); delete cascades parent+backs (`transactionService.ts:362`; tests `services.test.ts:889-953`, `undo.test.ts:136`); detail model rows and effect lines (`transactionDetailModel.ts:73-136`); list row copy (`transactionListModel.ts:61-81`); filter chip "Came back" (`filterModel.ts:30`); `refundSummary` (`domain/linked.ts:43`). Missing: `recordMoneyBack` (grep: none), refund sheet, detail action (`TransactionDetailScreen.tsx:246-250` has Edit/Duplicate/Delete only), account and date fields (D-23), "on or after parent date" rule (BD-03: no validator rule; validator checks only parent kind and sum), refunded badge on rows (doc 12 C-10), `loadContext` hard-codes `backParent: null, refundedSoFar: ZERO` (`transactionService.ts:208`), so a new service must read both inside the write slot (Phase 2 plan Deferred) |
| 2 | **F-09 Moves incl. `Outside`** | doc 04 §3, §8, §9; doc 02 §Outside; doc 11 S-03; EX-06 | EX-06, D-29; doc 30 P1-34 | Outside account def 1054; add-sheet picker 2608 (system accounts only as `to`); label sheet 2761-2765; `outsideLabels()` 1859-1872; Accounts row 3702; screen 3953-3967 | PARTIAL. Built: move with `outsideLabel` end to end (`transactionService.ts:51,257`; `addSheetModel.ts:64-103,418`; `AddSheet.tsx:465-471`; schema `ck_tx_outside_label` `v1.ts:215-219`); T-19..T-22 tests. Missing: Outside as a source (T-29 withdrawal: `AddSheet.tsx:633` allows Outside only for "To"), per-label summary, "Somewhere else" screen, free-text label (sheet offers 3 presets only, `OutsideLabelSheet.tsx:7`) |
| 3 | **F-13 Balance check and corrections** | doc 04 §5, §10; doc 26 §7; doc 10 F-10; doc 11 S-14, S-12, S-19; doc 02 §7-8; doc 18 §6; doc 03 §9 | D-02, D-18, D-18a, EX-05, D-22; INV-09, INV-16; doc 30 P0-08, P1-36, P2-02 | See rows 8 and 9 | MISSING as a feature (service, screen, repository). Schema, validator, display predicates exist |
| 4 | **Owed accounts (credit cards)** | doc 04 §7.1; doc 02 §Owed; doc 06 M-02; doc 10 F-07; T-03..T-18 | BD-11, BD-12, BD-30, FX-17, D-13; doc 30 P1-31 | Card rows 3928 ("owed ₹X"), edit account due day 4085; Accounts 3689-3710 | PARTIAL (mostly built). Built: create with due day (`accountService.ts`, `AccountEditorScreen.tsx`, `QuickAccountSheet.tsx`), negative-balance model, `formatBalance` owed / "₹X in credit" (`app/format/money.ts:61-76`), "What you owe" section (`AccountsScreen.tsx:192`), `summary().owed`, card purchase then payment shows Spent 3,000 once (`application/__tests__/acceptance.groupA.test.ts:120-145`, the doc 28 done-when line). Missing: tests for T-03, T-05..T-18 as tagged cases; "Interest & charges" is not pickable in the add sheet (see conflict C1); in-credit path (T-18) only has a formatter test; the card-in-credit signal is P1 (Phase 6) |
| 5 | **Forced move classification** (INV-03) | doc 05 INV-03; doc 14 §"Domain layer" ("forced move classification"); doc 04 §7.1 | none | n/a | PARTIAL. Structurally true: `ck_tx_shape` allows two account sides only for `move` (`v1.ts:196-204`). No explicit domain assertion and no test names INV-03 (grep: none). `InvariantId` lists 6 of 17 (`src/domain/invariants.ts:18`). "Received into a card" is allowed by shape and not specified anywhere (inferred) |
| 6 | **Refunds and reimbursements via `back`** | doc 10 F-06 ("Reimbursement from a person uses the identical flow") | D-23, BD-03 | as row 1 | PARTIAL (same state as row 1; reimbursement needs no extra code, inferred) |
| 7 | **`Outside` destinations with labels** | doc 04 §9; doc 03 `outside_label`; doc 06 M-22 ("put in") | EX-06; doc 30 P1-34 (remove cross-label total; Outside as `from` for Moved only; label in its own field) | as row 2 | PARTIAL (as row 2) |
| 8 | **Balance check, class-derived sign, undo** | doc 04 §10; INV-16; doc 26 §7 (`prepare`, `submit`, `undo`, rate limit) | D-02, D-18, D-18a | Sheet case 2484; template 745-770; `balanceVals` 2965-2991; `recordCheck` 2992-3010. Copy: title "Check <account>"; "App thinks you have" / "App thinks you owe"; "What is actually there" / "What you actually owe"; placeholder "Count it and type the amount"; label "Actual amount counted"; "That matches exactly"; "₹X less than expected" / "₹X more than expected" / "₹X more owed than recorded" / "₹X less owed than recorded"; body "Most likely some spending never got recorded. I can log it as “Not recorded” so your balance is true again — it shows as its own line, never inside a category." and "More money is here than recorded. I can log it as “Not recorded” money in, so your balance is true again."; actions "Great — mark as checked" (doc 30 P1-36 says drop "Great"), "Record ₹X of spending I missed", "Record ₹X I forgot to add", "Not now — I will look for it"; toasts "<Account> matched" / "Recorded ₹X" | MISSING. No `BalanceCheckService`, no `balance_checks` repository or SQL (grep `balance_checks` finds only `data/dump.ts:16` and schema tests), no screen. `balance_checks` is not in `SnapshotTable` (`domain/changeSet.ts:4-10`) nor `rowSnapshotRepository.ts:9-16`, so undo cannot restore it yet |
| 9 | **Corrections and `Not recorded`** | doc 04 §5, §12; INV-09; doc 03 §4, §9, §14 | D-18a, D-19, D-19a, EX-05, BD-31, BD-45, D-05c | Row subtitle 4312 "Not recorded · found by a balance check · <account>"; chip 4376 "Balance fixes"; Overview 3347-3349 ("Spent but not recorded" / "Received but not recorded"; Phase 4) | PARTIAL. Built: schema shape + `not_recorded` seed (`v1.ts:200,442-446`), BD-31 validator rule (`transactionValidator.ts:133-137`), `isSpendRow` / `isIncomeRow` with owed-less exception (`domain/listing.ts:11-22`, tests `listing.test.ts:21-47`), list copy (`transactionListModel.ts:81`), filter chip (`filterModel.ts:31`), edit rule (`editRules.ts:56-64`), "Balance fix" label in the edit sheet (`AddSheet.tsx:283`). Missing: creation path, EX-05 sync of `difference_paise` on edit, revert to `ignored` on delete (PROGRESS Deferred), a unique shape for the owed-less case in the service |
| 10 | **Archive-at-zero (EX-01) guided move** | doc 04 §11; doc 26 §2 (`RequiresBalanceMove`); EX-01; T-81 | EX-01; doc 30 P1-32 | Banner 4090 "Move the remaining ₹X first" / "An account can only be archived at zero. Otherwise that money would disappear from your totals with nothing to explain it." / action "Move it somewhere" (prototype pre-fills `to: 'bank'`, the P1-32 defect); button 4091 "Archiving needs a zero balance" | PARTIAL. Built: rule and outcome (`accountService.ts:324-340`, tests `accounts.test.ts:336-350`); banner and direction by sign (`AccountEditorScreen.tsx:437-441, 524-530`: outward for positive, inward for negative or owed, so P1-32 is already honoured); Moved sheet preset. Missing: the guided flow proper (spec T-81 text "Move the remaining ₹5,000 to…"), a counter-account choice; today the preset fills one side only and the user picks the other |

---

## 2. Tests in scope (51 ids: Group A 27, Group D 10, Group F 14)

"Tagged" = a test title or comment names the id. "Covered" = behaviour tested without the id. `acc` = `src/application/__tests__/acceptance.groupA.test.ts`.

### Group A (T-01..T-32 minus T-23..T-27)

| ID | Meaning | Test in code | Item |
|---|---|---|---|
| T-01 | Spent 3,000 Food from Cash 5,000: Cash 2,000, Spent 3,000 | exists: `acc:55`, `services.test.ts:82` | base |
| T-02 | Spent 3,000 from Bank: Bank 97,000 | exists: `acc:65`, `services.test.ts:57` | base |
| T-03 | Spend 3,000 on Card: owed 3,000, Spent 3,000, Available unchanged | covered, untagged: `acc:120-132` (no "Available unchanged" assert) | 4 |
| T-04 | Bank to Card 3,000: owed 0, Spent still 3,000, copy "Paid ₹3,000 toward your card" | tagged at domain level only (`domain/__tests__/balance.test.ts:62`); covered in `acc:133-145` untagged; copy not built (conflict C3) | 4, 5 |
| T-05 | Partial payment 1,000: owed 2,000, Spent 3,000 | missing | 4 |
| T-06 | Money came back 1,000 on card purchase: owed 2,000, Spent 2,000, Income 0, "₹1,000 came back" | missing | 1 |
| T-07 | Money came back 3,000: category nets 0, parent "fully refunded" | missing | 1 |
| T-08 | Refund of 500 more after full refund: rejected, "₹0 left to refund" | tagged at validator shape only (`transactionValidator.test.ts:185`); no service path | 1 |
| T-09 | Card owed 3,000, Bank B to Card: owed 0 | missing | 4 |
| T-10 | Cash to Card: owed 0, Cash 2,000 | missing | 4 |
| T-11 | Card to Bank after T-04 restores balances | missing | 4 |
| T-12 | Annual fee 500 on Card in `Interest & charges`: owed +500, Spent +500 | missing; UI path blocked (C1) | 4 |
| T-13 | Interest 340 on Card: owed +340, Spent +340 | missing; UI path blocked (C1) | 4 |
| T-14 | Cash advance Card to Cash 5,000: owed +5,000, Cash +5,000, Spent 0 | missing | 4 |
| T-15 | Create card owed 18,400, due day 20: one `start` | exists: `services.test.ts:295`, `v1.test.ts:267`, `accountRules.test.ts:52`, `balance.test.ts:70` | 4 |
| T-16 | Card with blank balance: save blocked, zero needs explicit confirm | covered, untagged: `app/screens/accounts/__tests__/AccountEditor.test.tsx:169` | 4 |
| T-17 | Card A 5,000 to Card B: total owed unchanged | missing | 4 |
| T-18 | Overpay card 2,400: "₹2,400 in credit" | covered by formatter only (`app/format/__tests__/money.test.ts:85-88`); no service test; the P1 signal is Phase 6 | 4 |
| T-19 | Bank to Cash 5,000: Spent 0, "Took out ₹5,000 cash" | exists (numbers): `acc:74`, `services.test.ts:148`; copy not built (C3) | base |
| T-20 | After T-19, spend 1,200 cash: Spent 1,200 total | exists: `acc:86` | base |
| T-21 | Cash to Bank 2,000: no income | exists: `acc:97` | base |
| T-22 | Received 2,000: Income 2,000 | exists: `acc:109`, `services.test.ts:123` | base |
| T-28 | Bank to Outside 20,000 "Mutual fund": Spent 0, "₹20,000 put in" | tagged at schema and validator only (`v1.test.ts:282`, `transactionValidator.test.ts:198`); no service test, no "put in" | 2, 7 |
| T-29 | Outside to Bank 50,000: Income 0, label "fully withdrawn" | missing; UI cannot pick Outside as source | 2, 7 |
| T-30 | Bank to Outside, label "Loan to Ravi": Spent 0 | missing; label needs free text (C5) | 2, 7 |
| T-31 | Spent 4,000, came back 2,000: category nets 2,000, Income 0 | missing | 1 |
| T-32 | Delete parent: back deleted, no orphan; "This also deletes 1 refund" | covered, untagged: `services.test.ts:889-953`, `undo.test.ts:136`; dialog copy differs (built: "Delete both" / "Delete all N", `transactionDetailModel.ts:169`) | 1 |

### Group D (all missing)

| ID | Meaning | Test | Item |
|---|---|---|---|
| T-60 | Asset, actual < app: missed-spending correction | missing | 8, 9 |
| T-61 | Asset, actual > app: missed-income correction | missing | 8, 9 |
| T-62 | Owed, user owes more: missed spending | missing | 8, 9 |
| T-63 | Card, user owes less: `correction` in `Not recorded`, counts in no total | missing (predicate tested at `listing.test.ts:27-47`) | 9 |
| T-64 | Correction included in Spent and Kept (except T-63) | missing; Spent/Received side testable via `transactionQuery.summary`; Kept is Phase 4 (inferred) | 9 |
| T-65 | Correction excluded from shares, limits, baselines | missing; shares, limits and baselines do not exist until Phases 4-6 (inferred: only the INV-09 predicate can be tested now) | 9 |
| T-66 | Undo restores prior state, `outcome = ignored` | missing | 8 |
| T-67 | Skipping changes no data | missing | 8 |
| T-68 | One prompt per account per day (user-initiated never limited) | missing; needs a pure rule plus the `balance_checks` read; the prompt surface is Home (Phase 4) | 8 |
| T-69 | Correction opens an explanation panel, not a list | missing; the panel is a Reports drill-down (doc 08 §9, Phase 4); Phase 3 can only cover the correction detail screen (inferred) | 9 |

### Group F (T-81..T-95 minus T-82)

| ID | Meaning | Test | Item / note |
|---|---|---|---|
| T-81 | Archive with ₹5,000: blocked, offers "Move the remaining ₹5,000 to…" | covered, untagged, service level only: `accounts.test.ts:336-350`; guided flow missing | 10 |
| T-83 | Day 20, ratio 0.4: "Just starting" (EX-04 precedence) | missing; **needs G-40** (undecided trigger); reliability is Phase 4 | gap, see §5 |
| T-84 | Edit a correction amount: `difference` updates in the same write (EX-05) | missing; dataset D-08 | 9 |
| T-85 | Outside label net ≤ 0: "fully withdrawn", no amount | missing; dataset D-10 does not exist | 7 |
| T-86 | INV-01 after every write | exists in Phase 1 form (`data/__tests__/writer.test.ts`, `testfixtures/__tests__/t86.test.ts`); doc 22 says "extends to suite A in Phase 3" | all |
| T-87 | Two payments matching one occurrence | missing; commitments are Phase 5, listed under Phase 6 in doc 28 | not Phase 3 |
| T-88 | Commitment paid 9 days early: overdue prompt | missing; same | not Phase 3 |
| T-89 | `start` appears in no report; Income 0 | missing; list summary side testable now; report side is Phase 4 | 4 |
| T-90 | `back` with no parent rejected | exists: `transactionValidator.test.ts:183` | 1 |
| T-91 | `essential` on `in` rejected by CHECK | exists: `v1.test.ts:326`, `transactionValidator.test.ts:182` | base |
| T-92 | Report with actual and estimate never summed | missing; reports are Phase 4 | not Phase 3 |
| T-93 | Recompute twice, byte-identical | exists: `testfixtures/__tests__/t93.test.ts`; must extend to D-06 and D-08 | datasets |
| T-94 | Sum 10,000 random amounts exact | exists: `domain/__tests__/money.test.ts` | base |
| T-95 | Partial vs full month comparison day-aligned | missing; metrics are Phase 4 / 6 | not Phase 3 |

**Counts:** exists (tagged, acceptance-grade) 12: T-01, 02, 15, 19, 20, 21, 22, 86, 90, 91, 93, 94. Partial or covered-untagged 7: T-03, 04, 08, 16, 28, 32, 81. Missing 32. Of the 32, six cannot be finished in Phase 3 by their own text or by dependency: T-83 (G-40), T-87, T-88 (Phases 5/6), T-92, T-95 (Phase 4+), and T-69 / T-65 only in part. Doc 28 itself lists T-87 and T-88 under Phase 6, so Phase 3's "whole of Group F" contradicts it (conflict C11).

---

## 3. Datasets

Generators in `src/testfixtures`: `d01.ts`, `d02.ts`, `d14.ts` only (plus `dataset.ts`, `load.ts`, `prng.ts`, `ids.ts`, `clock.ts`, `hash.ts`, `countingExecutor.ts`).

| Dataset | Contents (doc 23) | Exists? | What it needs |
|---|---|---|---|
| **D-06** Credit-card user, 12 months | Bank + 2 cards (due days 5 and 12, requirement 6). Each month: 20-30 card purchases, one full bill payment, occasional partial payment, 3 refunds, one annual fee, two interest charges, one cash advance, one month of overpayment (card in credit). Assertion: `Σ Spent = Σ purchases + Σ fees + Σ interest − Σ refunds`, payments contribute 0. Exercises T-03..T-18 | NO | Spec fits the existing row types (`out`, `move`, `back`; `Manifest.spentByMonth` is already out minus back, `dataset.ts:29-41`). Needs: `datasetId` union widened (`'D-01' | 'D-02'` at `dataset.ts:30,38`); category `Interest & charges` (system: `services.categories.list()` hides it, `load.ts:61`, so the loader must pass `includeSystem`, inferred); `recordMoneyBack` in the loader (`load.ts:3` and `:63-100` write `back` through `writer.write` directly; PROGRESS Deferred says remove `writer.write()`); a hash test like T-93 |
| **D-08** Cash-heavy user, 12 months | Bank + Cash, weekly ATM withdrawals, ~60% of spending in cash, monthly balance checks with drift −₹200..−₹1,400. `Not recorded` visible every month, never in categories or baselines. Exercises T-19, T-20, T-60..T-69 | NO | `GeneratedTransaction.kind` has no `correction` (`dataset.ts:23`); no balance-check rows; loader has no check path. Depends on `BalanceCheckService` (it must create check and correction together). Manifest needs a `Not recorded` total and per-account balances. Category-share sums need the Phase 4 engine; the manifest can publish category totals (inferred) |
| D-10 (named by T-85, not in the done-when) | 9 accounts incl. 2 cards, card-to-card, moves to `Outside` under 3 labels. Assertion: `Σ Spent` identical with or without moves | NO | Outside labels in `GeneratedTransaction`; hand-built variant is enough for T-85 (inferred) |
| D-07 | loans | excluded | |

Generator rules to keep (doc 23): seeded `pf-tracker-v1`, anchor 2026-08-16, published manifest computed without app code, one-card datasets use due day 20 (`d02.ts:84`).

---

## 4. Screens

| Screen | Prototype | Exists in `src/app/screens` |
|---|---|---|
| **S-14 Balance check** (bottom sheet) | Template 745-770 (sunken figure box, input with 52 px min height, status box with diff line and body, 1-2 action buttons); `balanceVals` 2965-2991; `recordCheck` 2992-3010. Opened from account detail button 3805 "Check this balance". Spec adds a Settings "Balance check" account chooser (doc 09:136, doc 11 S-19, doc 30 P2-02) and a Home entry when reliability is "gaps" (Phase 4) | none. `BD-36`: Settings shows only working rows, so the row arrives now (`SettingsScreen.tsx` has Account set-up, Categories, Getting started) |
| **S-12 Account detail** | Hero note 3803: "Last checked 16 Aug — it matched." / "a gap of ₹X was recorded." / "You have never checked this account against reality."; hero label "You owe" for owed accounts; button 3805; recent activity 3806 | `AccountDetailScreen.tsx` and `accountDetailModel.ts`: hero, last 12, "See all in Transactions", "Archive or rename" (`:179`), archived banner. Hero note and Check button not built (brief `docs/build/design/phase-2-ui-brief.md:513`). Doc 18 §6 wants "Not checked yet" + "Check now" and "Undo this fix" until the next check (doc 30 P1-36) |
| **S-11 Accounts list** | Row sub 3691: `<Private ·> <subtype> · checked 16 Aug` / `· never checked`; "Somewhere else" section 3702 | `AccountsScreen.tsx`, `accountsModel.ts:40` (comment: "the 'checked' date waits for Phase 3"); owed section and "in credit" built; "Somewhere else" row not built (brief line 492) |
| **S-08 Transaction detail** | Actions 4436; rows 4422-4423; linked 4432; delete sheet | `TransactionDetailScreen.tsx:246-250`: Edit, Duplicate, Delete; no "Mark money came back"; effect line for cards built (`transactionDetailModel.ts:73`) |
| **S-02 Add sheet** | Moved to a card: toast 2180-2182 `Moved ₹X from A to B`; "Paid from" picker 2608 | Built (`AddSheet.tsx:318-330` same toast). Spec copy "Paid ₹X toward your card" not built (C3). "Interest & charges" not selectable (`CategoryPickerSheet.tsx:46`, `listing.ts:102`) |
| **S-13 Create / edit account** | 4035-4100 | Built, incl. card due day. Note `start_locked` text "Use a balance check instead" (`errors.ts:44`) names a screen that does not yet exist; no link to it (doc 11 S-13 wants a link) |
| **"Somewhere else" screen (per label)** | `scr_outside` 3953-3967: hero "Put in, somewhere untracked" (cross-label sum: conflict C4), one section per label with aside "fully withdrawn" or "₹X put in", rows "Put in" / "Taken back out" (`<date> · <account>`), button "Put money somewhere untracked", note "Money sent here is never spending and never income. Taking it back out is not income either." | not built |
| **Refund sheet (C-34)** | 2486, 4539-4569 | not built |
| **Archive guided flow** | banner 4090 | partial, see item 10 |

---

## 5. Undecided gaps and `> OPEN:` lines touched

Method: read the 14-row table in `.claude/CLAUDE.md`, grepped every `OPEN:` line in `docs/shared` and `docs/engineering` (14 lines, all `G-xx`; none sits in doc 04, doc 05, doc 22 or the S-14, S-08, S-12 sections; only one "settle when built" line exists, doc 12:46, the calculator digit cap, not Phase 3).

| Gap | Touched by | Quote and status |
|---|---|---|
| **G-40** Reliability "gaps" and "Just starting" triggers | **T-83** (Group F), balance-check "last checked" surfaces, Home "Check a balance" prompt | doc 31 G-40: "Trigger is approximated; wording is the same ... Spec 'Just starting' means < 30 days of history and the ratio denominator is undefined. Prototype hard-codes 16 days". **Stop and ask the owner before building T-83.** Recommendation: move T-83 and every reliability surface to Phase 4 with the question |
| G-60 "Show paise" | Balance-check and refund figures go through the formatter; the preference screen (S-30) is not built | doc 11:197 / doc 13:185. Not blocking: the formatter already prints paise as specified; revisit when S-30 is built (inferred) |
| G-38, G-30, G-41, G-45, G-46, G-47 | not touched | |
| G-32, G-33, G-35, G-43, G-61, G-65 | already decided (doc 32); relevant decided gaps for Phase 3: G-61 (account detail: "Recent activity" + balance check), G-65 (kind chips incl. "Came back"), G-42 undo (D-02) | |

Decided gaps that Phase 3 builds on (for the planner): G-63 (refund account and date: D-23), G-42 (balance-check undo: D-02, see C2), G-23 and G-37 (corrections out of baselines: D-19, Phase 6).

---

## 6. Conflicts

Precedence: doc 32 > doc 33 > doc 30 §9 > prototype > spec (doc 04 governs financial behaviour).

| # | Conflict | Winner by precedence | Owner needed? |
|---|---|---|---|
| **C1** | Card fee and interest (T-12, T-13, doc 04 §7.1, doc 10 F-07: "F-03 from the card, category `Interest & charges`") vs prototype and Phase 2 code: system categories are hidden from every picker (prototype 1394, 1415; `CategoryPickerSheet.tsx:46`; `listing.ts:102`; brief says "System categories ... are not listed"). In the prototype the category was reachable only through loan interest. The service accepts it (validator has no system-category block). | Prototype (D-29) says "no path"; the done-when and T-12/T-13 need one. Unresolved | **YES.** Question: may "Interest & charges" appear in the Spent category picker (seeded must-pay and repeating, BD-20)? Alternative: users file card fees under another category |
| C2 | Balance-check Undo: D-02 and doc 18 §6 say the toast Undo stays "until the next action"; doc 04 §10, doc 26 §7, S-14 and doc 30 P1-36 say "until the next check on that account", visible on the account screen ("Undo this fix"). | Not a real clash: doc 30 §9 outranks the spec and D-02 permits both. Build the toast Undo (UndoService, needs a `balance_check` label and `balance_checks` snapshot support) and the persistent "Undo this fix" (DB driven, `undone_at`) | No (confirm in the plan) |
| C3 | Confirmation copy: spec "Paid ₹X toward your card" (doc 10 F-05, doc 13:191, T-04) and "Took out ₹5,000 cash" (v1.1:65, T-19), "₹X came back" vs the prototype's `Moved ₹X from A to B` (2180-2182; built identically at `AddSheet.tsx:318`) | Prototype (D-29) | Optional copy nod. The existing T-19 test checks numbers only |
| C4 | Cross-label "put in" total: prototype 3702 and 3953 show a sum; EX-06 and doc 30 P1-34 forbid any aggregate ("no total anywhere") | Doc 30 §9: no total, no hero figure | No |
| C5 | Outside label: spec T-30 uses "Loan to Ravi" (free text, doc 03: up to 40 chars); prototype offers 3 presets (2761-2765) and loans are deferred (the last sentence of the sheet, about lending, was dropped in P2-T32; PROGRESS Deferred). Prototype stored the label in `note`; the build correctly uses `outside_label` (doc 30 P1-34) | Prototype for the sheet; unclear for T-30 | **YES (small).** Question: free-text label, or presets only? Matters for T-30 and for the per-label screen (what groups two labels that differ in case or spaces: normalise like payees, FX-44, inferred) |
| C6 | Outside as a source: prototype excludes system accounts from the "from" picker (2608); doc 30 P1-34 adds Outside as `from` for Moved only; T-29 needs it | Doc 30 §9 | No |
| C7 | Owed-less balance check: prototype writes an income-side correction and says "Record ₹X I forgot to add" (2975, 2987); D-18a and doc 04 §5 write a `to`-side correction counted nowhere | D-18a | No, but the wording is new copy: needs approval in the Phase 3 brief (BD-51 pattern) |
| C8 | Matched check: doc 26 §7 says `Matched` writes no record; doc 18:104, prototype 2973 and 3803 ("Last checked … it matched") and the rate limit need a stored check. Schema `outcome` allows only `corrected`, `ignored` (`v1.ts:279`) | Assistant's call needed: store a row with `difference_paise = 0`, `outcome = 'ignored'`, no transaction; "undone" is `undone_at` set (inferred). Log in design doc 32 | Confirm only (no schema change on this reading) |
| C9 | Refund account and date: prototype always credits the original account, dated today (4565-4568) | D-23, BD-03, doc 12 C-34 | No |
| C10 | T-08 UI text "₹0 left to refund" vs prototype (action hidden once fully refunded, 4436) and C-34 text "Money coming back can never exceed ₹X…". T-07 "fully refunded" vs built "Came back in full" (`transactionDetailModel.ts:112`) | Prototype and doc 12 | No: the test asserts the service rule `back_exceeds_parent` |
| C11 | Doc 28 Phase 3 says "the whole of Group F (T-81..T-95)", but T-83 needs G-40, T-87/T-88 are Phase 5/6 (doc 28 Phase 6 lists them), T-92 and T-95 need the Phase 4 reports | Doc 28 Phase 6 and Phase 4 scopes | **YES (scope carve-out):** confirm T-83, T-87, T-88, T-92, T-95 move out of Phase 3, and T-65, T-69, T-64 (Kept) are tested only as far as Phase 3 code exists |
| C12 | Edit of a correction: doc 04 §5 "Amount only"; D-22 and doc 12 C-33: everything editable, "keeps its kind and its accounts"; `editRules.ts:56-64` lets the service swap the account on the existing side. A swap would desync `balance_checks.account_id` | D-22 / C-33 (UI already fixes accounts, BD-54); close the service hole or declare it | No (plan decision) |
| C13 | "Great — mark as checked" (prototype 2973) vs doc 30 P1-36 "free of 'Great'"; prototype hero note vs doc 18 "Checked on 12 Mar — matched" / "Not checked yet" + "Check now" | Doc 30 §9, then prototype | Copy only (brief) |

---

## 7. Schema impact

**No schema change is needed** on my reading, so no migration decision is forced. Evidence: schema v1 already has `transactions.outside_label` (`v1.ts:176`, CHECK at `:190`, `:215-219`), `back_of_id` and `ck_tx_back_of` (`:173,:215`), `group_id` (`:175`, unused without loans), `correction` shape with `category_id = 'not_recorded'` (`:200`), system rows `starting_balance`, `outside`, `interest`, `not_recorded` (`:430-446`), and `balance_checks` with all spec columns and index `idx_bc_account_time` (`:270-281, :408`). Revised-period marks are session-derived, not stored (doc 15 §5, INV-14).

Changes that are code, not schema (all needed):
1. Add `balance_checks` to `SnapshotTable` (`domain/changeSet.ts:4`), `INSERT_RANK` (`:50`), and the allowlist in `data/repositories/rowSnapshotRepository.ts:9`, so a balance-check undo can restore the check row.
2. Deleting a correction fires `resulting_transaction_id ON DELETE SET NULL`. The Writer refuses undeclared changes via `total_changes()` (`data/writer.ts:224-240`), so the delete must declare the `balance_checks` update as an `otherRows` change.
3. New `balanceCheckRepository` (insert, latest per account, by resulting transaction, update outcome and `undone_at`); `UndoLabel` extended (`undoService.ts:32`); `InvariantId` extended (INV-03 and others).
4. A new validator rule for BD-03 (refund date on or after the parent's date), and a `back` context read inside the write slot.

**If the owner wants a different outcome vocabulary** (for example `matched`) or any new column, that is a schema change: the owner's phone now holds real data, there is no migration runner (`data/bootstrap.ts:26` only refuses a newer schema; the migration framework is Phase 7), and the BD-34 "amend in place and erase the dev phone" route is no longer free. Flag as a decision, with the recommendation to avoid it.

---

## 8. Deferred items tagged for Phase 3

From `docs/build/PROGRESS.md` and `docs/build/plans/phase-2.md` ("Deferred" at line 1232+):
1. Deleting a correction must revert its balance check to `ignored` (doc 04 §5); today only the FK SET NULL runs (PROGRESS, P2-T15 review).
2. `recordMoneyBack` reads `refundedSoFar` inside the queued write: use `writer.run(prepare)` (PROGRESS; plan line 1234).
3. The archive-at-zero guided move (EX-01) builds on T37's interim "Move ₹X out first" path (plan line 1235).
4. Copy review: `start_locked` points to the balance check, which ships in Phase 3; until then it names a screen the user cannot reach (PROGRESS, P2-T13/T14).
5. Carried to Phase 3 close: the one EAS build for the APK size check (BD-25 ≤ 25 MB arm64, BD-42; `app.json` has no `android.package` or `projectId`, the owner runs `eas build` interactively), and Expo Go `save_ms` / `add_sheet_open_ms` timing on a 10k dataset (BD-28, BD-43; over 80 ms: switch the Writer assertion to the SQL total, BD-33).
6. AccountRow "checked" date (accountsModel.ts:40; brief line 513).
7. Related, not tagged: remove `writer.write()` once fixtures use `run()` (P2-T01 review; the loader still uses it for `back`, `load.ts:130`); Writer extra defence that compares each declared `otherRows` `before` (PROGRESS; matters once `balance_checks` rows are declared); copy review "back_parent_not_out reused for a kind change on a parent with backs" (P2-T08); amend doc 13 §9 and v1.1 line 62 to BD-11 "owed ₹X".
8. Excluded and parked: restore the outside-label sheet's lending sentence "when loans return" (EX-07), all loan tests and D-07.

---

## 9. Suggested task breakdown (24 tasks, dependency order)

Layer in brackets. `D` = domain, `Data`, `App` = application, `UI`, `Fx` = fixtures/tests. Each task follows F4 (failing test first). Mark `inline` or `dispatch` in the plan.

| # | Task | Layer | Depends on | Tests / notes |
|---|---|---|---|---|
| 1 | Balance-check maths: `difference` by class (INV-16), direction (`MissedSpending`, `MissedIncome`, `OwedLess`, `Matched`), correction row builder (from / to side, `not_recorded`), stored signed convention | D | none | T-60..T-63 pure |
| 2 | Refund rules: `back` date on or after the parent (BD-03), remaining refundable, new error rules and copy (`back_before_parent`) | D | none | T-06..T-08, T-31 |
| 3 | Outside per-label summary: `Σ in − Σ out`, ≤ 0 means fully withdrawn with no amount, label normalisation | D | C5 answer for normalisation | T-28..T-30, T-85 |
| 4 | Explicit INV-03 assertion (and INV-02/04/05 predicates if cheap); extend `InvariantId` and `invariantsHold` | D | none | T-04, T-09..T-11, T-14, T-17 |
| 5 | `balance_checks` repository; add the table to snapshot allowlist, `INSERT_RANK` and `SnapshotTable`; startup check for the doc 02 forbidden state (corrected check whose transaction is gone) | Data | none | repo round-trip, undo restore |
| 6 | Outside read side: rows per label (read rows, sum in domain, no SQL arithmetic) | Data | 3 | per-label rows |
| 7 | `TransactionService.recordMoneyBack(parentId, amount, date, accountId)` via `writer.run(prepare)`; reads parent and `refundedSoFar` inside the slot; registers undo | App | 2 | T-06, T-07, T-08, T-31, T-32 service-level |
| 8 | `BalanceCheckService`: `prepare` (figure, last-checked), `submit` (check row plus correction in one write, 0 difference stores a matched row per C8), `undo` (removes correction, `outcome = ignored`, `undone_at`), once-a-day prompt helper; `UndoLabel` `balanceCheck` | App | 1, 5 | T-60..T-68 |
| 9 | Edit and delete of a correction keep the check in sync: amount edit updates `difference_paise` (EX-05); delete reverts to `ignored` with the update declared as an `otherRows` change; close the account-swap hole (C12) | App | 5, 8 | T-84, T-32-style cascade, Deferred items 1 |
| 10 | Archive guidance: `ArchiveOutcome` returns the counter-move direction by class and sign, or the service exposes it | App | none | T-81 |
| 11 | `Outside` as a Moved source in the add-sheet model and picker; free-text label per C5 | UI (model, sheet) | owner answer C5, task 3 | T-29, T-30 UI-level |
| 12 | Fixtures: widen `GeneratedTransaction` (correction, outside label, balance checks), `datasetId` union, loader through `recordMoneyBack` and `BalanceCheckService`, `includeSystem` categories | Fx | 7, 8 | loader unit tests |
| 13 | D-06 generator and manifest, determinism hash test, reconciliation test (Spent = purchases + fees + interest − refunds; payments 0; INV-01 every write) | Fx | 12 | T-03..T-18, T-93, T-86 over D-06; doc 28 done-when |
| 14 | D-08 generator and manifest (monthly checks, drift −200..−1,400, `Not recorded` totals), reconciliation test | Fx | 12, 8 | T-60..T-69, T-84, T-93 |
| 15 | D-10 minimal (3 Outside labels, card-to-card) for T-85 and `Σ Spent` identical with and without moves | Fx | 12, 6 | T-85, T-17, T-28..T-30 |
| 16 | Group A acceptance suite extended in `acceptance.groupA.test.ts`: T-03, 05, 06..14, 17, 18, 28..32 with literal paise from doc 22; each ends with startup checks (T-86 over suite A) | Fx | 7 | |
| 17 | Group D / F acceptance: T-60..T-68, T-81, T-84, T-85, T-89 (list-summary part) | Fx | 8, 9, 10 | |
| 18 | Phase 3 UI brief (decide phase, F9): new copy for S-14, refund sheet, owed-less wording, "Undo this fix", "Not checked yet", Somewhere else; owner approves like BD-51 | UI (brief) | C1, C5, C7, C13 | |
| 19 | Refund sheet (C-34) plus "Mark money came back" / "More of it came back" on detail, refunded badge on rows (C-10), toast with Undo | UI | 7, 18 | UI tests per F9 |
| 20 | Balance-check sheet (S-14) and view model; account detail "Check this balance" button and hero note; "Undo this fix" until the next check; AccountRow "· checked <date>" / "· never checked" | UI | 8, 18 | |
| 21 | Settings "Balance check" row with account chooser (S-19, doc 09:136) | UI | 20 | |
| 22 | "Somewhere else" screen (per label, no total) and the Accounts-screen row; link from the Moved to Outside flow | UI | 6, 11, 18 | |
| 23 | Archive guided flow UI ("Move the remaining ₹X to…" with a counter-account choice) | UI | 10, 18 | T-81 UI |
| 24 | Card pass: Interest & charges path per C1 answer, in-credit rendering check, `start_locked` link to the balance check, correction detail explanation (T-69 detail part); Phase close: senior review, `npm run check`, EAS build and device timing carried from Phase 2 | UI + close | all | |

Suggested order of waves (max 3 agents): {1,2,3,4,5} then {6,7,8,10} then {9,11,12} then {13,14,15,16,17} with brief 18 in parallel, then {19,20,22,23} then {21,24}.

---

## 10. Owner questions (consolidated)

1. **C1:** Can "Interest & charges" appear in the Spent category picker, so card fees and interest (T-12, T-13) can be recorded?
2. **C5:** Outside labels: free text (T-30 "Loan to Ravi") or the three presets only?
3. **C11:** Confirm the carve-out: T-83 (needs G-40), T-87, T-88, T-92, T-95 leave Phase 3; T-64/T-65/T-69 are tested only as far as Phase 3 code exists.
4. **G-40:** If reliability surfaces are pulled into Phase 3, decide the triggers first; recommended: leave to Phase 4.
5. **C8 / schema:** Confirm the matched-check storage (row with difference 0, outcome `ignored`, no transaction). Any other outcome value needs a migration decision.
6. **C3 / C7 / C13:** Copy approval (spec phrases vs prototype phrases; owed-less balance-check wording), through the Phase 3 brief.
