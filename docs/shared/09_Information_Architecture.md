# 09 — Information Architecture

Five destinations, one persistent creation action. A sixth destination would be a design failure.

---

## 1. Navigation model

> Amended 2026-11-15 per D-08, P2-03.

```
Bottom tab bar (persistent): five tabs
├── Home          "How am I doing right now?"
├── Transactions  "What exactly happened?"
├── Reports       "Help me understand my behaviour"
├── Plan          "What repeats, and what limits did I set?"
└── Settings      "Configure, protect, and own my data"

Add button (floating, bottom-right, above the tab bar)
└── [ + ]         Add transaction — one meaning, on every tab and child screen
```

The add action is a floating button, not a tab. It sits at the bottom-right, above the tab bar (prototype line 560: 56 dp circle, 16 dp from the right edge). It has one meaning everywhere: add a transaction. It opens a bottom sheet over the current context and returns there on dismissal, so recording never costs the user their place. The button never changes its label or action on a child screen. "Add a regular bill" is an inline button on the Regular bills screen, not a variant of this button (doc 30 P2-03).

---

## 2. Screen inventory

> Amended 2026-11-15 per D-06, D-06a, D-14, D-29, Q-10, BD-07. Changed rows: S-11 and S-13 (parent), S-27 to S-29 (one "Your data" screen, doc 11 S-27), S-31 (type). New rows: S-46 and S-47 (doc 11).

| ID | Screen | Type | Tier | Parent |
|---|---|---|---|---|
| S-01 | Home | Tab root | P0 | — |
| S-02 | Add transaction | Bottom sheet | P0 | Global |
| S-03 | Account picker | Bottom sheet | P0 | S-02, S-11 |
| S-04 | Category picker | Bottom sheet | P0 | S-02 |
| S-05 | Payee input | Inline + sheet | P0 | S-02 |
| S-06 | Date picker | Modal | P0 | S-02 |
| S-07 | Transactions list | Tab root | P0 | — |
| S-08 | Transaction detail | Screen | P0 | S-07, drill-downs |
| S-09 | Edit transaction | Bottom sheet | P0 | S-08 |
| S-10 | Filter & search | Bottom sheet | P0 | S-07 |
| S-11 | Accounts list | Screen | P0 | S-01 |
| S-12 | Account detail | Screen | P0 | S-11, S-01 |
| S-13 | Create / edit account | Screen | P0 | S-11, S-19 (account set-up) |
| S-14 | Balance check | Bottom sheet | P0 | S-12, S-01, S-19 |
| S-15 | Reports hub | Tab root | P0 | — |
| S-16 | R-01 This month | Screen | P0 | S-15 |
| S-17 | R-02 Where it goes | Screen | P0 | S-15 |
| S-18 | R-03 Limits | Screen | P0 | S-15 |
| S-19 | Settings | Tab root | P0 | — |
| S-20 | Categories list | Screen | P0 | S-19 |
| S-21 | Create / edit category | Bottom sheet | P0 | S-20 |
| S-22 | Plan hub | Tab root | P0 | — |
| S-23 | Commitments list | Screen | P0 | S-22 |
| S-24 | Create / edit commitment | Screen | P0 | S-23 |
| S-25 | Limits list | Screen | P0 | S-22 |
| S-26 | Create / edit limit | Bottom sheet | P0 | S-25 |
| S-27 | Your data (backup, restore, export, import, erase) | Screen | P0 | S-19 |
| S-28 | Export (part of S-27) | Section of S-27 | P0 | S-27 |
| S-29 | Import (part of S-27) | Section of S-27 | P0 | S-27 |
| S-30 | Preferences | Screen | P0 | S-19 |
| S-31 | Onboarding | Flow (3 steps: accounts, regular bills, record one expense; Skip on every step) | P0 | First launch |
| S-32 | Category drill-down | Screen | P0 | S-16, S-17 |
| S-33 | Payee drill-down | Screen | P0 | S-32 |
| S-34 | R-04 What changed | Screen | P1 | S-15 |
| S-35 | Monthly Review | Mode of S-34 | P1 | S-01 card |
| S-36 | R-05 Over time | Screen | P1 | S-15 |
| S-37 | R-06 Regular bills | Screen | P1 | S-15 |
| S-38 | Insight detail | Screen | P1 | S-01, S-15 |
| S-39 | Detected commitment review | Bottom sheet | P1 | S-23, S-01 |
| S-40 | Payees list | Screen | P1 | S-19 |
| S-41 | App lock | Screen | P1 | Launch |
| S-42 | Widget config | System surface | P1 | OS |
| S-43 | Catch-up entry | Mode of S-02 | P1 | S-02 |
| S-44 | Split transaction | Bottom sheet | P2 | S-08 |
| S-45 | Diagnostics | Screen | P2 | S-19 |
| S-46 | Turn on app lock | Flow (up to 3 screens) | P1 | S-41 |
| S-47 | Rename category | Bottom sheet | P0 | S-21 |

