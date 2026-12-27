# Phase 2 UI design brief (decide phase, plan Task 10)

Status: draft for the Task 10 review (a reviewer greps every cited line). Written 2026-12-25 on branch `feat/app-build`.

This brief maps the prototype onto React Native. It decides no style, palette, font or layout. The prototype is the aesthetic authority (`.claude/CLAUDE.md`, design doc 32 D-29). Screen tasks (19-43) read this file and use only `frontend-design`. They never re-decide direction. Task 44 reviews against this file.

Prototype = `docs/design/prototype/Personal Finance App.dc.html`. A bare number below is a line in that file. "Doc N" = `docs/shared/` unless the folder is named. Decision IDs are from `docs/design/32_Decisions_Log.md`; FX IDs from `docs/design/33_Phase2A_Fix_List.md`.

## 0. Contents

1. Method and skill record
2. Global rules (tokens, size mapping, layout, motion, accessibility, copy, masking, signs, tests)
3. Component inventory (doc 12 to React Native to task)
4. Glyph inventory
5. Navigation and routes
6. Screens: S-01, S-02, S-03, S-04, S-05, S-06, S-07, S-08, S-09, S-10, S-11, S-12, S-13, S-19, S-20, S-21, S-31, S-47
7. Conflicts, gaps, new copy, new design, not built

IDs used in section 7: **PC** prototype-versus-spec conflict, **OQ** open question (all now resolved or assigned to the main thread, §7.2), **NC** new copy with no prototype line, **ND** new design with no prototype layout.

## 1. Method and skill record

The `ui-ux-pro-max` skill ran its decide phase (design-system search, UX and React Native stack queries). Its output is advice. The project rule is absolute: where it differs, the prototype stays.

| Skill output | Prototype and project rule (kept) |
|---|---|
| Pattern "Product Demo + Features" (a landing page) | Not applicable. The app is a tab-and-sheet mobile app (doc 09 §1). |
| Style "Glassmorphism", effect "backdrop blur" | Flat surfaces with 1 dp borders; two elevation levels only (doc 13 §4). Prototype cards use border, no blur (126, 149, 195). |
| Colours: primary `#1E40AF`, accent `#059669`, dark `#0F172A` | Eight prototype palettes, 16 theme pairs, default `sage` (lines 14-29; `code/src/app/theme/tokens.ts`). No new colour. |
| Fonts "Caveat / Quicksand" | System font, Roboto on Android (doc 13 §1). No bundled font. |
| "Avoid pure white backgrounds" | Light `surface` is `n0 #FFFFFF` (doc 13 §4). Kept. |
| Touch target 44 (RN stack result, pro-rules) | 48 dp with 8 dp spacing (doc 13 §8, doc 19 §1). Stricter, kept. |
| "Every input needs a visible label; no placeholder as only label" | Prototype payee, note, search and name fields use a placeholder plus an accessible name (176, 664, 665, 886, 901). Kept. Each field gets `accessibilityLabel` equal to the prototype `aria-label`. |
| Icon stroke "consistent", sizes as tokens | Prototype strokes 1.6 (rows, tiles) and 1.7 (tabs) (199, 555, 613). Sizes 17, 18, 19, 20, 21 (see §4). Kept as the prototype has them (PC-3). |
| Use `Pressable`, `accessibilityRole`, `hitSlop`, safe-area insets, reduced motion | Adopted as engineering rules. They change no appearance. |
| Pressed feedback 80-150 ms without layout shift | Adopted: 4 % `n900` overlay (doc 13 §7; prototype 33, 681). |

## 2. Global rules

### 2.1 Tokens (source: `code/src/app/theme/tokens.ts`, `useTheme()`)

Never write a hex colour, a font size or a radius in a component. Read `colors.*`, `type.*`, `space`, `radius`. Prototype CSS variable to token: `--n0..n900` to `n0..n900`, `--acc100/500/600` to `acc100/acc500/acc600`, `--pos/--att/--crit/--info` and their `*Bg` to `pos/att/crit/info/posBg/attBg/critBg/infoBg`, `--bg` to `bg`, `--surface` to `surface`, `--sunken` to `sunken`, `--border` to `border`, `--divider` to `divider`, `--on-accent` to `onAccent`, `--on-crit` to `onCrit`, toast Undo to `toastAction` (FX-02). Use `n500` for small secondary text and `n400` for chevrons and dividers only (doc 13 §3).

### 2.2 Type: literal prototype sizes to tokens (FX-24, D-12)

Take size and line height from the token. Take the weight from the prototype where the token weight differs (row title 500, selected chip 600). Do not add a size token.

| Prototype literal | Token | Used for (lines) |
|---|---|---|
| 40 / 46 | `display` | Home hero (113) |
| 36 / 42 | `hero` | Detail amount (225); list hero on Accounts (260) |
| 32 (sheet compact tier) | `figureLg` | Add-sheet amount (2860). The 28, 36, 40 tiers (2859-2862) are not built; doc 13 and FX-24 fix 32 for the amount input. |
| 20 | `title` | Screen title (93), sheet title (571), keypad digit (2906) |
| 17 | `subtitle` | Save label (935), calendar month (789), name inputs (886, 901), delete-sheet option text |
| 15 | `body` / `bodyStrong` (amounts, buttons 600) | Rows, fields, buttons |
| 14 | `body` (rounded up) | Quick buttons (806), type chips (889), category filter label (178). Doc 19: nothing below 15 for body text. |
| 13 | `caption` | Labels, subs, chips (184), section headings (275, with 600 weight, uppercase, letter spacing .04 em: PC-12) |
| 12 | `caption` (rounded up) | Category tile label (614) |
| 11 | `micro` | Tab label (557), date line (107), weekday letters (796) |
| 34 (clock digits, 818) | `figureLg` | Hour and minute fields |

### 2.3 Spacing and radius

Snap prototype literals to the doc 13 §2 scale (2, 4, 8, 12, 16, 20, 24, 32, 40, 48). A tie rounds up: 6 to 8, 10 to 12, 14 to 16, 18 to 20, 22 to 24. Screen padding 16. Radius: chips and pills `radiusFull` (100 in the prototype), tiles, buttons, inputs and segmented controls `md` 12 (prototype 10 and 12 map to `md`), cards and row groups `md`, toast `sm` 8, sheets `lg` 20 on the top corners only (567). The bottom padding of every scrolling screen is the measured tab-bar height plus 56 (FAB) plus 16, not the literal 108 (103, 173, 223, 253). This keeps the FAB off the content at 200 % text (FX-25).

### 2.4 Layout rules (D-11, D-11a, FX-16, FX-25, FX-26, FX-38)

