# Requirements Exceptions

Contradictions or gaps found in `PersonalFinance_Final_Requirements_v1.1.md` while producing the specification pack. The canonical requirements remain frozen; nothing here was silently changed. Each entry states the requirement, the problem, the impact, and the minimum resolution used by the specification pack.

Severity: **BLOCKING** = implementation impossible without a decision · **CLARIFICATION** = requirement is correct but underspecified; the pack adopts a deterministic reading.

---

## EX-01 — Archiving an account with a non-zero balance destroys money · **BLOCKING**

**Requirements involved:** §11 ("Archived accounts retain history and balances") and §17 Money available ("Excludes owed, archived, and system accounts").

**Problem.** Both statements are individually reasonable and jointly incorrect. Archiving a bank account holding ₹5,000 removes it from *Money available* while the `start + Σin − Σout = balance` invariant (INV-01) still holds for that account. ₹5,000 silently vanishes from the user's total with no transaction explaining it, violating the explainability guarantee (§20).

**Resolution adopted.** An account may be archived only when its balance is zero. If it is non-zero, the archive flow requires the user first to move the remaining balance to another account (or to `Outside`). Archiving remains non-destructive to history. This adds no new concept and preserves both original statements.

**Traceability:** Domain 02 §Account lifecycle · Logic 04 §11 · Flow 10-F24 · Test T-79, T-81.

---

## EX-02 — The interest portion of a loan repayment has no defined source account · **BLOCKING**

**Requirements involved:** §12 ("System splits internally: principal portion reduces owed; interest portion is `out` in `Interest & charges`").

**Problem.** A `move` Bank → Loan of ₹12,000 with `interest_amount` ₹1,500 must produce two records. The requirement does not say which account the interest `out` is drawn from. Two readings exist: drawn from the paying account (Bank), or drawn from the loan account (increasing owed). They produce different balances — the first leaves Bank −12,000 / Loan −10,500; the second leaves Bank −12,000 / Loan −12,000 +1,500.

**Resolution adopted.** For a repayment, money physically leaves the paying account, so the interest `out` is drawn from the **paying account**: `move` Bank → Loan of ₹10,500 plus `out` from Bank of ₹1,500. Bank falls by ₹12,000 in total; owed falls by ₹10,500.

This is distinct from the balance-check case (§15), where interest has **accrued onto the loan** and no payment was made; there the `out` is drawn from the **loan account**, increasing owed. Both cases are specified in Logic 04 §7.

**Traceability:** Logic 04 §7 · Metrics 06 M-04 · Test T-25, T-26.

---

## EX-03 — Multi-record user actions have no grouping key · **BLOCKING**

**Requirements involved:** §12 (interest split), §7 (edit and delete rules).

**Problem.** A single user action — one EMI entry with interest — produces two transaction rows. The data model in §9 has no field linking them. Editing or deleting the EMI would orphan the interest record, breaking INV-11 (no record may reference a deleted record) and producing a loan balance that cannot be reconciled.

**Resolution adopted.** Add `group_id` (nullable UUID) to Transaction. Records created by one user action share a `group_id` and are edited and deleted as a unit. This is a structural necessity for an existing requirement, not a new feature, and is invisible to the user.

**Traceability:** Data 03 §Transaction · Logic 04 §7 · Test T-25, T-82.

---

## EX-04 — Reliability states can match simultaneously · **CLARIFICATION**

**Requirements involved:** §16 reliability table.

**Problem.** A user at day 20 with a days-recorded ratio below 0.5 satisfies both "Just starting" (< 30 days of history) and "Some gaps". The requirement gives no precedence, so two implementations would show different messages for identical data.

**Resolution adopted.** Strict precedence, evaluated in order: **Just starting → Some gaps → Reliable.** A user in their first 30 days is never told things may be missing, because nothing yet establishes what "missing" means.

**Traceability:** Analytics 07 §11 · Test T-83.

---

## EX-05 — Editing a correction desynchronises its balance check · **CLARIFICATION**

