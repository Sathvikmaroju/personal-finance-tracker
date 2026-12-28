# Frontend architecture and accessibility review (Subagent 2), 2026-12-28

Read-only audit. No app code changed. No tests, typecheck or browser run. No package installed. No network.

Marks: **[M]** measured (read from code, counted by script, or computed from token values). **[I]** inferred (not run on a device; needs a check).

Scan scope: 98 non-test `.ts`/`.tsx` files under `code/src/app`, theme folder excluded. Paths below are relative to `code/src/app/` unless stated.

## 0. Summary

- The token system is sound for colour, and weak for everything else. Screens have **0 literal hex colours and 0 literal font sizes** [M]. Text styles, weights, letter spacing, component sizes, elevation and opacity are repeated by hand.
- **Text contrast passes: 0 failures** over 39 foreground/background combinations x 16 pairs [M]. Non-text contrast fails for input/chip boundaries and the segmented-control selected state [M].
- The main accessibility risks are layout, not colour: large text, long INR figures, one touch target below 48 dp, and focus handling in sheets.
- Gradients need **no new dependency**. Backdrop blur does (`expo-blur` is not installed) [M].
- Home shows **no recent transactions today** [M] (`screens/home/HomeScreen.tsx:128-238`). The brief asks that they "remain visible". To show them is a new section with a new read, not a restyle. Ask the owner.

## 1. Styling architecture

### 1.1 Tokens

| Item | Where | Note |
|---|---|---|
| Colour: 29 keys x 8 palettes x light/dark = **16 pairs** | `theme/tokens.ts:47-528` | Copied from the prototype CSS blocks, plus `toastAction` |
| Type: 11 roles (size, weight, lineHeight) | `theme/tokens.ts:533-545` | No `fontFamily`, `letterSpacing` or `fontVariant` |
| Spacing: 2,4,8,12,16,20,24,32,40,48 | `theme/tokens.ts:548` | 4 dp base (doc 13 section 2) |
| Radius: sm 8, md 12, lg 20, `radiusFull` | `theme/tokens.ts:551-552` | |
| Elevation, icon size, stroke, opacity, target size, motion | none | Literals or per-file constants |
| Access | `useTheme()`, `theme/ThemeProvider.tsx` | All styles are inline objects built per render |

App start reads palette and theme once (`code/App.tsx`). No "follow system" (G-60). The pre-ready view hardcodes `#fff` (`code/App.tsx` styles), so a dark-theme user gets a white flash at start [M code, I visibility].

### 1.2 Hardcoded values [M]

| Kind | Token uses | Literals |
|---|---|---|
| Colour (hex/rgba) | all | **0** |
| `fontSize` number | 155 token refs | **0** (enforced by `__tests__/a11y.test.tsx:1069-1100`) |
| Spacing (padding/margin/gap) | 267 `space[..]` | **27** |
| Radius | 113 | **8** (24, 24, 16, 18, 8, 6, 5, 5) |
| Fixed sizes (width/height/min/top..) | 0 (no token) | **80** (31 are `minHeight: 48`) |
| `fontWeight` | only 3 reads of `type.*.weight` | **74** (600 x50 plain) |
| `letterSpacing` | none | **11** (-0.5 x4, -0.4 x3, 0.5 x3, 0.52 x1) |
| Icon `size=` / `strokeWidth=` | none | **19 / 15** |
| Elevation | none | **4** (16 `components/BottomSheet.tsx:287`, 6 `Fab.tsx:65`, 1 `SwitchRow.tsx:62`, 8 `ToastHost.tsx:246`) |
| Press overlay `opacity: 0.04` | `PressOverlay` | 4 (3 are hand copies: `ChipGroup.tsx:51`, `CategoryGrid.tsx:110`, `Keypad.tsx:75`) |

Worst offenders (literal spacing + size + radius + weight + tracking + icon):

| File | Count | Lines |
|---|---|---|
| `screens/add/AddSheet.tsx` | 16 | 542, 580, 743, 812, 852, 873, 880-887 |
| `components/SpendCalendar.tsx` | 13 | 32, 45, 80, 116-126, 148-155 |
| `screens/add/DateSheet.tsx` | 12 | 79, 109, 134-199 |
| `screens/transactions/TransactionDetailScreen.tsx` | 12 | 126-127, 212-258, 328-338 |
| `screens/transactions/FilterBar.tsx` | 11 | 186-332 |
| `components/BottomSheet.tsx` | 10 | 204-298 |