| Rule | Build |
|---|---|
| 360 × 640 dp fits | Add sheet: no scrolling. Use the compact tier (`height < 710`, thresholds 420 / 710 / 770 from 2857-2858 applied to the sheet's available height): kind chips 48, tiles 52, keys 48, key gap 8, Save 48, 3 quick tiles plus "All categories" (2873), fields two per row (2884-2888), More inline (629-636). |
| 320 dp wide does not break | No clipped or hidden control. Rows wrap. Test at 320 × 568. |
| 320 × 568 add sheet | Body scrolls. Show a scroll cue (FX-16, D-11a): a partly visible row, or a fade built from stacked `View`s with rising opacity. No gradient package (the dependency list is closed, plan Global Constraints). |
| 200 % text | Tab labels wrap and stay separate (FX-25). Sticky summary offset = measured header height (4388, not the constants 39 and 61). Amounts never truncate (doc 19 §2). Titles and subs wrap to two lines (BD-15 "rows may wrap"; the prototype truncates at 202, 203, 624, which BD-15 overrides). Notes may ellipsize. |
| Blocked Save | The reason is the Save label in the pinned footer (2955), so it is visible at 360 × 640 (FX-26). |
| Category tile label | Two lines, never cut (FX-38). |
| Tablet ≥ 600 dp | Content and sheets sit in a centred column, `maxWidth` 560. No tablet layout. |
| Landscape | Save and tabs stay reachable. Below 420 dp height the keypad moves into the scrolling body and Save stays pinned (678-684, 957). |
| Safe areas | Use `react-native-safe-area-context` insets for the header, tab bar and sheet footer. |

### 2.5 Motion (doc 13 §10, doc 19 §7, BD-27)

Sheet: 250 ms ease-out slide (prototype 34, `cubic-bezier(.2,.8,.2,1)`). Fade (backdrop, toast, lock): 200 ms (36). No parallax, no count-up. Every animation reads `AccessibilityInfo.isReduceMotionEnabled()` and becomes instant (prototype 39). Animate only `transform` and `opacity`.

### 2.6 Interaction and accessibility baseline (doc 19)

- Use `Pressable`. Every target is 48 × 48 dp or larger, with 8 dp between neighbours. Use `hitSlop` to reach 48 when the glyph is smaller (back arrow 11 dp, chevrons, close ×).
- Roles: use `accessibilityRole` and `accessibilityState` (the plan tests assert these). Heading: `header`. Segmented kind and single-choice lists: `radiogroup` with `radio` and `checked` (FX-32). Switch: `switch` with `checked`. Tabs: `tablist` and `tab` with `selected`. Error lines: `alert` with `accessibilityLiveRegion="assertive"`. Result counts, the calculator expression and the typed amount: polite live region.
- Every icon-only control has a label. A decorative icon beside text is hidden from the accessibility tree (prototype `aria-hidden`, 199).
- A money row is one focus stop with one label (doc 19 §5). Money available and Owed are two stops, never merged.
- Selection is never colour alone: selected chips and tiles also change fill and weight (doc 13 §7, prototype 2865).
- Focus: opening a sheet moves focus in; closing returns it to the opener (doc 19 §6). The add sheet focuses the amount field. A focused field shows a 2 dp `acc600` ring (602, 818).
- Disabled controls use 38 % opacity and say why on press (doc 13 §7). The prototype disables with `aria-disabled` and a coloured fill (894, 935): build `accessibilityState.disabled` plus the reason in the label.

### 2.7 Money display (one formatter: `code/src/app/format/money.ts`)

| Surface | Form | Why |
|---|---|---|
| Hero and balance figures (Home, Accounts, account detail), list rows, day totals, summary lines, toasts, linked-record rows | `formatMoneyRow(x, 'none')`: no `.00` | Prototype `money()` hides `.00` unless `always` (1293). See PC-22. |
| Signed list row | `formatMoneyRow(x, rowSign(...))` | D-13 |
| Detail-screen amount, add-sheet amount | 2 decimals (`formatMoneyDetail`, or the typed text) | Prototype `always: true` (4427, 2924) |
| Owed account balance | `formatOwed` ("owed ₹18,400": the word first, no sign) | BD-11, prototype 3928. The Accounts list row (3700) shows the bare amount under the "What you owe" heading; BD-11 outranks it, so the row uses `formatOwed` too. |
| Masked | `MASKED` (`₹•••••`, 1446) with label `MASKED_LABEL` ("Amount hidden") | D-05c, doc 04 §11.1 |

Amounts never abbreviate below ₹1 crore (D-07). A sign accompanies every money row (D-13); a Moved row with no account in view has no sign, an arrow glyph and the word "Moved" (BD-12). Colour is never the only signal (doc 19 §4): in `pos`, out and Moved `n900` / `n600` (4322).

### 2.8 Masking (D-05, D-05a, D-05c, D-05e)

Masked: an account's own balance, and every Received (`in`) amount into a private account, or into any account while Hide all is on (doc 04 §11.1). Visible: Spent, money back, Moved, start rows and corrections, every total, account names, transactions. A masked amount renders `₹•••••`; its accessible label says "Amount hidden" and holds no digit. Search never matches a masked amount. Only the account's private switch or Hide all, set off, reveals it. The prototype rule "recurring income only" (1440-1444) and "see it in Accounts" (4411) are replaced (PC-16).

### 2.9 Copy

Copy comes from the prototype unless doc 32 or doc 33 changes it. Tone: plain, calm, second person, no exclamation marks (doc 13 §12). The copy tables below cite a line or a decision. Service error text comes from `code/src/domain/errors.ts` (its own table cites the prototype). New copy is listed once in §7.3 for owner approval.

### 2.10 Test rules for every screen task (plan "UI tests")

Assert rendered text, roles, accessible labels and states, state transitions, handlers and error states. Never assert pixel values, hex colours or style class strings. No `fontSize:` literal outside `typeTokens` (Task 44 scan). Use real services over `openNodeSqliteDatabase(':memory:')` where possible.

## 3. Component inventory

| Doc 12 | Name | React Native build | Task | Prototype lines |
|---|---|---|---|---|
| C-01 Tab bar | `RootNavigator` tab bar | Custom `tabBar` for `@react-navigation/bottom-tabs`. `tablist`; each `Pressable` is `tab` with `selected`. 36 × 26 pill (`acc100` when active), 21 dp glyph, 11 sp label, weight 600 when active, min height 52. Labels wrap. Three tabs (BD-35). | 22 | 550-561, 3028-3039 |
| C-02 Floating add | `Fab` | 56 dp circle, `acc600`, "+" in `onAccent`, 16 dp from the right, 8 dp above the tab bar. Label "Add a transaction". Hidden while a sheet is open. | 25 | 560, 3024 |
| C-03 Chip group | `ChipGroup` | `radiogroup`; three radios; selected = `surface` fill with inset ring, `n900`, weight 600; others transparent `n600` on a `sunken` track, radius `md`, height 48. | 20 | 594-598, 2865-2870 |
| C-04 Amount input | amount line in `AddSheet` | Expression (left, `caption`, `n600`, max 55 %) and amount (right, `figureLg`, `n900`, `n600` at zero). `TextInput` with soft keyboard suppressed (prototype `inputMode="none"`, 602) so hardware keys work (2060-2065). Verify the prop in the RN 0.88 docs before use. | 26 | 600-607 |
| C-05 Keypad | `Keypad` | 5 columns × 4 rows; positions from 2901-2904; "=" spans rows 3-4; "0" spans columns 2-3. Operator, delete and clear keys on `sunken`, operators in `acc600`; digits on `bg`. Labels per doc 12 plus "Decimal point" (2904). | 20 | 678-684, 926-934, 2900-2910 |
| C-06 Account selector | `AccountPickerSheet` + field row | Field row: label, value, chevron, min 48 (621-627). Sheet: option rows (721-743). | 32 | 2606-2612 |
| C-07 Category grid | `CategoryGrid`, `CategoryPickerSheet` | 4-column grid, gap 8, tiles (612-615). Picker: grouped rows (688-719). | 20, 29 | 609-618, 1412-1420 |
| C-08 Payee input | `PayeeField` | Text field plus chip row (664, 666-672). | 35 | 2916-2922 |
| C-09 Date picker | `DateSheet`, `TimeSheet` | Calendar grid 7 × n, 48 dp cells (783-811); time fields (813-834). | 38 | 2242-2319 |
| C-10 Transaction row | `TransactionRow` | 197-206. | 30 | 4305-4325 |
| C-11 Account row | `AccountRow` | Row of 463-494 with icon, title, sub, amount, chevron. | 27 | 3689-3707 |
| C-19 Bottom sheet | `BottomSheet` | `Modal`; scrim; 36 × 4 handle with ≥ 48 dp hit area (568, FX-48); title row with 48 dp "×" (570-573); scrolling body padded 16, gap 16 (576); optional pinned footer (926-937). | 25 | 564-575 |
| C-20, C-25 Confirmation | `ConfirmSheet` | Sheet with a destructive button (`crit` fill, `onCrit` text) and a bordered "Keep it" button (919-924). | 36 | 919-924 |
| C-21 Toast | `ToastHost` | Bottom 88 (above the tab bar; **superseded by BD-67:** above the "+" button, 138 at rest), 16 side margins, `n900` surface, `n0` text 13/18, radius 8, min height 48, Undo button 48 high in `toastAction` (970-973). | 25 | 969-976, 1984-1990 |
| C-22 Empty state | inline block | Card with centred text and one `acc600` button (163-168, 211-217). No task owns a shared component (OQ-9). | per screen | |
| C-26 Search field | in `FilterBar` | 48 high input, radius `md`, `surface` fill, border (176). | 33 | 176 |
| C-27 Filter chip row | `FilterBar` | Horizontal scroll of pill chips, each 48 high (182-186). | 33 | 4364-4380 |
| C-29 Section header | per list screen | 13/600 uppercase `n600` with an aside (275-277). Not sticky (only the summary line sticks, 188). | all list screens | |
| C-33 Edit | `AddSheet` edit mode | Same sheet, loaded values. | 43 | 2112-2151 |
| Not in Phase 2 | C-12 to C-18, C-23, C-24 (data-error recovery is the Phase 1 startup screen), C-28, C-30 to C-32, C-34 | | | |

Shared primitives that appear on three or more screens and have no owner task: row group with title, sub, amount, chevron or switch (463-494); `SwitchRow` (4293-4295, visible "On" / "Off" text plus track); full-width `Button` (primary `acc600`, secondary bordered, destructive `crit`, disabled `sunken`; 50 high, `md` radius; 894, 914, 921-922); option-list sheet (721-743); `TextField` (771); `ScreenHeader` (86-99); `EmptyState`. See OQ-9.

## 4. Glyph inventory (`react-native-svg`, BD-32, paths unchanged)

| Glyph | Source | Size and stroke |
|---|---|---|
| Category and account icons: `ICON_KEYS` in `code/src/domain/icons.ts` | prototype 1355-1377 | List row 18 (472); transaction row 19 (199); tile 20 (613); sheet option 17 (727); stroke 1.6, round caps and joins |
| Tab glyphs Home, Transactions, Settings | 3029, 3030, 3033 (Home path = `home_rent`; Transactions = `move` variant). Not in `ICON_KEYS`. Task 22 adds them. | 21, stroke 1.7 (555) |
| "All categories" grid glyph | 2882 | 20 |
| Calendar and clock glyphs | 655, 660 | 17, stroke 1.6, colour `n600` |
| Back arrow, chevron, check mark, "×", "+" | drawn with borders or text in the prototype (89, 133, 705, 572, 560) | Draw as SVG paths. Back 11 dp in a 48 dp target; chevron 8-9 dp `n400`; check 16 × 9 `acc600`; "×" 22 sp `n600`; "+" 28 sp `onAccent` |
| Warning mark in error lines | 640 (a "!" in a 16 dp ring, `att`) | Always beside text (doc 19 §11) |

A glyph in a control with visible text is decorative. A glyph alone gets a label.

## 5. Navigation and routes (plan Task 22, BD-29, BD-35)

Three tabs: **Home**, **Transactions**, **Settings**. Each tab has its own native stack (doc 09 §7). No deep linking. Back returns to the origin, never to a tab root (T-72).

| Stack | Routes (typed) | Header |
|---|---|---|
| Home | `Home` (no header, 3089), `Accounts`, `AccountDetail {accountId}`, `AccountEditor {accountId?}` (OQ-8), `TransactionList {filter}`, `TransactionDetail {id}` | Title 20/600, 48 dp back button "Back" (88), sticky, `bg`, bottom border `divider` (86) |
| Transactions | `Transactions` (header "Transactions", 3089), `TransactionDetail {id}` | same |
| Settings | `Settings` (header "Settings"), `AccountSetup`, `AccountEditor {accountId?}`, `Categories`, `CategoryEditor {categoryId?}`, `Onboarding` | same |

Titles (3097-3108 with BD-07): `TransactionDetail` "Transaction"; `TransactionList` "Transactions"; `Accounts` "Accounts"; `AccountDetail` the account name; `AccountSetup` "Account set-up"; `AccountEditor` "Add an account" (new) or the account name (edit); `Categories` "Categories"; `CategoryEditor` "New category" (new) or the category name; `Onboarding` "Getting started".

Tab re-tap: first re-tap scrolls to top; a second re-tap at the top within 1.5 s resets that tab's stack (1951-1964; PC-2).

Sheets are not routes: they sit above the tabs in a host (`AddSheetHost`, `ToastHost`, `Fab` are mounted once above the tabs, Task 26). The FAB shows on every tab and child screen (D-08) and hides while a sheet is open. Opening any sheet or dialog clears the Undo toast (FX-03).

| Entry point | Opens |
|---|---|
| FAB; Home "Record something"; Transactions empty state "Record something" (4393); onboarding "Record something now" (3946) | AddSheet, Spent |
| Account detail, archive with a balance (T37) | AddSheet, Moved, From = this account, amount = the balance |
| Transaction detail "Edit" (4437) | AddSheet, edit mode |
| Home hero or Owed line (4684-4685) | `Accounts` |
| Accounts row (3691) | `AccountDetail` |
| Account detail "See all in Transactions" (3807) | `TransactionList {accountId, period: 'all'}` |
| Account detail "Archive or rename" (3808) | `AccountEditor` (OQ-4) |
| Settings > Account set-up | `AccountSetup`, then `AccountEditor` |
| Settings > Categories | `Categories`, then `CategoryEditor` |
| Settings > Getting started | `Onboarding` |

## 6. Screens

Common to every screen below: header per §5, padding 16, section gap 24, tablet column 560, bottom padding per §2.3. "Tests" are the UI-level assertions the task must write (§2.10). Doc 18 states: First use, Empty, Partial, Loading, Saving, Error, Archived, Deleted. A state not listed for a screen is not applicable to it.

### S-01 Home (partial, BD-38) · Task 39

| Item | Brief |
|---|---|
| Route, entry | `Home`, stack root of the Home tab; launch after the onboarding gate. |
| Prototype | Template 102-123, 163-168; `homeVals` 4655-4693. Left to spend (126-135), Spent this month (137-146), insight (148-161), reliability (118-123) are not built (BD-38). |
| Components | `display` hero button, Owed button, first-use card (C-22), FAB. |
| Order | Label "Money available" (106, `caption`, `n600`) with the date line (107; `micro`; value `16 Aug · Aug 2026` per 4665; the period part shows its range when `month_start_day` is not 1, D-15) · hero (112-114) · Owed line (115-117) · first-use or no-accounts card. |

Copy

| Text | Source |
|---|---|
| "Money available" | 106, 4667 |
| Hero label "Money available, ₹X. Opens your accounts." | 4668 |
| "You owe ₹X" / "You owe nothing" | 4670 |
| Owed label "Separately, you owe ₹X. Opens your accounts." / "You owe nothing." | 4669 |
| "Add your first expense to see where your money goes." and button "Record something" | 165, 166; doc 18 §2 |
| No accounts: button "Add an account" | FX-28, 2886, 3703. Sentence: NC-1. |

| State | Build |
|---|---|
| First use | At least one account and no entry except start rows (4682). The balance is already correct (doc 18 §2). |
| No accounts | No figures. "Add an account" card opens `AccountEditor` (FX-28, D-06a). |
| Loading | Skeleton matched to the hero and Owed line, only after 300 ms (S-01, doc 18 §4). |
| Error | The Phase 1 startup recovery screen (doc 18 §5). |
| Masked / Hide all | Hero and Owed stay visible (D-05e). |
| Long text | Hero never truncates; at 200 % it wraps to two lines. |
| Partial / empty (spending zero) | Not in Phase 2 (no spending figures). |

Accessibility: hero and Owed are two buttons, separate labels (doc 19 §5). Both ≥ 48 dp. The date line is plain text.

Tests: hero text equals the service figure through `formatMoneyRow`; Owed is a separate button; first-use text and button open the add sheet; no accounts shows "Add an account" and no `₹`; Hide all on keeps the hero; hero label has role `button`; after a save from the FAB the hero updates. The "?" explain button (109) is not built (OQ-5).

### S-02 Add transaction · Tasks 19, 20, 25, 26 (wiring 29, 32, 35, 38, 43)

| Item | Brief |
|---|---|
| Route, entry | Sheet via `useAddSheet().open(preset?)`. Entries in §5. Title "Record something" (2346). |
| Prototype | Body 592-686; footer 926-937; `addVals` 2853-2960; keys 2013-2033; save 2101-2183; close 2322-2329. |
| Layout, top to bottom | Kind chips (594) · amount line (600-607) · calculator message (605-607) · category grid (609-618) for Spent and Received, or From and To rows for Moved · account fields (619-637) · error line (638-643) · More row (644-649) · More body (650-677) · footer: keypad (928-934) and Save (935). |
| Components | `ChipGroup`, amount line, `Keypad`, `CategoryGrid`, field rows, `BottomSheet`, `ToastHost`. |

Copy

| Text | Source |
|---|---|
| Chips "Spent", "Received", "Moved"; group label "Kind" | 2868, 594 |
| Amount input label "Amount"; empty shows "₹0" | 602, 2924 |
| Spoken: "Amount ₹340.00, sum so far 340 plus 120" (× as "times", ÷ as "divided by") | 2934. Typed text keeps its dot (FX-30 a). |
| Calculator messages: "Result is below zero. Change the sum to save it." / "Can't divide by 0. That step was skipped." | 2056 (doc 12 C-05) / BD-39 |
| Field labels "Paid from", "From", "To", "Into"; empty value "Add an account" | 2892-2896, 2886 |
| Outside account name "Somewhere else (not tracked)"; label row "What for", empty "Give it a label" | 1054, 2898 |
| Category group label "Category"; tiles = category names; "All categories" | 610, 2882 |
| Keypad group "Keypad"; key labels "1".."9", "0", "Decimal point", "Divide", "Times", "Minus", "Plus", "Equals", "Delete last digit", "Clear amount" | 679, 2901-2904 |
| "More: payee, note, date, time" (plus " (16 Aug)" when not today) / "Hide payee, note, date and time" | 2943 |
| Tight tier More button: label "More", value "Payee, note, date" / "Hide" / the date | 2944 |
| "When", "Payee" placeholder "Who did you pay?", "Note" placeholder "Note (optional)" | 653, 664, 665 |
| Date and time field labels "Date, Today. Change", "Time, 9:07 pm. Change" | 2929-2930 |
| Save: "Save", "Save changes"; blocked: "Enter an amount", "Choose a category", "Pick two different accounts", "Change the amount" | 2955 |
| Save accessible label when blocked: "Save, enter an amount" etc. | 2954, 2925 |
| Error line: "Choose a category so this can appear in your reports"; "Pick two different accounts" | 2915 |
| Edit-block lines | 2076, 2080 (T43) |
| Toast after Save: "Spent ₹340 on Food & Groceries"; "Received ₹X on Salary"; "Moved ₹X from Cash to Bank"; Undo; Undo adds the hidden words ". Undo available" | 2180-2182, 971 |
| Discard sheet: title "Discard this entry?", body "What you typed has not been saved.", rows "Keep editing" (sub "Back to the entry"), "Discard" (sub "Close without saving") | 2350-2353, G-43 (PC-5) |
| Close button label "Close" | 566, 572 |

| State | Build |
|---|---|
| First use | Spent preselected; the one-line first-use hint is not built (plan Conflicts item 5). |
| Invalid | Save disabled, reason in the label (FX-26). The error line shows only after a Save attempt (2915). A blocked Save moves focus to the first category tile (2066-2068). |
| Saving | Optimistic: the sheet closes, the toast shows (doc 18 §4). A failed write replaces the toast with the error and restores the sheet intact (doc 18 §4). |
| Error | Inline `attBg` line with the warning mark, role `alert`. Never a dialog. |
| Dirty close | Digits other than "0", an expression, a payee or a note ask "Discard this entry?" (G-43). An empty sheet closes silently. Swipe, backdrop, "×" and Android back all go through the same check (1239, 2327). |
| No accounts | Save opens "Add an account first" (S-03 below). The entry is kept. |
| Long text | Field values ellipsize on one line (624); category tile labels wrap to two lines (FX-38); the amount never truncates. |
| Edit mode | See S-09. |

Behaviour notes: amount cap 9 integer digits, 12 for Moved (2029, BD-39). Two decimals at most (2031). Choosing a chip clears forbidden fields (2869; T-77). Default accounts: BD-41 (replaces the prototype's `defaultAcc`, 2001). Quick categories: the last 90 days by count then recency, then the prototype groups (1387-1398); never system categories. Not built: key haptics (2015; plan Deferred, Phase 8), "Catching up" switch (647, S-43 P1), Interest row (2897, D-03c).

Accessibility: focus on the amount on open (doc 19 §6); tab order chips, amount, category, More, Save; chips are a `radiogroup`; each tile label includes its position ("Food & Groceries, 1 of 8") and selection (2876); the typed amount and expression are a polite live region (604); Save announces its outcome through the assertive toast (doc 19 §10). The footer is the safe-area-padded region.

Tests: T-71 three presses after the amount; `340+120×2=` shows ₹580; "Enter an amount" on zero; the reason text with no category; chip switch drops the category; Undo from the toast; Discard and Keep; no dialog when empty; zero service calls on open; Save label at a 360 × 640 render shows the reason (no scrolling container needed); radiogroup roles; keypad labels.

### S-03 Account picker and "Add an account first" · Task 32

| Item | Brief |
|---|---|
| Route, entry | Sheets opened from the field rows of S-02 and from Save with no account. |
| Prototype | `accpicker` 2606-2612 over the option-list template 721-743; `needacc` 2356-2383 with template 884-897; `outlabel` 2761-2764. |
| Components | Option rows (icon circle 30 dp, label 15/500, sub 13, check), `QuickAccountSheet`, `TextField`, `Button`. |

Copy

| Text | Source |
|---|---|
| Sheet title "Paid from" (From and Paid from fields) / "Into which account?" (To and Into) | 2611 |
| Group headers "Money I have", "Money I owe"; trailing balance | doc 12 C-06, S-03 (ND-2) |
| Row sub = subtype label "Bank account", "Cash", "Wallet", "Savings", "Credit card" | 2608, G-35 |
| "Somewhere else (not tracked)", Moved destination only | 1054, S-03; prototype also lists it for Received (2608: PC-19) |
| Outside label sheet: title "What is it for?"; presets "Mutual fund", "Savings elsewhere", "Something else"; body "Money sent somewhere untracked is recorded at what you put in. It is never valued and never counted as spending." (the lending sentence at 2763 is dropped, D-03c); free text at most 40 characters (T32) | 2762-2763 |
| Quick sheet: title "Add an account first"; body "Your entry is kept. Say which account the money came out of, then it saves." / "went into" | 2364 |
| Name placeholder "Name it, e.g. Salary bank"; label "Account name"; type group "Type of account" with "Bank account", "Cash", "Wallet", "Credit card" | 886, 887, 2366 |
| Balance label "Balance right now" / "Amount owed right now" | 2368 |
| Note "Recorded as a dated starting entry, never as income. Zero is never assumed for you." | 2369 |
| Save: "Type a name first", "Enter the balance", "Confirm a ₹0 balance", "Add {name} and save the entry"; secondary "Back to the entry" | 2371, 895 |
| Card due day row (required, FX-17): label "Payment due day"; the hint "Counted in Left to spend on this day each month" (4088) is not in Phase 2, because Left to spend is not shown (BD-38), and no replacement copy is written; blocked Save reason "Choose the day the card bill is due" | 2676, 4088, `errors.ts` `due_day_required` |

| State | Build |
|---|---|
| Empty | No accounts: Save opens the quick sheet (P1-58, 2113-2115). |
| Archived, system | Archived and system accounts are absent (T-79); the Moved destination adds the outside account. |
| Masked | A private balance reads "Amount hidden" in the label and dots in the row. |
| Error | Name taken: inline "That name is taken" (3859, `errors.ts`). |

Accessibility: single-select list, `radiogroup` with `radio` and `checked` (FX-32); label = name, subtype, balance ("owed" for owed accounts) (C-06).

Tests: Moved picker lists the outside account and Spent picker does not; an archived account is absent; a private balance label has "Amount hidden" and no digit; no accounts then Save opens the quick sheet; a card with no due day keeps Save disabled with the reason; after Cash is added the typed entry saves to it.

### S-04 Category picker and inline create (G-32) · Task 29

| Item | Brief |
|---|---|
| Route, entry | Sheets from the "All categories" tile (2882) and from the filter bar (S-10). |
| Prototype | Picker template 688-719; `buildCatPicker` 1412-1420; groups 1400-1411; `catpicker` 2599-2604; `newcat` 2429-2456 with template 899-917. |
| Components | Option-list rows in one flat list (no group headers, BD-47), `TextField`, 6-column icon grid (906-912), `Button`. |

Copy

| Text | Source |
|---|---|
| Title "Category"; search placeholder "Search categories", label "Search categories" | 2603, 690 |
| One alphabetical list, A to Z (case-insensitive), of all categories of the chosen kind, default and user-made mixed. No group headers: the prototype groups (1401-1407) are replaced. The filter picker, which spans both kinds, shows the spending list A to Z, then the income list A to Z (derived from BD-47; no new decision). The add sheet quick grid keeps its own ranking (Task 16, 1387-1398). | BD-47 |
| Row title = name; sub "Must-pay" / "Flexible" | 1416 |
| "No categories match “{q}”." | 713 |
| "+ Create a new category" | 716 |
| Create sheet title "New category"; placeholder "Name it, e.g. Pets"; label "Category name" | 2439, 901 |
| Clash line "You already have a category with that name — pick another." | 903 |
| "Icon"; icon labels "Icon: {key with spaces}" | 905, 2442 |
| Kind lines: "For money you receive. Your entry is kept and this category is chosen for it." / "For money you spend, counted as flexible. Your entry is kept and this category is chosen for it." | 2444 |
| Save "Create {name}" / "That name is taken" / "Type a name first"; secondary "Back to all categories" | 2445, 915 |
| Toast "{name} created and chosen" | 2451 |
| Filter variant: title "Filter by category"; first row "Every category" | 2739, 692 |

Rules: the search field appears only above 12 categories (G-32; the prototype always shows it, 690: PC-13). `not_recorded` and system categories are never listed (BD-31). User-made categories appear in the same A to Z list (BD-47). This resolves the prototype gap that listed only default ids (1414-1415; PC-14).

| State | Build |
|---|---|
| Empty search | The "No categories match" line. |
| Selected | A check glyph and weight 600, plus `accessibilityState.selected`. |
| Error | Clash shows inline as `alert`. |

Tests: Not recorded absent for both kinds; search shown at 13 categories and hidden at 12; search filters; create "Pets" inline selects it and the saved entry holds it; clash line and disabled Save.

### S-05 Payee and note in More (G-33) · Task 35

Prototype 650-677, 2916-2922, 2941. More is collapsed on open (D-09, 2942). Order in the body: When row, Payee, Note, then the chip row (when the payee is empty, 666).

| Text | Source |
|---|---|
| Payee placeholder "Who did you pay?", label "Payee"; note placeholder "Note (optional)", label "Note" | 664, 665 |
| Up to 6 recent payee chips on an empty field | 2917, G-33 |
| Suggestions from 3 typed characters, ranked by `times_used`, reuse the chip row; the count is announced | C-08 (ND-3) |

Picking a payee fills its usual category when none is chosen and the kind matches (2919-2921, G-33). Note limit 200 characters. States: empty, typing, suggestions, selected, new payee. Accessibility: combobox semantics for the field, polite count of suggestions. Tests: at most 6 chips; none at 2 characters, some at 3; picking "Fresh Mart" sets its category; a new payee appears as a chip on the next open.

### S-06 Date and time · Task 38

| Item | Brief |
|---|---|
| Prototype | Calendar template 783-811, `calendarVals` 2242-2280, title 2838; clock template 813-834, `clockVals` 2293-2313, title 2840. |
| Entry | The date and time buttons in More (654-662). |

| Text | Source |
|---|---|
| Titles "When was it?" and "What time?" | 2838, 2840 |
| Month label "{Month} {year}"; buttons "Previous month", "Next month"; weekday letters M T W T F S S (weeks start Monday) | 2269, 786, 790, 2272, 2246 |
| Day label "16 August 2026, today, selected, not available" | 2255 |
| Shortcuts "Today", "Yesterday" | 2274 |
| Message "Choose today or an earlier date" (live region) | 2259, 2270, 809, doc 18 §5 |
| Time: labels "Hour", "Minute"; field labels "Hour, 1 to 12", "Minute, 0 to 59"; AM and PM radios in a group "AM or PM" | 817-825 |
| Hint "Type the hour and minute. The time is optional."; invalid "Enter an hour from 1 to 12 and a minute from 0 to 59" | 2307 |
| Confirm "Set 9:07 pm" / "Enter a valid time" | 2310 |
| Time later than now on today: refused | FX-30 d; message NC-4 |

Rules: every day after today is disabled with 3:1 text contrast and `accessibilityState.disabled`; the next-month arrow stops at the current month (2267). 48 dp cells (801). Time entry is typed, with no dial (C-09, P1-04). Tests: 17 Aug on 16 Aug shows the message and keeps the date; Yesterday sets the 15th; `9`, `07`, `pm` gives 21:07; 23:30 at 12:00 is refused; the arrow is disabled in the current month; each cell has a label.

### S-07 Transactions list · Tasks 30, 33

| Item | Brief |
|---|---|
| Route | `Transactions` (tab root, header "Transactions") and `TransactionList {filter}` (drill-down with its own filter, FX-01). |
| Prototype | Template 172-220; `txRow` 4305-4325; `txListVals` 4339-4400. |
| Components | `FilterBar` (search, category row, chips), sticky summary, day sections, `TransactionRow`, empty state. |

Copy

| Text | Source |
|---|---|
| Search placeholder "Search payee, note or amount"; label "Search transactions" | 176 (PC-1) |
| Category row "All categories" or the name; label "Category filter, {name or all categories}" | 4384 |
| Chips "This month", "Last month", "All time", "Choose month" (BD-40), "Spent", "Received", "Moved", "Came back", "Balance fixes", "Filter by payee"; active account and payee chips "{name} ×" | 4369-4380, BD-40 (ND-4) |
| "Include archived" toggle, only when an archived account exists | doc 17 §2 |
| Summary: "N transactions · ₹X spent (net of ₹Y came back) · ₹Z in"; singular "1 transaction" | 4389 |
| Day header: "Today", "Yesterday" or "16 Aug", with the day's net spend on the right | 191-194, 4357-4359 |
| Row sub: "Cat · Account", "Moved · A → B", "Came back · Cat · Account", "Not recorded · found by a balance check · Account"; note appended when `show_notes` | 4310-4314 |
| Empty: "No transactions in this period yet." and button "Record something" | 4392-4393 (PC-4) |
| Filtered empty: "Nothing matches those filters. Try a wider period." and "Clear filters" | 4392-4393 (PC-4) |
| Payee sheet: title "Filter by payee"; first row "Everyone"; subs "{n} payments" | 2742-2743 |

Row layout (197-206): min height 64, padding 10 × 14 (snap 12 × 16), 36 dp icon circle on `sunken`, title 15/500, sub 13 `n600`, amount 15/600 right, flex none. Group card: `surface`, border, radius `md`, rows split by `divider`. `start` rows are not listed (4343). The summary line is the only sticky element (188); it is a polite live region.

| State | Build |
|---|---|
| First use | Empty text and "Record something" opens the add sheet. |
| Filtered empty | The filtered text; "Clear filters" resets. |
| Loading | Skeleton of the row layout after 300 ms; pages of 50 plus the rest of the 50th row's day (BD-69), `onEndReached` loads the next (doc 21 §3). |
| Masked | Received into a private account: `₹•••••`, label "Amount hidden", no digit in the label; day totals and summary stay exact (D-05e). |
| Long text | Title and sub wrap to two lines; the amount never truncates (BD-15, doc 19 §2). |
| Archived account rows | Included only with "Include archived". |

Accessibility: one label per row: "{amount, or Amount hidden} {spent / received / came back / moved}, {title}, {category, }{account}, {date}" (4320, PC-8). Sign prefix in the text. The count line is polite. Chips use `accessibilityState.selected` (the prototype's `aria-pressed`, 184). The search field has a clear button (C-26).

Filter state lives per session, survives tab switches and back, resets on restart (doc 17 §2, doc 09 §7). A drill-down keeps its own filter and never changes the tab filter (FX-01, 4398). No amount-range control (G-65). Not built: pull to refresh (S-07; the prototype has none), sort alternatives (plan item 5).

Tests: 50 rows then more on scroll; `−₹340` Spent and `+₹…` Received; a move in the all-accounts list has no sign and reads "Moved"; masked row; summary equals the service summary; empty actions; debounce 250 ms; chip selection survives a tab switch; drill-down leaves the tab filter unchanged; no amount-range control.

### S-08 Transaction detail · Task 36

| Item | Brief |
|---|---|
| Route | `TransactionDetail {id}` in the Home and Transactions stacks. Title "Transaction". |
| Prototype | Template 222-250; `detailVals` 4402-4444; delete sheet 2502-2521; duplicate 4570-4574. |
| Components | Amount block, row table, linked card, action buttons, `ConfirmSheet`. |

Copy

| Text | Source |
|---|---|
| Amount in `hero` with sign (Spent `−`, Received and money back `+`, Moved none: PC-15); headline = payee, else category, else "Money moved" | 225, 4427-4429, D-13, BD-12 |
| Account effect line (for example "Bank went down by ₹3,000") | S-08; NC-2 |
| Row keys: "When" (value "Today at 9:07 pm"), "Category", "Payee", "Paid from" / "Into" / "From", "To", "Note", "Kind" (value "Must-pay" or "Flexible", plus " · repeats") | 4412-4418 |
| Money back rows: "Came back in full" / "Came back in part" with "₹X of ₹Y"; "Still counted as spending" | 4422-4423 |
| Linked card titles "Money that came back", "This came back from", "Recorded together" | 4432 |
| Masked amount row | PC-11; NC-3 |
| Actions in order: Edit, Duplicate to today, Delete (Edit is primary-filled unless the row is Spent: 4437) | 4437, 4440-4441 |
| Deleted row reached again: amount "—", headline "Deleted" | 4404 |
| Delete sheet: title "Delete this?"; body "₹340 · Fresh Mart · 16 Aug" plus "This will also delete …" lines plus "Your balances will change to match. You can undo straight after."; buttons "Delete" / "Delete both" / "Delete all N", and "Keep it" | 2520, 922 (PC-6) |
| Linked line forms: "₹X that came back on 16 Aug", "₹X of interest on …", "₹X · {payee} · {date}" | 2515-2518 |
| Toasts "Deleted" / "Deleted with N linked record(s)"; "Copied to today" | 2212, 4573 |

Not built in Phase 2: "Mark money came back" and "More of it came back" (Phase 3), "Mark as a one-off" (P1), "Split across categories" (P2), the "Bill", "Typical" and "Part of" rows (4419-4421).

| State | Build |
|---|---|
| Loaded | As above. |
| Masked | Amount shows `₹•••••`, colour `n500` (4428), label "Amount hidden". |
| Deleted | Shows "Deleted" (4404). |
| Linked | Linked card with tappable rows (240). |
| Error | `stale_write` message from the service as a plain toast. |

Accessibility: the amount and headline form one summary label; each action is a `button` ≥ 48; the delete sheet focuses its title and returns focus to the Delete button on dismiss. Duplicate drops the bill, split, group and refund links (FX-09).

Tests: `−₹340.00` and "Bank went down by ₹340.00"; a Moved record has no minus; delete of a parent with money back names "1 linked record" and removes both; Undo restores both; duplicate dates today and has no links; masked Received shows the mask and no digit in the label.

### S-09 Edit transaction · Task 43

The add sheet in edit mode (C-33). Prototype 2112-2151, 4446-4460, `editwarn` 2416-2427.

| Text | Source |
|---|---|
| Title "Edit transaction"; Save "Save changes" | 2346, 2955 |
| Fixed-kind chip for money back and corrections: "Came back" / "Balance fix" | 2867 |
| Linked-amount sheet: title "Change a linked amount?"; body "This entry is linked to {records}."; rows "Save the new amount" (sub "The links stay; only this amount changes"), "Go back to the sheet" (sub "Leave the amount as it was"); the split row is P2 | 2426, 2422-2423 |
| Block lines: "₹X of this has already come back, so the amount cannot be less than ₹X." / "Money coming back can never exceed ₹X on this purchase." | 2076, 2080 |
| Toast after edit | 2180-2182: the same wording as create for Spent, Received and Moved; "Updated to ₹X …" only for money back and corrections (PC-7) |

States: loaded, changed, blocked, warning. Closing with no change shows no prompt; after a change it asks (FX-29). A row on an archived account opens the sheet (FX-50). Changing the chip lists the fields to be cleared before Save (S-09; NC-12). `stale_write` keeps the sheet open and shows its message. Tests as in the plan.

### S-10 Filter and search · Task 33

Covered in S-07 (FilterBar, sheets `filtercat` 2735-2740, `filterpayee` 2741-2744). "Choose month" has no prototype layout (BD-40 says "as the prototype", but the prototype has three period chips, 4369-4371): ND-4. Search runs 250 ms after the last key, minimum 2 characters (doc 17 §1), and ignores masked amounts. Amount search is a digit match on whole rupees and the full text (BD-04, D-25). Result count shows in the summary line. The sheets reuse the option-list pattern (721-743). Tests as in the plan (Task 33).

### S-11 Accounts list under Home · Task 27

| Item | Brief |
|---|---|
| Route, entry | `Accounts` (Home stack). From the Home hero or Owed line. Title "Accounts". |
| Prototype | `scr_accounts` 3689-3707 on the list template 252-285 and rows 463-494. |
| Components | List hero (260), section headers with aside, `AccountRow`, `Button`, Hide all `SwitchRow` in the header (BD-16). |

Copy

| Text | Source |
|---|---|
| Hero: label "Money available"; value; note "Everyday accounts only. Cards are shown below as what you owe." | 3697 with "Loans and" removed (D-03c; NC-10) |
| Sections "What you have" (aside = total of the listed asset rows) and "What you owe" (aside = owed total) | 3699-3700; "What you have" sums the listed asset rows (resolved, §7.2) |
| Asset row: title name; sub "Private · Bank account" (the "checked" suffix, 3691, waits for Phase 3); amount = balance | 3691 |
| Owed row: sub = subtype label; amount "owed ₹18,400" (word first, no sign; the prototype shows the bare amount, 3700, and BD-11 adds the word) | 3700, 3928, BD-11 |
| Button "Add an account" | 3703 |
| Hide all: row title "Hide all", On / Off text | BD-16, S-11, 4294 (NC-14) |
| Not built: "Money lent" (3701), "Somewhere else" (3702), the lending closing note (3704) | D-03c; plan T27 |

| State | Build |
|---|---|
| Empty | Possible (D-06a): the hero reads ₹0 and "Add an account" is the one action. |
| Masked | Hide all on, or a private account: balances and Received amounts show `₹•••••`; hero, section totals and the owed total stay visible (D-05e). |
| Loading, error | As S-01. |
| Long text | Names wrap; amounts never truncate. |

Accessibility: the Hide all switch is `switch` with `checked`; rows are buttons whose label holds name, subtype, balance ("owed", or "Amount hidden"). Tests: plan Task 27.

### S-12 Account detail · Task 37

| Item | Brief |
|---|---|
| Route, entry | `AccountDetail {accountId}`; from an Accounts row. Title = account name (3101). |
| Prototype | `scr_account` 3799-3811. |

| Text | Source |
|---|---|
| Hero label "Balance" / "You owe", prefix "Private balance · "; value `hero`; owed shows the absolute amount | 3803 |
| Hero note (checked or never checked) | Phase 3 (balance check); not built |
| "Check this balance" | Phase 3; not built (3805) |
| Section "Recent activity": last 12 non-start rows; title payee, else category, else "Moved money"; sub date; amount signed (+ into the account in `pos`, − out in `n900`) | 3806, G-61 |
| Button "See all in Transactions" | 3807 |
| Button "Archive or rename" (opens `AccountEditor`, which holds Archive, Bring back and Delete: OQ-4) | 3808, 4091-4092 |
| Archived: banner "This account is archived. Its history is intact, but it cannot be chosen for new entries." and "Bring this account back" | 4079, 4091, S-12 |

No running balance (G-61). States: empty activity (no rows: the section shows no rows; first use still shows the balance), archived (read-only banner), masked (balance and Received rows dotted), loading, error. Tests: 15 rows give 12 plus the button; the button opens the filtered drill-down; archived banner and "Bring this account back"; the archive action rules sit with S-13.

### S-13 Create and edit account; Account set-up · Task 31

| Item | Brief |
|---|---|
| Routes | `AccountEditor {accountId?}` (Settings and Home stacks, OQ-8); `AccountSetup` (Settings). |
| Prototype | `scr_newaccount` 4035-4057; `scr_editaccount` 4076-4095; `cardDue` 2673-2677; `delacc` 2703-2706; Settings row 3682. |
| Components | Row groups, `SwitchRow`, `TextField`, `DueDayPicker`, `Button`, banner (520-528), `ConfirmSheet`. |

Copy: create

| Text | Source |
|---|---|
| Intro "A starting balance is required. It is recorded as its own dated entry and never counts as income." | 4042 |
| Section "Kind": "Money you have" (sub "Bank, cash, wallet, savings"), "Money you owe" (sub "Credit card", the Loan part removed) | 4045-4046, G-35, D-03c |
| Section "Type": Bank account, Cash, Wallet, Savings (asset); Credit card (owed) | 4038, G-35 |
| Name field: placeholder "Name it, e.g. Salary bank", label "Account name" (a real input replaces the stub at 4050) | 886 (ND-5) |
| Balance field: "Balance right now" (sub "Count it or read it off the app") / "Amount currently owed" (sub "Your latest statement figure"); typed input replaces the presets (D-10, ND-5) | 4051, 2614-2618 |
| Zero row: "Confirm it really is zero", sub "Zero is never assumed for you", "Confirm" / "Confirmed" | 4052 |
| Card due day: "Payment due day", any day 1 to 31, no "Not set" (FX-17, D-10). The hint at 4088 ("Counted in Left to spend on this day each month") is not in Phase 2: Left to spend is not shown (BD-38), and no replacement copy is written. | 2676 (ND-6) |
| Savings: switch "Counts in Money available", off by default | BD-23; NC-8 |
| Privacy: section "Privacy"; "Keep this balance private" (sub "Counted in totals, hidden on screen" / "Shown everywhere, like the others"); note "A private balance still counts in every total. Only its own balance and amounts are hidden on screen." (shown on create and edit, S-13) | 4081-4082 |
| Primary: "Add {name}" / "Name it and set a balance" | 4054 |
| Toast "{name} added" | 4072 |

Copy: edit (4076-4095)

| Text | Source |
|---|---|
| Intro "Archiving keeps every past transaction and removes the account from new entries." (archived: 4079) | 4079 |
| Rows: name with subtype; "Balance right now" / "Owed right now" (absolute); "Transactions" with the count; the starting balance is an input only while no other entry exists (EX-08, T14) | 4085-4087 |
| Card: "Payment due day" with "Day N" (no hint line in Phase 2, see the create table) | 4088 |
| Banner when the balance is not zero: "Move the remaining ₹X first", body "An account can only be archived at zero. Otherwise that money would disappear from your totals with nothing to explain it.", action "Move it somewhere" (opens the add sheet, Moved, From = this account) | 4090 |
| Button "Archive this account" / "Archiving needs a zero balance" (disabled) / "Bring this account back" | 4091 |
| "Delete this account" only when no entry exists | 4092 |
| Delete sheet: "Delete {name}?", "This account has nothing but its starting entry, so nothing is lost. Accounts with history can only be archived.", "Delete" | 2705 |
| Toasts "{name} is now private" / "{name} is shown everywhere again"; "{name} archived" / "{name} brought back"; "{name} deleted" | 4099, 4103, 2705 |

`AccountSetup`: title "Account set-up"; lists accounts with name and subtype sub, no balance and no `₹` (D-14, BD-07); archived accounts in a second group with "Bring this account back"; button "Add an account" (3703). Settings row sub "N accounts" (3682).

| State | Build |
|---|---|
| Invalid | Save disabled and labelled with the reason; duplicate name shows "That name is taken" inline (T-96). Focus moves to the first invalid field (doc 19 §11). |
| Archived | Read-only banner and "Bring this account back". |
| Error | `stale_write` and write errors as inline text plus toast. |

Accessibility: Kind, Type and due-day lists are `radiogroup`s; switches are `switch`; the due-day grid cells are labelled "Day 5". Tests: plan Task 31.

### S-19 Settings (BD-36) · Task 40

Route `Settings` (tab root, header "Settings"). Prototype `scr_settings` 3678-3687 cut to BD-36.

| Text | Source |
|---|---|
| Section "Your money": "Account set-up" (sub "N accounts"), "Categories" (sub "N categories") | 3682, BD-07, BD-36 |
| Section "App": "Getting started" (sub "Replay the first-run setup"), added in Task 42 | 3683 |
| Closing note "Everything lives on this device. There is no account, no sync, and no bank connection." | 3684, S-19 |

Rows are buttons with chevron, min 56 dp (466). No balances, no `₹`. Not built: Regular bills, Spending limits, Preferences, App lock, Home screen widget, Your data, About, Payees, Balance check (BD-36, plan out of scope). Tests: plan Task 40.

### S-20 and S-21 Categories list and editor · Task 28 (merge and delete: Task 34)

| Item | Brief |
|---|---|
| Routes | `Categories`, `CategoryEditor {categoryId?}` |
| Prototype | `scr_categories` 3813-3829; `scr_newcategory` 3831-3862; `scr_editcategory` 4106-4125; merge sheet 2458-2465. |

Copy

| Text | Source |
|---|---|
| Intro "Categories are yours to add, rename or merge. Renaming keeps all past transactions attached." | 3822 |
| Sections "Money out" and "Money in" with a count aside | 3824-3825 |
| Row: icon, name, sub ("Money in", or "Must-pay" / "Flexible", plus " · repeats"); right side = usage count "N transactions" (the prototype's month figure, 3817, needs Phase 4) | 3816 (NC-6) |
| Button "Create a category" | 3826 |
| New: intro "A new category is available everywhere the moment you make it. Nothing in your history changes."; "What kind" rows "Money out" (sub "Something you spend on") and "Money in" (sub "Something you receive"); real name input (3847-3850 are a stub); "Icon" grid; "How it behaves" switches "Must-pay" (sub "Counted as something you would struggle to skip") and "Repeats every month" (sub "For rent, bills and subscriptions"), Money out only | 3841-3857 |
| Create button "Create {name}" / "That name is taken" / "Pick a name first"; toast "{name} created — ready to use" | 3859, 3870 |
| Editor: section "Category": name row (sub "N transactions keep this category when you rename it"), switches "Must-pay by default" (sub "New transactions here start as must-pay") and "Repeats by default" (sub "For rent, bills and subscriptions"); section "Icon" (12 icons); section "Merge" rows "Merge into {name}" (sub "Moves all N transactions") for every other category of the same kind (BD-10, replacing the cap of 5 at 4122) | 4112-4122 |
| Merge confirm: title "Merge {A} into {B}?", body per 2464 (counts, limit line, "You can undo straight after."), button "Merge into {B}", "Keep it"; toast "{A} merged into {B}" with Undo | 2464, 919-922, 4148 |
| Delete (unused only): confirm button "Delete {name}", "Keep it"; blocked text names the count and points to merge | S-21, T-100; NC-7 |

`This month` rows (4121) wait for Phase 4. System categories ("Interest & charges", "Not recorded") are not listed: the prototype omits them (3819-3820) and outranks S-20 (resolved, §7.2). The service still refuses rename and delete of a system category (T-101). Defaults switches show only for Money out (BD-20, `flags_out_only`). A defaults change affects new entries only (T-102); the switch subs already say so. Reorder (S-20) is not built (plan item 5). Tests: plan Tasks 28 and 34.

### S-47 Rename category · Task 28

Entry: the name row of the editor (4113). A bottom sheet with the current name in a text input and a Save button (S-47). The prototype is a stub that appends "(yours)" (4126-4130): not built.

| Text | Source |
|---|---|
| Title "Rename category", button "Save" | NC-5 (input label = title, pattern 771) |
| Row sub "N transactions keep this category when you rename it" | 4113, S-47 |
| Error "That name is already used" (Save disabled); length "Use a shorter category name" (errors.ts: messages carry no digits) | S-47, plan T21 (BD-15) |
| Toast "Renamed to {name} — history kept" | 4129 |

System categories have no rename. Rename keeps id, history, limit and bill links. Tests: duplicate in another case shows the message and disables Save; 41 characters is refused; the list query shows the new name on old rows.

### S-31 Onboarding (BD-37) · Task 42

Route `Onboarding` (Settings stack for replay; the first-launch gate is added by the main thread). Prototype `scr_onboarding` 3920-3950.

| Step | Copy | Source |
|---|---|---|
| Indicator, all steps | Visual 3-step indicator labelled "Step N of 3" | S-31, P1-38 (ND-7) |
| 1 | "What do you have right now? Nothing here is guessed for you, and you can skip any of it."; section "Your accounts" rows (name; sub "{Subtype} · {balance}", owed adds "owed"); "Add another account"; "Next — what repeats"; "Skip this" | 3925-3931, 3939 |
| 2 | "What repeats every month? Rent, phone, anything you already know. The app never pays or assumes these — it only reminds you."; empty list; "Next — record one thing"; "Skip this". No "Add a bill" (BD-37) | 3935-3939 |
| 3 | "Record the last thing you spent money on: type the amount, tap a category, then Save."; no "Comparisons stay hidden for a while" banner (3945): it names the month counts that G-38 and the comparison gates set, so it waits for Phase 4 (G-38 is not in Phase 2); "Record something now"; "Done"; "Start again from step 1" | 3943-3947, S-31 |

The intro prefix "Step N of 3 ·" (3925) becomes the indicator. Skip on every step (D-06a). Done opens Home and sets `onboardingDone` (step 3 shows "Skip this" until an entry is recorded, then "Done": the mapping of D-06a and P1-38, no new decision). Replay shows current data and resets nothing (S-31 added action). States: first use only; no loading or error. Accessibility: the indicator exposes "Step 2 of 3" as one label; "Skip this" is a button ≥ 48. Tests: plan Task 42.

## 7. Conflicts, gaps, copy and design notes

### 7.1 Prototype-versus-spec conflicts and plan mismatches (PC)

| ID | Conflict | Prototype lines | Brief follows |
|---|---|---|---|
| PC-1 | Search placeholder omits category; Q-6 searches category names | 176, 4349 | Prototype wording kept; behaviour per Q-6. |
| PC-2 | C-01: re-tap scrolls to top "without clearing the stack"; prototype resets the stack on a second re-tap at the top | 1951-1964 | Prototype (D-29). |
| PC-3 | Doc 13 §5 stroke 2 dp; prototype 1.6 and 1.7 | 199, 555 | Prototype. |
| PC-4 | Empty copy: doc 18 and S-07 "Your transactions will appear here." and "No transactions match. Clear filters?" | 4392 | Prototype; the plan Task 30 agrees. |
| PC-5 | G-43 and plan T26 say "Discard / Keep"; prototype rows are "Keep editing" and "Discard" | 2351-2352 | Prototype (G-43 says "Build as prototype"). |
| PC-6 | Plan T36 example "Delete and 1 linked record"; prototype "Delete", "Delete both", "Delete all N" | 2520 | Prototype. |
| PC-7 | Plan T43 says the edit toast is "Updated to ₹X" (line 2181); the code is at 2180-2182 and says "Updated to" only for money back and corrections | 2180-2182 | Prototype wording for each kind. |
| PC-8 | Masked label: prototype "Amount private"; plan T12 and doc 04 §11.1 "Amount hidden" | 4320 | "Amount hidden". Resolved by BD-46. |
| PC-9 | Tile "All" (plan T20) vs "All categories" | 2882 | Prototype, two-line wrap (FX-38). |
| PC-10 | Plan T37 puts Archive on account detail; prototype holds Archive, Bring back and Delete on the edit screen | 3808, 4091-4092 | Prototype. Resolved (§7.2). |
| PC-11 | Detail masked row "Private — see it in Accounts" contradicts D-05a (no reveal there) | 4411 | D-05a; NC-3. |
| PC-12 | Section headings are uppercase with letter spacing; doc 13 has no such token | 275 | Prototype: `caption`, weight 600, uppercase, 0.04 em. |
| PC-13 | Picker search always shown; G-32 and S-04 say above 12 categories | 690 | G-32. |
| PC-14 | Picker groups hold default ids only; a user category is not listed | 1414-1415 | BD-47: one A to Z list. Resolved. |
| PC-15 | Moved detail shows "−" (defect VFIN-4) | 4427 | D-13: no sign on a Moved record. |
| PC-16 | Masking: "recurring income only" | 1440-1444 | D-05c, D-05e. |
| PC-17 | `Account` detail "Last checked" note and "Check this balance" | 3803, 3805 | Not built (Phase 3). |
| PC-18 | Prototype radius 10, spacing 6, 10, 14, 18, 22 and sizes 12, 14 are off the doc 13 scales | many | Snap per §2.2, §2.3. |
| PC-19 | Prototype lists "Somewhere else" for any "To" field including Received | 2608 | S-03: Moved only. |
| PC-20 | Prototype Settings row "Accounts" | 3682 | "Account set-up" (BD-07). |
| PC-21 | Prototype step 3 has no Done and step 1 and 3 no Skip | 3930-3947 | S-31, D-06a. |
| PC-22 | Plan T27 and T39 say the figure equals `formatMoney(...)` (always `.00`); prototype drops `.00` for hero and balances | 113, 3691, 3697, 4666 | `formatMoneyRow(x, 'none')` (§2.7), per FX-45. Resolved; plan Tasks 27 and 39 tests changed. |
| PC-23 | Prototype row text is single-line with ellipsis | 202, 203 | BD-15, doc 19 §2: wrap. |
| PC-24 | Prototype sheet shadow and scrim are literals (567, 566); doc 13 §4 "8 dp at 8 %" | 566-567 | Scrim `rgba(23,27,33,.42)` as one constant in `BottomSheet`; shadow via `elevation`. |

### 7.2 Undecided gaps, resolved questions and open items

No G-xx gap was decided. Touch points:

| Gap | Touch | Treatment |
|---|---|---|
| G-30, G-38, G-40, G-45, G-46, G-47 | None | Not in Phase 2. G-38: the S-31 step-3 banner (3945) names the comparison month counts, so it is omitted until Phase 4. |
| G-41 | Period labels read `preferences.month_start_day` (default 1) | Display only. D-15 range label when not 1. No control, no warning, no choice list. |
| G-60 | Amount format and theme | No "Show paise" switch, no "follow system" theme, no Preferences screen. The `.00` handling in §2.7 is not the G-60 switch. |

Owner answers added to design doc 32 on 2026-12-25 (P2-T10 review):

| ID | Answer | Used in |
|---|---|---|
| BD-46 | The screen-reader label for a masked amount is "Amount hidden" (not the prototype's "Amount private", 4320). | PC-8, S-07, S-08, S-11 |
| BD-47 | The full category picker is one alphabetical A to Z list of all spending categories, default and user-made mixed. The add-sheet quick grid keeps its own ranking. | S-04, PC-14 |

Resolved by source precedence (prototype and doc 33 outrank the spec docs and the plan):

| ID | Question | Resolution | Plan lines |
|---|---|---|---|
| OQ-1 | System categories in the Categories list | Hidden. Prototype 3819-3820 outranks S-20. | Task 28 test changed |
| OQ-2 | What the "What you have" aside shows | The sum of the listed asset rows (prototype 3699). It can differ from Money available when a Savings account does not count (BD-23); both figures are exact and each is labelled. | none |
| OQ-4 | Where Archive, Bring back and Delete live | On the edit screen, reached from "Archive or rename" (prototype 3808, 4091-4092). This is S-13. | Tasks 31 and 37 text still places Archive on account detail: the main thread moves those tests |
| OQ-5 | Home "?" explain button (109) | Not built. BD-38 lists what Home shows, and the explanation panel (C-30) is a later phase. | none |
| OQ-6 | Hero and balance figures without `.00` | Yes, per FX-45 (doc 33) and prototype 1293. Rows and figures use `formatMoneyRow(x, 'none')`; detail and add-sheet amounts keep two decimals. | Tasks 27 and 39 tests changed |
| OQ-7 | Onboarding step-3 buttons | "Skip this" until an entry is recorded, then "Done" (D-06a, P1-38). | none |
| OQ-11 | Step-3 banner | Omitted until Phase 4 (G-38 not in Phase 2). | none |
| OQ-3 | User categories in the picker | One A to Z list (BD-47). | Task 29 text still says "grouped as the prototype": the main thread updates it |

Open items for the main thread (plan fixes; none needs the owner):

| ID | Item |
|---|---|
| OQ-8 | `HomeStackParamList` lacks `AccountEditor`, but Accounts and Account detail (Home stack) open it. Add it in Task 22. |
| OQ-9 | Seven shared primitives have no task (§3 last paragraph). Proposed: add them to Task 25 (UI kit) so Groups J-N reuse them (A5). |
| OQ-10 | The typed amount ("34.", "1,200.") needs a formatter function (boundary 5, FX-30 a); Task 12 lists none. Proposed: `formatTypedAmount(typed)` in `money.ts`. |

### 7.3 New copy with no prototype line (proposed; owner approval when the screen is built)

| ID | Where | Proposed text | Basis |
|---|---|---|---|
| NC-1 | Home, no accounts | "Add an account to see your money." with the button "Add an account" | FX-28 |
| NC-2 | Detail effect line | "{Account} went down by ₹X" / "{Account} went up by ₹X"; a move names both; an owed account says "owes ₹X more" / "owes ₹X less" | S-08 example |
| NC-3 | Detail, masked amount row | Key "Amount", value "Hidden. Turn off private to see it." | D-05a |
| NC-4 | Time later than now today | "Choose a time that is not later than now" | FX-30 d, D-21 |
| NC-5 | Rename sheet | Title "Rename category"; button "Save" | S-47 |
| NC-6 | Category row right side | "N transactions" / "1 transaction" | T28 |
| NC-7 | Category delete | Button "Delete {name}"; blocked line "{N} transactions use this category. Merge it instead." | T-100, S-21 |
| NC-8 | Savings switch | "Counts in Money available" | BD-23, plan T31 |
| NC-9 | Choose month sheet | Title "Choose a month"; rows "Jul 2026" | BD-40 |
| NC-10 | Accounts hero note | "Everyday accounts only. Cards are shown below as what you owe." | 3697 minus loans |
| NC-11 | Onboarding step 1 prefix removed | see S-31 | S-31 |
| NC-12 | Edit, chip change | "Changing the kind clears: {fields}." | S-09 |
| NC-13 | Due-day grid | Cell label "Day 5" | D-10 |
| NC-14 | Accounts header switch | Title "Hide all" | BD-16 |

### 7.4 New design with no prototype layout (ND)

| ID | Item | Basis |
|---|---|---|
| ND-1 | Typed-amount display form (OQ-10) | FX-30 a |
| ND-2 | Account picker group headers and trailing balance | C-06, S-03 |
| ND-3 | Payee suggestion chips from 3 characters | C-08, G-33 |
| ND-4 | "Choose month" sheet | BD-40 |
| ND-5 | Typed name and balance inputs on the account screen (prototype uses stubs and presets) | D-10 |
| ND-6 | Due-day grid, 7 columns, days 1-31, 48 dp cells, built from the calendar cell pattern (794-803), no "Not set" | FX-17, D-10 |
| ND-7 | Onboarding 3-step indicator | P1-38 |
| ND-8 | Rename sheet and category delete flow | S-47, S-21 |
| ND-9 | Add-sheet scroll-cue fade without a gradient package | FX-16 |

### 7.5 Not built in Phase 2 (so no task adds it)

Jump-to-screen panel, Tweaks, sample datasets (G-67, G-68; 61-67); simulated lock buttons (69-76); loans, lending, interest row, EMI (D-03c; 2897, 3701-3794); lending copy (L-07); Left to spend, Spent this month, reliability and insight on Home (BD-38); Reports and Plan tabs (BD-35); Preferences, dark-theme switch, palette sheet, "Show paise" (G-60; 2530-2549, 3873-3900); balance check (2484, 2962-3006); refund sheet (2486, 4436); split (2488, 836-882); one-off marking (4438); duplicate-entry prompt (2746-2752, T-76); "Catching up" switch (647); key haptics (2015, Phase 8); first-use add-sheet hint; pull to refresh; account and category reorder; transaction sort alternatives; "Past figures updated" toast (plan item 5); PDF (BD-06); app lock, widget, About.
