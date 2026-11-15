# 19 — Accessibility

Target: **WCAG 2.2 AA**, plus platform conventions (TalkBack, VoiceOver, Dynamic Type). Accessibility is a correctness requirement here, not a polish item: a finance app that misreports a balance to a screen reader is as wrong as one that miscalculates it.

---

## 1. Touch and motor

> Amended 2026-11-15 per D-02, VB-6, FX-02, P-01. New paragraph on Undo at the end of this section. Doc 30 §9 names this section for the Undo rule, but it had no Undo text.

Minimum target 48 × 48 dp with ≥8 dp separation. The FAB, keypad keys, and category tiles are larger. No gesture is the only route to a function: swipe-to-delete always has a menu equivalent, sheet dismissal always has a close button, drag-reorder always has a move-up/move-down alternative in the row menu.

No action requires a long-press, a double-tap, multi-touch, or a timed response. The add sheet has no timeout.

**Undo has no timer.** An Undo toast stays until the user's next action (D-02). Opening any sheet or dialog clears it, so it never covers a sheet's buttons (VB-6, FX-03). The Undo button is at least 48 dp high (prototype line 973). Its text has at least 4.5:1 contrast on the toast surface in all 16 palette and theme pairs (FX-02).
> A plain notice (no Undo) closes after 5 seconds, as built (prototype line 1989; D-29). D-02 covers Undo only. A plain notice asks for no response, so "no timed response" still holds. Toasts are announced assertively (§5).

## 2. Text scaling

> Amended 2026-11-15 per D-11, D-11 (revised), D-11a, FX-16, FX-25, FX-26, FX-38. New paragraph "Screen sizes" at the end of this section. The earlier 320 × 568 dp minimum is replaced.

All text scales to **200%** without loss of content or function. Layouts reflow rather than truncate; single-line constraints are used only where truncation is harmless (a note preview), never for an amount.

Amounts never truncate. At extreme scales, a row wraps to two lines rather than shortening a figure — a clipped ₹1,00,000 reading as ₹1,00,0 is a correctness failure, not a cosmetic one.

Minimum body size 15 sp before scaling; nothing below 11 sp even at the smallest setting.

**Screen sizes.** The smallest supported screen is 360 × 640 dp in portrait (D-11 revised). A screen 320 dp wide must still not break: no control is clipped or hidden. Text scales up to 200% on every size. The prototype's size list is at line 3013.
- The add sheet fits at 360 × 640 with no scrolling. At 320 × 568 the sheet may scroll. It shows a scroll cue, a partly visible row or a fade, so the user can see "Paid from" and "More" below the fold (D-11a, FX-16).
- After a blocked Save at 360 × 640, the reason is fully visible without scrolling (FX-26). No category tile label is cut off at 360 dp (FX-38).
- At 200% text, tab labels stay separate and readable, a sticky summary follows the measured app-bar height, and the add button never hides list content (FX-25).
- Tablets, 600 dp and wider, show the phone layout in a centred column at most 560 dp wide. There is no separate tablet layout.
- Landscape must not break. The add sheet keeps Save pinned (design doc 33, verification table).

## 3. Contrast

> Amended 2026-11-15 per D-04, FX-02, P1-04, P1-23 (the "verified" and "Disabled" sentences only).

Body text ≥4.5:1; `figure-lg` and above ≥3:1; interactive borders and chart elements ≥3:1 against their background. All 8 palettes in light and dark mode (doc 13 §3), 16 palette and theme pairs in all, are verified against these ratios. Every pair must pass WCAG AA, including text on the accent colour and the Undo text on the toast surface. Disabled elements are exempt from the ratio but are always paired with an explanation on attempted use, so their meaning is never carried by dimming alone. Two exceptions: disabled day text in the date picker and disabled future-day cells in the spending calendar keep at least 3:1 contrast (P1-04, P1-23; doc 12 C-09; doc 13 §8).

## 4. Colour independence

**No meaning is conveyed by colour alone.** Every colour signal is doubled:

| Signal | Colour | Second channel |
|---|---|---|
| Money in | positive | "+" prefix and the word "received" in the accessible label |
| Money out | neutral | "−" prefix and "spent" |
| Owed | neutral | The literal word "owed" |
| Over limit | attention | An explicit "₹800 over" text |
| Estimate | outline style | The word "estimate" |
| Typical band on a chart | tint | A 45° hatch pattern |
| Selected chip | fill | Bolder weight and selected state announcement |
| Overdue commitment | attention | The word "overdue" |

Category bars in charts use a single-hue ramp with labels and values printed, so they are legible in greyscale.

## 5. Screen-reader semantics