### 1.3 8-point grid

The code follows the doc 13 **4 dp** scale, not the brief's 8 pt rule.

- **82 of 294 spacing declarations (28%)** are neither 4 nor a multiple of 8 [M].
- Token uses: `space[12]` x53, `space[20]` x6, `space[2]` x4.
- Literals (19): 12 x3, 2 x5, 6 x5, 10, 3, 1, -2 x3. Examples: `screens/transactions/TransactionDetailScreen.tsx:258` (gap 10), `navigation/AppTabBar.tsx:45,77` (6, 3), `components/DayHeader.tsx:9` (6), `screens/onboarding/OnboardingScreen.tsx:164` (6).

| Option A: refine within prototype | Option B: depart, strict 8 pt |
|---|---|
| Keep the scale. Remove the 19 literals. Change nothing visible except 1-2 dp snaps. | 12 to 8 or 16, 20 to 16 or 24. Amend doc 13 section 2, and `tokens.test.ts` if the scale object changes. |
| Low risk | Add-sheet fit at 360x640 (D-11a) and the coupled layouts in 6.4 must be re-checked |

## 2. Reuse

| Duplication [M] | Where | Proposed shared piece |
|---|---|---|
| Hero figure block (label + big number + note), 8 versions, tracking -0.4 vs -0.5 | `HomeScreen.tsx:129-166`, `AccountsScreen.tsx:172-197`, `AccountDetailScreen.tsx:164-183`, `OverviewScreen.tsx:173-187`, `WhereItGoesScreen.tsx:147-160`, `SplitScreen.tsx:78-89`, `CategoryReportScreen.tsx:199-220`, `TransactionDetailScreen.tsx:208-227` | `HeroFigure` (label, value, spoken, note, onPress) |
| Section header, 4 implementations | `components/ScreenParts.tsx:41-73`; `AccountsScreen.tsx:128-155, 200-214`; `AccountDetailScreen.tsx:201-215`; `screens/transactions/FilterSheets.tsx:52-62` | Use `Section`; export its header |
| Local skeleton `bar` helper, **13 copies**, beside an existing `LoadingSkeleton` | Home, Accounts, ReportsHub, Overview, Where, Split, CategoryReport, DrillList, Categories, CategoryEditor, Limitations, Transactions, ExplanationSheet | `SkeletonBar` |
| Pill chip, 4 implementations, selected weight 700 vs 600 | `FilterBar.tsx:267-316`, `WhereItGoesScreen.tsx:285-335`, `QuickAccountSheet.tsx:146-188`, `PayeeField.tsx:85-100` | `Chip` |
| Card (surface + 1 dp border + radius md) | `RowGroup`, `EmptyState`, `SpentCard` (`HomeScreen.tsx:241`), `MonthColumns`, `SpendCalendar`, `TransactionRow` | `Card` |
| Tone box (status, banner, error) | `Banner`, `InlineAlert`, `AddSheet.tsx:733` `Notice` (copy of InlineAlert), `accountFormParts.tsx:148` `Notice` (text only), `BalanceCheckSheet.tsx:178`, `MoneyBackSheet.tsx:146`, `AccountEditorScreen.tsx` `MoveBanner` | `ToneBox` |
| Text link button, some without press feedback, two label sizes for "View as table" | `AccountPickerSheet.tsx:128-137`, `CategoryPickerSheet.tsx:88`, `MonthColumns.tsx:104-117`, `SpendCalendar.tsx:114-127`, `AddSheet.tsx:574`, `HomeScreen.tsx:180` | `TextLink` |
| Outline action | `TransactionDetailScreen.tsx:315-335` | `Button` variant |
| Search input | `FilterBar.tsx:181-228` vs `TextField` | `TextField` option |

Central token additions that remove most literals: text style presets (size + lineHeight + weight + tracking), `money` style (`tabular-nums`), `size.target = 48`, `size.icon`, `stroke.icon`, `elevation.raised`, `opacity.pressed`.

## 3. Typography

