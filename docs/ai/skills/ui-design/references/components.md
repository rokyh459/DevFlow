# Components

Buttons, controls and cards are where people act, so they get the most care. Build each once as a
component (variants from one base), and keep them identical everywhere.

## Buttons

- A button looks like a button: a shape (background or outline) with text. Base: background, border,
  padding 0.5rem 1rem (2–3× wider than tall in padding), radius, `cursor: pointer`, a hover state, a
  visible focus ring.
- **Two styles cover most needs:** filled for the primary action, outlined (stroke) or quiet for the
  secondary. A third, text-only (with an icon, e.g. "↺ Reset defaults"), for low-stakes actions.
- **One primary per view.** Two primary-looking buttons compete: "Buy now" filled in the accent, "Add to
  cart" plain. In a pair the secondary sits on the left, the primary on the right.
- Primary on dark can be near-white with dark text; on light near-black or the accent.
- Icon + text: the gap between them is smaller than the side padding. Icon-only buttons are squares with
  an accessible label.
- Specific labels: "Create invoice", "Start free", "Upgrade plan" — not "Submit", "Click here".
- Extras (a soft glow, a gradient border, a shine on hover) are seasoning for one hero button at most.
- Don't let a button stretch to fill a grid cell's height; align it to the start.

## Links

- Look clickable: underlined or clearly the accent colour, with a hover change. Clickable inline text
  (a ratings count, "Size chart", a ZIP code) is underlined; plain text isn't.
- Never put a button inside a link. To make a whole card clickable, stretch the card's main link over it
  (`.card { position: relative } .card a::after { content: ""; position: absolute; inset: 0 }`) and keep
  buttons above it (`position: relative; z-index: 1`).

## Fields and controls

- **Choose the control by the kind of choice:**
  - on / off → a toggle ("Compare period");
  - several picks → checkboxes ("Metrics");
  - one of a few, all visible → radio cards or a segmented control;
  - one of many → a dropdown (with search if long);
  - a trade-off on a range → a slider labelled at both ends ("Faster … Accurate") with the value shown;
  - a number → a number input with steppers;
  - free text with suggestions → an input with a `<datalist>`.
- Style every native control to the theme (dropdowns, checkboxes, sliders, scrollbars): browser defaults
  on a dark page look broken. `accent-color` gets checkboxes, radios and ranges most of the way.
- One radius, one border, one height for all controls in a row; give a short control (toggle) the row's
  height so the row looks balanced.
- Labels above or beside fields, small and muted; the field's value at full contrast. Placeholder is an
  example, not the label.
- Fields sit lower than the surface (darker, inset shadow) or are the raised lightest shade on a grey
  panel — pick one per product and keep it.
- `inputmode="email" | "numeric"` opens the right phone keyboard; `inert` disables a whole region.
- Remove any control that duplicates another (a device filter that repeats the Devices tab, a chart-type
  picker when you can pick the right chart, an Apply button when everything can update live).

## Option cards and settings rows

- **Radio cards:** a group of options as cards with an icon, a title, a one-line muted description, and a
  check circle top-right. The selected card is raised (lighter, small shadow) with a filled check; the
  others plain with an empty circle. Better than a radio list when options need explaining or comparing.
- **Settings panel:** a card with an icon + title + one muted line on top; then rows of
  `icon · label` on the left and the control right-aligned, all controls the same height; the actions at
  the bottom right: a quiet "Reset defaults" with an icon, then the primary "Apply changes".

## Cards

- A card is **everything about one thing, grouped, that makes sense on its own**: paste it on another page
  and it still means something. A menu isn't a card; a border or colour doesn't make one.
- Fix the layout before boxing it: a box makes anything look organised, and fixes nothing.
- **Cards or rows?** Cards when people choose by looking (images, covers, thumbnails); rows when they
  compare numbers or read names. One page can mix both (album cards, song rows).
- Padding ≥ radius; one radius for all cards.
- **Photo cards:** no padding around the photo, padding on the text; drop the box entirely if the image
  edge already defines the card. Always a placeholder when there's no image or it hasn't loaded.
- **Icons on photos** stay visible on the lightest and darkest image: dark fill with a light edge, or
  inside a circle.
- **Missing content:** plan for it. "New" instead of 0 ratings; a placeholder image; a sensible empty value.
- **Compact cards:** for each field ask "would people still click without it?" — delete it if yes.
- **Where to start:** make one card bigger. Bigger cards can change their layout (image beside text).
- **A soft card** (stats, account): emphasise the one thing people want to know and give that number
  context; the rest in a neat column; a progress line if it's a quota; then depth and corners.
- **List-row cards:** avatar or logo, name (bold) with a verified mark, meta line (muted, `·` separated),
  action on the right.

## Tabs and navigation

- **Tabs:** a row of labels with the active one marked by an underline (or a raised pill in a sunk track);
  the rest muted. Add icons when space allows. Group related tabs together and set unrelated ones apart.
  An active tab needs a clearly different state, not just a colour change on the text.
- **Top navigation:** logo left, a few links (muted, `--text` on hover/active), the primary action right
  (filled button). Login for returning customers before the primary on shops.
- **App sidebar:** workspace switcher at the top (name, plan, a chevron); search with a shortcut hint
  (⌘K); section labels (small, uppercase, muted); items as icon + label, the active one on a lighter shade
  across the full width with its text and icon raised to full contrast; counts as small pills on the right;
  Settings and the user (photo, name, email) at the bottom.
- **Top bar of an app:** breadcrumbs (muted parent / current), page title with a one-line muted subtitle,
  page actions right (a secondary with an icon, the primary filled), notifications and the theme switch
  (light / dark / system) in the corner.
- Keep navigation in the same place on every page. On phones it collapses into a menu button and a
  slide-over panel.
- Show categories directly (a row of category links) rather than hiding them in a dropdown.

## Tables and lists

- Rows for comparison: numbers right-aligned (or decimal-aligned) with tabular figures so they compare
  down the column; text left-aligned.
- Every clickable row has a hover state, so people see it's clickable and don't lose their place.
- Logos or icons next to names people scan for (referrers, integrations).
- Two short tables side by side (top pages, top referrers) to fit a dashboard on one screen, each with
  "View all".
- Key-value lists: label muted left, value right-aligned at full contrast; group the pairs into pockets.

## Pills, badges and labels

- Status pill: status colour on a faint tint of itself, fully rounded, small text: "Due in 3 days",
  "Delayed", "Paid".
- Count badge: a small rounded number at the end of a nav item.
- Plan badge (PRO): tiny, outlined, uppercase.
- Eyebrow label above a headline: small, uppercase, letter-spaced, in a pill or plain — monospace suits
  technical products.

## Icons and images

- Icons make things faster to understand: one per navigation item, option, or key field. One icon set,
  one stroke weight, sized to the text. Use SVG (inline or a sprite), coloured with `currentColor` or
  `fill`, so they follow the theme and can change on hover; never PNG icons.
- Use familiar icons for familiar actions (search, cart, settings, bookmark, heart).
- Few, strong images that support the content; every image slows the page. WebP, sized for the slot,
  `width: 100%`, `aspect-ratio` set, a cropped version for phones.

## Native HTML

`<dialog>` for modals (closes on Escape), `<details>`/`<summary>` for collapsibles, `<datalist>` for
suggestions, `<progress>` and `<meter>`, `title` / `<abbr>` for a quick tooltip, `contenteditable` for
inline edits. They work without JavaScript and with assistive technology.
