# P5-T33: checks that need the phone (from the Step 2 review, 2026-12-28)

Run these on the reference Android phone at the Phase 5 close or the next device session.

- The bill form's text-value rows ("Moves to: Somewhere else (not tracked)", long payee, account and category names) at 320 dp and 360 dp, before and after the Task 33 fix.
- 200 % text: large negative figures must not break mid-number (Plan and Bill hero, capped at 1.5x; Home Left to spend card, uncapped).
- Five tabs at 320 dp and 200 % text: "Transactions" may break mid-word (AppTabBar.tsx).
- TalkBack: how "−" and "·" are read; where focus goes when sheet content swaps (Left to spend to the promised list; the custom limit or amount step; the overdue link step).
- The custom limit and bill amount sheets with the keyboard open at 200 % text: Save and the below-typical warning stay reachable.
- The due-date calendar at 360 dp and 200 % text.
- TalkBack: whether it says the radio group name before a bare amount in the buffer, limit and amount radios (Task 33 review).
