---
name: ui-design
description: Design a website, web app screen or component the way a good designer does — purpose first, then structure, hierarchy, spacing, colour, depth, states and motion, each decided on purpose — and review or redesign existing UIs against the same rules. Covers the design process, principles, typography, spacing and layout, colour, depth, components, app patterns (dashboards, settings, tables, forms, search, shops), the five states of every data screen (loading, empty, error, overflow, loaded), landing pages (hero, copy, proof, pricing, avoiding the generic AI look) and motion. Use when planning or designing any page, screen or component, when a UI looks messy, boring, cluttered, generic or "AI-made", when asked to improve, critique or review a design, or before writing a UI's code.
---

# UI design

Design is a set of decisions that solve a problem for a user. A page made of defaults (the font the tool
picked, everything centred, a purple gradient, three emoji cards) blends in because nobody decided anything.
A good page is one where every font, colour, size, gap and element was chosen for this product and this
user, and where nothing makes the user stop and think.

This skill is the method and the rules. The files next to this one, read as the task needs them:

| File | Read it for |
|---|---|
| `references/process.md` | **Always first.** How a design is made: purpose, site or app, research and references, content first, the order of work, testing, shipping |
| `references/principles.md` | **Always.** The rules everything else follows: don't make people think, conventions, simple is not minimal, grouping, hierarchy, consistency, decisions over defaults |
| `references/typography.md` | Hierarchy with size, weight and colour; type scales, line height, fonts, text and numbers |
| `references/spacing-layout.md` | The spacing scale, grouping by space, inner vs outer, alignment, boxes and layout, responsive behaviour |
| `references/colour.md` | Greys by lightness, one accent, meaning, light and dark themes, status colours, contrast |
| `references/depth.md` | Shades and shadows, raising and sinking, highlights and gradients, borders |
| `references/components.md` | Buttons, links, fields and controls (which control for which choice), cards, rows, tabs, navigation, tables, pills, icons, images |
| `references/app-patterns.md` | Dashboards, numbers and charts, filters, settings panels, forms, search, product pages and shops |
| `references/states.md` | **Any screen that shows data.** Its five versions: loading (spinner timing, 1:1 skeletons, no flicker or layout shift, refresh, optimistic updates), empty (first time, no results, all done, each with its own SVG), error (retry, error ID, partial failure), forms under load, overflow and missing data |
| `references/landing-pages.md` | Websites and landing pages: hero, headline and copy, sections, proof, pricing, the generic-AI look and how to leave it, signature element |
| `references/motion.md` | When motion earns its place, timing and easing, and working recipes (hover, sliding highlight, flip, add-to-cart, draw, shake, morph) |
| `references/review.md` | Reviewing or redesigning an existing UI: the order to fix things in, the checklist, the common mistakes and their fixes |

## Designing something new

1. Read `process.md` and `principles.md`, then the references for what you're designing (a dashboard:
   `app-patterns.md` and `states.md`; a marketing page: `landing-pages.md`; always the type, spacing,
   colour and depth ones before choosing values).
2. **Purpose.** Write down, before any layout: what the page or screen exists for, who uses it, and the one
   thing they come to do or learn. Decide whether it's a website (content, persuasion: more design, less
   interaction) or a web app (a tool: functional, fast, obvious). If the user hasn't said, ask or state
   your assumption.
3. **References.** Name how good real products solve the same problem (the pattern, not the look), and
   take the pattern; originality goes into small touches.
4. **Content and structure.** List the real content (headlines that say something, the actual fields,
   real-length values) and group it. Sketch the boxes: rows and columns, what sits where on a phone, a
   laptop and a wide screen.
5. **Decide in order:** the one element the screen exists for → layout → hierarchy → spacing → colour →
   depth → states (hover, focus, selected; for data: loading, empty, error, overflow, loaded) → motion.
   Each step's rules are in its reference. Write the decisions down as tokens (font, accent hue, radius, scale) before styling anything.
6. **Build it** with the project's design system (the `design-system` skill, if the project uses it: its
   tokens are these rules as CSS). Real content, never lorem ipsum.
7. **Check it** (below) and fix until it passes.

## Reviewing or redesigning

Follow `references/review.md`: screenshot it (both themes, phone and desktop), find the screen's purpose,
then go through the review order (layout before type before colour before depth) and the checklist, and
write each problem with its fix. Fix one problem at a time, starting with what hurts the user most.

## Check

- Look at it: render headless (never a window on the user's screen) at 1280px and 390px wide, in light and
  dark if it has both, and read every screenshot.
- Zoom out (or shrink the screenshot): the main thing on each screen still stands out first.
- Render each data screen in all five states (`references/states.md`, Check), with messy real data.
- Go through `references/review.md`'s checklist. Every "no" is a fix.
- Would a first-time user know what to do next without thinking? If there's doubt, simplify.

## Hand back

What the design is for and the decisions taken (layout, type, accent, depth, the main element per screen),
screenshots' paths, and anything left open (copy to confirm, content still placeholder). For a review: the
problems in order of impact, each with its fix.
