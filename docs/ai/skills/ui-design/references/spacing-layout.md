# Spacing and layout

Spacing's most important job is grouping: related things close, separate groups apart. Consistency comes
first: one wrong value used everywhere looks better than random right ones.

## The scale

- Spacing in rem, 1rem = 16px, in 0.25rem steps: 0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, then bigger steps for
  layout (2.5, 4, 6, 10rem). Every value divisible by 4px; never 30px or 1.1rem. Small values step
  linearly, big ones grow faster.
- **Three values do most of the work:** 0.5rem inside a group, 1rem by default, 1.5rem between groups;
  2rem between sections (landing pages go further, up to 6–10rem between big sections).
- The same three work as corner radii: 0.5rem for controls, 1rem for cards and panels, 1.5rem large.

## Rules

- **Default 1rem** between elements; most elements are 1rem text. Then tighten within groups and widen
  between them.
- **Inside a group less than 1rem** (0.5rem, or 0.25–0.75 for very close items); **between groups**
  1.5–2rem (1rem when space is tight). The gap between groups is still smaller than the outer space.
- **Inner spacing smaller than outer spacing.** A button's icon-to-text gap is smaller than its side
  padding; a card's gaps are smaller than its padding. Equal is allowed; inner bigger than outer looks
  broken and confusing. Exception: items with a different purpose (like / dislike) get a bigger gap.
- **Start with too much space, then reduce.** Start from 1.5–2rem and come down; never start from 0.5rem and
  creep up. A little extra space is always better than a little tight; tight spacing hurts usability.
- **Buttons:** 2–3× more padding on the sides than top and bottom (0.5rem 1rem; 0.75rem 1.5rem for large).
  Text has more visual noise left and right, so equal padding looks bloated. Grouped buttons: 1rem gap.
- **Things that read left to right** (inputs, toggles, rows): 0.5–1rem horizontal padding.
- **Cards:** padding at least as big as the corner radius. 1–1.5rem for most; add vertical padding when a
  card holds many stacked items (1.25rem).
- **Grid of cards:** the gap between rows is double the gap between columns (the text under each picture
  sits close to the next row otherwise).
- **First section:** generous, 2rem, reduce to 1.5rem if too much.
- **Rows with ends:** push items apart with `justify-content: space-between` instead of a fixed gap.
  Actions go on the right; people expect them there.
- **Mixed heights in a row:** give controls one explicit height (a toggle beside inputs and dropdowns), so
  the row looks balanced. Icon buttons are squares.
- **Optical balance** beats measured equality: trim text boxes, nudge icons.
- Check it scaled back to real size, and compare with where you started.

## Layout

- **Design the layout before styling anything.** Every section is a parent box with child boxes; write the
  tree (with descriptive class names: `header-left`, `stats-top`, `cards-grid`) before HTML. A responsive
  layout is moving those boxes between rows and columns.
- **Key content first.** The numbers, the answer, the thing the page is for sit at the top; the controls sit
  beside what they change (filters in a column next to the chart, not in a box above the data).
- **Flex by default, grid for fixed structure.** Flex for rows that flow and wrap; grid when you need rows
  and columns to line up or need control over each child.
- Flex parent: `display: flex; flex-wrap: wrap; gap: 1rem`. Children sized with `flex: <grow> <shrink>
  <basis>`, e.g. `flex: 1 1 300px`. Give siblings the same fixed basis or the largest one hogs the space;
  give the main child a bigger grow (`flex: 3 1 300px`) to make it the biggest. `flex: 0 1 200px` for a
  child that mustn't grow.
- **Cards that wrap on their own:** `grid-template-columns: repeat(auto-fit, minmax(min(300px, 100%),
  1fr))` — the same card size at 1, 2 and 3 columns, never overflowing a phone.
- **Text with media:** two columns on wide screens (text, then image), stacked on phones. Two-column heroes
  are easier to make work everywhere than one-column ones.
- **Content width:** cap it (`width: 90%; max-width: 1080–1280px; margin-inline: auto`). Full-width content on a
  big screen looks cluttered and makes long lines.
- **Align cards' insides:** when cards have different text, line prices and buttons up with `subgrid`;
  `margin-top: auto` on the button only works if nothing sits under it.
- Images `width: 100%` (or `max-width: 100%`) so they never leave the screen; `aspect-ratio` keeps a
  thumbnail's shape.
- A header: `display: flex; justify-content: space-between`; a growing middle child (search) capped with
  `max-width`.
- **Sticky:** header `position: sticky; top: 0`; sidebar `position: sticky; top: <header height>` with
  `align-self: flex-start` in a flex parent. A booking or buy box stays sticky beside a long page so the
  button is always there when people decide.
- `position: absolute` needs a positioned parent (`relative`); `fixed` doesn't move on scroll.

## Responsive

- Sketch each breakpoint first: what becomes one column on a phone, where the last column goes on a tablet
  (often the next row), what hides.
- Aim for one layout that works from a 4K screen to a small phone, not a list of device sizes. Most of
  it comes from wrapping flex and auto-fit grids; media queries are for what still breaks.
- Write media queries **last** in the stylesheet so earlier rules don't override them. A typical phone
  breakpoint is around 50rem (800px) for app shells.
- On small screens: hide what isn't essential (the search field becomes an icon), stop secondary items
  growing, push the account menu right, collapse navigation into a menu button.
- A sidebar on a phone: take it out of the flow and slide it over the content (absolute or fixed, toggled
  with a class), never by shifting the whole UI.
- Hover effects only for devices with a pointer: `@media (hover: hover)`, so they don't stick on touch.
- Use `clamp()`, `min()`, `max()` and viewport units for sizes that should scale, instead of fixed px.
- Responsive images: `<picture>` with a cropped `<source media="(max-width: …)">` for phones; WebP.
- Full-height sections can snap: `scroll-snap-type: y mandatory` on the scroller, `scroll-snap-align:
  start` on each section. Use sparingly.
- Test at phone width before calling it done.
