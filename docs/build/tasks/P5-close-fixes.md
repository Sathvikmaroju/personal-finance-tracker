# Phase 5 close fixes (senior review findings)

## Edit and limits reads

- **Started:** 2026-12-28 · **Finished:** 2026-12-28 · **Commit:** not committed
- **Results:** unchanged. The bill-read characterization test passes with no literal or digest changed. Every earlier transactions test passes unchanged.

### Fixes

1. `transactionService.planBillFreeze` passes `withoutCardTest` unless the edited row is a `move`. The card test takes only a move into the card (`movesInto`), and it runs after the other passes. An edit of an `out` row now reads nothing of a card.
2. `readBillState` has the option `outerSnapshot`: no version check, retry or error of its own. `limitService` passes it. `balances` still implies it, so `planService.ts` did not change.
3. `limitService` now makes 3 outer attempts, as `planService` does (it was 2). With 2 attempts, two writes during two bill reads still ended in `ReportReadUnstableError`.

### Perf pins (D-14 with the seven bills; statements / rows / cells)

| Read | 1k old | 1k new | 10k old | 10k new |
|---|---|---|---|---|
| `transactions.edit()`, amount of an `out` row (new pin) | 28 / 1,006 / 3,940 | 26 / 654 / 2,884 | 28 / 7,358 / 23,916 | 26 / 3,344 / 11,874 |
| `limits.overview()` | 19 / 1,072 / 8,113 | 17 / 1,070 / 8,111 | 29 / 9,590 / 69,975 | 27 / 9,588 / 69,973 |

- The "old" edit figures were measured before the fix. The two statements less are the card's balance inputs and its later rows.
- The two statements less in `limits.overview()` are the two inner `canonical_version` reads.

## Plan reads

Date: 2026-12-28.

Three findings, each with a failing test first.

1. A write on Plan and Bills reloaded the screen twice (the write tick, and an explicit `reload()`). The explicit
   reloads are removed. `BillScreen`, `LimitsScreen`, `LimitsReportScreen` and `CommitmentEditorScreen` had no
   explicit reload after a write. A refused or failed write reloaded nothing before, and still does not.
2. A Plan load read the bill state twice (`plan.plan()` and `commitments.list()`). The screen now calls
   `plan.plan({ billSummaries: true })`, which returns the bill summaries from its one read.
3. A panel tap ran the full Plan read again. The Promised, monthly-load and set-aside panels are now built from the
   report on screen (`application/planPanels.ts`, which `plan.panel()` also uses).

### Reads for one Plan load (statements, rows, cells; D-14 with the seven bills)

Only the plan and bill reads. Accounts, categories and preferences reads did not change.

| Rows | Before: `plan()` + `list()` | After: `plan({ billSummaries: true })` |
|---|---|---|
| 1,000 | 28, 1,719, 7,339 | 18, 1,239, 5,214 |
| 10,000 | 28, 15,213, 53,203 | 18, 10,887, 38,620 |

A panel tap: before, one full `plan.panel()` read; after, no read.

### Pins

No pin in `code/perf/plan.perf.tsx` changed. `plan.plan()` without the option reads what it read before. Only the
recorded (ungated) "Plan screen reads" wall-clock line now calls what the screen calls.

### Behaviour that changed

A panel can no longer fail to load, so it has no error state or Retry. The test that forced `plan.panel` to fail now
checks only the failed screen load and the panel that opens after Retry.

`billSummaries` is an option and not a field of every report, because `billReads.characterization.test.ts` pins a
digest of the whole `plan()` result.

## Category merge keeps bill matches

Whole-phase review, MEDIUM. `CategoryService.merge` moved bills and payments before it resolved bill state, so automatic matches reshuffled (a paid month turned overdue and Left to spend dropped).

- Fix: inside the write slot, before the move, the merge resolves every bill and stores each derived match of a category bill of the source or target category as `matched` with no `matchedAt` (`keepCategoryMatches`, `domain/commitments/matching.ts`, BD-79). The rows are declared in the merge write, so Undo removes them and INV-08 is re-asserted.
- Tests: `application/__tests__/commitments.test.ts`, "a category merge never takes the paid month of a bill". RED first: Promised went from 0 to 150000 paise on merge.
- Card move bills (data-safety review): an open card-paid date can take a free payment of the other category, which lowers the card's amount due. The merge therefore also stores the derived card move matches, as BD-75 does. The amount due itself still drops, because that date is now paid. RED first: the paid card move bill lost its payment.

## Link picker dates

Browser check REAL F1: two payments with the same payee and amount gave two identical rows in "Link a payment". The
date was only in the spoken label.

- The prototype has no overdue sheet (P5-5). The closest row is the category drill-down row, "date · account"
  (prototype 3554). Each candidate's sub line now starts with its date (`formatDate`, relative): "20 Dec · Home & Rent · Bank".
- The change is in `code/src/app/readCandidateRows.ts`, which the Plan, bill and commitments screens all use. The bill
  screen's matched-payment rows did not change.
- Test: `Commitments.test.tsx`, "dates each link candidate". It failed first on the missing date text.
