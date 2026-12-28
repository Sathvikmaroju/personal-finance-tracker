# 10 — Design audit and design direction (Subagent 1, UI/UX)

Date: 2026-12-28. Branch `feat/app-build`. Scope: Steps 1 and 2 of `00-owner-brief.md`. No app code changed.

Evidence: 102 screenshots in `docs/build/design/redesign/before/`, 9 mockup screenshots and one static mock in `docs/build/design/redesign/mockups/`. Every finding below cites a screenshot. Claim labels: **[Certain]** = seen in a screenshot, a file or a computed number; **[Likely]** = strong inference; **[Guessing]** = not verified.

## 0. How the audit ran, and its limits

- **Server.** Nothing listened on port 8082 when the audit started. I started `npx expo start --web --port 8082 --offline` from `code/` (background task; it is still running). No package was installed.
- **Data.** Fresh web storage. I entered one month through the UI only: 3 accounts (HDFC Salary bank ₹52,000, Cash ₹3,500, ICICI Card owed ₹4,200, due day 20), salary ₹85,000 (1 Dec), rent ₹18,000, groceries ₹1,240 and ₹2,860, Amazon ₹3,499 on the card, Swiggy ₹899 on the card, Udupi Cafe ₹640 cash, auto ₹220, BESCOM ₹1,150, two Moved entries (₹5,000 to Cash, ₹4,200 card payment), and ₹10,000 to "Somewhere else" (Mutual fund). The figures on screen matched hand arithmetic (available ₹1,15,050 before the untracked move, owed ₹7,258, spent ₹28,508). [Certain]
- **Dark theme is simulated.** The build has no theme or palette control (G-60 is undecided; `App.tsx` reads `preferences.theme`, which has no setter). I recoloured the rendered page by swapping every sage-light token value for its sage-dark value (`.playwright-mcp/darkify.js`, gitignored). Files with this method end in `-dark-sim.png`. Two known artefacts: sheet scrims render light (the real `BottomSheet` uses `n0` in dark, so the real scrim is dark), and `#FFFFFF` is ambiguous (`surface` vs `onAccent`); I mapped backgrounds to `surface` and text to `onAccent`. [Certain]
- **Users cannot reach 15 of the 16 palette/theme pairs today.** Settings shows no Preferences (`05-settings-412x915-light.png`). D-04 says the switcher "stays in Preferences". This is a product gap, not a style issue. [Certain]
- **Web-only noise, not fixed and not counted:** `AccessibilityInfo.sendAccessibilityEvent is not a function` on every sheet open, and unknown-prop warnings (`accessibilityElementsHidden`, `importantForAccessibility`). Every heading renders as `h1` on web; Android TalkBack has no heading levels, so this is a web artefact. [Likely]
- **Not reached:** `LinkedAmountSheet`, `QuickAccountSheet`, `ExplanationSheet` (no "?" on Home; Overview panels not tapped), `LoadingSkeleton` (web loads in under 1 s; only "Opening the database…" was caught), `Banner` reliability states (G-40 held, render nothing), `RevisedChip`, archived-account state, the startup failure screen, payee filter sheet. No budgets, limits, bills, savings or investments screens exist (Phase 5 has no screens). "Somewhere else" is the only savings-like screen.

## 1. Top findings (ordered by user value)