**Requirements involved:** §7 (`correction` — "Amount only" editable) and §9 (`BalanceCheck.difference`).

**Problem.** Editing a correction's amount leaves `BalanceCheck.difference` holding the original value, so the balance-check history no longer reconciles with the transactions it produced.

**Resolution adopted.** Editing a correction's amount updates the linked `BalanceCheck.difference` in the same atomic write. If the two ever diverge, the balance check is the record of what the user reported and the correction is authoritative for balances; a validation task flags divergence.

**Traceability:** Data 03 §BalanceCheck · Logic 04 §10 · Test T-84.

---

## EX-06 — `Outside` balance sign is undefined · **CLARIFICATION**

**Requirements involved:** §6 (`Outside` maintains an internal balance satisfying INV-01; summarised only as "₹X put in").

**Problem.** Money moved *to* `Outside` increases its internal balance under INV-01, so the "put in" figure is the account's balance. Money withdrawn from an untracked destination (T-29) reduces it, and net withdrawals could drive it negative — which has no user-facing meaning and no defined display.

**Resolution adopted.** `Outside` net balance is reported per label as `Σ in − Σ out`. Where the result is ≤ 0, the label is shown as "fully withdrawn" and no amount is displayed. `Outside` is never displayed in aggregate across labels, and never contributes to any total.

**Traceability:** Domain 02 §Outside · Metrics 06 M-22 · Test T-29, T-85.

---

## EX-07 — All loans deferred out of the P0 release · **SCOPE**

**Requirements involved:** engineering doc 28 Phase 3 ("owed accounts (cards, loans)", "the loan interest split", and "Nothing in Phases 1, 3, 7, or 8 may be cut"); design doc 32 D-03 (lending in v1); acceptance tests T-23 to T-27, T-82 (T-30 is a plain Outside move and stays in P0); dataset D-07.

**Problem.** The owner decided on 2026-11-10 (design doc 32 D-03c) to build no loans in P0: no money lent, no borrowing tracked as a loan, no bank loans or EMIs. Doc 28 forbids cutting Phase 3.

**Impact.** P0 has no `loan` account subtype in use, no interest split, and no loan balance check. EMIs cannot be tracked as loans, so Promised and Left to spend leave them out unless the user records them as bills. The loan tests (T-23 to T-27, T-82) and dataset D-07 move out of the P0 gate. (amended 2026-11-15: T-27 added to the deferred list)

**Resolution adopted.** Phase 3 keeps every non-loan item (cards, forced move classification, refunds, Outside, balance check, corrections, archive at zero). Loans return after the polish phase, starting from design doc 34. The schema may keep the `loan` subtype value so that no migration is needed; this is settled in the Phase 1 plan.

**Traceability:** design doc 32 D-03c · design doc 34 · engineering doc 28 Phase 3.

---

## EX-08 — Owed and negative starting balances · **BLOCKING**

> Amended 2026-11-15 per D-29 (prototype wins over the spec).

**Requirements involved:** docs 03 and 04 (`start` direction and amount rule); doc 05; doc 26; tests T-15, T-16.

**Problem.** Docs 03 and 04 allowed `start` only as StartingBalance→account with amount > 0. An owed opening balance (T-15, a card with ₹18,400 owed) could not be stored. A zero opening balance broke the amount > 0 rule.

