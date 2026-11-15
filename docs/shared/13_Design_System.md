# 13 — Design System

Visual language: **simple, trustworthy, calm, modern, financial, approachable.** Explicitly not a dense fintech dashboard. Generous space, few colours, large numbers, quiet chrome.

---

## 1. Typography

> Amended 2026-11-15 per D-12, FX-24, P1-19a. Added tokens: `hero` and `stat`.

System font stack (Roboto on Android, SF on iOS) — no bundled webfont, keeping the app small and the render fast.

| Token | Size | Weight | Line height | Use |
|---|---|---|---|---|
| `display` | 40 | 600 | 46 | Money available on Home (the Home hero stays 40) |
| `hero` | 36 | 600 | 42 | Report hero figures (prototype `--type-hero`, line 30; used at lines 225 and 260) |
| `figure-lg` | 32 | 600 | 38 | Amount input |
| `figure-md` | 24 | 600 | 30 | Section totals, account balances |
| `title` | 20 | 600 | 26 | Screen titles |
| `stat` | 19 | 600 | 24 | Stat figures (prototype `--type-stat`, line 30; used at line 388) |
| `subtitle` | 17 | 500 | 24 | Section headers, report card titles |
| `body` | 15 | 400 | 22 | Primary content, list rows |
| `body-strong` | 15 | 600 | 22 | Amounts in rows |
| `caption` | 13 | 400 | 18 | Secondary lines, dates, explanations |
| `micro` | 11 | 500 | 14 | Badges, chart axis labels |

Numerals use tabular figures everywhere money appears, so columns align and digits do not jitter as values change.

The tokens `hero` and `stat` are included in the contrast audit (§8). Components must use the tokens, not literal sizes (FX-24).

> No report figure uses `figure-lg` 32. Report heroes use `hero` 36 and stats use `stat` 19 (design doc 33 FX-24; D-12). `figure-lg` is for the amount input only (prototype line 2860).

## 2. Spacing and grid

> Amended 2026-11-15 per D-11 (delegated to the assistant; revised by the owner 2026-11-02), D-11a. The old content maximum of 640 dp is replaced by 560 dp.

4 dp base unit. Scale: `2, 4, 8, 12, 16, 20, 24, 32, 40, 48`.
Screen horizontal padding 16 · card padding 16 · list row vertical padding 12 · section gap 24 · related-element gap 8.
Single-column layout throughout.

**Supported screens**
- **Minimum screen:** 360 × 640 dp, portrait. Every screen is designed and checked at this size.
- **Narrow screens:** at 320 dp wide nothing may break. No control is clipped or hidden.
- **Text size:** text scale up to 200%. No tab label runs together with another. No amount is truncated. Save stays reachable.
- **Tablets (600 dp and wider):** the phone layout shows in a centred column at most 560 dp wide. There is no separate tablet layout.
- **Landscape:** landscape must not break. Save, the tabs and the content stay reachable.
- **Add sheet at 320 × 568 dp:** "Paid from" and "More" sit below the fold. A scroll cue (a partly visible row or a fade) shows that more content exists (D-11a, FX-16). At 360 × 640 dp the sheet fits with no scrolling.

## 3. Colour tokens

> Amended 2026-11-15 per D-04, P1-19a, D-31, BD-13, BD-14. Source of the values: the prototype's `[data-palette=...][data-theme=...]` blocks, lines 14-29 of `docs/design/prototype/Personal Finance App.dc.html`.

Restrained: eight selectable palettes, each with one accent, three semantic signals, a neutral ramp. Money is not colour-coded green and red by default — that is the reflex of a trading app, and it makes ordinary spending feel like failure.

All 8 palettes ship. The user picks one in Preferences. Each palette has a light and a dark theme: 16 pairs in all. The palette `sage` is the default. Its values are the base values below.

