# Owner design brief (2026-12-28), verbatim

> Owner answers at intake (2026-12-28): Phase 5 Tasks 11 and 14 are committed, then the build stops. Design authority (prototype vs this new direction) is **decided after the audit**: the plan shows both, with mockups. Viewports: **phone sizes only** (360x800 and 412x915, light and dark). Glass method (blur via a new package vs translucent layers with no blur) is **decided in the plan**.
>
> Context note: the brief says "Phase 4"; the app has Phases 1-4 signed off and Phase 5 logic (no screens) in progress. The audit covers the screens that exist.

---

# Phase 4 — UI/UX Design Audit and Visual Refinement

Phase 4 is the stopping point. Do not start Phase 5 or any subsequent phase.

I want to improve the visual design, information hierarchy, and overall user experience of the existing personal finance tracker before continuing development.

## OBJECTIVE

Make the user's financial position understandable within seconds, then make the application visually refined.

The design philosophy is:

**Financial clarity first. Visual sophistication second. Engineering consistency throughout.**

This is a personal finance application, not a generic SaaS dashboard.

## SUBAGENT DELEGATION

Use Claude Code's subagent capabilities.

Create two focused subagents:

**Subagent 1 — UI/UX Design Specialist**
- Audit all existing screens.
- Evaluate visual hierarchy, information density, spacing, typography, navigation and usability.
- Identify what deserves visual prominence on each screen.
- Propose a cohesive design direction incorporating the requested visual concepts.

**Subagent 2 — Frontend Architecture and Accessibility Reviewer**
- Inspect the frontend architecture and styling conventions.
- Identify reusable component and design-token opportunities.
- Review responsive behavior, accessibility and contrast.
- Identify potential implementation risks and areas where visual changes could break existing functionality.

IMPORTANT: Subagents start without our conversation context.

Pass each subagent a complete brief containing:
- The application's purpose.
- Existing technology stack.
- Application run command.
- Screen and component inventory.
- Current development status.
- This entire design brief.
- All relevant implementation constraints.

The main agent must coordinate their work and synthesize the findings.

## STEP 1 — AUDIT (NO CODE CHANGES)

First, inspect the repository and understand the existing application.

Identify all screens, shared components and existing functionality.

Run the application locally.

Capture baseline screenshots of every existing screen at desktop and mobile sizes.

For each screen, document:

1. What is the single most important thing the user needs to understand?
2. What currently competes with that information?
3. What should receive greater visual prominence?
4. What should be reduced, simplified or removed visually?
5. Which existing components need redesign?
6. What accessibility or responsive issues exist?

Pay particular attention to:
- Dashboard and financial overview.
- Income and expenses.
- Transactions and transaction details.
- Budgets.
- Savings and investments.
- Financial reports and charts.
- Forms and input flows.
- Empty, loading and error states.

Do not assume every listed screen exists. Use the actual repository inventory.

## STEP 2 — PROPOSE A DESIGN DIRECTION

Explore and evaluate these visual concepts:

### Visual hierarchy
- One primary visual element per screen.
- Establish hierarchy through size, weight and spacing before color.
- Important financial figures must be immediately recognizable.
- Secondary information must remain accessible without competing.

### 8-point spacing grid
- Base spacing: 8px.
- Allow 4px for tight internal spacing.
- Use consistent multiples of 8 for larger spacing.
- Avoid arbitrary spacing values.

### Typography
- Establish a cohesive scale of 5–6 sizes.
- Use consistent font weights and line heights.
- Use tabular numerals for financial figures.
- Distinguish financial amounts, section headings, body text and supporting metadata.

### Full-bleed hero
- Apply to the dashboard only.
- Highlight the most important financial figure.
- Ensure recent transactions remain visible without unnecessary scrolling at the primary desktop viewport.
- Do not sacrifice useful information for aesthetics.

### Layered glass
- Maximum two glass layers.
- Reserve them for the dashboard hero and appropriate overlays.
- Never place glass effects behind tables, lists or forms.
- Maintain text readability and contrast.

### Ambient lighting
- Subtle static radial gradients and background illumination.
- Background only.
- No distracting animations or excessive visual effects.

### Overall design language
Establish:
- Color and semantic color tokens.
- Typography tokens.
- Spacing tokens.
- Border radius.
- Elevation and shadows.
- Background and surface hierarchy.
- Consistent component states.

The design must remain cohesive across every screen.

## STEP 3 — PRESENT THE DESIGN PLAN AND STOP

Before modifying any code, present:

1. Audit findings.
2. Recommended visual direction.
3. Proposed design system.
4. Screen-by-screen redesign plan.
5. Components requiring modification.
6. Accessibility and responsive considerations.
7. Potential technical limitations.
8. Before screenshots.

Show visual references or mockups if they can be produced using the existing tooling.

**STOP HERE. Wait for my explicit approval before implementing anything.**

## STEP 4 — IMPLEMENTATION (ONLY AFTER APPROVAL)

Once approved, implement the design systematically.

Constraints:

- Presentation changes only.
- No business logic changes.
- No database schema modifications.
- No API contract changes.
- No financial calculation changes.
- No mock financial data.
- No removal of existing functionality.
- No new dependencies without asking.
- No network requests without asking.

Create reusable design tokens in a centralized location.

Avoid hardcoded design values in individual screens when a reusable token is appropriate.

Preserve the existing architecture wherever possible.

## STEP 5 — QUALITY ASSURANCE

After implementation:

- Capture before-and-after screenshots of every screen.
- Verify desktop and mobile layouts.
- Run existing tests.
- Run linting and type checks where available.
- Verify the production build.
- Check typography and financial figure alignment.
- Verify contrast and accessibility.
- Confirm that existing workflows still function.
- Check for visual inconsistencies between screens.

Do not claim a test or visual inspection passed unless it was actually performed.

## STEP 6 — DOCUMENTATION AND FUTURE CONSISTENCY

Create `DESIGN.md` documenting:
- Design philosophy.
- Visual hierarchy rules.
- Spacing system.
- Typography scale.
- Color tokens.
- Surface and elevation rules.
- Glass and ambient lighting guidelines.
- Component conventions.
- Accessibility requirements.
- Responsive design rules.

Update `CLAUDE.md` to reference `DESIGN.md` and explicitly instruct future development phases to follow the established design system.

Do not overwrite unrelated existing instructions in CLAUDE.md.

## FINAL DELIVERABLE

Provide a report containing:
- Screens audited.
- Design decisions.
- Files and components modified.
- Design tokens established.
- Subagent contributions.
- Before-and-after screenshots.
- Test, lint, type-check and build results.
- Outstanding issues.

Remember: Phase 4 is the stopping point. Do not proceed to Phase 5.

The priority is a coherent, premium-quality financial product that is genuinely easier to use, not merely more visually impressive.