**47 screens: 34 P0, 11 P1, 2 P2.**

---

## 3. Tab contents

> Amended 2026-11-15 per D-29, Q-2, Q-10, Q-11, P1-08a, D-14, FX-07, BD-06, BD-07, BD-08, BD-09. Changed paragraphs: Reports (S-15), Plan (S-22), Settings (S-19).

**Home (S-01).** Four elements only: Money available (M-02) with Owed (M-03) on a separate line · Left to spend (M-13) · Spent this month (M-04) with its comparison · at most one insight card. Plus a reliability sentence when the state is not "Reliable", and the Monthly Review card in the first week (P1).

**Transactions (S-07).** Reverse-chronological list, grouped by day, with a sticky period header. Filter and search entry point. The landing zone for every drill-down.

**Reports (S-15).** The folded hub, as built (prototype lines 3144-3169). From top to bottom:
1. A one-line intro.
2. A reliability banner when the data has gaps, otherwise a one-line status note.
3. A Monthly review banner when last month has spending.
4. Six rows: Overview, Limits, What changed, Regular bills, Drifting categories, Seasons & year-on-year.
5. A one-line note on how comparisons are made.

The "Save a report as a PDF" button is after P0 (BD-06). The first build has no PDF button.

Each row shows a live answer, or the named unmet condition, as its subtitle (prototype lines 3136-3142). The hub is informative, not a menu. It replaces the earlier layout of six cards. The component is C-31 in doc 12.
"Where it goes" (R-02) is reached from Overview (multi-month view, Period breakdown). A direct link must also exist, so that "Where it goes" opens in 3 taps or fewer from the Home tab (P1-08a, FX-15).

> The direct link to "Where it goes" is on Overview, as in the prototype: each month row opens it (line 3324; BD-08, P1-08a).
> OPEN: G-30 undecided (income versus expense trend inside Overview, or the separate "Over time" report R-05).
> Drifting categories and Seasons & year-on-year are later screens (phase 6 or after; P1/P2; outside the P0 release; engineering doc 28). They get screen IDs when that phase is planned. The prototype labels "S-38 Drift" and "S-39 Seasons" (lines 3069-3070) belong to its jump list, which is scaffolding (G-67), and they clash with S-38 and S-39 in §2.

**Plan (S-22).** The Plan hub, as built (prototype lines 3559-3584). From top to bottom:
1. A "Left to spend this month" hero with a one-line note: bills still to come and the buffer kept back.
2. "The maths": Money available, Bills still to come, Buffer kept back, Left to spend.
3. A Regular bills row that opens Commitments (S-23). It shows the total monthly load and the next due bill, for example "₹X a month, next: Rent in 3 days" (doc 30 P2-10). This replaces the prototype's stub row "Rent, subscriptions, utilities".
4. Spending limits as bars, with "N over" or "all on track".
5. A "Manage limits" button that opens Limits (S-25).

Creation and editing of regular bills and limits live here. The "N left" count and the Bills still to come amount describe the same set of bills (FX-07). The rule "Card-paid bills count when the card is due" (FX-07, D-20) shows in the Left to spend explanation, as in the prototype (line 2481; BD-09).

