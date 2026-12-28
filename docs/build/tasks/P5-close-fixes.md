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