- Family: system (Roboto on Android). No `fontFamily` anywhere, no bundled font [M].
- Roles in use (token refs): caption 13 (70), body 15 (50), bodyStrong 15 (9), micro 11 (8), hero 36 (8), figureLg 32 (5), title 20 (`BottomSheet`, `StackHeader`, `Keypad`, `TextField size="title"`), subtitle 17 (`TextField` default, `DateSheet.tsx:134`, `Keypad` delete), display 40 (Home only), figureMd 24 (Home spent card only). **`stat` 19 is unused** [M].
- **Distinct sizes in use: 9** (11, 13, 15, 17, 20, 24, 32, 36, 40). The brief asks 5-6.
- Weights: 400, 500, 600. **700** is off the scale at `FilterBar.tsx:307` and `InlineAlert.tsx:18`.
- Line height: **9 of 155** `fontSize` uses have none: `TextField.tsx:56`, `DateSheet.tsx:108,134,145,177`, `TimeSheet.tsx:94,148`, `FilterBar.tsx:207,306`. `InlineAlert.tsx:18` computes `micro.size + 1`.

| Option A | Option B |
|---|---|
| Keep 11 roles (drop unused `stat` only if a test changes). Add presets. | 6 sizes: 11, 13, 15, 20, 32, 40. Conflicts with D-12 / FX-24 (hero 36, stat 19). `theme/__tests__/tokens.test.ts:53-59` pins display 40, hero 36, stat 19. |

### Tabular numerals

26 `tabular-nums` sites cover rows, heroes, totals, charts and tables. **Missing** [M]:

| Where | What |
|---|---|
| `screens/add/AddSheet.tsx:535-546` | **The typed amount (main money input)**, and the expression at 527-534. The prototype sets `tnum` here (prototype line 602). |
| `screens/home/HomeScreen.tsx:170, 258` | "You owe ..." line and the comparison line |
| `screens/transactions/TransactionDetailScreen.tsx:233` | Detail row values |
| `BalanceCheckSheet.tsx:180-181`, `MoneyBackSheet.tsx:148-149` | Status sentences with amounts |
| Hero notes, toast text, button labels with amounts | Prose; low value |

Visible effect on stock Roboto is small because its default digits are equal width [I]. Vendor system fonts can differ [I].

## 4. Accessibility

### 4.1 Contrast (all 16 pairs, computed from `theme/tokens.ts`) [M]

Text, floor 4.5: **0 failures**. Lowest values:

| Pair | Min ratio |
|---|---|
| info on infoBg | 4.62 |
| acc600 on acc100 | 4.70 |
| pos on posBg | 4.72 |
| crit on critBg | 4.76 |
| att on attBg / acc600 on sunken | 4.86 |
| n500 on bg | 4.97 |
| n600 on sunken | 5.19 |
| n900 on spend-calendar step 3 | 5.52 |

Non-text, floor 3.0 (WCAG 1.4.11). The raw script shows 146 pair-failures; most are decorative.

| Item | Result | Required? |
|---|---|---|
| `border` on surface / bg (text inputs, unselected chips, tiles, outline buttons) | **16/16 fail**, 1.25-1.27 minimum | Yes for inputs and unselected controls; cards are exempt. Same values as the prototype. |
| `ChipGroup` selected chip vs track (`surface` vs `sunken`) | **16/16 fail**, 1.08 | State indicator. Only cue besides fill is weight 600 and darker text. `components/ChipGroup.tsx:40-44` has a 3 dp `sunken` border, not the ring the comment names. |
| `acc500` flexible bar on track | 3/16 fail: warm/light 2.87, sophisticated/dark 2.90, midnight/light 2.77 | Borderline; value is printed |
| Hatch stripe vs track | 16/16, min 1.42 | Borderline; the row is named |
| `n400` chevrons | 7-8 light pairs, 2.40-2.91 | No (decorative) |
| acc100 fill vs surface, sunken vs bg, sheet handle | low | No (second cue or decorative) |

Note: `tokens.test.ts` audits fewer combinations than doc 19 section 3 (no interactive borders, no acc100 or sunken pairs).

### 4.2 Touch targets

- Almost all controls set 48 dp or more [M].
- **DateSheet days at 360 dp**: cell = 328/7 = 46.9 dp, less 1 dp padding each side = about **44.9 dp wide** (`screens/add/DateSheet.tsx:195-199`) [I from style math]. At 412 dp it is about 52.
- Date grid gaps are 2 dp and `ChipGroup` segments have 0 gap; doc 13 section 8 asks 8 dp [M].

### 4.3 Semantics