**Neutrals, `sage` light** `n-0 #FFFFFF` · `n-50 #F7F8F9` · `n-100 #EDEFF2` · `n-200 #DCE0E6` · `n-400 #9AA3AE` · `n-500 #676C74` · `n-600 #5B6472` · `n-800 #2C333D` · `n-900 #171B21`
**Neutrals, `sage` dark** `n-0 #14171B` · `n-50 #1A1E24` · `n-100 #22272E` · `n-200 #2E3540` · `n-400 #7C8695` · `n-500 #86909D` · `n-600 #A9B2BE` · `n-800 #E2E6EB` · `n-900 #F5F7F9`
`n-500` is the neutral for small secondary text. `n-400` is for decoration only (chevrons, dividers), because it fails 4.5:1 as text in light themes (doc 30 P1-19). The other seven palettes tint their neutrals. See lines 16-29 of the prototype.

**Accent, per palette** (`accent-600` fills buttons and the FAB; `accent-500` and `accent-100` are the mid and tint steps):

| Palette | Light 600 | Light 500 | Light 100 | Dark 600 | Dark 500 | Dark 100 | Prototype lines (light, dark) |
|---|---|---|---|---|---|---|---|
| `sage` | #2F6F5E | #3A8874 | #E3F0EC | #63B49C | #4E9F87 | #1D2E2A | 14, 15 |
| `warm` | #95542A | #C17A3F | #F3E4D3 | #D89A5F | #C17A3F | #33261A | 16, 17 |
| `sophisticated` | #5B4B5A | #7A6579 | #ECE4EA | #A18DA0 | #7A6579 | #2A2430 | 18, 19 |
| `emerald` | #14764F | #1C9463 | #DAF0E3 | #34C285 | #22A06E | #17301F | 20, 21 |
| `midnight` | #7F6220 | #B08A3A | #F3E8D2 | #C9A24A | #B08A3A | #2E2818 | 22, 23 |
| `berry` | #8C3F52 | #B15468 | #F5E1E6 | #D97D91 | #B15468 | #351F27 | 24, 25 |
| `ink` | #141414 | #333333 | #E9E9E9 | #F0F0F0 | #C7C7C7 | #262626 | 26, 27 |
| `slate` | #2C4A6B | #3D6690 | #E1E9F1 | #6F97BE | #557FA8 | #1E2A38 | 28, 29 |

Warm `#95542A` and Midnight `#7F6220` are the darker light-mode accents that the owner accepted (P1-19a). The earlier single accent `#2F6F5E` is the `sage` light value.

**Page background and text-on-fill tokens, per palette**

| Palette | Light page | Light `n-500` | Light `on-accent` | Dark page | Dark `n-500` | Dark `on-accent` |
|---|---|---|---|---|---|---|
| `sage` | #F7F8F9 | #676C74 | #FFFFFF | #14171B | #86909D | #14171B |
| `warm` | #FAF7F2 | #6F6758 | #FFFFFF | #1A1611 | #9C8E79 | #1A1611 |
| `sophisticated` | #F8F8F7 | #6C6964 | #FFFFFF | #17161A | #918D97 | #17161A |
| `emerald` | #F5F9F6 | #596E60 | #FFFFFF | #0E1712 | #7FA08C | #0E1712 |
| `midnight` | #F6F7FA | #676977 | #FFFFFF | #0F1117 | #8289A4 | #0F1117 |
| `berry` | #FAF7F8 | #75666C | #FFFFFF | #1A1015 | #A08893 | #1A1015 |
| `ink` | #F7F7F7 | #686868 | #FFFFFF | #131313 | #909090 | #131313 |
| `slate` | #F7F8FA | #646C75 | #FFFFFF | #12161C | #8590A3 | #12161C |

- `on-accent` is the text and glyph colour on any `accent-600` fill: buttons, the FAB, Save. It is white in light themes and near-black in dark themes. White on the dark-theme accents fails contrast for 7 of the 8 palettes (doc 32 D-04).
- `on-crit` is the text colour on a `critical` fill (Delete, Erase, Merge). It has the same value as `on-accent` in each theme: white in light, the dark page colour in dark.

**Semantic, `sage`**
- Light: `positive #2C7857` · `attention #936019` · `critical #B3453C` · `info #3B6EA5`. Tints: `positive-bg #EAF3EE` · `attention-bg #FBF3E7` · `critical-bg #FAECEA` · `info-bg #EAF0F7`.
- Dark: `positive #5FB68C` · `attention #D69B45` · `critical #DE7A70` · `info #7BA5D6`. Tints: `positive-bg #18251F` · `attention-bg #2A231A` · `critical-bg #2A1D1B` · `info-bg #1A222D`.
- The light `positive` and `attention` values are darker than the earlier `#2E7D5B` and `#B4761E`, so that small text passes 4.5:1 (doc 30 P1-19). `critical` and the `sage` `info` are unchanged.
- `warm` and `berry` use `positive #2A7354`, `attention #8D5C18` and `info #396A9E` in light mode (prototype lines 16 and 24). The other palettes use the `sage` semantic values.
- Each `-bg` tint is a solid surface colour, as listed. The earlier "~8% opacity" wording is replaced.