> With no accounts, Left to spend shows nowhere. Home and the Plan hero show the same figure, so both show an "Add an account" prompt instead (FX-28; design doc 33 lines 53 and 166).

**Settings (S-19).** Account set-up (add, edit, archive; shows no balances) · Categories · Payees (P1) · Balance check · Regular bills · Spending limits · Preferences · App lock (P1) · Home screen widget · Your data (S-27: backup, restore, export, import and erase on one screen) · Getting started · About and limitations. Accounts, with their balances, live only under Home (S-11, D-14, BD-07). Settings keeps account set-up only. As in the prototype, Settings also lists Regular bills and Spending limits (BD-07). Those rows open the same screens as Plan (S-23, S-25).

---

## 4. Drill-down paths

> Amended 2026-11-15 per D-14, BD-07. Changed lines: the Settings paths.

```
Home → Money available      → S-11 Accounts → S-12 Account → transactions
Home → Left to spend        → breakdown panel → S-23 Commitments
Home → Spent this month     → S-16 This month → S-32 Category → S-33 Payee → S-08
Home → Insight card         → S-38 → filtered S-07
Reports → any L1 number     → L2 breakdown → L3 transactions → S-08
Plan → Limit                → S-18 → filtered S-07
Plan → Commitment           → occurrences → matched S-08
Settings → Balance check    → account chooser → S-14 Balance check
Settings → Account set-up   → S-13 (add, edit, archive; no balances shown)
Settings → Regular bills    → S-23 Commitments
Settings → Spending limits  → S-25 Limits list
```

Every aggregate is tappable. The four structurally exempt figures (doc 08 §9) open an **explanation panel** instead of a transaction list, so no tap is ever a dead end.

---

## 5. Modal and sheet inventory

| Surface | Type | Dismissal | Preserves context |
|---|---|---|---|
| Add transaction | Bottom sheet, expandable | Swipe down or Save | Returns to origin |
| Pickers (account, category, payee) | Bottom sheet | Selection or dismiss | Returns to add sheet with state |
| Date picker | Modal | Confirm or cancel | Same |
| Balance check | Bottom sheet | Complete or skip | Returns to origin |
| Filter & search | Bottom sheet | Apply or clear | Applies to list beneath |
| Edit transaction | Bottom sheet | Save or cancel | Returns to detail |
| Delete confirmation | Alert | Confirm or cancel | Names linked records |
| Detected commitment | Bottom sheet | Confirm or dismiss | Returns to origin |

Bottom sheets are used for creation and selection; full screens for browsing and analysis; alerts only for destructive confirmation.

---

## 6. In-app deep links

Internal routes used by the widget, notifications, and insight actions:

| Route | Target | Used by |
|---|---|---|
| `/add?chip=spent` | S-02 preset to Spent | Widget, Home FAB |
| `/add?chip=moved` | S-02 preset to Moved | — |
| `/balance-check?account=<id>` | S-14 | Reliability prompt, notification |
| `/report/this-month?period=<p>` | S-16 | Monthly Review card |
| `/report/what-changed?period=<p>&mode=review` | S-35 | Monthly Review card |
| `/transactions?filter=<spec>` | S-07 filtered | Insight actions, drill-downs |
| `/commitment/<id>` | S-24 | Price-change alert |
| `/limit/<id>` | S-26 | Pace warning |

Routes are internal only. No route accepts external input, and none opens a network resource.

---

## 7. Back navigation and context preservation

**Rule.** Back always returns to the point of origin, never to a tab root.

Each tab maintains an independent navigation stack. Drilling from Home into a report and then into transactions builds a stack on the Home tab; the Reports tab retains its own separate position. Switching tabs never destroys a stack. Filter state, period selection, and scroll position survive both back-navigation and tab switching within a session, and are restored on app resume.

**Unsaved input.** Dismissing the add sheet with a non-empty amount prompts to discard. Nothing else in the product blocks navigation.
