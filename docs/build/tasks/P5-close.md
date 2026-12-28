# Phase 5 close

- **Started and signed off:** 2026-12-28 (owner rule of 2026-12-28: sign off after the reviews, green checks and browser check).
- **Tree signed off:** 9dd929b.

## Task 28b, bounded bill-state reads (e02ce15)

- T4-T6 are committed together, because the full check stays red on the perf pins until the re-pin. The architect (opus) approved each step. The T1 characterization literals and digests are unchanged.
- At 10k, statements and rows: Home 22/21,720 → 13/10,464; Plan 26/22,140 → 17/10,884; bills 17/11,569 → 11/4,329; limits 37/20,844 → 29/9,590; billFor 16/11,566 → 9/313.

## Whole-phase review (opus, high): NO BLOCKERS

- MEDIUM 1: a category merge reshuffled category-bill matches, so a paid month could turn overdue. Fixed in ca43095.
- MEDIUM 2: the tracker was stale. It is updated with this close.
- LOW 3, the Plan screen's two unsynchronised reads, is fixed in a62af1c. LOW 4-6 are carried in the plan's Deferred section. LOW 7 is narrowed there.
- Clean: the boundary greps; WRITE_SCOPES; INV-08 and Undo on every Phase 5 write; one Promised across Home, Plan and the sheets; BD-76 card windows; H4; navigation; and no G-xx gap decided silently.

## Senior review (opus, high): FIX FIRST (small)

- HIGH 1 and 2: every Plan or Bills write reloaded twice, and each Plan load made two bill-state reads. Fixed in a62af1c: one reload per write, one bill read per load, and a Plan load at 10k goes from 28 statements / 15,213 rows to 18 / 10,887.
- HIGH 3: the quiet re-measure. See below.
- MEDIUM 4: panels now come from the report already on screen (a62af1c). MEDIUM 5: the edit freeze skips the card test for an `out` row; the edit-save pin at 10k goes from 28/7,358 to 26/3,344 rows. MEDIUM 6: the limits read checks the version once, with 3 outer attempts (3117c66).
- The LOW items are carried in Deferred, which also notes the amount upper bound before the Phase 7 import.
- Reviews of the fixes: the architect approved 3117c66. A combined reviewer approved a62af1c after two LOW fixes. For ca43095, the whole-phase reviewer approved data safety, including the card-move pin. The combined reviewer asked for one scope-filter test, which was added and proved by a mutation. I reviewed 9dd929b myself, because it is a small diff in the app layer.

## Browser check, Phases 1-5 (Expo web, 360 × 760; agent, sonnet, high)

- Tested at 2dd22c3 on a fresh 8083 server. The old 8082 server serves a bundle from before Phase 5. 25 groups: 24 pass and group 18 fails. Log: `P5-close-browser.md`.
- REAL F1: "Link a payment" showed identical rows with no date. Fixed in 9dd929b: each row's sub line starts with its date. The test failed first on the missing date text.
- Hand sums all match. On 28 Dec: available 109,450; Promised 23,000 + 600 + 3,000 = 26,600; Left to spend 109,450 − 26,600 − 5,000 = 77,850. On 5 Jan 2027: Promised 57,500; Left 46,950.
- For the owner, not counted as failures: a search for "900" also finds ₹649 (the paise digits "64900"). Deleting an account that a bill uses says "nothing is lost", then refuses.
- Not exercised: a card with no due day, the "Paid" card line, a negative Left to spend, a quarterly bill, a limit based on the typical amount, "Ahead of pace". The Jest acceptance tests cover these.
- The fixes after 2dd22c3 change reads, a merge write path and one sub line. They have tests and were not re-run in the browser.

## Quiet re-measure (desktop proxy, node:sqlite, 4 node processes; not the reference phone)

| 10k rows | run 1 p50/p95 ms | run 2 p50/p95 ms | budget (phone) |
|---|---|---|---|
| Home screen reads | 90 / 97 | — | 150 |
| Plan screen reads | 65 / 76 | — | 120 |
| plan.home() / plan.plan() | 76 / 94, 89 / 100 | — | 150 / 120 |
| limits.overview() | 92 / 125 OVER | 93 / 105 | 120 |
| Home reads after a save | 101 / 125 OVER | 96 / 120 | 120 |
| transactions.record() | 45 / 61 | 45 / 61 | 80 (BD-33 trigger) |
| reports.home / overview / whereItGoes | 41 / 53, 67 / 79, 6 / 10 | — | 150 / 120 / 120 |

- `npm run perf` exited 0 both times, with 41 passed. BD-33 (save) is within budget.
- Two lines sit on the 120 ms edge. "Home reads after a save" was 102 at the Phase 4 close and is now 120-125, because Home now also reads Promised. `limits.overview()` reads 9,588 rows at 10k.
- Plan Task 28b T7 (one 6-month read for limits) and the doc-15 rollup cache (owner decision) are the levers. Both are logged for the Phase 6 intake and the Phase 8 performance pass. A phone measurement decides.
- `npx expo-doctor`: 20/20 checks passed.

## Phone checks

- See `P5-T33-phone-checks.md`, plus hardware Back, 200 % text and 320 dp layout, the keyboard over sheets, TalkBack, timings and fps, APK size, device SQLite, and date rollover on resume.

## Sign-off

- Final `npm run check` at 9dd929b: exit 0. Scans passed, typecheck passed, 3883 tests passed, perf 41 passed.
- Phase 5 is signed off under the owner rule of 2026-12-28. Owner items are listed in PROGRESS.md under "REVIEW WHEN AWAKE".