1. **Home answers one question and wastes 60 % of the screen.** It shows Money available, the Owed line and one "Spent this month" card, then empty space down to the tab bar at 412 × 915 (`02-home-populated-412x915-light.png`). No recent activity is visible anywhere on Home. The hero is a button to Accounts but has no visual affordance. [Certain]
2. **Transaction lists are low density and visually noisy.** Each day is its own bordered card, so a one-entry day draws a card, a day header and a day total equal to the row amount. Only 6 rows fit at 412 × 915 and 4 at 360 × 800 (`03-transactions-populated-412x915-light.png`, `03-transactions-populated-360x800-light.png`). Account detail already uses one grouped surface for the same rows (`31-account-detail-bank-412x915-light.png`), so the two list styles disagree. [Certain]
3. **Reports repeat the same figure and the same list.** Overview shows ₹28,508 three times (hero, "Money spent" row, the must-pay group total) and "Where it goes" repeats Overview's full category list (`20-report-overview-412x915-light.png`, `21-report-where-it-goes-412x915-light.png`). The daily heat calendar uses `acc100` cells on `sunken`: contrast 1.02-1.10 : 1 in all 16 pairs, so spending days are nearly invisible (`20-report-overview-scrolled-412x915-light.png`). [Certain: computed from `tokens.ts`]
4. **Action hierarchy is inconsistent.** The filled primary button changes meaning per screen: "Mark money came back" on a Spent detail, "Edit" on a Moved detail (`14-transaction-detail-spent-card-412x915-light.png`, `14-transaction-detail-moved-412x915-light.png`); "Add an account" is filled in Account set-up but outlined in Accounts (`40-…`, `30-…`); onboarding step 3 shows two filled buttons (`11-toast-saved-undo-412x915-light.png`). Selection has two styles: `acc100` tint (chips, tiles) and solid `acc600` (AM/PM in `12-time-sheet-412x915-light.png`). [Certain]
5. **Layout defects that cost trust.** The Transactions "All categories" button is cut off by the screen edge at both widths (`03-…-412x915-light.png`); after a filter is applied the chip rail scrolls to its end and hides the active period (`03-transactions-filtered-account-412x915-light.png`); the FAB covers the Save button of "New category" and the last row amounts (`45-category-editor-new-412x915-light.png`, `03-…-412x915-light.png`); the category editor lists 11 identical "Merge into X / Moves all 2 transactions" rows (`42-category-editor-bottom-412x915-light.png`); onboarding step 2 shows an empty white box (`01-onboarding-step2-412x915-light.png`). [Certain on web; Android not checked]

## A. Per-screen audit

Format per screen: **1** most important thing · **2** what competes · **3** promote · **4** reduce or remove · **5** components to redesign · **6** accessibility and responsive issues. "Seen" = in the screenshot. "Inferred" = from code or docs.

### A.1 Startup — `00-startup-opening-database-412x915-light.png`
1 The app is opening. 2 Nothing. 3 –. 4 The bare header "Personal Finance Tracker" and the default white `#fff` (seen; `App.tsx` uses a literal `#fff`, so dark users get a white flash: inferred). 5 Startup view: use `bg` and the Home skeleton shape. 6 White flash in dark theme. [Likely]

### A.2 Onboarding, 3 steps — `01-onboarding-*`
1 "Add what you have now; you can skip." 2 The FAB "+" (visible over onboarding), the Settings tab shown as active, a Back arrow on first launch. 3 The step title (there is none; only body text sits under the progress bar). 4 Remove the FAB on onboarding; on step 3 keep one filled button ("Record something now") and make "Done" secondary. 5 Step header (title + step count), button group, step-2 bills placeholder (an empty white box today: Phase 5 content missing). 6 "Add another account" shows when no account exists (copy says "another"). Progress bar has no visible step label (it has an accessible "Step 1 of 3"). [Certain]

### A.3 Home (dashboard) — `02-home-empty-…`, `02-home-onetxn-…`, `02-home-populated-412x915-light.png`, `-360x800-light`, `-dark-sim`
1 Money available (₹1,15,050). 2 Little competes; the problem is absence. The date line "28 Dec · Dec 2026" repeats the month. 3 Recent transactions (none today), a visible tap affordance on the hero, the Phase 5 "Left to spend" slot. 4 Merge the label and date into one line; remove the long comparison sentence from the card ("Keep recording — a comparison with last month starts after 2 more complete months of recording" is 2 lines of caption under a 24 dp figure). 5 Hero block, `SpentCard`, a new "Recent" grouped list (departs from the prototype: the prototype Home, lines 102-170, has no recent list). 6 No top safe-area spacing; the label sits 16 dp under the status bar. The prototype's "?" explain button (line 108) is not built. Empty state is a lone card at the top with 75 % empty screen (`02-home-empty-…`). [Certain]

### A.4 Accounts — `30-accounts-*`, `30-accounts-hide-all-on-412x915-light.png`
1 Total available and which account holds it. 2 "Hide all" switch in the header has the same weight as the title. 3 Per-account balances (already good). 4 The explanatory sentence under the hero could shrink to one line. 5 `AccountRow` sub "Bank account · never checked" wraps to 2 lines at 360 (`30-accounts-360x800-light.png`). 6 Masked rows render `₹•••••` correctly; the "What you owe" section total stays visible while the row is masked (by design, D-05). FAB overlaps "Add an account" at 360. [Certain]

