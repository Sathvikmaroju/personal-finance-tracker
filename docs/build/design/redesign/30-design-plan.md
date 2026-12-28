# Redesign plan (Step 3): for owner approval

> Status 2026-12-28: **awaiting owner approval. No code has changed.** Sources: `10-design-audit.md` (UI/UX specialist), `20-frontend-a11y-review.md` (frontend and accessibility reviewer), and the main thread's own check of the mockups and the before screenshots.

## 1. Answer first

- The app's colour system is sound: every colour comes from tokens, and no text fails AA in any of the 16 palette and theme pairs (measured).
- The weak points are hierarchy and density, not decoration:
  - Home leaves about 60 % of a 412 x 915 screen empty and shows no recent transactions.
  - Transactions fits only 4 to 6 rows per screen.
  - Overview shows the same total three times.
  - The spending calendar is almost invisible: contrast 1.02 to 1.10 : 1.
- **Recommendation: Option R plus the grouped Home hero, built as a solid surface. No glass, no ambient light by default.** Why:
  - Every change that makes the money position clearer is structural, and both options carry those changes.
  - AA for 16 pairs caps the ambient glow at 6 % in light themes, so it is nearly invisible in light mode.
  - Users can reach only sage light today. The theme and palette setting does not exist yet: it is gap G-60, still undecided. So a dark-only glow would reach no user yet.

## 2. Audit findings (summary; detail in 10 and 20)

| Area | Finding | Evidence |
|---|---|---|
| Home | Large empty area; no recent list; label and date on two lines; tap target of the Spent card not obvious | `before/02-home-populated-412x915-light.png` |
| Transactions | One bordered card per day; 6 rows fit at 412, 4 at 360; filter row hides the active period after a filter | `before/03-*`, `before/17-*` |
| Overview, Where it goes | ₹28,508 three times; "Where it goes" repeats Overview's list; calendar 1.02-1.10 : 1 in all 16 pairs | `before/20-*`, `before/21-*` |
| Actions | The filled button means different things on different screens; two "selected" styles | audit §1, §A.19 |
| Layout defects | "All categories" cut off; "+" covers Save on New category; 11 identical "Merge into..." rows; "Somewhere else" has no total; onboarding step 2 empty box | audit §1 |
| Tokens | 27 spacing, 8 radius, 80 size, 74 font-weight values hard-coded; 28 % of spacing off the 8-pt grid; 9 font sizes | review §1, §3 (measured) |
| Contrast (non-text) | Input and chip borders about 1.25 : 1 and segmented selected chip 1.08 : 1 in all 16 pairs | review §4 (measured) |
| Accessibility | The typed amount lacks tabular numerals; 9 of 23 sheets do not return focus; errors rely on colour without a glyph; no keyboard avoidance anywhere | review §4, §5 (code read; device check needed) |
| Not reached | LinkedAmountSheet, QuickAccountSheet, ExplanationSheet, loading skeleton, reliability banners, RevisedChip, archived account, startup failure, payee filter | audit §0 |
| Do not exist | Budgets, limits, bills, savings, investments screens (Phase 5+ or later) | inventory |

## 3. Recommended direction and design system

- **Hierarchy:** one primary element per screen. Hierarchy comes from size, weight and spacing first; colour carries meaning only.
- **Home hero (grouped, solid):** one card holds three things:
  - the Money available figure, 40 dp;
  - "Spent this month" as a stat cell;
  - "You owe" as a stat cell.
  Phase 5's "Left to spend" becomes a stat cell in the same hero, so Phase 5 does not re-decide the layout. A "Recent" list of 4 or 5 rows sits below, with "See all".
- **Type scale (R):** these sizes, all money in tabular numerals:

  | Size (line) | Use |
  |---|---|
  | 40/48 | Display |
  | 36/44 | Hero figure |
  | 32/40 | Amount input, pinned by FX-24 |
  | 24/32 | Figure |
  | 20/28 | Title |
  | 15/24 | Body |
  | 13/20 | Caption |
  | 11/16 | Micro |

  `stat` 19 merges into 20 and `subtitle` 17 goes. That is 7 sizes plus the pinned one. Option N reaches 6 by amending D-12 and FX-24.
- **Spacing:** 4, 8, 12, 16, 24, 32, 48. The 12 stays as the one half-step, for row padding and the icon gap. The values 2, 20 and 40 go.
- **Radius:** 8, 12, 20 and full.
- **Elevation:** two levels.
  - Flat: a 1 dp border.
  - Raised: the FAB and sheets, with Android elevation about 4.
- **Colour roles:** mapped onto the existing prototype tokens; no new brand colour. Table in audit §D.1.
  - Chart bars use `acc600`.
  - The calendar gets a day number with an `acc600` mark sized by amount.
  - Input and chip borders and the selected chip rise to 3 : 1.
- **States:** one table for all interactive components (audit §D.5):
  - Pressed: a 4 % overlay.
  - Focused: a 2 dp ring.
  - Selected: `acc100` fill with `acc600` text, weight 600.
  - Disabled: 38 % opacity.
  - Error and warning: always carry a glyph.
- **Glass, if Option N:** translucent layers, no blur, no new package. Blur gains nothing on a still hero.
- **Ambient light, if Option N:** Home band only. At most 6 % in light themes and 10 % in dark themes, where text sits on it.

## 4. Screen-by-screen plan (by user value)

1. Home: grouped hero and Recent list; centred empty state.
2. Transactions:
   - one filter row with removable active-filter chips;
   - rows grouped in one surface per day, with a day total only when the day has 2 or more rows.