> The user-facing palette names are colour names only, with no descriptions (BD-14, doc 30 P1-40): Sage, Warm, Plum, Emerald, Gold on dark, Berry, Ink and Slate. They map in table order to the tokens `sage`, `warm`, `sophisticated`, `emerald`, `midnight`, `berry`, `ink` and `slate`. The prototype's design-review wording, such as "Dark-First Premium" (lines 2532-2536, 3898), is not user copy.
> Each palette keeps its own dark page colour, for example `emerald #0E1712`. D-31 means "no true black", not `#14171B` for every palette (BD-13). `#14171B` is the `sage` dark page colour only.

**Semantic usage rules**
- `positive` — only for money coming in and limits met. Never for "you spent less", which is not inherently good.
- `attention` — over a limit, overdue commitment, "some gaps may be missing". Calm, not alarming.
- `critical` — reserved for destructive confirmation and genuine errors. **Never** used for overspending.
- Owed amounts use neutral `n-800` with the word "owed", not red.

## 4. Surfaces, borders, radius, elevation

Surfaces: `background` = n-50, `surface` = n-0, `surface-sunken` = n-100.
Border: 1 dp `n-200`; dividers `n-100`.
Radius: `sm 8` (chips, badges) · `md 12` (cards, inputs) · `lg 20` (bottom sheets, top corners only) · `full` (FAB, avatars).
Elevation: only two levels — `raised` (FAB, bottom sheet) with a soft 8 dp shadow at 8% opacity, and `flat` for everything else. Cards use borders rather than shadows to keep the surface calm.

## 5. Icons

Single outline set, 24 dp default, 2 dp stroke, on a 48 dp target. Categories draw from a curated set of ~40 glyphs covering the default categories plus common user additions. Icons never carry meaning alone — every icon in a functional position has a visible or accessible text label.

## 6. Charts and data visualisation

Four permitted types (doc 12 C-13). Palette: a single-hue sequential ramp derived from the accent for category bars, ordered by size — categorical rainbow palettes are prohibited because they imply meaning that does not exist.
Typical band: `accent-100` fill with a 45° hatch pattern, so it is distinguishable without colour.
Estimates: outlined with a dashed stroke and no fill (INV-13).
Every chart carries a caption stating the decision it supports, and an accessible text alternative listing its values.
Axis labels use `micro`; gridlines are `n-100` and minimal; no 3D, no gradients, no animation beyond a 200 ms entry fade.

## 7. States

| State | Treatment |
|---|---|
| Default | Surface, `n-800` text |
| Pressed | 4% overlay of `n-900` |
| Disabled | 38% opacity, no colour change; always paired with an explanation on attempted use |
| Selected | Filled `accent-100`, `accent-600` text, **plus** weight change |
| Warning | `attention-bg` surface, `attention` text, warning glyph |
| Error | `critical-bg` surface, `critical` text, error glyph, plain-language message |
| Estimate | Dashed outline, `n-600` text, "estimate" label |

## 8. Accessibility contrast

> Amended 2026-11-15 per D-04, FX-02, P1-57, D-12.

All text meets WCAG AA: ≥4.5:1 for body, ≥3:1 for `figure-lg` and above. Interactive elements meet ≥3:1 against their background. Touch targets are ≥48 × 48 dp with ≥8 dp between adjacent targets.

Each of the 16 palette and theme pairs (8 palettes × light and dark) must meet these ratios. The dark theme is a designed palette, not an inversion. The audit covers:
- Body and secondary text on the page and on cards (`n-500` or darker; never `n-400`).
- `on-accent` on `accent-600`: buttons, the FAB, Save.
- `on-crit` on `critical`: Delete, Erase, Merge.
- The Undo text on the toast surface (≥4.5:1).
- The `hero` token (≥3:1, as `figure-lg` and above) and the `stat` token (≥4.5:1, as it is below `figure-lg`).
- Disabled day text in the date picker (≥3:1).