**Resolution adopted.** A negative opening balance runs account→StartingBalance with the absolute amount (prototype lines 1140-1141, D-29). A zero opening balance writes no `start` row (assistant's call).

**Traceability:** docs 03, 04, 05, 26 · Tests T-15, T-16.

---

## EX-09 — T-17 card-to-card move direction · **CLARIFICATION**

**Requirements involved:** doc 22 T-17; doc 06 M-03; doc 04 (moves).

**Problem.** T-17 says cards A (owing 5,000) and B (owing 0), "Moved ₹5,000 A→B", expect "Total owed unchanged". Read as a move from A to B, A owes 10,000 and B is 5,000 in credit. M-03 counts only negative owed balances and reports credit apart ("never netted"), so total owed becomes 10,000.

**Resolution adopted (assistant call, Phase 3 T14, 2026-12-26; owner to confirm).** T-17 describes a balance transfer: the debt moves from A to B, stored as a move from B to A. Total owed stays 5,000. M-03 is unchanged. The tests pin both readings (acceptance.groupA.test.ts). No code change.

**Traceability:** doc 22 T-17 · doc 06 M-03.

---

## EX-11 — Turning a bill off drops its unpaid occurrences · OVERRIDE

- **Conflict:** engineering doc 22 T-112 says history is retained when a bill is turned off, and P5-7 keeps an unpaid occurrence until it is handled. The owner's P5-9 (design doc 32, 2026-12-27) says turning a bill off drops its unpaid occurrences from Promised.
- **Resolution:** P5-9 wins. Turning off keeps matched and skipped history (this period's early payment included) and drops unpaid occurrences; turning on creates no back-dated overdue. Built in Phase 5 Task 11 (plan Spec conflict 28; BD-72 for the stored-row rules).

## EX-10 — "Typical" in a P0 test, but in a P1 phase · **BLOCKING**

> Answered 2026-12-27 by the owner (design doc 32 P5-1): Phase 5 builds only the per-category typical month and qualifying months that limits need; the overall typical (M-17, M-18), the Home and Overview comparison lines and T-55 / T-56 come in Phase 6. Until then the interim stands: no comparison line at 3+ qualifying months.

**Requirements involved:** doc 22 Group C T-55 ("three qualifying months: typical unlocks", P0, L72); doc 28 Phase 6 (the baseline engine) and "First shippable release" (P0 = Phases 1-5, 7, 8, L114); doc 06 M-17 to M-19 (marked P1); design doc 32 D-19, P0-15b, P0-15c (the typical formula is decided).

**Problem.** T-55 is a P0 test, so it must pass in the P0 release. Its subject, the typical month (M-17, with M-18 for the day-aligned form), is built by the baseline engine in Phase 6, which is outside the P0 release. Both cannot hold. The prototype switches the Home comparison from "vs last month" to "vs a typical month" at three qualifying months (prototype lines 4580-4584); no source keeps the last-month line beyond that point.

**Resolution adopted (interim, planner, Phase 4 plan, 2026-12-27; owner to decide).** Phase 4 builds the comparison states that need no baseline: "needs N more months" below two qualifying months and "vs last month" at exactly two. At three or more qualifying months Phase 4 shows **no** comparison line, because the only sourced line at that point is the typical one. The owner decides whether M-17 and M-18 are built in Phase 5 (then T-55 stays P0) or stay in Phase 6 (then T-55 moves to P1). No product rule is changed until then.

**Traceability:** doc 22 T-55 · doc 28 Phases 4-6 · doc 06 M-17 to M-19 · doc 07 §3 · design doc 32 D-19, P0-15b, P0-15c · `docs/build/plans/phase-4.md` PL4-4.

---

## EX-12 — The CSV column list has no `time` column · **CLARIFICATION**

**Requirements involved:** doc 16 §1 (fixed column list); doc 16 §2 (validates a `time`); design doc 32 D-09 (an entry keeps an optional time); T-73.

**Problem.** Doc 16 §1 lists the CSV columns and has no `time`. Doc 16 §2 and D-09 use one. Without the column, T-73 passes, but the CSV path loses every time of day.

**Resolution adopted (default taken under OQ7-4; owner review pending).** A `time` column follows `date`.

**Traceability:** doc 16 §1 · PL7-7 · OQ7-4 · Test T-73.

---

## EX-13 — T-121 "no partial file" cannot hold in a picked folder · **OVERRIDE**

**Requirements involved:** doc 22 T-121 ("interrupted backup leaves no partial file"); doc 16 §4 (temporary file, then atomic rename).

**Problem.** A folder that the user picks on Android has no rename (Expo SDK 58: `File.rename` throws; a move is a copy and a delete). An atomic rename needs a native module, which the build does not use (it keeps Expo Go and the EAS budget).

**Resolution adopted (main thread, 2026-12-28; owner review pending, OQ7-8).** PL7-6: the app writes the final name, reads it back, verifies it, and deletes it on any failure that it catches. A process killed during the write can leave a partial file with the final name. That file fails the checks, so restore refuses it (`backup_corrupt`, or `backup_not_ours` when the cut is inside the header line) and never restores it.

**Traceability:** doc 16 §4 · doc 22 T-121 · PL7-6 · OQ7-8.

---

## EX-14 — Diagnosing a damaged database can change its sidecar files · **LIMITATION**

**Requirements involved:** doc 14 §9 (recovery); PL7-16 (recovery never deletes the damaged database except by "start again").

**Problem.** Recovery opens the damaged database to diagnose it at every launch. So SQLite may fold a valid `-wal` into the main file, or delete an unusable `-wal` or `-journal`, even when the main file is not a database.

**Impact.** Only the sidecars of an unreadable main file are lost, and nothing in the app could read them. Measured on `node:sqlite` only.

**Resolution adopted (accepted limitation; owner review pending).** Avoiding this needs a byte-copy primitive, which needs a native module (not used: keeps Expo Go and the EAS budget).

**Traceability:** PL7-16 · D-C12.

---

## EX-15 — Startup does not write the failure reason into a damaged database · **OVERRIDE**

**Requirements involved:** doc 14 §9 (the reason is written to `diagnostics_log`).

**Problem.** A write into a database that failed its checks can damage it further.

**Resolution adopted (main thread; owner review pending).** Startup writes `diagnostics_log` only to a database that passed its checks. The recovery outcome still carries the reason. This departs from doc 14 §9.

**Traceability:** doc 14 §9 · PL7-16 · D-C13.

---

## Summary

| ID | Severity | Status |
|---|---|---|
| EX-01 | BLOCKING | Resolved — archive requires zero balance |
| EX-02 | BLOCKING | Resolved — interest source defined per case |
| EX-03 | BLOCKING | Resolved — `group_id` added |
| EX-04 | CLARIFICATION | Resolved — precedence order fixed |
| EX-05 | CLARIFICATION | Resolved — atomic update rule |
| EX-06 | CLARIFICATION | Resolved — per-label net, no negative display |
| EX-07 | SCOPE | Accepted by owner 2026-11-10 — loans deferred to post-polish |
| EX-08 | BLOCKING | Resolved — negative opening balance runs account→StartingBalance; zero writes no `start` row |
| EX-09 | CLARIFICATION | Resolved (owner to confirm) — T-17 is a balance transfer stored B→A; M-03 unchanged |
| EX-10 | Resolved | Answered by P5-1 (2026-12-27): per-category typical in Phase 5 for limits; the overall typical and its comparison lines in Phase 6 |
| EX-11 | OVERRIDE | Owner decision P5-9 (2026-12-27): turning a bill off drops its unpaid occurrences, overriding T-112's "history retained" wording for unpaid ones |
| EX-12 | CLARIFICATION | Resolved (default, owner review pending): a `time` column follows `date` in the CSV |
| EX-13 | OVERRIDE | T-121 amended (main thread, owner review pending): a killed backup can leave a named partial file that restore refuses |
| EX-14 | LIMITATION | Accepted (owner review pending): the diagnosing open can fold or delete the sidecars of an unreadable database |
| EX-15 | OVERRIDE | Main thread (owner review pending): startup logs only into a database that passed its checks, departing from doc 14 §9 |

EX-07 does alter a product decision (D-03, lending in v1) and changes the classification of the loan features and tests (P0 to deferred). (amended 2026-11-15 per EX-07) No other exception alters a product decision, adds a user-facing feature, or changes any P0/P1/P2 classification.