3. Transaction detail: Edit is the one primary action; the rest are secondary.
4. Overview: each total once; promote "Kept"; fix calendar contrast; bars `acc600`.
5. Where it goes: no duplicate list; a period label instead of the lone chip.
6. Category report: one line instead of the month chart below two months of data.
7. Add sheet and pickers: one selection style (fix AM/PM); stronger selected tile; icons in the category picker.
8. Accounts, Account detail, Somewhere else: add the missing total on Somewhere else; one "Add an account" style.
9. Category editor: one "Merge into..." row that opens a picker.
10. Onboarding: step titles; one primary action per step; fix the step-2 box.
11. Account editor: name field first; compact due-day picker.
12. Headers: one header style for tab roots and stacks.
13. Tokens: type, spacing and radius tokens in `code/src/app/theme/tokens.ts`. The existing theme is extended; there is no second system.
14. FAB: hide it on form screens and onboarding, or pad the screens so it never covers Save (owner decision, D-08).

Components touched (about 15): HomeScreen hero, SpentCard, TransactionRow (reused for Recent), EmptyState, FilterBar, FilterSheets, DayHeader, SpendCalendar, CategoryBar, MonthColumns, CategoryGrid, TimeSheet, CategoryPickerSheet, CategoryEditorScreen, MergeCategorySheet, OnboardingScreen, Fab, ScreenParts, StackHeader, Button usage, tokens.ts.

## 5. Accessibility and phone-size rules

- AA for all 16 pairs: text at least 4.5 : 1; borders, selected states and chart marks at least 3 : 1. Computed by a token test, not by eye.
- Touch targets at least 48 dp. Date cells are about 44.9 dp at 360 width (inferred) and must be fixed.
- Long figures: ₹12,34,56,789.00 must never wrap mid-number at a font scale up to 2x on a 360 dp phone. Use shrink-to-fit on hero figures, and test it.
- Focus returns to the opener after a sheet closes (9 sheets lack this).
- Sheets with fields avoid the keyboard (no keyboard avoidance exists now; check on a device).
- Error and warning states carry a glyph, not colour alone.

## 6. Technical limits and risks

1. **The Recent list on Home is new behaviour, not presentation only.** It reads the newest transactions through the existing transaction list query (likely the first page of `transactionQuery`; no contract change expected, to be confirmed). It adds work to the Home load. The perf gate (doc 21: Home in 150 ms at 10k rows) must stay green.
2. `tokens.test.ts` pins every colour, type size and radius to the prototype. Approved changes update that oracle on purpose; this is not loosening a test. Each changed pin is listed in the task log.
3. Copy: the mockup lines "You owe ₹7,258 on cards", "Today, 28 Dec" and the shorter comparison line differ from the prototype. Each copy change needs owner approval and a design doc 32 entry.
4. Web vs Android: everything was seen on web. Dark screenshots are simulated, because users cannot reach dark theme yet (G-60). Elevation, edge-to-edge status bar, font scaling and the keyboard need a phone check after the build.
5. Option N only: the ambient gradient uses `react-native-svg` (installed). The `radial-gradient` style parses in RN 0.88 source, but it is unverified at runtime on Android. Real blur needs `expo-blur`, a new package that needs approval, and the SDK 58 docs were not checked.
6. Step 5 of the brief, adjusted to this project:
   - "Lint": no linter exists, so the checks are `npm run check` (scans, typecheck, Jest, perf gate).
   - "Production build": `npx expo export --platform android`, a local bundle with no EAS build.
   - "Desktop layouts": replaced by phone sizes, per the owner's intake answer.

## 7. Implementation plan (after approval only)

- Branch `feat/app-build`, as always. Presentation only, plus the approved Recent list. No change to schema, service contracts, calculations or copy without approval. No new package without approval.
- Order:
  1. Tokens.
  2. Shared components: Button roles, selection style, PressOverlay, EmptyState, headers.
  3. Home.
  4. Transactions.
  5. Reports.
  6. Add flow.
  7. Accounts and settings.
  8. Onboarding.
- Each step is test-first (global rule F4 and F9):
  - Tests assert roles, rendered figures, states and handlers; never pixels or colours.
  - Contrast is asserted by computing ratios from the tokens.
- QA:
  - Before and after screenshots of every screen at 360 x 800 and 412 x 915, read by eye and disclosed as visual inspection.
  - `npm run check` and `npx expo-doctor`.
  - The Android export.
  - An Opus review.
  - A phone check list for you.
- Docs:
  - `DESIGN.md` at the repo root: the concise rulebook. Design doc 13 keeps the detail and gets an "Amended" line.
  - A pointer line in the project `.claude/CLAUDE.md` telling future phases to follow `DESIGN.md`.
  - Design doc 32 entries for each decision below.

## 8. Decisions for the owner

1. Direction: **R + grouped solid hero** (recommended), or N (glass and ambient light on Home; amends D-29 for the visual layer), or R as-is.
2. Recent list on Home (departs from the prototype; adds a Home read): yes or no.
3. Type scale: R (merge 19 into 20; 7 sizes + the pinned 32) or N (6 sizes; amends D-12 and FX-24).
4. FAB on form screens and onboarding: hide it, or keep it with padding (D-08 says every screen).
5. Colours: Merge confirm in accent or critical; field errors in `att` (prototype) or `crit` (doc 13).
6. Copy changes in the mockups: approve, or keep the prototype wording.