- Good: `a11y.test.tsx` sweeps screens and sheets for role, name, header, masked-amount leaks and money sign words. Charts have a table form. Masked amounts have labels.
- Errors without a glyph (doc 19 section 11): `accountFormParts.tsx:148-155`, `AccountsScreen.tsx:163-170` (uses `crit`, others use `att`), `AccountSetupScreen.tsx:80-84`, `DateSheet.tsx` message, `TimeSheet.tsx` hint, `AddSheet.tsx:548-553` [M].
- Sheet backdrop is a full-screen button labelled "Close", placed **before** the sheet, and the title row has a second "Close" (`components/BottomSheet.tsx:185-190, 249-253`). TalkBack likely reaches the backdrop first and hears two "Close" [I].
- Focus moves to the title with `setTimeout(0)` (`BottomSheet.tsx:121-123`); it may fire before the Modal is on screen [I]. Sheets without a title get no focus move.
- **9 of 23 `<BottomSheet>` uses pass no `returnFocusTo`** [M]: `ConfirmSheet.tsx:32`, `ExplanationSheet.tsx:222`, `AccountEditorScreen.tsx:555`, `AddSheet.tsx:710`, `LinkedAmountSheet.tsx:57`, `BalanceCheckChooserSheet.tsx:49`, `CategoryEditorScreen.tsx:401`, `MergeCategorySheet.tsx:118`, `RenameCategorySheet.tsx:68`.
- Home: the "Money available" caption and the hero button label repeat the words (`HomeScreen.tsx:130-140`). Home has no heading by design.

### 4.4 Font scaling

- `allowFontScaling={false}`: 0. `maxFontSizeMultiplier`: 10 uses (1.5 on nine heroes, 1.4 on calendar days) [M].
- `useNarrowLayout` stacks row amounts when width/scale < 300 (`useNarrowLayout.ts`). Only `Row` and `TransactionRow` use it.

| Risk at 1.3x-2x [I] | Where |
|---|---|
| Single long words break mid-word in 4 equal tabs ("Transactions") | `navigation/AppTabBar.tsx:80-92` |
| Same in 4-column category tiles ("Entertainment") and 3 segments ("Received") | `CategoryGrid.tsx`, `ChipGroup.tsx` |
| Fixed 176 dp "Hide all" slot in the header squeezes the title "Accounts" | `AccountsScreen.tsx:25, 108-113` |
| Two-digit time in a fixed 84 dp box | `TimeSheet.tsx:158` |
| Transaction title and sub cut at 2 lines (account or date can be lost) | `TransactionRow.tsx:76-86` |
| Pinned keypad + Save leave little scroll area | `AddSheet.tsx:495-516` |

### 4.5 Reduced motion

`BottomSheet` is the only JS animation; it reads reduce-motion on each open and uses the native driver [M]. Stack transitions use the native default. Android "remove animations" should cover them [I]. Keep the brief's "no animated effects" rule and no listener is needed.

## 5. Responsive behaviour

**Long figures** [I, from estimated Roboto advance widths]. `₹12,34,56,789.00` is about 7.6 em.

| Size | Width | Available at 360 | Wraps from font scale |
|---|---|---|---|
| Home `display` 40 | about 296 dp | 328 | about 1.1 (Android "Large" is 1.15) |
| `hero` 36 | about 267 dp | 328 | about 1.23 |

No hero sets `numberOfLines` or `adjustsFontSizeToFit`, so Android can break **inside the number**. Test 1.15, 1.3 and 1.5 on a device. A larger "full-bleed" figure makes this worse.

**Rows.** At 360, fontScale 1, an 11-crore amount (about 114 dp) leaves about 94 dp for a `Row` title with icon and chevron, and about 122 dp for a `TransactionRow` title [I]. Stacking depends only on font scale, not amount length. Names allow 40 (account, category) and 60 (payee) characters.

**Filter category button.** The comment says "up to 140 dp wide, cut with an ellipsis", but there is no `maxWidth` or `numberOfLines` (`FilterBar.tsx:231-264, 323-330`) [M]. A long category name pushes the search field to its own line.

**412 vs 360.** No breakpoint beyond narrow rows, `IconGrid` (6 or 4 columns) and the add sheet compact tier (height < 710). 412 just gains width.

**Safe areas.** Top: `StackHeader` and `HomeRoot` add `insets.top`. Bottom: tab bar, FAB, toast, sheets add `insets.bottom` [M]. `TabBarHeight` measures the bar and FAB, toast and scroll padding follow it. Keep this.