### A.5 Account detail — `31-account-detail-bank-*`, `31-account-detail-card-412x915-light.png`
1 This account's balance. 2 A full-width filled "Check this balance" button directly under the hero competes with the figure. 3 Recent activity (already a grouped list: the best list pattern in the app). 4 Demote "Check this balance" to a secondary or text button; "See all in Transactions" and "Archive or rename" stack as two full-width outlined buttons. 5 Account hero, action row. 6 A Moved row into the card shows `+₹4,200` in `pos` green, the same as income (D-13 sign rule is met; the green reads as "income"). [Certain]

### A.6 Account editor, new and edit — `06-account-editor-*`, `33-account-editor-edit-*`
1 Name and starting balance. 2 Kind and type lists take the whole first screen; the name field is below the fold (`06-account-editor-new-empty-412x915-light.png`). 3 Name and balance fields. 4 Due-day grid: 31 buttons in 7 rows take ~380 dp (`06-account-editor-card-dueday-…`); a compact stepper or a picker sheet would save a screen. 5 `DueDayPicker`, `OptionList` used as kind/type selectors, form section order. 6 Disabled Save explains itself ("Choose the day the card bill is due"): good. Archive warning uses `attBg` correctly. FAB overlaps the bottom of the form. [Certain]

### A.7 "Somewhere else" (savings-like) — `34-outside-screen-*`, `35-outside-put-sheet-…`, `36-outside-label-sheet-…`
1 How much was put somewhere untracked (₹10,000). 2 –. 3 The total: the screen label "Put in, somewhere untracked" has **no figure under it**; the total only appears as a section aside "₹10,000 put in" (`34-outside-screen-populated-412x915-light.png`). 4 –. 5 Hero block (reuse the account hero), empty state. 6 – [Certain]

### A.8 Balance check — `32-balance-check-sheet-*`, `46-balance-check-chooser-sheet-…`
1 The difference ("₹560 less than expected"). 2 Two full-width buttons of similar size. 3 The difference figure (it is 15/600 body text today, smaller than both balances above it). 4 –. 5 Result panel: show the difference as a figure. 6 Good use of `attBg`. [Certain]

### A.9 Add flow: add sheet, pickers, date and time — `10-addsheet-*`, `12-*`, `13-*`, `18-*`, `19-*`
1 The amount and the category. 2 The keypad (45 % of the sheet) is correct to dominate; "More: payee, note, date, time" is a link-styled line with weak affordance. 3 The selected category tile (only a faint `acc100` fill + border). 4 –. 5 `CategoryGrid` selected state, `TimeSheet` AM/PM (solid fill selection style, unlike every other selection), category picker rows (no icons, while the grid has icons). 6 Fits 360 × 800 with no scroll (`10-addsheet-spent-empty-360x800-light.png`). Stacked sheets work (`12-date-sheet-…`). Payee suggestions show "More Supermarket" for a Received entry (seen; suggestion scope is logic, not style). "Icon" label is sentence case here but "ICON" caps in the category editor. [Certain]

### A.10 Transactions — `03-transactions-*`, `17-filter-*`
1 What happened this month, newest first, with the month totals. 2 The filter area takes 190-245 dp before the first row (search, a cut-off category button, an 11-chip rail, the summary line). 3 The summary line ("11 transactions · ₹28,508 spent · ₹85,000 in") is 13 dp caption; it is the screen's key figure. 4 One card per day; day totals that equal the only row; Moved rows that repeat "HDFC Salary → ICICI Card" in title and sub. 5 `FilterBar` (one row: search + a single "Filters" button with a count, active filters as removable chips), `DayHeader`, `TransactionRow` grouping (one surface per day, or one continuous list with sticky day headers). 6 "All categories" clipped at both widths; chip rail loses the active period after a selection; the FAB hides the amount of the last visible row at rest. The filter chips expose no selected state in the web accessibility tree (verify on Android: Subagent 2). [Certain on web]

### A.11 Transaction detail, delete, money back — `14-*`, `15-confirm-delete-sheet-…`, `16-money-back-sheet-…`, `10-addsheet-edit-mode-…`
1 The amount and what it was. 2 Four stacked full-width buttons; the first is filled and changes per kind. 3 Edit as the one consistent primary. 4 "Kind: Flexible" row label is opaque; "Duplicate to today" and "Mark money came back" could sit in an overflow or secondary row. 5 Detail action group, `ConfirmSheet` (good: destructive fill + "Keep it"). 6 Merge confirm uses an accent fill (`44-merge-category-sheet-…`) while doc 13 §8 lists Merge with `on-crit` on `critical`. [Certain; prototype not checked for Merge colour]

