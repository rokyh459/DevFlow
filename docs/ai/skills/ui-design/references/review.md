# Reviewing and redesigning a UI

## How to review

1. **See it.** Screenshot it at desktop (1280px) and phone (390px) width, in light and dark if it has
   both, scrolled through. Zoom out once.
2. **Find its purpose.** What is this screen for, and what's the one thing a user comes to do or learn?
   If you can't tell in five seconds, that's the first finding.
3. **Strip it mentally.** Imagine it with every style removed: are the groups and the order right? Most
   problems are layout problems wearing styles.
4. **Go through the order below,** fixing one thing at a time, starting with what hurts the user most.
   Each fix in the system's terms ("price → the biggest text, label muted above"; "gap between rows 2×
   the gap between columns").
5. **Re-check** after each round: the main thing stands out zoomed out, nothing makes you think.

## The order

1. **Placement:** key content first; controls beside what they change; one primary action, where people
   expect it; nothing pushing the answer below the fold.
2. **Grouping and spacing:** related close, unrelated apart; inner < outer; one scale; no equal-spacing soup.
3. **Hierarchy and type:** one thing bold, one coloured, the rest muted; one font, few sizes; consistent
   type across controls.
4. **Colour:** grey first; accent only with meaning; status colours people know; both themes.
5. **Depth and borders:** thick borders out; shades and shadows in; raise the interactive, sink the
   secondary.
6. **Context and states:** numbers with comparison; charts with axis, tooltip, previous period; empty,
   loading, no-results and error states; hover on everything clickable.
7. **Conventions and expected features:** icons in nav, search, breadcrumbs, profile, theme switch, the
   right control for each choice, duplicates removed.
8. **Craft:** alignment, equal heights, optical balance, radius consistency, polish in every section.

## Checklist

**Purpose and flow**
- [ ] The screen's purpose is clear in five seconds; the key element is the most prominent thing.
- [ ] There's one obvious next action; the primary button is the only primary.
- [ ] Nothing makes a first-time user stop and think (what's clickable, what happens next).
- [ ] The main path has no unnecessary step (login wall, hidden dropdown layer, Apply button).

**Layout and spacing**
- [ ] Content first, controls beside what they change.
- [ ] Every gap from one scale (0.25rem steps); inside groups smaller than between groups; inner padding
      ≥ inner gaps; buttons wider than tall in padding.
- [ ] Grids: row gap 2× column gap; cards equal width; prices and buttons aligned.
- [ ] Width capped on big screens; works at 390px with nothing overflowing.

**Type and hierarchy**
- [ ] One font family (or a display + body pair with jobs); one base size; ≤ 3–4 sizes in an app view.
- [ ] Most text muted, the important at full contrast; labels the values explain are gone.
- [ ] Line heights: headings ~1.2, body ~1.6, small ~1.8; no margins between text instead of line height.
- [ ] Clickable text looks clickable; numbers aligned with tabular figures.

**Colour and depth**
- [ ] Greys differ only in lightness; one accent, used only where it means something.
- [ ] Lighter = closer in both themes; raised things have a shadow, secondary areas are sunk.
- [ ] No thick borders around everything; no border on what a shade already lifts.
- [ ] Light theme exists (or follows the system) and nothing disappears in it (yellow on white).
- [ ] Text contrast readable (body ≥ 4.5:1).

**Components and states**
- [ ] Native controls styled to the theme; one radius and height per row of controls.
- [ ] Hover on everything clickable (inside `@media (hover: hover)`), visible focus, clear selected state.
- [ ] Empty, loading (named step, real progress), no-results (suggestions) and error states designed.
- [ ] Missing content handled (placeholder image, "New").
- [ ] Numbers have context (change, comparison); charts have axis, tooltip, comparison.

**Generic-look check (websites)**
- [ ] No purple gradient wash, no everything-centred hero, no emoji feature cards, no fake logos or stats.
- [ ] The headline says something specific; the hero shows the product.
- [ ] A reassurance line under the main button; real proof near it.

## Common mistakes and their fixes

| Seen | Fix |
|---|---|
| A wall of same-styled text | Calm it all, then lift the 1–3 things people need; drop obvious labels; pockets with space between |
| Nine filters in a box above the numbers | Numbers first; filters in a column beside the chart; remove duplicates and Apply |
| "Visitors: 24.8k" as text | A KPI card: label, big number, change vs last period, sparkline |
| A bar chart with no scale or values | Axis with soft grid lines, tooltip with exact value, dashed previous period |
| Thick borders on every box | Remove; separate with space and one shade lighter; thin line only where needed |
| Mixed fonts and sizes across controls | One family and the base size for all controls |
| Browser-default controls on a dark page | Style them to the theme |
| Everything coloured | Grey first, accent only on data, the active, the primary |
| Two equal buttons competing | One filled primary, one quiet secondary |
| Flat UI with no hierarchy | Page darkest, surfaces middle, interactive lightest + small shadow; sink the table |
| Same 0.5rem gap everywhere | Group 0.5rem, default 1rem, groups 1.5rem, sections 2rem |
| A radio list for important options | Option cards with icon, title, description, check; selected raised |
| "No data" | Heading, one line, primary + secondary action |
| A spinner for a long job | Named step, count, determinate bar |
| "0 results" | Did-you-mean and related items |
| Card content poking into big corners | Padding ≥ radius, or a smaller radius |
| Button inside a clickable card's link | Stretched link + button above it |
| Icon invisible on a light photo | Dark circle behind it, or dark fill with a light edge |
| Equal cards with no starting point | Make one bigger, or emphasise the recommended one |
| Hover effects sticking on phones | `@media (hover: hover)` |
| Dark-only UI | Add light (or follow the system), re-check accents |
| Generic AI landing page | Type, layout, colour, content, signature, craft — see `landing-pages.md` |