**Keyboard.** No `KeyboardAvoidingView` or keyboard setting exists (grep) [M]. In bottom-sheet Modals with inputs (balance check, money back, rename, outside label, quick account, payee, searches) the keyboard may cover the primary button on edge-to-edge Android [I]. **Check on a device; this may be a current defect.**

`code/app.json` sets `userInterfaceStyle: "light"`, so system keyboard and dialogs likely stay light in the app's dark theme [I].

## 6. Feasibility and risk of the concepts

Installed [M] (`code/package.json`, `node_modules`): `react-native` 0.88.2, `react-native-svg` 15.16.0 (has `RadialGradient`), `react-native-safe-area-context`, `expo-status-bar`. **Not installed:** `expo-blur`, `expo-linear-gradient`, `react-native-reanimated`, Skia.

### 6.1 Ambient lighting

- No new package. Two routes: React Native style `experimental_backgroundImage` / `backgroundImage` with `radial-gradient` (the 0.88 sources parse it [M]; device behaviour and web support [I], check the docs first), or a static `react-native-svg` `RadialGradient` behind the content.
- Cost [I]: a style background is one shader draw. A full-screen SVG view can hold a full-screen bitmap (about 10 MB at 1080x2400). Prefer the style route after a spike.
- **Contrast limit [M].** A tint behind page text has little headroom because `n500` on `bg` starts at 4.97. With `acc500` over `bg`: alpha 0.06 passes all 16; at 0.10, `n500` fails in 4; at 0.15, in 9. Safe cap for `n500` on all pairs is **about 0.075**. Tint with `acc100` instead: all text tokens pass up to 0.25.
- `n500` sits on `bg` in day totals, section asides and the Home date line.

### 6.2 Full-bleed hero (Home)

- `HomeRoot` applies `insets.top` outside the screen (`navigation/RootNavigator.tsx:56-63`). The hero must own that inset. Skeleton and error states must match.
- A filled `acc600` hero needs `onAccent` for all its text (min 5.62). Faded secondary text: alpha 0.85 is the floor (4.54); 0.8 fails in 6 pairs [M].
- A tinted `acc100` hero: `n900`, `n600`, `acc600` pass; **`n500` fails in 7** (min 4.23) [M].
- A filled hero needs a different status-bar style on Home only. `App.tsx` sets one global style. Tabs stay mounted, so the change must follow focus, or it leaks to other tabs [I].

### 6.3 Glass

| Route | Cost | Verdict |
|---|---|---|
| Translucent surface + 1 dp light border, no blur | Near zero | **Recommended.** Contrast is computable and testable. |
| `expo-blur` | New dependency (owner approval), APK size, per-frame cost on Android; recent SDKs need a blur-target wrapper for true blur [I, check SDK 58 docs] | Not for "light and smooth" |
| RN `filter: blur` | Blurs the view itself, not the backdrop [I] | Not glass |

Do not make sheets translucent: the scroll cue is built from opaque `surface` bands (`BottomSheet.tsx:272-286`), sheets hold forms and lists (the brief bans glass there), and text would sit over arbitrary content.

### 6.4 Shadows, overdraw, coupled layout

- Android uses `elevation` only; iOS-style shadow props do not apply. A translucent view with `elevation` shows shadow artefacts [I]. `boxShadow` exists in RN styles [M] but costs more.
- Doc 13 section 4 says two levels and bordered cards. Option A keeps it; Option B amends it.
- Current overdraw is low (flat fills). A gradient layer plus opaque screen backgrounds would hide the gradient: each screen paints `colors.bg` on its `ScrollView`, so background work touches every screen (or one shared `Screen` wrapper).

Coupled layout that a spacing change can break [M]:

| Coupling | Where |
|---|---|
| `BLEED = 5` assumes 16 dp screen padding to keep 48 dp day cells | `SpendCalendar.tsx:13` |
| Negative margin undoes `ScreenBody` padding | `CategoryReportScreen.tsx` (`marginHorizontal: -space[16]`) |
| Column count computed from `width - 2 * space[16]` | `IconGrid.tsx:36-39` |
| Footer cancels sheet padding | `AddSheet.tsx:499` |
| Skeleton bar heights mirror real layout | every screen skeleton |

### 6.5 What catches a regression

57 test files, **0 snapshot or visual tests** [M].