### A.12 Reports hub — `04-reports-hub-*`
1 Which report to open. 2 The blue "Reports fill in as you record" info banner is the most prominent element. 3 The one report row (Overview with ₹28,508). 4 The section header "REPORTS" under the screen title "Reports". 5 Banner weight, hub row (could show the month figure as a 24 dp figure). 6 – [Certain]

### A.13 Overview — `20-report-overview-*`, `25-report-day-tap-…`, `26-report-calendar-table-…`
1 Spent so far this month. 2 The same total three times; the long comparison sentence (3 lines at 360). 3 Kept (+₹56,492, 66 %): today a row, arguably the second answer. 4 The repeated totals; the "These lines add up to it" row. 5 `SpendCalendar` (contrast), `CategoryBar`, `MonthColumns`. 6 Heat contrast 1.02-1.10 : 1 (all pairs); category bar `acc500` on `sunken` track is below 3 : 1 in 3 pairs (warm light 2.87, sophisticated dark 2.90, midnight light 2.77); the calendar card insets 12 dp while every other card insets 16 (seen: card edge at x = 12). [Certain]

### A.14 Where it goes — `21-report-where-it-goes-*`
1 The top three categories take 90 %. 2 A lone "This month" chip that looks like a button with no siblings; a chevron beside "90 %". 3 The three named categories. 4 The duplicate full category list and the duplicate must-pay group. 5 Hero (percentage + names), period control. 6 – [Certain]

### A.15 Must-pay / Flexible — `22-report-split-mustpay-…`
1 ₹23,250 is must-pay. 2 –. 3 –. 4 –. 5 Reuses `CategoryBar`: fine. 6 Bars carry no colour difference from Flexible; good. [Certain]

### A.16 Category report — `23-report-category-home-rent-*`
1 ₹18,000 on Home & Rent this month. 2 A one-month bar chart that fills the full card width (one bar, label "Dec"): it says nothing yet. 3 The transactions behind the figure. 4 Hide the chart until two months exist; show one line of copy instead. 5 `MonthColumns` empty state. 6 – [Certain]

### A.17 Drill list — `24-report-drill-list-received-…`
1 The entries behind a figure. 2 –. 3 The total line (bold, good). 4 –. 5 Day header style differs from Transactions (no day total). 6 – [Certain]