> The 16-pair audit has not run yet. Doc 33 §6 lists the `on-accent` check as not run, and FX-02 records the toast Undo failing in 13 of 16 pairs. This is a build task, not an owner question: the automated token audit in CI covers all 16 pairs (doc 19 §13; D-04). Record the result in the build log.

## 9. Number and currency formatting

> Amended 2026-11-15 per D-13, FX-45, BD-11, BD-12. Changed lines: owed amounts, the new sign rule and the rounding rule.

**One utility, used everywhere.** No component formats money independently.

- Symbol `₹`, prefixed, no space: `₹48,200`.
- **Indian digit grouping**: last three digits, then pairs — `₹1,00,000`, `₹12,34,567`.
- Decimals per `preferences.decimals` (0–2, default 2); trailing `.00` is suppressed in list rows and shown in detail views.
- Storage is always integer paise; display rounds only at render, never in intermediate arithmetic.
- **Totals are exact; rows round for display** (FX-45). A total comes from exact paise and rounds once for display. With paise off, each row rounds on its own. The rows can then differ from the total by ₹1 (for example ₹0.40 + ₹0.40 shows ₹0 + ₹0 against ₹1). That difference is expected.
- Negative asset balances: `−₹1,200` with an "overdrawn" label.
- **Sign on every money row** (D-13): every money row in lists, detail screens and reports shows a `+` or a `−`. Spent shows `−`. Received shows `+`. Money that came back shows `+`. A Moved row shows the sign for the account in view: `−` leaving it, `+` entering it. A detail screen never shows the Spent minus on a Moved record. **Colour is never the only signal of the sign.**
- Owed amounts: absolute value plus "owed". An owed-account balance row shows the word "owed" and no sign, as in the prototype (line 3928; doc 12 C-11; BD-11). A balance row is not a transaction, so this is an exception to D-13.

- A Moved row with no account in view (for example the all-accounts list) shows no sign. It shows an arrow icon and the word "Moved" (BD-12, doc 30 P2-20). This is an exception to D-13: a move is not money in or out.
- Large figures in constrained space abbreviate only above ₹1 crore (`₹1.2 Cr`), never below, and never in a detail view.
- Percentages: whole numbers below 10% show one decimal; above, none. Kept % may exceed 100% or be negative and is displayed as computed with an explanation.
- Dates: `12 Mar` within the current year, `12 Mar 2025` otherwise. Relative labels (Today, Yesterday) in transaction lists only.

## 10. Motion

Purposeful and brief. Sheet present/dismiss 250 ms ease-out · chart entry fade 200 ms · toast 200 ms. No parallax, no celebratory animation, no number count-up — a balance that animates upward is harder to read and implies emotion the product should not add. All motion respects the OS reduce-motion setting, degrading to instant transitions.

## 11. Theme

> Amended 2026-11-15 per D-31, D-04, BD-13.

Light and dark. Dark is a designed palette with equal contrast compliance (§8). Dark is a designed dark grey, for example `#14171B` in the default palette. There is no true-black variant, and no OLED option (D-31). No dark page colour is `#000000`. Each palette keeps its own dark tint (BD-13). Theme changes apply immediately without restart. Charts, chart bands, and estimate treatments have explicit dark-mode variants. The user also picks one of the 8 palettes in Preferences (§3).

> OPEN: G-60 undecided ("follow system" theme option). The earlier text said "system-following". The prototype has only a "Dark theme" switch (line 3877). Doc 30 §9 (the D-31 row) lists system, light and dark. Does a "follow system" option ship?

## 12. Tone of voice

Plain, calm, second person, present tense. Short sentences. No exclamation marks. No accounting or statistical vocabulary (enforced by T-80). Never congratulatory about spending less; never admonishing about spending more. Uncertainty is expressed in words ("about", "around", "roughly"), never in symbols or intervals.

Examples: "You have ₹51,200" · "Paid ₹18,400 toward your card" · "₹700 was spent but not recorded" · "A few things may be missing — check your balance?" · "Once you've used this another month, I can compare."