| Test | Catches |
|---|---|
| `__tests__/a11y.test.tsx` | Lost roles/names/headers, masked-amount leaks, missing sign words, unspoken amounts, literal `fontSize` |
| `theme/__tests__/tokens.test.ts` | Any colour that differs from the prototype; type and radius values |
| `components/__tests__/layout.test.tsx` | Narrow-row stacking |
| `screens/home/__tests__/HomeScreen.test.tsx:136` | Exact scroll `paddingBottom` (120+56+16+16) |
| `navigation/__tests__/RootNavigator.test.tsx:148`, `components/__tests__/kit.test.tsx:302, 435` | FAB and toast offsets, sheet start opacity |
| `screens/add/__tests__/AddSheet.test.tsx:240-248` | When-row direction |
| `screens/__tests__/polishPart3.test.tsx:37` | Due-day cell at least 48 |

Break points for a restyle:

- **Any new key inside `colorTokens` fails** `tokens.test.ts:47-51` (only `toastAction` is excluded). Put glass and ambient values in a separate object.
- Option B colour changes break the "equals the prototype" oracle; that test must change with an owner decision.
- Tests query by text and label (about 850 `ByText`, 1,270 `ByLabelText`/`ByRole` lines, 65 `testID`). Merging "Money available" into the hero, renaming sections or removing `testID`s (23 in production code, e.g. `home-scroll`, `sheet`, `when-row`, `stacked-amount`, `category-hero`) breaks them.
- **Nothing catches** contrast of real component pairings, overlap, clipping, wrapping or overdraw. Add the combinations of 4.1 to the token test, and use device screenshots.

## 7. Implementation plan shape

**Location.** Extend `code/src/app/theme/`. No second system.

- `tokens.ts`: keep `colorTokens` unchanged; add `textStyles`, `size`, `stroke`, `elevation`, `opacity`, semantic spacing (`screenPadding`, `sectionGap`).
- `theme/effects.ts` (new): derived glass and ambient values per palette and mode, with their own contrast test.
- `ThemeProvider.tsx`: expose them.
- `components/`: `AppText` or presets, `Money` style, `HeroFigure`, `Card`, `Chip`, `SkeletonBar`, `TextLink`, `ToneBox`, `Screen` wrapper.

**Order** (each step green before the next; RED test first per project rules):

| Step | Content | Visible change |
|---|---|---|
| 0 | Device check: fonts at 1.15/1.3/2.0, keyboard in sheets, TalkBack in one sheet. Baseline screenshots. | none |
| 1 | Tokens + extra contrast assertions | none |
| 2 | Shared primitives; replace duplicates, one component family at a time | none |
| 3 | Accessibility fixes: tabular on amount, focus return, date cell width, error glyphs, category button width | small; these change behaviour, so approve and test them as fixes |
| 4 | Report, account and detail heroes and sections | yes |
| 5 | Home hero (then ambient, then translucent layers) | yes |
| 6 | Sheets and forms | yes |

**Keep it presentation-only.**

- Edit only `theme/`, `components/`, `screens/`, `navigation/` styling. Zero diff in `domain/`, `data/`, `application/`, `viewmodels/`, `format/`: check with `git diff --stat` at each step.
- Keep props, handlers, labels, roles, `testID`s and copy. `npm run check` also runs the boundary scan.
- Phase 5 work is uncommitted or recent in `application/` and `domain/`; do not mix commits.
- A "recent transactions" block on Home is new behaviour. It needs owner approval.

## Ranked risks

| # | Risk | Severity | Basis |
|---|---|---|---|
| 1 | Larger hero + long INR figures + font scale: mid-number wrapping, clipping in tabs, tiles, header | High | [I] |
| 2 | Effects break AA: faded or `n500` text on tint or hero; translucency with no test | High | [M] |
| 3 | Test oracles fail on departure (colour = prototype, type/radius pins, label queries, padding pins) | High for Option B | [M] |
| 4 | Keyboard covers sheet actions (may exist now) | High if confirmed | [I] |
| 5 | Spacing changes break coupled layouts and the add-sheet fit | Medium | [M]/[I] |
| 6 | Blur dependency: Android frame cost and approval | Medium | [I] |
| 7 | Full-bleed hero: inset ownership, status-bar style leak across tabs | Medium | [I] |
| 8 | Boundary and segmented-control contrast below 3:1 | Medium | [M] |
| 9 | Sheet focus: duplicate "Close", 9 sheets with no focus return | Medium | [M]/[I] |
| 10 | Background gradient hidden by per-screen opaque fills, so every screen is touched | Low | [M] |
