# P0-T10: triage of the "> OPEN" lines (2026-11-15)

Scope: the 45 "> OPEN" lines that the Phase 0 spec amendments added to the files in `git diff --stat`. Nothing was staged or committed.
Line numbers are the current ones, after this triage edited the files. For a resolved line (class b) the number points to the replacement text.
Source order used: design doc 32, doc 33, doc 30, the prototype (D-29), then the spec. D-03c defers all loans.

Classes: (a) one of the 14 undecided gaps, left unchanged. (b) answered by a higher source, OPEN line replaced. (c) no source answers it, OPEN line kept, question below.

Counts: 9 a, 15 b, 21 c (45 in total). The 21 class c lines make 17 owner questions, because several files ask the same thing.

## 1. Every OPEN line

| file:line | class | resolution or question |
|---|---|---|
| engineering/17_Search_Filter_Spec.md:17 | c | Digit match and paise. Prototype (line 4350) compares the whole-rupee rounded amount as plain digits, so "34050" does not find 340.50. But D-25 says "340 finds 340.50", and the prototype rounds 340.50 to 341. See owner question Q4. |
| engineering/17_Search_Filter_Spec.md:18 | b | No ranking by field: the prototype matches one combined text and sorts by date only (prototype lines 4350, 4352; D-29). The "payee before note" ranking sentence in §1 was changed to match. |
| engineering/17_Search_Filter_Spec.md:37 | a | G-65, left as is. |
| shared/09_Information_Architecture.md:102 | c | Where the direct link to "Where it goes" sits (Overview or hub). See Q8. Same question in doc 11:102 and doc 12:194. |
| shared/09_Information_Architecture.md:103 | a | G-30, left as is. |
| shared/09_Information_Architecture.md:104 | b | Drifting and Seasons are later screens (phase 6 or after, outside the P0 release; engineering doc 28). IDs are assigned when that phase is planned. The prototype labels S-38 and S-39 (lines 3069-3070) are scaffolding (G-67) and clash with doc 09 S-38 and S-39. |
| shared/09_Information_Architecture.md:115 | c | Which screen carries "Card-paid bills count when the card is due". See Q9. |
| shared/09_Information_Architecture.md:116 | b | FX-28 has no Home-only limit (design doc 33 lines 53 and 166): no Left to spend anywhere with zero accounts. The Plan hero shows the same "Add an account" prompt as Home. |
| shared/09_Information_Architecture.md:120 | c | Drop or label the Regular bills and Spending limits rows in Settings. See Q7. Same question in doc 11:134. |
| shared/10_User_Flows.md:33 | c | Due day 29, 30 or 31 in a shorter month. See Q1. Same question in doc 11:83. |
| shared/10_User_Flows.md:49 | a | G-43, left as is. |
| shared/10_User_Flows.md:77 | c | Can a refund carry the purchase date itself. See Q3. |
| shared/10_User_Flows.md:172 | c | Category merge lists only 5 targets in the prototype (line 4122). FX-49 left it undecided. See Q10. |
| shared/11_Screen_Specification.md:83 | c | Due day 29 to 31. See Q1. |
| shared/11_Screen_Specification.md:84 | a | G-35, left as is. |
| shared/11_Screen_Specification.md:102 | c | Direct link to "Where it goes". See Q8. |
| shared/11_Screen_Specification.md:103 | a | G-30, left as is. |
| shared/11_Screen_Specification.md:104 | b | Drifting and Seasons are phase 6 or later screens (engineering doc 28). Their entries are written when that phase is planned. The hub rows follow doc 12 C-31 until then. |
| shared/11_Screen_Specification.md:134 | c | Drop or label the Regular bills and Spending limits rows. See Q7. |
| shared/11_Screen_Specification.md:135 | b | Deferred with loans (D-03c). Limitation row 3 shows only when loans return. The P0 list has seven rows. |
| shared/11_Screen_Specification.md:170 | c | Which word the user types to confirm Erase everything. See Q5. |
| shared/11_Screen_Specification.md:171 | b | Erase removes transactions, accounts, bills and limits only. Categories and preferences stay (prototype line 2523 copy; design doc 33 FX-10; design doc 30 P1-54). |
| shared/11_Screen_Specification.md:172 | b | A PDF is not masked: D-05d says never mask files, and the PDF follows it. This is the assistant's reading of "files". Confirm when PDF export is built (D-05d). |
| shared/11_Screen_Specification.md:173 | c | Does PDF export ship in the P0 release. See Q6. |
| shared/11_Screen_Specification.md:190 | a | G-41, left as is. |
| shared/11_Screen_Specification.md:193 | a | G-60, left as is. |
| shared/11_Screen_Specification.md:249 | b | Figures are "Money available" and "Spent this month", each with its own switch, both can be on (design doc 33 FX-12, prototype line 3976). It outranks design doc 30 P1-48. |
| shared/11_Screen_Specification.md:275 | c | Wording of screen 2 of "Turn on app lock". See Q15. |
| shared/11_Screen_Specification.md:283 | c | Maximum length of a category name. See Q17. |
| shared/11_Screen_Specification.md:291 | c | Second "Record this payment now" in one month: warn or do not link. See Q2. |
| shared/12_UI_Component_System.md:110 | b | Decided in design doc 32 Q-13 (hide the insight type). It stands until the owner revisits it. |
| shared/12_UI_Component_System.md:141 | b | Replace, not queue. D-02 gives Undo no timer, so a queue cannot advance. The prototype replaces the toast (lines 1984-1989). |
| shared/12_UI_Component_System.md:194 | c | Direct link to "Where it goes". See Q8. |
| shared/12_UI_Component_System.md:195 | a | G-30, left as is. |
| shared/12_UI_Component_System.md:208 | b | Same answer as doc 11:249: two independent figures, "Money available" and "Spent this month"; the user can show both, one or none (design doc 33 FX-12). |
| shared/12_UI_Component_System.md:237 | c | Wording of the revised-period flag and the monthly review note. See Q16. |
| shared/13_Design_System.md:31 | b | No report figure uses `figure-lg`. Report heroes use `hero` 36, stats use `stat` 19 (design doc 33 FX-24, D-12). `figure-lg` is the amount input only (prototype line 2860). |
| shared/13_Design_System.md:99 | c | Palette names and descriptions. See Q14. |
| shared/13_Design_System.md:100 | c | Does D-31 mean `#14171B` for all 8 palettes. See Q13. |
| shared/13_Design_System.md:153 | b | Not an owner question. The 16-pair audit is a build task (automated token audit in CI, doc 19 §13, D-04). Record the result in the build log. |
| shared/13_Design_System.md:170 | c | Sign on an owed-account balance row. See Q11. |
| shared/13_Design_System.md:171 | c | Sign on a Moved row when no account is in view. See Q12. |
| shared/13_Design_System.md:186 | a | G-60, left as is. |
| shared/18_States_Errors_Empty_States.md:121 | b | Payee merge is P1 (S-40). The prototype has no payee merge. Settle Undo when it is built. The existing text (not undoable, says so first) stands until then. |
| shared/19_Accessibility.md:16 | b | A plain notice closes after 5 seconds, as built (prototype line 1989; D-29). D-02 covers Undo only. A plain notice asks for no response. |

