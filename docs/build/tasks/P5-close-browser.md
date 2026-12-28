# Phase 5 close: browser check

- **Date:** 2026-12-28. **HEAD tested:** 2dd22c3 (`feat/app-build`).
- **Setup:** Expo web, Playwright, 360 × 760, site storage cleared first.
- **Result:** 25 groups run. 24 pass. 1 fails (group 18; one REAL defect, F1).

## Server note (read first)

The running server on port 8082 (PID 12300, started 07:12) served a stale, pre-Phase-5 bundle. It showed four tabs, no Plan tab and no "Add a bill". I did not stop it. All results below come from a fresh server on port 8083 (`--clear`), which I started and then stopped. Restart the 8082 server before anyone uses it again.

## Clock

The first part ran on the real date, 28 Dec 2026. The overdue, rollover and January checks ran with the Playwright clock set to 5 Jan 2027.

## Groups

| # | Group | Result |
|---|---|---|
| 1 | First run and reload | Pass. Data survives reload and browser close |
| 2 | Onboarding and accounts (cash, bank, card with due day 30) | Pass |
| 3 | Add sheet (calculator, expense, received, move, new category, payee, note, past date) | Pass |
| 4 | Edit, delete, Undo, duplicate | Pass |
| 5 | List, search, filters, paging, day total | Pass. Day total counts all rows (₹2,551 with 58 rows) |
| 6 | Categories create, rename, merge (source removed) | Pass |
| 7 | Hide all, private account | Pass |
| 8 | Card purchase and payment | Pass |
| 9 | Balance check and fix (−₹78) | Pass |
| 10 | Money back | Pass |
| 11 | Somewhere else | Pass |
| 12 | Archive an account | Pass |
| 13 | Reports: empty states, Home → Overview → category → entry → Back ×3, calendar, table, panels, Where it goes, Must-pay, month columns, Revised, drill Load more (53 rows), About, limitations | Pass |
| 14 | Figures by hand | Pass |
| 15 | Bill preset (bill, move), paid warning, skipped warning, discard prompt | Pass |
| 16 | Home Left to spend card and sheet | Pass |
| 17 | Plan hub, re-tap (two re-taps), panels, buffer sheet | Pass |
| 18 | Bills list, overdue sheet (link, skip, Undo) | **Fail (F1)** |
| 19 | Bill form (payee, category, move to card, yearly, edit), refusals | Pass |
| 20 | Bill screen: matched payments, year line (BD-77), record, link, skip, off and on, amount | Pass (F1 applies to its link step too) |
| 21 | Limits: preset, custom, empty and zero refused (BD-78), remove, "Regular bills" from Reports | Pass |
| 22 | Limits report, hub row, category limit section, drill | Pass |
| 23 | Settings rows, onboarding "Add a bill", due-day hint, archive and delete refusals, "See the bill", repeating and merge limit rules | Pass |
| 24 | Detail "Bill" row (Transactions, Plan, Settings stacks); BD-79 on a payee bill and a category bill; category change makes the bill owed again | Pass |
| 25 | Promised, Left to spend, limit spent by hand | Pass |

## Hand sums (all equal the screen)

**28 Dec, end of the December checks**

- Cash: 5,000 − 250 + 50 − 400 − 150 − 52 − 70 − 78 − 1,200 − 900 = **1,950**.
- Salary bank: 80,000 − 1,500 − 1,000 − 900 − 600 + 30,000 + 2,000 − 500 = **1,07,500**.
- Money available: 1,950 + 1,07,500 = **1,09,450**.
- Owed: 3,000 + 649 − 1,000 = **2,649**.
- Spent this month: 200 + 202 + 649 + 1,500 + 70 + 78 + 1,200 + 900 = **4,799**.
- Kept: 2,000 − 4,799 = **−2,799** (−140 %).
- Promised: Rent 23,000 + Water 600 + card payment bill 3,000 = **26,600**.
- Left to spend: 1,09,450 − 26,600 − 5,000 = **77,850**.
- Monthly figure: 23,000 + 599 + 1,500 + 800 + 5,000 + 1,000 + 3,000 + 600 = **35,499**.
- Set aside: 12,000 ÷ 3 = **4,000**.
- Limits: Eating Out 200 of 300; Pets 202 of 100.

**Card checks earlier on 28 Dec**

- Card due = 3,000 + unpaid card-paid 649 = 3,649. Promised 22,000 + 5,000 + 3,649 = 30,649.
- After a 649 card purchase (unlinked): 22,000 + 5,000 + 4,298 = 31,298. After the link: 30,649.

**5 Jan 2027**

- Overdue: Rent 23,000 + Water 600 = 23,600.
- January dates: 23,000 + 600 + 800 + 5,000 + 1,500 + 3,000 = 33,900.
- Promised **57,500**. Left 1,09,450 − 57,500 − 5,000 = **46,950**.
- After record (600) and link (23,000): available 85,850, Promised 33,900, Left 46,950, Spent 23,600.
- After 90 and 130: available 85,630, Left 46,730, Spent 23,820. Limits 90 of 300; 130 of 100.
- Set aside: 12,000 ÷ 2 = **6,000**.

## Failures

### F1 (REAL): the "Link a payment" rows show no date

Steps (clock 5 Jan 2027):

1. Add a bank account. Add a bill "Rent", ₹500, paid to "Landlord", next due 1 Jan.
2. Record two ₹500 payments to Landlord, dated 2 Dec and 20 Dec.
3. Plan → "Rent, Due now" → "Link a payment".

- **Actual:** two identical rows, "Landlord / Home & Rent · Bank / −₹500". The date is only in the accessibility label. Screenshot: `.playwright-mcp/p5-link-picker.png`.
- **Expected:** "Pick the payment that paid this bill" (brief phase-5 §5.8; PL5-23, newest first) needs a visible date. BD-64 added date headers elsewhere for the same reason.
- **Note:** the build follows the brief's "built `TransactionRow`", so this is a gap in the brief. No figure is wrong.

## Observations (not counted as failures)

- Search "900" also returns a ₹649 row. `matchesAmountDigits` (`code/src/domain/listing.ts`) matches the paise digits "64900". BD-04 allows "34050" for ₹340.50, so the owner should decide.
- Deleting a zero-balance account that a bill uses first shows "nothing is lost… Delete", then refuses. The refusal itself is correct.
- Scenario 16 says Promised includes set-aside. P5-8 and PL5-14 keep set-aside out, and the app agrees. Fix the scenario line.
- Scenario 17 says the buffer sheet refuses a bad amount. The sheet has preset choices only (prototype 2526), so there is nothing to refuse.

## Not exercised

- A card with no due day (BD-76).
- A card due shown as "Paid".
- A negative Left to spend.
- A quarterly bill.
- A suggested limit from a typical month (needs 3 months).
- "Ahead of pace" (needs day 11 or later).

## Web-only noise

`AccessibilityInfo.sendAccessibilityEvent` TypeError (many), React "unknown prop" errors for accessibility props, and the `useNativeDriver` warning. No other console errors.

## Needs the phone

- Hardware Back.
- 200 % text: large negative heroes, five tab labels at 320 dp, bill and limit sheets with the keyboard open, the due-date calendar.
- Keyboard over sheet inputs.
- TalkBack (see `P5-T33-phone-checks.md`).
- Bill-form text rows at 320 dp.
- Timings and frame rate, APK size, device SQLite.
- Date rollover on app resume.

## Other

`docs/build/plans/phase-5.md` showed as modified during this run. This check did not edit it.
