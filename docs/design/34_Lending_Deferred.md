# 34 — Lending and loans: deferred design note

**Status:** parked. All loans are deferred to after the polish phase (post-P0), per design doc 32 D-03c (2026-11-10).

This note keeps the work done before the deferral, so that it is not lost. When loans come back into scope, start here.

## What is deferred

- Money the user lends: the "Money lent" account, loans per borrower, interest earned, "Won't get back" (write-off), "Owed to you".
- Money the user borrows, including borrowing from a friend tracked as a loan.
- Bank loans and EMIs: the owed `loan` account subtype, disbursement, repayment with the interest split (`group_id`), loan balance-check drift (EX-02, EX-03 for loans).

Credit cards are **not** deferred.

## Decisions already made (still valid when loans return)

Design doc 32: D-03, D-03a, D-03b, Q-12a, Q-12b, and L-01 to L-09. Two items were the assistant's guesses and were never confirmed: the half-up tie rule (L-03) and no interest for the written-off period after reopen (L-08).

## Open questions found while drafting (unanswered)

1. Write-off ledger record: `Money lent` must fall by the loss (INV-01) without changing Spent, Received or Kept. Proposed: a `move` to a system account "Written off" (no new record kind), or a new kind `loss`.
2. Does "Owed to you" include interest accrued but not yet repaid?
3. Status precedence when a loan is both Partially repaid and Overdue.
4. "Mark settled" and "Archive" when money is still owed; does an archived loan count in "Owed to you"; can a written-off loan with no repayments be deleted?
5. Can the user run a balance check on `Money lent`?
6. How the user edits or deletes the per-loan `start` record ("already lent earlier").
7. The exact label of the Overview loss line.
8. After "Reopen loan": is the unpaid interest from before the write-off restored? Does the reopen day count?
9. Decimal places allowed in the yearly rate.
10. Interest rounding across several repayments: round once on the total to date, or at each repayment?
11. Editing or deleting a lend record or a repayment, given that it changes the interest split of later repayments.
12. L-03 says the interest is "stored" rounded, but INV-14 says no derived value is stored. The draft kept accrual computed on read and recorded only the repaid interest part.
13. Balance check on a loan account when the user owes less than recorded: which record? (Card case is settled by D-18a.)

## Spec text that conflicts with the deferred design

- T-30 and doc 04 §9: lending is a `move` to `Outside`. The deferred design replaces it.
- INV-09 and INV-16 count an owed-less correction as income; D-18a (not deferred) says it counts in no total. D-18a is applied with the balance-check amendments (group B), not here.

## The drafted amendment (docs 02, 04, 05), as a diff against commit 10178d7

The diff also contains the D-18a balance-check edits, which were drafted in the same pass. Apply only the lending parts when loans return.

