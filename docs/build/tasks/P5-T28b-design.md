# P5-T28b: Bounded bill-state reads (design)

- **Source:** the Task 28 perf gate (deterministic counts at D-14 10k with seven bills) and an architect review (Opus, read-only), 2026-12-28.
- **Why:** doc 21 budgets (Home 150 ms; R-01 120 ms). At 10k, `plan.home()` read 22 statements / 21,720 rows, `limits.overview()` 37 / 20,844, and `commitments.billFor(tx)` 16 / 11,566 on every transaction detail. D-14 covers 14 months (d14.ts:4).

## Root cause (line numbers at cb18ae1)

- `billState.ts:63-77` `billCandidates`: reads from the earliest active anchor −7 to `to`+7 for every bill key, with no amount filter (~3,470 rows at 10k). Matching uses only open slots (`matching.ts:159-171`), payments inside [due−7, due+7] (`:181`), and amounts within ±20 % of the slot's `expected` (`bestPayment`, `:99-104`). The card test takes moves into the card in [D−5, D+7] at any amount (`:204-205`, `cardDues.ts:71-72`).
- `billState.ts:88` `balanceInputs(cards)`: the whole card history (4,014 rows); it repeats the read Home made in `listWithBalances` (`planService.ts:115`). This breaks Home's one-balance-input rule.
- `billState.ts:89` `rowsAfter(cards, from)`: `from` is the global earliest anchor; `cardOwedAt` needs only rows after the earliest D−1 among open move-to-card dates.
- `billFor` (`commitmentService.ts:553`) and limits `nonMonthlyPayments` (`limitService.ts:89-95`) pay the whole read, card reads included, though neither can use the card test (pass 3 only takes a `move`; the typical month reads only `out` and `back`).
- Limits read the same 6 months twice (`figureRows` and `typicalRows`, `limitService.ts:107-108`).

## Design (results identical; nothing new stored)

1. Domain (`matching.ts`): split slot building out of `resolveOccurrences` into `buildSlots`; add `matchWindows(input)` (per bill: key, one window per open slot, an amount band — none for card-test bills; per card: the earliest open card-test D−1); one `toleranceBand(target)` shared with `bestPayment` (`off ≤ floor(target·20/100)`, integer, in domain/).
2. Data: `billCandidates` takes the windows: one OR clause per bill `(key AND amount BETWEEN ? AND ? AND (date BETWEEN ? AND ? OR …))`, chunked to ≤ ~400 bound values; each row once; a query-plan test that the indexes are used.
3. billState: `rowsAfter(moveTargets, earliest open card-test D−1)`; an optional `balances` map (planService passes its `listed` balances; a missing card falls back to `balanceInputs`); an option `withoutCardTest` (skips pass 3 and leaves out only the open move-to-card dates; no card read).
4. Callers: billFor reads the transaction first and uses `withoutCardTest` unless it is a `move`; limits always use it; planService passes its balances.

Constraints kept: H4 (every bill goes in; options only filter output); stored rows win; stored `expected` and off-schedule upcoming rows shape the windows (P5-10, A5/A6); the held-row read (`byIds`) stays unbounded (M7, BD-79); BD-75 `keepOtherMatches`; BD-76 uses views; inclusive windows; the `MOVE_TO_CARD_USES_CARD_TEST` flag.

Rejected: storing derived matches (changes `stored`/`manual`, breaks Undo); a cached card balance (boundary rule 6, unless inside the doc-15 rollup cache: owner decision); SQL `SUM` (boundary rule 1). The remaining floor is the balance reads (10,004 rows on Home at 10k).

## Expected at 10k (rough)

| Read | Before | After |
|---|---|---|
| `plan.home()` | 22 / 21,720 | ~15 / ~10,600, one balance read |
| `plan.plan()` | 26 / 22,140 | ~19 / ~11,000 |
| `commitments.list()` | 17 / 11,569 | ~10 / ~4,450 |
| `billFor(tx)`, out | 16 / 11,566 | ~10 / ~430 |
| `limits.overview()` | 37 / 20,844 | ~29 / ~9,700 (T7: ~22 / ~6,000) |

## Tasks (TDD order)

- **T1 Characterization** (no production change): `testfixtures/d14bills.ts` (bill set moved from plan.perf.tsx), `application/__tests__/billReads.characterization.test.ts`. D-02B and D-14 1k with the seven bills; today 08-16, 08-19, 08-20, 08-31; a month start day of 5. Literals (digest plus readable per-bill status counts) for `plan.plan()`, the 4 panels, `list()`, each `detail()`, `limits.overview()`, `billFor` (out tx, card move, BD-75-stored tx, unrelated tx). A test-only reference reader (the current unbounded algorithm) for an oracle.
- **T2 Domain:** matching.ts, planning.ts types, tests; a seeded property test (all candidates vs windowed candidates resolve the same); tolerance edges, inclusive windows, stored `expected`, inactive bill, card test, pass-3 skip.
- **T3 Data:** transactionRepository.ts windowed query, chunking, each row once, query-plan test. The move-to query must not filter on the from account (the domain's `movesInto` excludes self-moves). One amount band per bill (the union over its open dates; T2 review).
- **T4 billState:** bounded `rowsAfter`, `balances`, `withoutCardTest`; the empty case still makes zero reads; oracle equality on both datasets. The oracle's `candidates` check becomes a subset check. Merge the held rows into `candidates`; `rowsAfter` uses the earliest `cardOwedFrom` across cards. Boundary tests (T1 review): stored rows for the earlier slots, the earliest open card-test slot at D, card spends dated D and D−1 — the slot's expected excludes the D spend, so `rowsAfter(D)` instead of D−1 fails; and a second card whose earliest open D is earlier than the first card's, so a bound that is not the minimum across cards fails. Only literals check T2 independently (the reference shares the domain resolver).
- **T5a** planService and limitService; **T5b** commitmentService `billFor`.
- **T6** T1 re-run unchanged; re-pin plan.perf at 1k and 10k; add "Home makes exactly 1 balance read with a move-to-card bill"; verify reports.perf and addFlow pins unchanged; close the Deferred lines for Task 17, Task 26 billFor and Task 14.
- **T7 (optional)** one 6-month read for limits.

## Risks

Off-by-one paise at the tolerance edge; slots not from `scheduleDates` (stored upcoming rows of an earlier schedule, BD-01 clamped anchors); a card missing from `listWithBalances(false)` (archived); `withoutCardTest` where a move can be the answer; passed-in balances are consistent only through planService's outer snapshot (`planService.ts:100-108`); bound-value limits at 100k rows; the planner abandoning the indexes for an OR scan (the plan test guards it).
