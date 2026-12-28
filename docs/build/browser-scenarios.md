# Browser scenarios (commit gate, owner rule 2026-12-28)

Every commit on `feat/app-build` needs three greens: `npm run check` exit 0, an approving code review, and this browser check. One browser agent at a time (one browser).

## How to run

- Server: `npx expo start --web --port 8082` from `code/` (check `curl http://localhost:8082` first; reuse a running one). Web is a test tool: a web-only defect (RN accessibility props, `useNativeDriver`, `sendAccessibilityEvent`, dev websocket) does not block.
- Playwright MCP, viewport 360 x 760. Start from a fresh profile (clear site data) so first run is covered.
- The worktree under test must be the tree being committed (main tree after `git apply`).
- Record in the task log: HEAD or tree tested, each group pass/fail, hand sums for figures, failures with steps. A failure is fixed test-first, re-checked, then committed.

## Scenario groups (Phases 1-4, from P4-close)

1. First run and reload (data survives a reload).
2. Setup: onboarding, accounts (cash, bank, card with due day).
3. Add sheet: calculator, expense, received, move, new category, payee, note, past date.
4. Edit, delete, Undo, duplicate.
5. Transactions list, search, filters, Load more (a day's total counts all its rows).
6. Categories: create, rename, merge, archive.
7. Hide all; private account.
8. Card purchase and card payment.
9. Balance check and fix.
10. Money back.
11. Somewhere else (Outside).
12. Archive an account.
13. Reports: empty states, four tabs, Home → Overview → category → entry → Back x3, calendar, panels, Where it goes, Must-pay / Flexible, month columns, Revised, drills and Load more, About, limitations.
14. Figures by hand: Money available, Spent this month, Owed, Kept; each equals a hand sum of the entered rows.

## Phase 5 groups (add as each screen lands)

15. Add sheet: bill preset and the BD-02 warning (Task 18).
16. Home: Left to spend card and its sheet; Promised equals a hand sum of unpaid bills, card dues and set-aside (Task 17).
- Later: Plan hub and buffer, bills list, bill form, bill screen (link, skip, turn off), limits screens, Settings rows, transaction detail "Bill" row, Plan tab.

## Scope per commit

- A task commit runs groups 1, 2, 3, 14 (smoke) plus every group the task touches or could affect, plus the task's new group. A task touching shared components, navigation, the Writer or a service used by many screens runs all groups.
- A phase close runs all groups.