> Amended 2026-11-15 per D-02 ("Live regions" paragraph only).

**Labelling rules.**
- Every icon-only control has a label. Icons in functional positions also carry visible text.
- Amounts are announced as formatted currency, not digit strings: "fifty-one thousand two hundred rupees", not "5 1 2 0 0".
- **Money available and Owed are announced as two separate values and never merged.** Merging them would imply a netting the product explicitly forbids (doc 02 §1.2).
- A transaction row is one announcement covering kind, amount, category or payee, account, and date — not five separate focus stops.

**Headings.** Each screen has a single H1 (its title); section headers are H2. Reports use heading levels to mirror the Answer → Explanation → Detail hierarchy, so a screen-reader user can jump between levels.

**Live regions.** Result counts, running calculator expressions, and the balance-check difference sentence are polite live regions. Toasts are assertive and include their Undo action in the announcement. An Undo toast has no timer (section 1).

**State announcements.** Selected, expanded, disabled, and busy states are exposed through platform semantics rather than visual styling alone.

## 6. Focus order and keyboard

Focus follows visual reading order. Opening a bottom sheet moves focus into it and traps it until dismissal; closing returns focus to the element that opened it. Modal dialogs behave the same way.

The add sheet places focus on the amount field with the numeric keypad presented. Tab order through the sheet is: chips → amount → category → More → Save.

Full external-keyboard support: arrow keys navigate lists and grids, Enter activates, Escape dismisses sheets and clears search.

## 7. Motion

All motion respects the OS reduce-motion setting, degrading to instant transitions. No parallax, no auto-playing animation, no number count-up (doc 13 §10) — a balance that animates is harder for everyone to read and can be actively disorienting.

Chart entry animation is decorative only; charts are fully readable at their first frame.

## 8. Accessible charts

Every chart has:
1. A text caption stating what it shows and the decision it supports.
2. An accessible summary announcing the headline finding ("Eating Out is the largest category at 18 per cent").
3. A **table alternative** listing every value, reachable by a "View as table" control on the chart itself — not buried in settings.
4. Individually focusable data points announcing label and value, where the platform supports it.

A user who cannot see the chart must be able to reach every number in it. Since the underlying transactions are always reachable too (doc 08 §9), no analysis in this product is sight-dependent.

## 9. Accessible numbers

Tabular figures for alignment. Indian digit grouping is announced correctly ("one lakh" rather than "one comma zero zero comma zero zero zero"). Percentages announce as "eighteen per cent". Negative asset balances announce as "overdrawn by one thousand two hundred rupees". Dates announce in full ("twelfth of March"), never as "12/3".

## 10. Accessible transaction entry

The critical flow must be completable entirely by screen reader in a reasonable number of steps:
- Chips are a radio group with three clearly labelled options.
- The amount field accepts direct keyboard entry; the on-screen calculator is an enhancement, never the only route.
- The category grid announces position ("Food and Groceries, 3 of 14") and supports search once above 12 items.
- Save announces the outcome: "Saved. Spent three thousand rupees on Food and Groceries."
- Undo is included in that announcement.

## 11. Error and validation accessibility

> Amended 2026-11-15 per D-21 (the date example only).

Errors are announced when they appear, programmatically associated with their field, and describe the fix rather than the failure ("Choose today or an earlier date", not "Invalid date"). Focus moves to the first invalid field on a failed save attempt. Error text never relies on colour and always includes a glyph plus wording.

## 12. Cognitive accessibility

This is where the product's simplicity discipline and its accessibility obligations coincide. No accounting or statistical vocabulary reaches the user (enforced by T-80). Every derived number has an explanation panel (doc 12 C-30). Nothing is timed. Destructive actions always name what will be affected and are undoable where technically possible. The three-tap capture path means the most frequent task carries the least cognitive load.

## 13. Testing requirements

> Amended 2026-11-15 per D-04, D-11 (revised) (contrast row and the new screen-size row).

| Check | Method |
|---|---|
| Contrast ratios, all 16 palette and theme pairs, including the toast Undo | Automated token audit in CI |
| Screen sizes | Layout checks at 360 × 640, 320 dp wide, a 600 dp tablet (column at most 560 dp) and landscape |
| Touch target sizes | Automated layout assertion |
| Missing labels | Automated accessibility scan on every screen |
| Text at 200% | Snapshot tests at 100%, 150%, 200% |
| Screen-reader flows | Manual scripts for F-03, F-10, F-14, F-22 |
| Colour independence | Greyscale snapshot review of every chart and status state |
| Keyboard traversal | Manual per screen |
| Reduce-motion | Automated setting toggle test |

Accessibility tests are part of the release gate (doc 31), not a separate track.