Judgment calls in class b that the owner may want to look at: engineering/17:18 (dropped the payee-before-note ranking under D-29), shared/09:116 (applied FX-28 to the Plan hero), shared/11:171 (categories and preferences stay), shared/19:16 (plain notices stay timed), shared/12:110 (Q-13 left as decided).

Four more OPEN lines sit in files outside `git diff --stat` and were not touched. All four are gaps (class a): doc 03 line 195 (G-41), doc 26 line 160 (G-41), doc 06 line 176 (G-38), doc 07 line 118 (G-38).

## 2. Owner questions (class c, deduplicated, most important first)

### A. Money and date rules

**Q1. A due day of 29, 30 or 31 in a shorter month.** (doc 10:33, doc 11:83)
- A. The last day of that month (31 becomes 30 June). Bills and card dues keep the day the user meant. The matching window then centres on that date.
- B. Always the 28th (what the prototype does, line 1768). Simple, but a day-31 bill counts on the 28th in every month.
- C. The 1st of the next month. Never early, but the due date moves into the next period.
- Changes: when a card due or bill counts in Left to spend and Promised (D-20), and which date the 7-day bill match uses.

**Q2. A second "Record this payment now" in the same month.** (doc 11:291, FX-18)
- A. Warn "already paid this month". The user can still save, and the row is not linked.
- B. Save with no warning, and do not link the second row.
- C. Hide the action once the bill is paid for the month.
- Changes: whether Promised can double count, and how many taps a real second payment costs.

**Q3. Can a refund carry the purchase date itself?** (doc 10:77)
- A. Yes. The allowed range is the purchase date up to today.
- B. No. The earliest date is the day after the purchase (strict reading of D-23 "after").
- Changes: same-day returns. Under B a refund cannot be dated on the purchase day, so a purchase returned the same day has no valid date (D-21 forbids tomorrow).

**Q4. Amount search: how digit match treats paise.** (engineering doc 17:17)
- Fact: D-25 says "340" finds 340.50. The prototype rounds the amount to whole rupees first (line 4350), so 340.50 becomes 341 and "340" does not find it. Commas are ignored in both.
- A. Round to the nearest rupee (prototype). Simple. The D-25 example is wrong for exactly .50.
- B. Drop the paise (340.50 matches "340"). The D-25 example holds.
- C. Match the whole rupees and the full text with paise ("34050" and "340.50" also find it).
- Changes: which rows a digit search returns, and test T-cases for search.

### B. Data and files

**Q5. Which word confirms Erase everything?** (doc 11:170)
- A. A fixed word such as "ERASE".
- B. The phrase "erase everything".
- C. The word "DELETE".
- Changes: only the confirmation field. The backup prompt and the disabled button stay as in P1-54.