```diff
diff --git a/docs/engineering/04_Financial_Domain_Logic.md b/docs/engineering/04_Financial_Domain_Logic.md
index 8f9272f..e0e73b5 100644
--- a/docs/engineering/04_Financial_Domain_Logic.md
+++ b/docs/engineering/04_Financial_Domain_Logic.md
@@ -27,6 +27,10 @@ Notation: `Δfrom` / `Δto` are balance changes; **Spending**, **Income**, **Kep
 
 ## 3. `move` — moving the user's own money
 
+> Amended 2026-11-10 per L-01, L-02.
+
+**Lending.** A `move` into or out of the `Money lent` system account is part of a loan (§7.3). It is linked to that loan record. Rules for it are in §7.3.
+
 **Required.** amount, date, `from_account_id`, `to_account_id` (≠ from).
 **Optional.** note, time, `outside_label`, `interest_amount` (loan repayments only), `group_id`.
 **Validation.** Both accounts exist, neither archived · not the same account · `category_id` must be NULL · `Outside` may not be on both sides.
@@ -48,6 +52,10 @@ Notation: `Δfrom` / `Δto` are balance changes; **Spending**, **Income**, **Kep
 
 ## 5. `correction` — from a balance check
 
+> Amended 2026-11-10 per D-18, D-18a.
+
+**Owed account, user owes less (D-18a).** A `correction` whose `to` account is an owed account counts in **no total**. Spending, Income and Kept are all unchanged. It is in no baseline. The rest of this section applies to every other correction.
+
 **Required.** amount, date, exactly one of `from_account_id` / `to_account_id`, `category_id = Not recorded`.
 **Validation.** Produced only by the balance-check flow, never from the add sheet · exactly one account side set.
 **Effects.** From side set → `Δfrom = −amount`, Spending `+amount`, Kept `−amount`. To side set → `Δto = +amount`, Income `+amount`, Kept `+amount`.
@@ -91,6 +99,8 @@ Notation: `Δfrom` / `Δto` are balance changes; **Spending**, **Income**, **Kep
 
 ### 7.2 Loan
 
+> Amended 2026-11-10 per D-18a. This section covers money the user **borrowed**. Lending is §7.3.
+
 | Event | Recording | Balance | Spending / Income |
 |---|---|---|---|
 | Disbursement ₹5,00,000 | `move` Loan → Bank | owed +5,00,000, Bank +5,00,000 | **Neither** (INV-07) |
@@ -105,6 +115,73 @@ Notation: `Δfrom` / `Δto` are balance changes; **Spending**, **Income**, **Kep
 
 **Why loan drift is not a `correction`.** A loan has exactly one predictable payment stream, so a shortfall against the statement is interest and charges — genuine consumption belonging in category reporting. Every other account class produces `Not recorded` corrections, because their drift is unrecorded purchases of unknown composition.
 
+The "Balance check" row above and this rule apply only when the user owes **more** than recorded (D-18a). When the user owes **less**, the record is a `correction` (§10) that counts in no total.
+
+### 7.3 Lending (money the user lends)
+
+> Amended 2026-11-10 per D-03, D-03a, D-03b, L-01 to L-09, Q-12a, Q-12b, P1-33.
+
+Each loan is one record per borrower (doc 02 §13). Its money sits in the system account `Money lent` (doc 02 §1.7). "Owed to you" is that balance. It is never part of Money available (INV-18).
+
+| Event | Recording | Balance | Spending / Income | Owed to you |
+|---|---|---|---|---|
+| Lend ₹5,000 | `move` Bank → `Money lent`, linked to the loan | Bank −5,000, `Money lent` +5,000 | **Neither** (INV-02, INV-07) | +5,000 |
+| Already lent earlier, ₹5,000 still owed | `start` `StartingBalance` → `Money lent`; no asset or owed account is touched | Every asset balance unchanged | **Neither** (INV-10) | +5,000 |
+| Repayment ₹2,000, no interest | `move` `Money lent` → Bank | Bank +2,000, `Money lent` −2,000 | 0 | −2,000 |
+| Repayment ₹3,000 with ₹98.63 interest (example below) | **Two records, one `group_id`:** `move` `Money lent` → Bank ₹2,901.37 **and** `in` to Bank ₹98.63 in `Interest earned` | Bank +3,000, `Money lent` −2,901.37 | Income +98.63 | −2,901.37 |
+| Repayment smaller than the unpaid interest | One `in` to Bank in `Interest earned`; no `move` | Bank +amount, `Money lent` unchanged | Income +amount | 0 |
+| Interest accrues | **No record.** Computed on read. | None | None until repaid | None |
+| Write-off | See "Write-off" below | `Money lent` falls by the loss | **Neither.** Own loss line. | −loss |
+| Undo or reopen after write-off | See "Undo and reopen" below | `Money lent` restored | Loss line removed | +amount |
+
+**Lending date.** Chosen on a date picker, today or earlier (D-21). Interest runs from the day after this date.
+
+**Repayment order and cap (L-02).** A repayment settles unpaid interest first. Then it reduces the amount lent still owed.
+
+- `interest_part = min(repayment, unpaid_interest)`
+- `lent_part = repayment − interest_part`
+- Validation: `repayment ≤ unpaid_interest + amount_lent_still_owed`, both as of the repayment date. A larger repayment is rejected.
+
+The `lent_part` is a `move` and is never income. The `interest_part` is an `in` in the system category `Interest earned` (doc 02 §16). It counts as Received and in Kept, and only when it is repaid (G-08). It is never spending.
+
+**Interest accrual (L-02, L-03, L-04, Q-12a).** Interest is optional. The user types the yearly rate.
+
+- Simple interest only: `interest = amount_lent_still_owed × yearly_rate × days / 365`.
+- It is never compounded. Unpaid interest does not earn interest.
+- The divisor is always 365, in leap years too.
+- `days` starts on the day **after** the lending date. The repayment day counts. Lent 1 March and repaid 31 March is 30 days.
+- The amount lent still owed can change at a repayment. Each span between two dates uses the amount lent still owed during that span. The span interests add up.
+- The calculation keeps the exact value. The shown and stored figure is the nearest paisa. Nothing rounds to rupees. A tie rounds half up (to be confirmed by the owner).
+
+Worked example. Lent ₹10,000 on 1 March at 12% a year. Repaid ₹3,000 on 31 March.
+Interest: `10,000 × 12% × 30 / 365 = ₹98.6301…`, which is ₹98.63. The `in` is ₹98.63. The `move` is ₹3,000 − ₹98.63 = ₹2,901.37. The amount lent still owed is ₹7,098.63.
+
+> OPEN: How many decimal places can the yearly rate have (for example 9.5%, 9.55%)? The exact calculation needs a fixed precision.
+> OPEN: When there are several repayments, is the interest rounded once on the total accrued to date, or rounded at each repayment? The two methods can differ by a paisa.
+
+**Write-off (D-03a, L-06).** Only the whole remainder can be written off. There is no partial write-off.
+
+- The loss is the amount lent still owed. It is **not** the unpaid interest. Unpaid interest is dropped.
+- The loss is its own line in Overview, in the month of the write-off. It is **not** in Spent, Received or Kept. Spending, Income and Kept do not change.
+- The loan closes, with status "Written off". It counts in no total, including "Owed to you". It stops accruing interest.
+- Earlier repayments stay as recorded. Their interest stays in Received.
+
+> OPEN: Which record kind carries the write-off in the ledger? `Money lent` must fall by the loss (INV-01). No existing kind (`out`, `in`, `move`, `back`, `correction`, `start`) fits without changing a total or needing a destination account. No decision names the record.
+
+**Undo and reopen (L-08).** Undo is available until the next action (D-02: no timer). Later, "Reopen loan" on the loan detail restores the amount lent still owed. The loss line for that write-off is removed. Interest resumes from the reopen date. Interest for the written-off period is not charged (to be confirmed by the owner).
+
+**Delete and settle (Q-12b).**
+
+- Delete is allowed only if nothing was repaid. The confirmation names the linked transactions. Deleting removes the lend or opening record. A lend `move` restores the paying account (INV-11).
+- Once any repayment exists, delete is not offered. The user can choose "Mark settled" or "Archive".
+- Deleting a repayment deletes its whole `group_id` set (INV-11).
+
+> OPEN: May the user edit a lend record or a repayment? Edits and deletes change the interest split of any later repayment. No decision says how that is handled.
+
+**Overdue (L-05).** A loan is overdue when its optional "Expected back by" date has passed and money is still owed.
+
+**Words on screen (L-07).** "Amount lent", "Still owed", "Won't get back", "Owed to you".
+
 ---
 
 ## 8. Cash
@@ -122,11 +199,14 @@ Total spending across a withdrawal and a subsequent ₹1,200 purchase is ₹1,20
 
 ## 9. Transfers to and from `Outside`
 
+> Amended 2026-11-10 per D-03, L-01.
+
 | Event | Recording | Effect |
 |---|---|---|
 | ₹20,000 to an untracked investment | `move` Bank → Outside, label "Mutual fund" | Not spending; Kept unchanged |
 | ₹50,000 withdrawn from it | `move` Outside → Bank | Not income |
-| Lending ₹5,000 to a friend | `move` Bank → Outside, label "Loan to Ravi" | Not spending |
+
+Lending to a person is **not** a move to `Outside`. It is a loan: `move` Bank → `Money lent` (§7.3). The earlier rule "Lending ₹5,000 to a friend = `move` Bank → Outside, label 'Loan to Ravi'" no longer applies.
 
 Reported per label as `Σ in − Σ out` shown as "₹X put in"; when ≤ 0, "fully withdrawn" with no amount (EX-06). Never valued, never aggregated into any total.
 
@@ -134,14 +214,20 @@ Reported per label as `Σ in − Σ out` shown as "₹X put in"; when ≤ 0, "fu
 
 ## 10. Balance check and correction
 
+> Amended 2026-11-10 per D-18, D-18a, D-02.
+
 **Sign rule (INV-16), derived from account class, never raw subtraction:**
 - asset: `difference = user_reported − app_balance`
 - owed: `difference = app_balance − user_reported_owed`
 
-Both collapse to: *more money gone than recorded → missed spending; more money present than recorded → missed income.*
+Both collapse to: *more money gone than recorded → missed spending; more money present than recorded → missed income.* For an owed account, "more money present than recorded" means the user owes **less** than recorded. That case follows the D-18a rule below, not "missed income".
+
+**Resulting record.**
+- Loan account, user owes **more** → `out` in `Interest & charges` from the loan.
+- Owed account (card or loan), user owes **less** (D-18a) → `correction` in `Not recorded`, `to` side set. It counts in **no total**: not Spent, Received or Kept, and in no baseline (§5).
+- All other accounts → `correction` in `Not recorded`.
 
-**Resulting record.** Loan accounts → `out` in `Interest & charges` from the loan. All other accounts → `correction` in `Not recorded`.
-**Undo.** Available until the next check on that account; restores the prior balance and sets `outcome = ignored`.
+**Undo.** Available until the next check on that account (D-02: no timer, until the next action); restores the prior balance and sets `outcome = ignored`. This holds for the D-18a correction too.
 **Skipping.** Changes nothing; reliability degrades over time.
 
 ---
@@ -154,4 +240,8 @@ Create with mandatory starting balance → active → archive **only at zero bal
 
 ## 12. Impossible states (rejected by validation)
 
-`back` without a valid `out` parent · cumulative `back` exceeding its parent · `move` where from = to · `essential` or `repeating` on any kind but `out` · category on `move` or `start` · missing category on `out`, `in` or `correction` · a `correction` with a category other than `Not recorded` · a `correction` with both or neither account side · any reference to a deleted record · `Outside` on both sides of a move · a spending limit on a repeating category · two active limits on one category · an occurrence matched to more than one transaction · archiving a non-zero-balance account · a transaction dated more than one day in the future.
+> Amended 2026-11-10 per D-03, D-03a, L-02, L-06, Q-12b.
+
+Lending: a repayment above what is owed · a partial write-off · interest accruing on a written-off loan · a written-off loan counting in any total · deleting a loan that has a repayment · `Money lent` with a negative balance · `Money lent` shown inside Money available.
+
+Other: `back` without a valid `out` parent · cumulative `back` exceeding its parent · `move` where from = to · `essential` or `repeating` on any kind but `out` · category on `move` or `start` · missing category on `out`, `in` or `correction` · a `correction` with a category other than `Not recorded` · a `correction` with both or neither account side · any reference to a deleted record · `Outside` on both sides of a move · a spending limit on a repeating category · two active limits on one category · an occurrence matched to more than one transaction · archiving a non-zero-balance account · a transaction dated more than one day in the future.
diff --git a/docs/engineering/05_Financial_Invariants.md b/docs/engineering/05_Financial_Invariants.md
index 124a39e..e3e4e60 100644
--- a/docs/engineering/05_Financial_Invariants.md
+++ b/docs/engineering/05_Financial_Invariants.md
@@ -1,6 +1,8 @@
 # 05 — Financial Invariants
 
-Seventeen rules that must never break. Each is implemented as a runtime assertion in the domain layer (doc 25), enforced by schema constraints where expressible (doc 03), and covered by named tests (doc 22).
+> Amended 2026-11-10 per D-03, D-03a, D-03b, D-18a, L-01 to L-09. INV-07, INV-09 and INV-16 changed. INV-18 to INV-21 are new.
+
+Twenty-one rules that must never break. Each is implemented as a runtime assertion in the domain layer (doc 25), enforced by schema constraints where expressible (doc 03), and covered by named tests (doc 22).
 
 An invariant violation is a **fatal correctness event**: the write is rolled back, the user sees a plain-language error, and the failure is recorded locally in the diagnostics log (never transmitted).
 
@@ -43,10 +45,14 @@ An invariant violation is a **fatal correctness event**: the write is rolled bac
 **Tests.** T-06, T-07, T-08, T-31.
 
 ### INV-07 — Loan principal is not income or spending
+> Amended 2026-11-10 per D-03, D-03a, L-01, L-02, L-06.
+
 **Rule.** A loan payout is a `move` from an owed account, never income. Principal repayment is a `move`; only declared interest is spending.
-**Rationale.** Recording a ₹5,00,000 disbursement as income would report a spectacular month while obligations exploded.
+**Lent loans.** Lending is a `move` into `Money lent`. A repaid amount lent is a `move` out of it and is never income. Only repaid interest is income, in `Interest earned`. A write-off is never spending and never income.
+**Rationale.** Recording a ₹5,00,000 disbursement as income would report a spectacular month while obligations exploded. Counting a repaid ₹5,000 as income would inflate Received and Kept for money the user already owned.
 **Expression.** `disbursement ⟹ ΔIncome = 0 ∧ Δowed = +amount`; `repayment ⟹ ΔSpending = interest_amount`.
-**Tests.** T-23, T-24, T-25, T-27.
+Lent loans: `lend ⟹ ΔSpending = ΔIncome = 0`; `lending repayment ⟹ ΔSpending = 0 ∧ ΔIncome = interest_part` (the `lent_part` adds nothing to Income); `write-off ⟹ ΔSpending = ΔIncome = ΔKept = 0`.
+**Tests.** T-23, T-24, T-25, T-27 (borrowed loans). T-30 (lending) must be rewritten: see doc 22. New lending tests have no IDs yet.
 
 ### INV-08 — One occurrence, one state
 **Rule.** A commitment occurrence is matched, overdue, or upcoming — never two of these, and never matched to more than one transaction.
@@ -55,10 +61,15 @@ An invariant violation is a **fatal correctness event**: the write is rolled bac
 **Tests.** T-87, T-88.
 
 ### INV-09 — Corrections are counted but quarantined
+> Amended 2026-11-10 per D-18a.
+
 **Rule.** `Not recorded` corrections count in Spent, Received, Kept and Reliability; never in category shares, limits, baselines or unusual-spending detection.
-**Rationale.** Unexplained money must remain visible and countable without contaminating category analysis with unknowable composition.
-**Expression.** `category = Not recorded ⟹ ∈ {Spent, Received, Kept, Reliability} ∧ ∉ {shares, limits, baselines, anomaly}`.
-**Tests.** T-35, T-64, T-65.
+**Exception (D-18a).** A `correction` whose `to` side is an owed account (the user owes less than recorded) counts in none of Spent, Received or Kept, and in no baseline.
+**Rationale.** Unexplained money must remain visible and countable without contaminating category analysis with unknowable composition. A smaller debt than recorded is not income.
+**Expression.** `category = Not recorded ⟹ ∈ {Spent, Received, Kept, Reliability} ∧ ∉ {shares, limits, baselines, anomaly}`. Exception: `kind='correction' ∧ to_account.class='owed' ⟹ ∉ {Spent, Received, Kept, baselines}`.
+**Tests.** T-35, T-64, T-65. T-63 expects "missed income" and no longer holds for owed accounts.
+
+> OPEN: Does the D-18a correction count in Reliability? D-18a does not say.
 
 ### INV-10 — Starting balances are inert
 **Rule.** `start` records are never income, never spending, and appear in no report.
@@ -94,10 +105,12 @@ An invariant violation is a **fatal correctness event**: the write is rolled bac
 **Tests.** T-94 (sum 10,000 random amounts, compare to exact integer total).
 
 ### INV-16 — Balance-check sign comes from account class
-**Rule.** Sign is derived from account class, never raw subtraction.
+> Amended 2026-11-10 per D-18a.
+
+**Rule.** Sign is derived from account class, never raw subtraction. On an owed account, a negative `diff` (the user owes less) records a `correction` that counts in no total (INV-09), not income.
 **Rationale.** Applying asset logic to an owed account records phantom *income* wherever spending is missing — a silent, systematic corruption.
 **Expression.** asset: `diff = reported − app`; owed: `diff = app − reported_owed`.
-**Tests.** T-60, T-61, T-62, T-63.
+**Tests.** T-60, T-61, T-62, T-63. T-63 needs a new expected result (no total changes).
 
 ### INV-17 — Current-month comparisons are day-aligned
 **Rule.** Any comparison involving the current month compares month-to-date against the same day-of-month across baseline months.
@@ -105,6 +118,38 @@ An invariant violation is a **fatal correctness event**: the write is rolled bac
 **Expression.** `typical_MTD(d) = median{ Σ spend(day 1..d) : qualifying months }`.
 **Tests.** T-38, T-95.
 
+### INV-18 — "Owed to you" is never money available
+> Amended 2026-11-10 per D-03b, L-01, L-09.
+
+**Rule.** The `Money lent` balance appears only as the separate "Owed to you" line. It is never part of Money available, "What you have" or any other total.
+**Rationale.** Money held by another person cannot be spent. Counting it would overstate what the user has.
+**Expression.** `Money lent ∉ M-02 ∧ Money lent ∉ "What you have"`; `Owed to you = balance(Money lent)`.
+**Tests.** New test needed in doc 22. No ID yet.
+
+### INV-19 — A written-off loan counts as zero
+> Amended 2026-11-10 per D-03a, L-06.
+
+**Rule.** A written-off loan contributes 0 to every total, including "Owed to you". It accrues no interest. Its loss is the amount lent still owed at write-off. The loss shows as its own line and is not in Spent, Received or Kept.
+**Rationale.** A lender's loss is not consumption. Counting it as Spent would punish the user twice and distort category analysis.
+**Expression.** `status='written_off' ⟹ contribution(total) = 0 ∀ totals ∧ accrual = 0`; `write-off ⟹ ΔSpending = ΔIncome = ΔKept = 0 ∧ loss = amount_lent_still_owed`.
+**Tests.** New test needed in doc 22. No ID yet.
+
+### INV-20 — Lending repayments settle interest first and never exceed what is owed
+> Amended 2026-11-10 per L-02.
+
+**Rule.** A repayment settles unpaid interest first, then the amount lent still owed. It never exceeds the sum of the two. The interest part is income. The amount-lent part is a `move`.
+**Rationale.** Keeps the repaid amount lent out of income and stops `Money lent` going negative.
+**Expression.** `interest_part = min(repayment, unpaid_interest)`; `lent_part = repayment − interest_part`; `repayment ≤ unpaid_interest + amount_lent_still_owed`; `ΔIncome = interest_part`.
+**Tests.** New test needed in doc 22. No ID yet.
+
+### INV-21 — Lending interest is simple and never compounded
+> Amended 2026-11-10 per L-02, L-03, L-04.
+
+**Rule.** Interest accrues only on the amount lent still owed, never on unpaid interest. It uses 365 days always. It starts the day after the lending date, and the repayment day counts. The result is whole paise (INV-15).
+**Rationale.** A fixed, simple rule lets the user check any figure by hand.
+**Expression.** `interest = round(amount_lent_still_owed × yearly_rate × days / 365)`, rounded only to the nearest paisa (half up, to be confirmed by the owner), summed over spans of equal amount lent still owed.
+**Tests.** New test needed in doc 22. No ID yet.
+
 ---
 
 ## Enforcement matrix
@@ -128,3 +173,9 @@ An invariant violation is a **fatal correctness event**: the write is rolled bac
 | INV-15 | INTEGER column type | Yes | T-94 |
 | INV-16 | — | Yes | T-62 |
 | INV-17 | — | Yes | T-38 |
+| INV-18 | — | Yes (M-02 excludes `Money lent`) | New (doc 22) |
+| INV-19 | — | Yes | New (doc 22) |
+| INV-20 | — | Yes (repayment validation) | New (doc 22) |
+| INV-21 | — | Yes | New (doc 22) |
+
+Amended 2026-11-10: the INV-07, INV-09 and INV-16 rows are unchanged, but their rules now cover lent loans and the D-18a correction. Tests T-30 and T-63 need new expected results.
diff --git a/docs/shared/02_Domain_Model.md b/docs/shared/02_Domain_Model.md
index 1285238..ae86746 100644
--- a/docs/shared/02_Domain_Model.md
+++ b/docs/shared/02_Domain_Model.md
@@ -6,13 +6,15 @@ The conceptual financial model. Terminology here is canonical for the whole pack
 
 ## 1. Account
 
+> Amended 2026-11-10 per L-01, L-09.
+
 **Meaning.** Anything that holds or owes money.
 **Purpose.** Gives every transaction a place money came from or went to, and makes balances computable.
 **Relationships.** 1 Account → many Transactions (as `from` or `to`). 1 Account → many BalanceChecks. 0..1 Account → many Commitments.
 **Lifecycle.** Created with a mandatory starting balance (recorded as a `start` transaction) → active → archived (only when balance is zero, per EX-01) → deletable only if it has no transactions other than `start`.
 **Invariants.** INV-01 (`starting + Σin − Σout = balance`, exactly, always).
 **Allowed operations.** Create, rename, change icon, reorder, archive (balance zero), unarchive, delete (no transactions).
-**Forbidden states.** Missing starting balance · a system account being archived, deleted or displayed as a balance · archived account selected for a new transaction · non-zero balance at archive.
+**Forbidden states.** Missing starting balance · a system account being archived, deleted or displayed as a balance (one exception: the `Money lent` balance, shown only as "Owed to you", §14) · archived account selected for a new transaction · non-zero balance at archive.
 
 ### 1.1 Asset account
 
@@ -42,7 +44,24 @@ An owed account of subtype `card`. Purchases are spending at the moment of purch
 
 ### 1.6 Loan
 
-An owed account of subtype `loan`. Disbursement is a `move` from the loan to an asset account and is never income. Repayment is a `move` to the loan, optionally splitting a declared interest portion. Accrued interest discovered by balance check is spending drawn from the loan. Full details in doc 04 §7.
+> Amended 2026-11-10 per D-03, L-01.
+
+An owed account of subtype `loan`. This section covers money the user **borrowed**. Money the user **lends** to a person is a different record: see §13.
+
+Disbursement is a `move` from the loan to an asset account and is never income. Repayment is a `move` to the loan, optionally splitting a declared interest portion. Accrued interest discovered by balance check is spending drawn from the loan. Full details in doc 04 §7.
+
+### 1.7 Money lent account
+
+> Amended 2026-11-10 per D-03, D-03b, L-01, L-09.
+
+**Meaning.** A system account, like `StartingBalance` and `Outside`. Its balance is the total amount lent that is still owed, across all loans (§13).
+**Class.** Neither an asset account nor an owed account. It is never part of Money available (M-02).
+**Representation.** Lending is a `move` from the paying account into `Money lent`. A repaid amount lent is a `move` out of it. An "already lent earlier" loan is a `start` into it.
+**Display.** The balance appears only as the "Owed to you" figure (§14). It is never shown as an account balance. It is never added into Money available or "What you have".
+**Invariants.** INV-01 holds. INV-18.
+**Forbidden states.** Archived or deleted · chosen as a normal account in the add sheet · a negative balance.
+
+> OPEN: Can the user run a balance check on the `Money lent` account? No decision covers it.
 
 ---
 
@@ -104,21 +123,29 @@ An owed account of subtype `loan`. Disbursement is a `move` from the loan to an
 
 ## 7. Balance check
 
+> Amended 2026-11-10 per D-18, D-18a, D-02.
+
 **Meaning.** The user telling the app what an account's real balance is.
 **Purpose.** The only error-detection mechanism in a 100% manual system. Answers J-13.
 **Relationships.** Many → 1 Account; 0..1 resulting Transaction.
 **Lifecycle.** Prompted or user-initiated → user reports a balance → difference computed by class rule (INV-16) → resolved as *corrected* or *ignored* → undoable until the next check on that account.
 **Invariants.** Sign is derived from account class, never raw subtraction. Editing the resulting transaction's amount updates the stored difference (EX-05).
+**Owed account, user owes less than recorded (D-18a).** The real amount owed is less than the app shows. Resolving as *corrected* writes a `correction` in `Not recorded`, with the `to` side set. This correction counts in no total. It is not Spent, Received or Kept. It is in no baseline. The rule covers cards and loans. Undo works as for any other balance check (D-02: no timer, until the next action).
 **Forbidden states.** A check whose resulting transaction has been deleted while `outcome = corrected` · more than one prompt per account per day.
 
 ---
 
 ## 8. Correction
 
+> Amended 2026-11-10 per D-18, D-18a.
+
 **Meaning.** The transaction that a balance check produces when money is unaccounted for.
 **Purpose.** Makes an invisible data gap into a visible, quantified number.
-**Category.** Always `Not recorded`, with one exception: loan accounts, where the drift is recorded instead as spending in `Interest & charges` (doc 04 §7).
+**Category.** Always `Not recorded`, with one exception: loan accounts where the user owes **more** than recorded. There the drift is recorded instead as spending in `Interest & charges` (doc 04 §7). When the user owes **less**, the record is a `correction` (§7).
 **Analytics treatment.** Included in Spent, Received, Kept and Reliability. Excluded from category shares, limits, baselines and unusual-spending detection (INV-09). Always displayed as its own line item, never folded into a category.
+**Exception (D-18a).** A `correction` whose `to` side is an owed account counts in no total. It is not Spent, Received or Kept, and it is in no baseline.
+
+> OPEN: Does the D-18a correction (owed account, user owes less) count in Reliability? D-18a names Spent, Received, Kept and baselines only.
 **Forbidden states.** A correction with a category other than `Not recorded` · both account fields set, or neither.
 
 ---
@@ -135,7 +162,10 @@ An owed account of subtype `loan`. Disbursement is a `move` from the loan to an
 
 ## 10. Outside
 
-**Meaning.** The system account representing any destination the user does not track — investments, lending to a person, money sent elsewhere.
+> Amended 2026-11-10 per D-03, L-01.
+
+**Meaning.** The system account representing any destination the user does not track — investments, money sent elsewhere.
+**No longer covered.** Lending to a person is not a move to `Outside`. It is a loan with its own system account, `Money lent` (§1.7, §13).
 **Purpose.** Prevents the most damaging misclassification available: recording an investment as spending, which would punish good financial behaviour.
 **Representation.** Moves to and from `Outside` carry an optional user label.
 **Display.** Never a balance and never a valuation. Reported per label as `Σ in − Σ out`, shown as "₹X put in". Where the net is ≤ 0, shown as "fully withdrawn" with no amount (EX-06).
@@ -153,10 +183,94 @@ An owed account of subtype `loan`. Disbursement is a `move` from the loan to an
 
 ## 12. Interest & charges
 
+> Amended 2026-11-10 per D-03a, L-02, L-06.
+
 **Meaning.** The system category for genuine cost-of-borrowing consumption.
 **Purpose.** Distinguishes real interest and fees — which are spending and belong in category reporting — from unexplained gaps.
 **Populated by.** Card interest and fees entered by the user; the declared interest portion of a loan repayment; loan balance-check drift.
 **Treatment.** A normal spending category in every respect: included in shares, trends and totals. Not eligible for a spending limit (it is a repeating obligation).
+**Not populated by lending.** Interest the user receives on money lent is income in `Interest earned` (§16). A write-off is not spending and never enters this category (§15).
+
+---
+
+## 13. Loan (money lent)
+
+> Amended 2026-11-10 per D-03, D-03a, D-03b, L-01 to L-09, Q-12a, Q-12b, P1-33, P1-46.
+
+**Meaning.** One record per borrower, for money the user lent. It is not an account. It is not the borrowed-money `loan` account of §1.6.
+**Purpose.** Shows what a person still owes the user, with optional simple interest.
+**Fields.** Borrower · amount lent · lending date · optional yearly interest rate, typed by the user (Q-12a) · optional "Expected back by" date · status.
+**Relationships.** 1 Loan → 1 account (`Money lent`, §1.7). 1 Loan → many Transactions: the lend or opening record, repayments, and any write-off.
+**Plain words (L-07).** Screens say "Amount lent", "Still owed", "Won't get back" and "Owed to you". They never say "principal", "write off" or "receivable". They never say "net worth".
+
+### 13.1 How a loan starts
+
+- **Lend now.** A `move` from the paying account into `Money lent`. The lending date is chosen on a date picker, today or earlier (D-21). Spent, Received and Kept do not change.
+- **Already lent earlier (P1-33).** The user enters the amount still owed and the lending date. The app records a `start` into `Money lent`, with no movement on any asset or owed account. All asset balances stay unchanged (INV-10).
+
+> OPEN: §9 lets a `start` record be edited only while the account has no other transactions, and deleted only with its account. `Money lent` holds one opening record per loan. How does the user edit or delete one?
+
+### 13.2 Statuses (L-05)
+
+| Status | Meaning |
+|---|---|
+| Active | Money is owed and nothing was repaid. |
+| Partially repaid | Part was repaid and money is still owed. |
+| Fully repaid | Nothing is owed. |
+| Overdue | The "Expected back by" date has passed and money is still owed. |
+| Written off | The user chose "Won't get back" (§15). The loan is closed. |
+
+> OPEN: A loan can be both Partially repaid and Overdue. Which status does the loan show? L-05 does not rank them.
+
+### 13.3 Delete, settle, archive (Q-12b)
+
+- **Delete** is offered only when nothing was repaid. The confirmation lists the linked transactions. Deleting removes them, and the paying account is restored.
+- **Once any repayment exists** the loan cannot be deleted. The user can choose "Mark settled" or "Archive" instead.
+
+> OPEN: What does "Mark settled" do when money is still owed? Does an archived loan still count in "Owed to you"? Can a written-off loan with no repayments be deleted?
+
+**Invariants.** INV-07, INV-18, INV-19, INV-20, INV-21.
+**Forbidden states.** A repayment above what is owed · a partial write-off · interest accruing on a written-off loan · deleting a loan that has a repayment · an amount lent still owed below zero.
+
+---
+
+## 14. Owed to you
+
+> Amended 2026-11-10 per D-03b, L-01, L-09.
+
+**Meaning.** The `Money lent` balance: the total amount lent that is still owed on loans that are not written off.
+**Display.** A separate line on Home, under Money available, and in Accounts. Tapping it lists the loans (L-09).
+**Rule.** It is never added into Money available, "What you have" or any other total (INV-18). A fully repaid or written-off loan adds 0.
+
+> OPEN: Does "Owed to you" include interest that has accrued but is not yet repaid? L-01 says the account balance is the amount lent still owed. The prototype's "Total receivable" included interest.
+
+---
+
+## 15. Write-off ("Won't get back")
+
+> Amended 2026-11-10 per D-03a, L-06, L-07, L-08.
+
+**Meaning.** The user decides that the amount lent still owed will not come back.
+**Scope.** The whole remainder only. There is no partial write-off.
+**Loss.** The loss is the amount lent still owed at that moment. Unpaid interest is not part of the loss. It is dropped.
+**Display.** The loss is its own line in Overview, in the month of the write-off. It is not in Spent, Received or Kept (D-03a).
+**Effect on the loan.** The loan closes with status "Written off". It counts in no total. It stops accruing interest. Earlier repayments stay as recorded.
+**Undo and reopen (L-08).** Undo is available until the next action (D-02). Later, "Reopen loan" on the loan detail restores the outstanding amount. Interest resumes from the reopen date. The loss line for that write-off disappears. The user is not charged interest for the written-off period (to be confirmed by the owner).
+**Invariants.** INV-19.
+
+> OPEN: Which record kind carries a write-off in the ledger? `Money lent` must fall by the loss (INV-01), yet Spent, Received and Kept must stay unchanged. No decision names the record.
+> OPEN: What is the exact label of the Overview loss line? L-06 says "its own line".
+> OPEN: After "Reopen loan", is unpaid interest that accrued before the write-off restored? Does interest count the reopen day itself?
+
+---
+
+## 16. Interest earned
+
+> Amended 2026-11-10 per L-02, G-08.
+
+**Meaning.** The system income category for interest the user receives on money lent.
+**Populated by.** The interest part of a lending repayment (doc 04 §7.3). Nothing else.
+**Treatment.** An income category. The interest part counts in Received and Kept when it is repaid, not when it accrues. Like other system categories, it cannot be deleted or renamed.
 
 ---
 
@@ -169,6 +283,7 @@ Account ──< Transaction >── Category
    │            └──────── Commitment ──> Category, Payee, Account
    └──< BalanceCheck ──> Transaction (correction)
 Category ──0..1── SpendingLimit
-System accounts: StartingBalance, Outside
-System categories: Not recorded, Interest & charges
+Loan (money lent) ──> Money lent account; many Transactions
+System accounts: StartingBalance, Outside, Money lent
+System categories: Not recorded, Interest & charges, Interest earned
 ```
```
