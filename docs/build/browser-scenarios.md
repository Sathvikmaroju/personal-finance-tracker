# Browser scenarios (phase-close check, owner rule 2026-12-28)

Run at every phase close, after the reviews and green checks and before sign-off. Per-task commits do not run it (owner, 2026-12-28). One browser agent at a time (one browser).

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
17. Plan tab (fourth tab; re-tap): Plan hub figures, the four panels, the buffer sheet (set, refuse a bad amount).
18. Regular bills list: due, overdue and paid groups; the overdue sheet (link a payment, skip).
19. Bill form: new (payee bill, category bill, move to a card, yearly) and edit; refusals from the field sheets.
20. Bill screen: history, the year line (BD-77), Record (preset date), link, skip, turn off and on, edit amount.
21. Spending limits: list, set a suggested or custom limit (BD-78 refusal on empty), remove; the "Regular bills" button from the Reports stack.
22. Limits report and the Reports hub row; the category report's limit section; drill from a limit row.
23. Settings bill and limit rows; onboarding "Add a bill"; the card due-day hint; archive an account a bill uses (refusal and "See the bill").
24. Transaction detail "Bill" row on every tab; edit an automatically matched payment's amount by more than 20 % and its date by more than 7 days: the bill stays paid (BD-79); change its category: the bill is owed again.
25. Figures by hand: Promised, Left to spend and each limit's spent equal hand sums of the entered rows.

## Phase 7 groups

26. Your data: Settings row and sub-line; the screen's rows; "Last one: never"; About sentence.
27. Backup and restore: back up (download), "Last one: {date}"; add a transaction; restore the file (upload): metadata sheet, confirm (arms after 600 ms, ND7-11); Home shows the earlier figure (hand sum); Undo is gone.
28. CSV: export everything, the current filter (file count equals the list's count) and a period; import the export (all skipped, "Added 0"); a hand-edited file with an unknown account ID (row and reason, nothing written); export the failures.
29. Erase: backup prompt; disabled until "erase everything"; Home empty with no negative figure; custom categories remain; no recent-payee chips in the add sheet (ND7-13).
30. Amount bound: the keypad and limit sheet stop at the cap (no message); a CSV row above the cap shows `amount_too_large` with "The most is {max}.", and nothing is written until confirm.

Recovery and newer-version screens: Jest only (a damaged database cannot be made from the web UI).

## Scope

- Each phase close runs ALL groups built so far, on the final tree.