**Q6. Does PDF export ship in the P0 release?** (doc 11:173)
- Fact: D-29 keeps the PDF sheets. Doc 01 F-42 says P2. Engineering doc 28 has no PDF task.
- A. Ship in P0. Adds a task (phase 7) and a PDF method that works offline.
- B. After the P0 release, with the Reports hub and Your data screen showing no PDF row until then.
- C. Cut it.
- Changes: phase 7 scope, and whether the Reports hub "Save a report as a PDF" button exists in the first build.

### C. Screens and navigation

**Q7. Settings rows "Regular bills" and "Spending limits".** (doc 09:120, doc 11:134)
- A. Drop them. Plan is the single home for both.
- B. Keep them and label them "Also in Plan".
- C. Keep them as the prototype does.
- Changes: the length of the Settings list and the number of ways to reach the same screens.

**Q8. Where does the direct link to "Where it goes" sit?** (doc 09:102, doc 11:102, doc 12:194)
- A. On Overview. Design doc 30 section 6 keeps the hub folded (no "Where it goes" card).
- B. On the Reports hub, as a small link outside the six rows.
- Changes: which screen needs the new element. Both meet the 3-tap Accept line.

**Q9. Where does the line "Card-paid bills count when the card is due" show?** (doc 09:115)
- A. On the Plan hub under "The maths" (the current spec text).
- B. In the Left to spend explanation panel (the prototype has a similar sentence there, line 2481).
- C. Both.
- Changes: where the user finds the D-20 rule. FX-07 says only "on screen".

**Q10. How many targets can a category merge list?** (doc 10:172, FX-49)
- A. All other categories of the same kind (the spec says "the user picks a target").
- B. Five (the prototype's `slice(0,5)`).
- Changes: whether a user with many categories can merge into any of them.

### D. Signs and colours

**Q11. Does an owed-account balance row show a sign?** (doc 13:170)
- Today: "owed" plus the amount, no sign (prototype line 3928). D-13 says every money row has a sign.
- A. Keep the word "owed" and no sign (a balance row is not a transaction).
- B. Show "owed" and a minus sign.
- Changes: account rows and Accounts totals. Doc 12 C-11 now says the word replaces the sign until you answer.

**Q12. Sign on a Moved row when no account is in view (all-accounts list).** (doc 13:171)
- A. No sign, an arrow icon and the word "Moved". An exception to D-13, but a move is not money in or out.
- B. Two lines: "−₹X from Bank" and "+₹X to Cash".
- C. Always the sign for the paying account (minus). The risk is that it looks like spending (VFIN-4).
- Changes: the transaction list row and the detail screen.

**Q13. Does D-31 mean `#14171B` for every dark palette?** (doc 13:100)
- A. No. Keep each palette's own dark tint (for example emerald `#0E1712`). D-31 then only means "no true black".
- B. Yes. All eight dark themes use `#14171B` as the page colour.
- Changes: the look of 7 dark palettes and the 16-pair contrast audit.

### E. Copy and limits

**Q14. Plain palette names and descriptions.** (doc 13:99)
- A. Name them by colour: Sage, Warm, Plum, Emerald, Gold on dark, Berry, Ink, Slate. No descriptions.
- B. Colour name plus a one-line look, for example "Sage: calm green-grey".
- C. The owner writes the names.
- Changes: the palette sheet copy only.

**Q15. Wording of screen 2 of "Turn on app lock".** (doc 11:275)
- Facts to cover: the app uses the phone's own unlock, keeps no PIN, cannot recover access, does not lock backups.
- A. Use a draft from the assistant, for the owner to approve.
- B. The owner writes it.
- Changes: one screen of copy.

**Q16. Wording of the revised-period flag and the monthly review note.** (doc 12:237)
- A. Draft from the assistant, for approval, for example "Revised: money came back after this month closed".
- B. The owner writes it.
- Changes: copy on the period header and the monthly review.

**Q17. Maximum length of a category name.** (doc 11:283)
- A. 24 characters (fits a list row at 360 dp and 200% text).
- B. 40 characters.
- C. No limit, with truncation in rows.
- Changes: the rename sheet check, and whether names can truncate in rows (doc 19 allows truncation only where harmless).

## 3. Leftovers fixed in this task

- Doc 09 §3 Settings and §2 inventory now show one "Your data" screen (S-27) with S-28 and S-29 as its parts, as doc 11 S-27 and D-29, Q-2, Q-10 require. IDs kept.
- Doc 12 C-10 now says amounts carry `+` or `−` (D-13). Doc 12 C-11 no longer says "never a minus sign"; the word "owed" replaces the sign until Q11 is answered.
- Doc 13 §9 now states FX-45 (totals exact, rows round for display; a ₹1 difference is expected with paise off). It did not contradict FX-45, it only lacked the rule.
- Not changed, for the record: doc 11 S-32 ("Every level sums exactly") and doc 08 line 88 describe exact sums in stored paise. With paise off, displayed rows can differ by ₹1 (FX-45). Add a cross-reference when those docs are next amended.
