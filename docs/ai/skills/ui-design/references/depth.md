# Depth

Depth makes a flat UI read as layers: what's raised is important and interactive, what's sunk is
secondary. It's one of the few things "less design" doesn't remove, and it's cheap: a few shades and
three shadows. Four shades of grey and some shadow can change a dashboard completely.

## The recipe

1. **Three or four shades of one hue,** differing only in lightness: page darkest, surfaces in the
   middle, interactive and important items lightest. Light comes from above, so the top layer is the
   lightest and closest to the user — in both themes.
2. **Three shadows,** each made of a light inset top edge, a tight dark shadow and a wide soft one:
   ```css
   --shadow-s: inset 0 1px 2px #ffffff30, 0 1px 2px #00000030, 0 2px 4px #00000015;
   --shadow-m: inset 0 1px 2px #ffffff50, 0 2px 4px #00000030, 0 4px 8px #00000015;
   --shadow-l: inset 0 1px 2px #ffffff70, 0 4px 6px #00000030, 0 6px 10px #00000015;
   ```
   Combining a darker short shadow with a lighter long one looks far more real than one shadow. Raise a
   level by pushing offsets and blur a few pixels and the highlight's alpha up.
3. **Assign the layers:** page `bg-dark`; sections and cards `bg`; the interactive things inside them
   (inputs, buttons, the chosen option, the search field) `bg-light` with `--shadow-s`. Bars and panels
   (nav) get `--shadow-m`. `--shadow-l` is for hover and for what floats (menus, popovers, the card being
   dragged).

## Raise and sink

- **Raise what matters:** a lighter shade plus a shadow. "Lighter colour or bigger shadow = more
  elevation."
- **Sink what's secondary or a track:** a darker shade with an inner shadow (dark inset at the top, light
  inset at the bottom), so it reads as deeper than everything else. Use it for a table you scan less than
  the chart above it, a progress track (the fill then reads as raised), a segmented control's track,
  input fields.
- **Segmented control / tab group:** a sunk pill-shaped track holding the options; the active option is a
  raised pill (lighter, small shadow, highlight). Related tabs (Code, Terminal) share one track; an
  unrelated one (Preview) sits apart.
- **The most interactive element gets the strongest card:** a booking form or checkout panel gets a
  lighter shade and a shadow, not just a thin border.
- Hover: raise one level (`--shadow-s` → `--shadow-l`, or the lighter gradient).

## Light from above

- Cards: a subtle top-to-bottom gradient (`linear-gradient(0deg, var(--bg) 95%, var(--bg-light))`) and a
  lighter top border (`border-top: 1px solid var(--highlight)`), so the top edge catches the light. On
  hover, the full gradient.
- In light mode the highlight is white and a 60% grey "highlight" looks like a plain border; give the card
  border its own variable and make it the card's colour so only the shadow and highlight show.
- Dropdowns and buttons: top lighter than bottom.

## Borders

- Thick borders around every box make a UI look unfinished. Separate with space and the shade change
  first; a thin line where it's still needed.
- Remove borders from elements a lighter shade already lifts; shadows can replace borders.
- **On dark backgrounds** shadows are hard to see: a surface one step lighter than the page does the
  lifting, and a thin border then separates it.
- One border style for every control (same width, same radius).

## Corners

- One corner radius for the brand; sharper reads serious, rounder reads friendly (examples: 6px, 8px,
  28px on a large product tile). Bigger cards don't get bigger corners. Controls 0.5rem, cards 1rem.
- Choose radius and padding together: padding at least as big as the radius, or content pokes into the
  corner (radius 48 with padding 8 is wrong; 48 with 48 works).
- Card inside a card: inner radius = outer radius − the gap between them, never below ~0.75rem
  (`max(.75rem, calc(var(--outer) - var(--padding)))`). When the gap is large the corners are too far apart
  to compare; use a fixed 8–12px.
- `corner-shape: squircle` gives smoother, Apple-like corners where supported.

## Stop

Don't polish every detail; depth on a small element is cheap and satisfying, but stop at good.
