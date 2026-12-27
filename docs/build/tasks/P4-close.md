# Phase 4 close

- **Started:** 2026-12-27

## Carried fixes (worker, sonnet, medium; main thread read the diff)

- TransactionDetail shows the LoadingSkeleton (RED: `Unable to find ... progressbar, name: Loading`).
- Hero cap 1.5 on Accounts, AccountDetail and TransactionDetail (appearance only; phone check).
- New `components/IconGrid.tsx`, shared by the category editor (52 dp tiles) and CreateCategorySheet (48 dp): 4 columns where six would be under 48 dp. RED: `Unable to find ... testID: icon-row` at 320 dp.
- Worktree check exit 0, 2721 passed.

## Quiet perf re-measure (no agents running; desktop proxy, node:sqlite, test renderer; not the reference phone)

| 10k rows | p50 ms | p95 ms | budget (phone) |
|---|---|---|---|
| Home full load (rendered) | 96 | 110 | 150 |
| reports.home() | 37 | 45 | 150 |
| reports.overview() | 57 | 68 | 120 |
| reports.whereItGoes() | 6 | 10 | 120 |
| Home reads after a save | 88 | 102 | 120 |
| transactions.record() | 39 | 47 | 80 (BD-33 trigger) |
| home / overview / whereItGoes +2000 archived | 36 / 56 / 7 | 46 / 66 / 10 | as above |

- `npm run perf` exit 0, 25 passed. The over-budget lines logged during Tasks 24-26 came from machine load (up to 21 node processes).
- `npx expo-doctor`: 20/20 checks passed.