### A.18 Settings, Account set-up, Categories, Category editor, About, Limitations — `05-*`, `40-*`, `41-*`, `42-*`, `43-*`, `44-*`, `45-*`, `47-*`, `48-*`
1 Settings: where to change things. Category editor: name, must-pay, icon. 2 Category editor: 11 merge rows push Delete to the bottom. 3 Preferences (absent). 4 Merge rows → one "Merge into…" row that opens a picker; "Add an account" filled in Account set-up (outlined elsewhere). 5 `RowGroup`, `IconGrid`, merge entry, `RenameCategorySheet` (duplicate-name error shows in `att` with "!", `43-…-duplicate-error-…`: consistent with the prototype's warning mark, inconsistent with doc 13 §7 "Error: critical"). 6 FAB over the New-category Save. About and Limitations are clean. [Certain]

### A.19 Cross-cutting: toast, sheets, tab bar, headers
- Toast (`11-toast-saved-undo-…`, `34-outside-screen-populated-…`): `n900` surface, white text, "Undo" in `toastAction`; sits above the FAB (BD-67). Good. [Certain]
- Sheets: 20 dp top radius, 42 % scrim, title + "×". Consistent. [Certain]
- Tab bar: 4 tabs, 36 × 26 active pill. Phase 5 adds a fifth tab "Plan" (BD-35): labels at 360 dp must still fit. [Inferred]
- Tab-root screens (Transactions, Reports, Settings) put the 20 dp title right under the status bar with no top inset, while stack screens have a 56 dp header with Back. The two header styles look unrelated. [Certain]
- Section headers: uppercase 13/600 in most places, sentence case in the category picker ("Spending") and the create-category sheet ("Icon"). [Certain]

## B. The requested concepts, one by one

Render-cost notes assume a mid-range Android phone. RN on Android draws with the platform view system; every translucent layer adds overdraw, and real blur re-samples the pixels behind it every frame it is on screen.

| Concept | Fit for an Android phone app | Render cost | Risk across 8 palettes × light/dark (AA) |
|---|---|---|---|
| **Hierarchy: one primary element per screen, size/weight/space before colour** | Strong fit. Most screens already have one hero figure; the failures are repeated figures (Overview) and competing filled buttons (detail screens). | None. | None; it reduces colour use. |
| **8-pt grid (4 for tight)** | Fits. The current scale (`space` in `tokens.ts`) is a 4-pt scale with 2, 12, 20, 40 steps. 12 is used everywhere (row padding, gaps). Strict 8-pt makes rows taller (64 → 72) unless rows use fixed min-heights. | None. | None. |
| **Type scale of 5-6 sizes, tabular numerals** | Fits. Today 11 tokens exist (`typeTokens`: 40, 36, 32, 24, 20, 19, 17, 15, 15, 13, 11). D-12 pins 36 and 19; FX-24 pins 32 for the amount input. Reaching 6 sizes needs an owner decision that amends D-12 and FX-24. System font (Roboto) keeps the APK small. `fontVariant: ['tabular-nums']` works on Android with Roboto. [Likely] | None. | None if `n500` stays the floor for small text (4.97 : 1 minimum on `bg`, computed). |
| **Full-bleed hero, Home only** | Fits if "full-bleed" means the hero band reaches the screen edges and the status bar (edge-to-edge). The hero must leave at least 4 recent rows visible at 412 × 915 and 3 at 360 × 800 (the mockups do: `home-option-N-412x915-…`, `-360x800-…`). | Low: one extra view. | Status-bar icons must contrast with the band top in all 16 pairs. |
| **Layered glass, max two layers** | Partial fit. On a static hero there is nothing moving behind the glass, so blur has nothing to blur: a translucent fill looks the same (see §E). Overlays (sheets) already have a scrim; glass behind a 42 % scrim is invisible. One glass layer (the hero card) is enough; a second layer has no honest job. | Translucent fill: +1 overdraw in the hero area only. Real blur: a full re-sample per frame while visible; worst during the 250 ms sheet animation. | Text on 72 % `surface` over the ambient light passes: `n500` ≥ 4.82 : 1 and `n600` ≥ 5.60 : 1 in all 16 pairs (computed). The glass card does not separate from the page by fill alone (1.00-1.12 : 1), so it needs its 1 dp `border`. |
| **Ambient light: static radial gradients, background only** | Fits as decoration, but AA caps it hard. Text placed directly on the ambient light keeps `n500` ≥ 4.5 : 1 only if the accent glow stays ≤ 6 % opacity in light themes and ≤ 10 % in dark themes (limiting pairs: slate light, ink dark). At 6 % the glow is barely visible in light mode (`home-option-N-412x915-sage-light.png`); in dark it reads (`home-option-N-412x915-sage-dark.png`, `-midnight-dark.png`). If all text sits inside the glass card, the glow can rise to 10 % light / 22 % dark. | Draw once with `react-native-svg` `RadialGradient` (already a dependency, 15.16.0) behind the hero; no animation; no re-render on scroll. Cost: one static layer. Native RN radial gradients: not verified for RN 0.88. [Guessing] | Ink light has a near-black accent and ink dark a light-grey accent: the glow is grey, not coloured. Midnight's gold glow looks warm, not "light". Each palette needs a visual check. |

## C. Two options

Both options share every structural fix in §F (recent list on Home, list density, report de-duplication, one primary action, one selection style, filter bar, merge picker, chart contrast). They differ only in visual language.

| | **Option R — refine within the prototype** | **Option N — new direction** |
|---|---|---|
| Authority | D-29 stays: the prototype decides the look. Departures limited to the fixes in §F. | The owner amends D-29 for the visual layer (doc 32 entry). Prototype keeps deciding copy and behaviour. |
| Home hero | Prototype order: label + date, 40 dp figure, Owed line, Spent card, then (new) Recent list. Mockup: `home-option-R-412x915-sage-light.png`. | Full-bleed band with static ambient light; one translucent hero card holding the label, the 40 dp figure and two stat cells (Spent this month, You owe). Recent list below on a solid surface. Mockup: `home-option-N-412x915-sage-light.png`. |
| Surfaces | Flat cards with 1 dp border; two elevations (doc 13 §4). | Same, plus one "hero glass" surface on Home only. |
| Glass | None. | One layer, translucent, no blur (§E). |
| Ambient light | None. | Home only; ≤ 6 % light / ≤ 10 % dark where text sits on it. |
| Type sizes | 7 + 1 pinned (see §D). | 6. |
| New dependency | None. | None (uses `react-native-svg`). |
| Change size | Tokens + ~15 components. | Same + hero component + ambient layer + 16-pair visual pass of the hero. |

**Recommendation: Option R, with Option N's Home hero layout built as a solid surface.** [Likely the better trade]

Why:
- The owner's first goal is "understandable within seconds". Every change that serves that goal is structural and sits in both options.
- The two visual effects that define N are capped by AA. In light themes (the default, sage light) the permitted glow is nearly invisible, and glass over a static glow is visually a tinted card. N spends a design-authority change and a 16-pair test burden on an effect most users will not see in light mode.
- N's best idea is the grouped hero: the figure plus its two companions in one surface. That idea needs no glass. It also gives Phase 5's "Left to spend" a home as a stat cell instead of a third stacked card.

I disagree with adopting glass and ambient light as defaults because, under the 16-pair AA rule, they are invisible in light themes and need an owner amendment of D-29. Here's what I'd do instead: ship Option R plus the grouped hero, and add the ambient glow as a dark-theme-only flourish later if the owner still wants it. The risk in adopting N is a visible theme split (rich in dark, flat in light) and a hero that the owner judges against the dark mockup but uses in light mode.

## D. Proposed design system

Colour roles map onto existing prototype tokens only. No new brand colour.

### D.1 Semantic colour roles (both options)

| Role | Token | Rule |
|---|---|---|
| text.primary | `n900` | Figures, titles, row titles |
| text.body | `n800` | Body copy, Owed line |
| text.secondary | `n600` | Labels, row subs |
| text.meta | `n500` | Smallest text floor (≥ 4.54 : 1 on `sunken`, computed). Never `n400` for text |
| decoration | `n400` | Chevrons, dividers only (2.55 : 1 in sage light: decorative only) |
| surface.page | `bg` | Screen background |
| surface.card | `surface` + 1 dp `border` | Cards, row groups |
| surface.sunken | `sunken` | Inputs, icon wells, keypad operators, chart tracks |
| surface.inverse | `n900` with `n0` text | Toast |
| surface.hero (N) | `surface` at 72 % + 1 dp `border` at 80 % + 1 dp inner top highlight `n0` at 60 % | Home hero only |
| ambient (N) | `acc500` radial, 6 % / 10 % (light / dark) where text sits on it | Home band only |
| scrim | `n900` light / `n0` dark at 42 % | Unchanged |
| action.primary | `acc600` fill, `onAccent` text | One per screen |
| action.secondary | `surface` + `border`, `n900` text | |
| action.text | `acc600` text, no fill | Inline links ("See all") |
| action.destructive | `crit` fill, `onCrit` text | Delete, Erase; decide Merge (A.11) |
| selection | `acc100` fill, `acc600` text, weight 600 | One style everywhere (replace the solid AM/PM style) |
| money.in | `pos` + "+" | D-13 |
| money.out | `n900` + "−" | |
| money.moved | `n600`, no colour, arrow glyph | BD-12 |
| money.owed | `n800` + the word "owed" | BD-11 |
| status.warning / error / info | `att`/`attBg`, `crit`/`critBg`, `info`/`infoBg` | Doc 13 §7 |
| chart.bar | `acc600` on `sunken` track | Fixes the 3 pairs below 3 : 1 with `acc500` (`acc600` vs `sunken`: no pair below 3 : 1, computed) |
| chart.heat | Day number + an `acc600` dot or bar sized by amount; `acc100` fill as a decorative extra | Fixes 1.02-1.10 : 1 |

### D.2 Type scale

| Role | Option R (size/line, weight) | Option N |
|---|---|---|
| Display (Home hero; N: also amount input) | 40/48, 600 | 40/48, 600 |
| Hero figure (screen heroes, detail amount) | 36/44, 600 (D-12) | 28/36, 600 (amends D-12) |
| Amount input | 32/40, 600 (FX-24, pinned exception) | uses Display 40 (amends FX-24) |
| Figure (card figures, balances, stat cells) | 24/32, 600 | — (uses Title) |
| Title (screen and sheet titles; N: card figures, stats) | 20/28, 600; `stat` 19 merged into 20 (amends D-12) | 20/28, 600 |
| Body (rows, fields, buttons) | 15/24; 400 body, 500 row title, 600 amounts and buttons | same |
| Caption (labels, subs, section headers 600 caps +0.04 em) | 13/20 (was 13/18) | same |
| Micro (tab labels, weekday letters, axis labels only) | 11/16 | same |
| Count | 7 + 1 pinned | 6 |

All money uses `fontVariant: ['tabular-nums']`. `subtitle` 17 is removed in both: card titles use Body 600, section headers use Caption caps.

### D.3 Spacing, radius, elevation

| | Option R | Option N |
|---|---|---|
| Spacing scale | 4, 8, 12, 16, 24, 32, 48 (12 kept as the one half-step: row vertical padding and icon gap). Remove 2, 20, 40. | 4, 8, 16, 24, 32, 48, 64 (strict) |
| Screen padding / card padding | 16 / 16 | 16 / 16 |
| Section gap | 24 | 32 between major blocks, 16 inside |
| List row | min 64, padding 12 × 16, icon well 36 | min 64, padding 8 × 16, icon well 40 |
| Radius | sm 8 (badges, toast), md 12 (cards, inputs, buttons), lg 20 (sheet top), full | sm 8, md 16, lg 24 (hero, sheet top), full |
| Elevation | flat (border) · raised (FAB, sheet: Android `elevation` ≈ 4, shadow 8 % ) | flat · glass (hero; no shadow) · raised |

### D.4 Surface hierarchy

Page (`bg`) → [N: ambient band → hero glass] → card (`surface`) → sunken (`sunken`) → raised (FAB, sheet) → inverse (toast). Never place glass or ambient behind lists, forms or sheets.

### D.5 Component states (one table for every interactive component)

| State | Treatment |
|---|---|
| Default | As role |
| Pressed | 4 % `n900` overlay (`PressOverlay`), 80-150 ms |
| Focused | 2 dp `acc600` ring |
| Selected | `acc100` + `acc600` + weight 600 (never colour alone) |
| Disabled | 38 % opacity, reason in the label (already done for Save) |
| Error | `critBg` + `crit` + glyph; decide whether field errors stay `att` (prototype) or move to `crit` (doc 13) |
| Warning | `attBg` + `att` + glyph |
| Loading | `sunken` skeleton in the final layout shape |
| Empty | Card with one line and one primary button; centred in the free space, not pinned to the top |

## E. Glass: real blur vs translucent layers

| | (1) Real blur: `expo-blur` | (2) Translucent fill, no blur |
|---|---|---|
| Dependency | New native package; owner approval needed | None |
| Android behaviour | Historically Android needs an experimental blur method and is slower than iOS; I could not check the SDK 58 docs offline. [Guessing: verify before any decision] | Plain alpha blending; identical on every device |
| Visual result on Home hero | The hero sits over a static gradient and nothing scrolls behind it. Blurring a smooth gradient changes almost nothing. | Same look |
| Visual result on sheets | Sheets already dim the screen with a 42 % scrim; blur under a scrim adds little and runs during the 250 ms animation | Not used on sheets |
| Cost | Re-samples the pixels behind it every frame it is on screen | +1 overdraw in the hero area only |
| Contrast control | Depends on what is behind the glass at that moment | Fixed: computed per pair (n500 ≥ 4.82 : 1) |
| Tests | Harder: native view, often mocked in Jest | Ordinary `View` with a colour |

**Recommendation: (2) translucent, no blur.** Blur only earns its cost when content moves behind glass, and the brief forbids glass behind lists and forms. [Likely]

## F. Screen-by-screen redesign plan and component list (by user value)

| # | Screen / area | Change | Components | R / N difference |
|---|---|---|---|---|
| 1 | Home | Grouped hero (figure + Spent this month + You owe as stat cells; Phase 5 "Left to spend" becomes a stat cell); visible tap affordance; label + date on one line; "Recent" grouped list of 4-5 rows with "See all"; empty state centred | `HomeScreen` hero, `SpentCard` → stat cell, new Recent section reusing `TransactionRow`, `EmptyState` | N adds ambient band and translucent hero |
| 2 | Transactions | One filter row (search + "Filters (n)"), active filters as removable chips under it, summary line as a 15/600 line; rows grouped in one surface per day, day total only when a day has 2+ rows; Moved sub without the repeated route | `FilterBar`, `FilterSheets`, `DayHeader`, `TransactionRow` | N uses 40 dp icon wells, md 16 |
| 3 | Transaction detail | Edit is always the primary; other actions secondary in one row or an overflow; plain-language "Kind" label | detail action group, `Button` | none |
| 4 | Overview | Show each total once; promote "Kept"; fix heat contrast; calendar inset 16; bars `acc600` | `SpendCalendar`, `CategoryBar`, `RowGroup` | none |
| 5 | Where it goes | Hero names the three categories; remove the duplicate lists; replace the lone chip with a period label | `WhereItGoesScreen` parts | none |
| 6 | Category report | Hide the month chart below two months; show one line instead | `MonthColumns` | none |
| 7 | Add sheet | Stronger selected tile; one selection style (fix AM/PM); icons in the category picker; "More" as a row with chevron | `CategoryGrid`, `TimeSheet`, `CategoryPickerSheet` | N radius 16 |
| 8 | Account detail / Accounts / Somewhere else | Secondary "Check this balance"; add the missing hero figure on "Somewhere else"; one "Add an account" style | `AccountDetailScreen`, `OutsideScreen`, `Button` usage | none |
| 9 | Category editor | One "Merge into…" row opening a picker sheet; section header case unified | `CategoryEditorScreen`, `MergeCategorySheet`, `ScreenParts` | none |
| 10 | Onboarding | Step title; no FAB; one primary per step; fix step-2 empty box and "another" copy (copy change needs owner OK) | `OnboardingScreen`, `Fab` visibility | none |
| 11 | Account editor | Name field first; compact due-day picker | `AccountEditorScreen`, `DueDayPicker` | none |
| 12 | Tab-root headers | One header style with a top inset for tab roots and stacks | `ScreenParts`, `StackHeader` | none |
| 13 | Tokens | Type, spacing, radius tokens per §D; remove unused steps | `theme/tokens.ts` | as §D |
| 14 | FAB | Hide on form screens and onboarding, or add bottom padding so it never covers Save (D-08 says "every screen": owner decision) | `Fab`, screen padding | none |

## G. Mockups

Produced. One static, self-contained HTML file (`mockups/home-mock.html`, no external requests) uses the prototype's 16 palette blocks unchanged and the figures entered above. Parameters: `?opt=R|N&theme=light|dark&palette=…`.

| File | Shows |
|---|---|
| `mockups/home-option-R-412x915-sage-light.png`, `-sage-dark.png`, `home-option-R-360x800-sage-light.png` | Option R Home: prototype order + Recent list; 4 rows visible at 412 |
| `mockups/home-option-N-412x915-sage-light.png`, `-sage-dark.png`, `home-option-N-360x800-sage-light.png` | Option N Home: grouped translucent hero over ambient light; 5 rows visible at 412 and 360 |
| `mockups/home-option-N-412x915-ink-light.png`, `-midnight-dark.png`, `-warm-light.png` | N across palettes: the glow is grey in ink, warm-gold in midnight, near-invisible in light |

Copy in the mockups that differs from the build ("Today, 28 Dec", "You owe ₹7,258 on cards", "Comparisons start after 2 more full months.", the Moved row subs) is a proposal. UI copy comes from the prototype, so each change needs owner approval.

What I saw in the mockups: in light themes Option N reads almost the same as R with a grouped hero; the ambient glow shows only in dark. The grouped hero lets 5 recent rows fit at 360 × 800. [Certain: seen]

## H. Owner decisions this audit needs

1. Design authority: Option R (D-29 stays) or Option N (amend D-29 for the visual layer).
2. A "Recent" list on Home departs from the prototype in both options. Approve or reject.
3. Type scale: merge `stat` 19 into 20 (amends D-12) for R; for N also 36 → 28 and the 32 amount input → 40 (amends D-12, FX-24).
4. FAB on form screens and onboarding (D-08 says every screen).
5. Merge confirm colour (accent vs critical) and field-error colour (`att` vs `crit`).
6. Preferences screen (theme and palette) is missing; G-60 blocks it. Until it exists, 15 of 16 pairs cannot be seen by users.

## I. Files

- Screenshots: `docs/build/design/redesign/before/` (102 PNG; 8 are `-dark-sim` = simulated dark).
- Mockups: `docs/build/design/redesign/mockups/home-mock.html` and 9 PNG.
- Contrast numbers: computed from `code/src/app/theme/tokens.ts` with a throwaway script (WCAG 2.x relative luminance); not stored in the repo.
