---
name: ui-design
description: Design, build, review or redesign a website, web app screen or component to sami's rules. Covers layout, type, colour, depth, buttons, tables, form controls, dropdowns, date and time pickers, tooltips, menus, modals, sheets, toasts, animations, scrollbars (glass-scroll), cut-off text, loading, empty and error states, dashboards, settings and landing pages. Use when planning, designing or building any page, screen or component, when a UI looks messy, boring, generic or "AI-made", or when asked to improve or review a design, before writing the UI's code.
---

# UI design

These are the choices to follow when making a UI. Where a rule here differs from your habit, follow the rule.

---

## Files

Two tested files sit next to this one.

| File           | What it's for |
|----------------|---|
| `files/ui.css` | Styles for everything that opens, closes, scrolls or gets cut off |
| `files/ui.js`  | Small functions that go with them |

- **Copy them, don't retype them.** Use a command. Change names and values, not how they work.
- **They only handle movement and fades.** You set size, place and colours.
- **The theme must set** `--text-muted` and `--backdrop` (the dark layer behind modals, such as `#0008`).

### `files/ui.css`

| Class                     | What it's for                        | How to use it |
|---------------------------|--------------------------------------|---|
| `.pop`                    | Menus, popovers, pickers             | Add `popover`, call `showPopover()`, then `place()`. With a search box or footer, let only the list inside scroll |
| `.tip`                    | Tooltip                              | The same, but `popover="manual"`, or it closes the menu that's open |
| `.modal`                  | Modal                                | `<dialog class="modal">`, `showModal()`, `close()` |
| `.sheet`                  | Sheet; from the bottom on a phone    | `<dialog class="sheet">`, `show()`, `close()` |
| `.bar`                    | Bottom bar                           | Switch its `hidden` attribute |
| `.fold`                   | Opening row or section, error text   | `<div class="fold"><div>…</div></div>`, switch `.open`. In a table, put it inside the cell. Padding goes one level deeper, or it can't close fully |
| `.item`                   | Toast, list item                     | `<li class="item"><div>…</div></li>`. Add it to open it, `leave()` to close it. Space items with padding one level deeper, not `gap`. Toasts go in a `.toasts` list |
| `.sidebar`                | Sidebar that collapses               | Switch `.collapsed`. Each link holds an icon and a `.label` |
| `.press`, `.invalid`      | Button that sinks, field that shakes | Add the class |
| `.tick`                   | Tick that draws itself               | `<svg class="tick">` right after the checkbox, its path with `pathLength="1"` |
| `.scroll-y`, `.scroll-x`  | Edge fades                           | Add to the element that scrolls. With a sticky header, add `.sticky-head` too |
| `.cut-line`, `.cut-lines` | Cut-off text, one line or several    | Add to an element around the text, not to a table cell. `--lines` sets how many (2 by default) |
| `.native-bars`            | Thin browser scrollbars              | On `<html>`, only when packages aren't allowed |

### `files/ui.js`

| Function                  | What it does |
|---------------------------|---|
| `place(trigger, panel)`   | Puts an open panel by its trigger. Call again on scroll and resize. For tooltips and small popovers pass `{ minWidth: 0 }` |
| `leave(el)`               | Closes an `.item`, then removes it |
| `fitCut(el)`              | Puts the fade of `.cut-lines` where its last line ends. Call it on each one, and again if the text changes |
| `breakable(text)`         | Lets emails and IDs break in sensible places. Escape the text first |
| `slowSpinner(show, hide)` | A spinner that never flashes |
| `money(n)`, `results(n)`  | "$24.8K" (US dollars; change it for other money); "No results", "1 result", "12 results" |

---

## Steps

### Design or build

1. **Purpose.** Write down what the page is for, who uses it, and the one thing they come to do. If you're
   guessing, say so.
2. **Site or app.** A site persuades: more design, less interaction. An app is a tool: clear, quick, familiar.
3. **Real content.** Write the real headings, fields and values first, short and very long. No lorem ipsum.
4. **Decide in this order:** layout, hierarchy, spacing, colour, depth, states, motion. If a layout only works
   because of boxes, fix the layout.
5. **Put the values in CSS variables:** colours, type, spacing, radius, times. Use only those. If the project
   has its own design system, use its values. The numbers below are for when it has none.
6. **Build only what the page needs.** First look for parts the project already has: a dropdown, a date
   picker, a component library. Use those and change them to fit these rules. Build a missing part once, in a
   shared place, so the next page can use it.
7. **Go through Check** and fix what's wrong.

### Review or redesign

1. **Take screenshots and use the page.**
2. **Say what the screen is for.** If that isn't clear in five seconds, it's the first problem.
3. **Fix in this order:** layout, grouping, hierarchy, colour, depth, states, polish. One problem at a time,
   the worst first.
4. **Look again** after each fix.

---

## Rules

### Main ideas

- **Every choice is made on purpose.** For each font, colour and size, ask "why this, for this product?"
  Defaults look generic.
- **Use patterns people know.** New ideas go into small touches and one signature element.
- **One thing bold, one thing coloured, the rest muted.** To make something stand out, quiet what's around it.
  Then use weight, then colour, and size last.
- **Simple doesn't mean empty.** Show everything people need to decide. Show one clear action when they only
  need to act.
- **Things that belong together sit close.** Equal gaps everywhere hide the groups.
- **One of each:** one radius for controls, one for cards, one font family, one hover style.
- **Say the action:** "Create invoice", not "Submit".
- **Tell the truth:** "New" instead of 0 ratings, and no made-up numbers or logos.

### Layout and spacing

- The answer or main action comes first. Each control sits next to what it changes.
- Spacing in rem, in 0.25rem steps: 0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, then 2.5, 4, 6.
- **0.5rem inside a group, 1rem by default, 1.5rem between groups, 2rem between sections.** Start with too
  much, then reduce.
- Space inside is never bigger than space outside: icon gap < button padding, card gaps < card padding.
- Buttons have 2–3 times more padding at the sides than above and below (0.5rem 1rem).
- Card padding is at least as big as the card's radius.
- In grids of picture cards, the gap between rows is twice the gap between columns.
- Flex for rows that wrap, grid for things that must line up. Cards that wrap by themselves:
  `grid-template-columns: repeat(auto-fit, minmax(min(300px, 100%), 1fr))`.
- Content is at most 1080–1280px wide, and lines of text 60–75 characters.
- Line up prices and buttons across cards with `subgrid`. Controls in one row have the same height.
- **On a phone:** one column, the sidebar slides over the page, and less important things are hidden.
  **Anything people tap is at least 44px tall,** including a name in a table. Add padding, not bigger text.
- Hover styles go inside `@media (hover: hover)`, so they don't stick on touch.

### Type

- **Apps:** 16px, or 14px for dense tools. Three sizes do most of the work: 18, 16 and 14px.
- **Landing pages:** h1 4rem, h2 3rem, h3 2.25rem, h4 1.5rem, lead 1.25rem, body 1rem, small 0.75rem. Only the
  hero scales: `clamp(2.25rem, 5vw, 4.5rem)`.
- **Line height:** big headings 1–1.1, headings 1.2, body 1.5–1.6, small text 1.8.
- One font family, or two: one for headings, one for reading. Add a mono font for code and IDs. Choose fonts
  that fit the product; Inter everywhere is a default, not a choice.
- Small labels: uppercase, spaced 0.05–0.1em, muted. Drop a label when the value explains itself.
- Numbers that are compared use `tabular-nums` and line up on the right.
- The HTML tag gives meaning; the style is chosen separately.
- `text-box: trim-both cap alphabetic` centres text in buttons and badges.

### Colour

- **Grey first. One accent,** only where it means something: the main button, the selected item, links, the
  main line in a chart, a switch that's on.
- **Never write a colour directly in a component.** No hex, `rgb()`, `oklch()`, `white` or `black`, and no
  ready-made classes like `bg-gray-100` or `bg-[#fff]`. Always use a variable: `color: var(--text-muted)`.
  This covers text, backgrounds, borders, shadows, icons, SVGs and charts.
- **Real colour values live in one place,** the theme file, once for light and once for dark. If a colour is
  missing, add a variable named for its job (`--danger`, not `--red`). For a tint, mix a variable:
  `color-mix(in oklch, var(--danger) 15%, transparent)`.
- The only exception is `#000` inside a `mask`: it means "show this part" and is never seen as a colour.
- Use OKLCH. Greys differ only in lightness (chroma about 0.015). Lighter means closer, in both themes:

|       | page | card | raised | text | muted text | border | soft border | highlight |
|-------|------|------|--------|------|------------|--------|-------------|---|
| Dark  | 0.10 | 0.15 | 0.20   | 0.96 | 0.76       | 0.40   | 0.30        | 0.50 |
| Light | 0.92 | 0.96 | 1.0    | 0.15 | 0.40       | 0.60   | 0.70        | 1.0 |

- The main button has the most contrast: near-white on dark, near-black on light, or the accent.
- Red for errors, amber for warnings, green for success, blue for information. A status pill is the colour as
  text on a 15% tint of itself. Never colour alone: add an icon or words.
- Yellow and other light colours vanish on white. Give the light theme its own darker accent.
- Contrast is at least 4.5:1 for body text and 3:1 for large text, in both themes.
- Support light and dark. Follow the system. The app's settings or header has one light / dark / system
  switch; a single page doesn't need its own. Set the theme before the first paint.

### Depth

- Page darkest, cards lighter, things people use lightest. **Raise what matters, sink what's secondary**
  (tracks, tables people scan less). Fields can be sunk or raised: pick one for the whole product.
- Three shadows, each with a light top edge. Small for controls, medium for bars, large for hover and anything
  that floats:
  ```css
  --shadow-s: inset 0 1px 2px #ffffff30, 0 1px 2px #00000030, 0 2px 4px #00000015;
  --shadow-m: inset 0 1px 2px #ffffff50, 0 2px 4px #00000030, 0 4px 8px #00000015;
  --shadow-l: inset 0 1px 2px #ffffff70, 0 4px 6px #00000030, 0 6px 10px #00000015;
  ```
- Separate with space and shade first. Use a thin line only where that isn't enough. No thick borders.
- Radius: controls 0.5rem, cards 1rem. A card inside a card: `max(.75rem, outer radius − padding)`.

### Components

#### Buttons and links

- A filled button for the main action, a quiet or outlined one for the rest. **One main button per view.**
- **Order:** in windows and forms, secondary first and main last, on the right. On landing and shop pages,
  main first.
- **Buttons sink when pressed and spring back.** Icon-only buttons are square and have a label for screen
  readers.
- **A disabled button** is faded, and the page says why if it isn't obvious.
- **Focus on buttons and links:** a 2px ring, 2px outside the edge, for keyboard users.
- **Hover actions replace text that's already there** (time, count), so nothing shifts. On touch they are
  always visible.
- Links are underlined or in the accent colour.
- To make a whole card clickable, stretch its main link over it:
  `.card { position: relative } .card a::after { content: ""; position: absolute; inset: 0 }`. Buttons sit
  above it (`z-index: 1`), never inside a link.

#### Cards

- A card is everything about one thing. It still makes sense on another page.
- Cards when people choose by looking. Rows when they compare or read names.
- A photo has no padding around it; the text does. Icons on photos sit in a circle, so they show on any
  picture.
- Make one card bigger to show where to start.
- **Choice cards:** icon, title, one muted line, and a check. The chosen one is raised.

#### Navigation

- **Page headers are one slim line,** and everything in them earns its space.
- **Sidebar:** workspace at the top, search with ⌘K, icon + label items with counts on the right, user and
  settings at the bottom.
- **A collapsed sidebar keeps its icons on the same line.**
- The current item is lighter, with full-contrast text and icon. The active tab is underlined, or a raised
  pill in a sunk track.

#### Tables and lists

- **Hairlines between rows, not stripes.** Rows people can click change on hover.
- **Table rows expand in place. Cards open a sheet.**
- **Bulk actions appear in a bottom bar** once rows are selected.
- **Lists that are mostly read hide checkboxes** until selecting is turned on.
- **Filters stay on one line and scroll sideways.**

#### Icons and images

- One icon set, one line thickness, SVG with `currentColor`.
- Images: WebP, with `width`, `height` and `aspect-ratio` set.

### Which control

| Choice                      | Control |
|-----------------------------|---|
| On / off, at once           | Switch |
| On / off, saved with a form | Checkbox (a switch would look saved already) |
| Several from a short list   | Checkboxes |
| Several from a long list    | Dropdown with checkboxes |
| One of 2–5                  | Segmented control, or choice cards when each needs explaining |
| One of many                 | Dropdown |
| A day or a time             | Date or time picker |
| A point on a scale          | Slider, with both ends labelled |
| A number                    | Number input with − and + |
| Free text with suggestions  | Text input with the dropdown's list |

- **Never the browser's own** `<select>`, `<datalist>`, date or time input, or `title` tooltip. Style every
  other control to the theme.
- **Do use** `<dialog>` for modals and sheets, the `popover` attribute for panels, `inert` to switch off a
  region, and `inputmode` for the right phone keyboard. For opening sections use `.fold` with a button that
  has `aria-expanded`; `<details>` pops open.
- Remove a control that repeats another, and any Apply button that could update live.

### Controls

#### All fields

- **Same box:** text, dropdown, date and tag boxes share one height, border and radius. Long text and tags can
  grow taller.
- **A click anywhere in the box focuses it.**
- **Focus:** one solid 2px edge, drawn inward (`outline: 2px solid; outline-offset: -2px`). No glow, no
  movement.
- **Read-only:** dashed edge, and the text can be selected.
- **Editing controls stay quiet until pointed at.** On touch they are always visible.
- **Mark the optional fields** when most are required. **Extra help** goes behind an info icon beside the
  label.

#### Text inputs

- **Search:** has a clear button. Escape clears it too.
- **Password:** has a show/hide button.
- **Number:** − and + repeat when held. Limits are checked when people leave the field.
- **Long text:** can grow as people type (`field-sizing: content`). Shows a counter when there's a limit.
- **Tags:** neutral chips with a remove button.

#### Dropdown

- **One custom dropdown everywhere.** Closed, it looks like a text input. Borderless in toolbars and inline
  edits.
- **At least as wide as its trigger,** never under 180px.
- **Opens on the chosen option,** which has a tick.
- **Search appears with more than 7 options.** It ignores accents, matches descriptions and other names ("EST"
  finds New York), puts the best match first and marks the match. No match repeats what was typed.
- **Without search,** typing jumps to an option.
- **If any option has an icon, all keep that column,** so the names line up.
- Options can have groups, descriptions, counts and small actions.
- **Optional values have a clear choice at the top** ("No assignee").
- **Works fully from the keyboard:** arrows, Home, End, Enter, Escape. Use the listbox or combobox roles.
- **Choosing several:** options have checkboxes, and the list stays open. The closed box shows up to two
  names, then "3 selected". Where there is room, the chosen ones can also show as chips below. The list's
  footer shows the count and Clear.

#### Date picker

- Closed, it looks like a dropdown. **Today, Tomorrow and Next week** are at the top.
- **Clicking the title shows the months. Scrolling changes the month,** and it slides in that direction.
- **Always six weeks,** so the height never jumps. **The week starts on the locale's first day.**
- **Picking a day closes it,** unless a time can follow.
- **"Remove date"** shows only when a date is set and optional.
- **Keys:** arrows move by day and week, Page Up and Down by month, with Shift by year.
- **Ranges use one calendar:** the first click starts, the second ends, and the days between are shaded.

#### Time picker

- **Two scrolling columns side by side,** headed "Hour" and "Minute" in small muted text, with a thin vertical
  line between.
- **Five values show in each.** The chosen one is in the middle, and the others fade the further they are from
  it.
- **The chosen value sits in a filled, rounded pill** in the primary colour: black on light, near-white on
  dark.
- **Scroll, drag or click a value,** and it snaps to the middle.
- **Hours are 00–23, minutes 00–59,** always two digits, in equal-width numbers. 12-hour locales get 01–12 and
  an AM/PM column.
- **Footer under a thin line:** "Now" (strong) and "Clear" (muted), one under each column. If a time is
  required, leave Clear out.
- It is a rounded card with a thin border and a light background.
- **Keys:** up and down change the value, left and right switch columns, and digits can be typed.

#### Other controls

- **Checkbox:** the tick draws itself. A dash means "some selected".
- **Switch:** works at once. Off is solid grey with a white knob.
- **Segmented control:** all options visible. A pill slides to the chosen one.
- **Slider:** the filled part shows the value. A bubble shows the number while dragging.
- **Colour picker:** swatches first, then shade, hue, hex code and screen picker. Saves when the choice
  settles.
- **File upload:** click or drop. It lights up while a file is over it, and lists files with remove buttons.

### Windows and panels

| It holds                               | Use |
|----------------------------------------|---|
| The full or exact version of something | Tooltip |
| Actions on one thing                   | Menu |
| A few related settings                 | Popover |
| A short question or confirmation       | Modal |
| The details of one thing, or a form    | Sheet |
| News of something that just happened   | Toast |

#### All floating panels (menus, popovers, dropdowns, pickers)

- **Open 6px from the trigger,** flip when there's no room, and stay 8px from the window's edge.
- **Never taller than the room there is.** The list scrolls inside.
- **Escape or a click outside closes them.** Escape closes only the top one.

#### Tooltip

- **Never on touch.** What it says must be reachable there in another way.
- **Closes with Escape, and stays open while the pointer is on it.** It also shows on keyboard focus.
- Short text only, no buttons.

#### Menu and popover

- **Menus are for actions:** icon left, shortcut right, destructive items red.
- **Popovers are for related settings,** and stay open while people change them.

#### All windows (modals and sheets)

- **Closing with unsaved text asks first.**
- **Focus goes back to what opened it.** The ring shows only for keyboard users.
- **Forms and details don't block the page** when people may need to see behind them. Use a sheet, not a
  modal.

#### Modal

- **Only for a short question or confirmation.**
- **A tinted frame holds the title and buttons.** The contents sit on a card inside. **The title wraps,**
  never cut off.
- **Buttons at the bottom.** A destructive confirm is solid red.
- **Escape and a click on the backdrop close it,** unless unsaved work would be lost.
- **Focus moves inside,** to the first field if there is one. Tab stays inside.
- **The page behind doesn't scroll or shift:** `overflow: hidden` on the page. Don't use `scrollbar-gutter`;
  it leaves an empty strip beside the backdrop.
- **Menus opened inside it appear above it.** Give them the `popover` attribute and put them inside the
  `<dialog>`.
- `showModal()` gives you Escape, the focus trap and the return of focus. You add the backdrop click, the
  scroll lock and the unsaved check (in the `cancel` event).

#### Sheet

- **For the details of one thing, while the page stays in view.** It lies over the page, which keeps its width
  and can still be used. Open it with `dialog.show()`, and handle Escape yourself. Its `z-index` is above
  9998, or the page's `glass-scroll` bar shows on top of it.
- **One at a time:** opening another minimizes the first, and keeps what was typed.
- **Can be dragged wider.** The grip is always visible.
- **The title bar stays put** while the contents scroll.
- **Groups of even rows:** icons in one column, text in the next.
- **Wide:** main content left, facts right. **Narrow:** stacked. **On a phone,** it fills the width and comes
  from the bottom.

#### Toast

- **Stacked bottom right,** above everything, but never over a Save button or bottom bar: move the stack up.
  Errors are tinted red, with an icon. Screen readers hear them (`role="status"`, or `alert` for errors).
- Undo goes in the toast ("Invoice archived · Undo"). It stays longer while the pointer or focus is on it.

### Motion

**Nothing pops in or out.** Everything that opens, closes, appears or leaves moves smoothly, both ways:
panels, windows, sidebars, bars, toasts, sections, error messages, and items added to or removed from a list.
`ui.css` does this:

| What                                          | How it moves                                     | Open / close |
|-----------------------------------------------|--------------------------------------------------|---|
| Tooltip                                       | Fades, moves 4px                                 | 0.15s / 0.1s |
| Dropdown, menu, popover, picker               | Fades, grows from the corner nearest the trigger | 0.2s / 0.15s |
| Modal                                         | Fades, rises, grows a little; the backdrop fades | 0.25s / 0.18s |
| Sheet, sidebar on a phone                     | Slides in from its edge                          | 0.35s / 0.25s |
| Sidebar that collapses                        | Width changes, labels fade, icons stay still     | 0.25s / 0.2s |
| Toast, bottom bar                             | Slides up, fades; the other toasts move over     | 0.25s / 0.18s |
| Opening row or section, error text, list item | Height opens, content fades                      | 0.25s / 0.18s |

- **Closing is faster than opening.** Remove an element only after its closing animation ends. In React,
  change the class or call `close()`, and unmount after.
- **It can turn back halfway.** Use CSS transitions for this, not keyframes.
- **Everything uses the same times and curve,** from the variables in `ui.css`. If the project has a motion
  library, give it these.
- **Reduced motion:** a short fade, no movement. Don't add a global `transition-duration: .01ms` reset; it
  removes the fade too.
- **Never make people wait.** A panel can be used while it opens, and focus moves right away.
- Animate `opacity`, `translate` and `scale`. Animate height or width only where the table says so.
- Hover changes take 0.2s. Cards can lift 2–4px, with one shadow bigger.
- **The sliding pill** (tabs, segmented control) is one element behind the options. Copy the chosen option's
  `offsetLeft` and `offsetWidth` to it, and let CSS animate the change.
- A value changes after the motion that leads to it. For add to cart, a copy of the picture flies to the cart,
  then the count changes. Never move the real element.

### Scrolling

**Scrollbars use [`glass-scroll`](https://www.npmjs.com/package/glass-scroll).** It draws a thin glass bar
over the content and takes no width, so the page never shifts. Don't write another one. This is for version 0.2;
check its README if yours is newer.

```tsx
// npm install glass-scroll. Once, in the root layout, after {children}: it covers the whole site
import { GlassScroll, GlassScrollArea } from 'glass-scroll'
<GlassScroll
  colorScheme="light"   // the project's variables already change with the theme, so one set is enough
  theme={{
    thumbBg: 'color-mix(in oklch, var(--text-muted) 45%, transparent)',
    thumbBgHover: 'color-mix(in oklch, var(--text-muted) 70%, transparent)',
    thumbBgActive: 'color-mix(in oklch, var(--text-muted) 90%, transparent)',
  }}
/>

// panels you build (sheets, sidebars, long lists): size with className, edge fade on the inner scroller
<GlassScrollArea className="sheet-body" scrollerProps={{ className: 'scroll-y' }}>…</GlassScrollArea>

// without React: also import 'glass-scroll/styles.css'
import { createGlassScroll } from 'glass-scroll/core'
const bar = createGlassScroll(window, { axis: 'y' })   // bar.destroy() removes it
```

- Other scrolling boxes get a thin native bar in the same colours, by themselves.
- **Rows of chips or tabs:** hide the bar with `data-glass-scroll="hidden"`.
- A third-party widget that must keep its own bar: `data-glass-scroll="off"`.
- If parts of the page set their own colours, add `themeScope` with their selector.
- **No packages allowed** (one HTML file): put `native-bars` on `<html>`.

#### Edge fades

- **Content fades over 24px at each edge that has more.** No fade at an edge people have reached.
- **The scrollbar and the border stay sharp.** Put the border on a wrapper.
- **No top fade under a sticky header** (`.sticky-head`).
- **Text boxes and code blocks with their own background don't fade.**
- **The mouse can drag rows that overflow sideways.** Start after about 5px, and ignore the click that ends
  the drag.

#### Cut-off text

- **It fades out where it's cut, never "…".** The text itself turns transparent, so it works on any
  background.
- **Only when text is really cut off,** and on the side where it's cut: right, or left in right-to-left text.
- **One line:** the last 2.5rem fades. **Several lines:** only the last line, over 5rem.
- **On the text only,** never on a box with its own background or border.
- **Removed on focused links and buttons,** so the focus ring stays whole.
- **Hover or focus shows the full text in a tooltip.** On touch, a tap opens the item or shows the full text.
- It isn't movement, so it stays under reduced motion. Older browsers get "…".
- The parent in a flex or grid row needs `min-width: 0`, or the text pushes its neighbours out.
- **Emails, domains and IDs stay on one line** in tables and lists. Where the full text is shown, they wrap,
  and break after `@`, `.`, `-` or `_`.

### States

Every screen that shows data has five versions: loading, empty, error, overflow and loaded. Design all of
them.

#### Loading

- **Keep the page.** The sidebar, titles and labels stay. Only the box that's waiting changes.
- **Show a spinner only after 500 ms,** then keep it for at least 200 ms, so it never flashes.
- **Long waits say what is happening:** "Syncing your accounts… 3 of 5", with a progress bar.
- **A skeleton is the real component with grey blocks for its data:** same sizes, rows and lines. Titles and
  labels are already known, so show them. It remembers the last row count.
- **Nothing jumps.** Reserve every size. Change once, from skeleton to data, with a 150 ms fade. Nothing
  appears above and pushes the page down.
- **Refreshing keeps the old data** and fades it a little. It never goes back to a skeleton.

#### Changing things

- **Every change can be undone where possible.** Do it, then offer Undo. Ask first only when it can't be
  undone.
- **Small, safe changes show at once** (a tick, a star, a new order) and go back with a notice if saving
  fails. Payments and permanent deletes wait for the server.
- **While saving,** the button keeps its width, shows a spinner inside and ignores more clicks.
- **A failed save keeps everything typed.** The error is at the top of the form.
- **Check a field when people leave it,** not while they type. Say what's wrong and how to fix it. Clear the
  error as soon as it's fixed.

#### Empty (three kinds, each with its own design)

- **Nothing yet:** a short headline ("No invoices yet"), one line on what goes here, and one button that
  starts it.
- **Nothing found:** repeat the search ("No results for 'wire tranfser'"), a clear button, and a likely
  correction.
- **All done:** say so, like a small reward ("All caught up").
- **Each empty state has its own SVG,** drawn for it in the style of the product's icons. 64–120px, greys with
  a touch of accent, `currentColor`, `aria-hidden="true"`. Never one generic picture for all.
- **In code:** `null` means loading and `[]` means empty. Never set `[]` on an error, or a failed load looks
  like an empty account.

#### Errors

- **Say what failed and whose fault it is:** "We couldn't reach your bank. This is on our side, and your data
  is safe."
- **Always give a way out:** "Try again", and an error ID with a copy button when retrying fails.
- **One box fails alone.** The rest of the page keeps working.
- **If part of it failed, say which part:** "4 of 5 accounts synced. Chase couldn't connect", with Reconnect,
  and a warning that stays on the page until it's fixed. A toast isn't enough.

#### Overflow and missing data

- Test with the longest name, an email with no spaces, a balance in the millions, and with zero, one and many
  items.
- **Text that doesn't fit** wraps to two lines, then fades.
- **Missing number:** "Not set", never `NaN` or `$0`. **Missing picture or icon:** a fallback.
- **Big numbers are shortened** ($24.8K), with the exact value in a tooltip.
- **Zero, one and many** each have their own words. Never "1 results".

### App pages

- **Anything people open has its own URL:** a record, a sheet, a tab, a filtered list. It can be shared,
  reloaded and closed with Back.
- **Dashboard:** numbers first. Filters sit beside the chart they change, and update it live. Two short tables
  go side by side, each with "View all".
- **A key number:** small muted label, the number big and bold, the change ("▲ 12.5% vs last week"), and a
  small trend line.
- **A chart** has a labelled axis, soft grid lines, the exact value on hover, and the last period as a dashed
  grey line. Pick the right chart; don't make people pick.
- **Settings and forms:** group fields by topic, each group with a title and one line of explanation. Label
  left, control right; stacked on a phone. Changes show a bottom bar with what changed, Discard and Save.
  Don't ask for what you can work out yourself.
- **Search results** show a line of context and where they are. Suggest while typing, and forgive typos.
- **Shop:** categories are on the page, not in a menu. Product page order: photos, name and price, rating,
  options, delivery date, then the buttons ("Buy now", then "Add to cart"), then details. The buy box stays in
  view.
- **Dense records** (invoices, tickets): the one value people need is big, the identifier small and muted, the
  status a pill.

### Landing pages

A visitor decides in seconds. Give them a clear promise, proof, and one next step.

| Looks AI-made           | Do this instead |
|-------------------------|---|
| Inter for everything    | A heading font with character and a readable body font |
| Everything centred      | Text on the left, the product on the right |
| Purple gradient, glows  | Grey and one accent |
| "Ship faster than ever" | Say what it does: "Spacing that never breaks." |
| Three cards with emoji  | Tiles that show the product working |
| Fake logos, big numbers | Real customers, real integrations, real output |
| Abstract 3D art         | The product itself, live if possible |

Fix them in this order: type, layout, colour, content, signature element, polish.

- **Hero:** the headline answers the visitor's problem, and one or two sentences say what the product is. One
  main button and one quiet one. The picture is the product working; better still, people can try it. Proof is
  visible without scrolling: a rating, users or real logos.
- **Under a buy or sign-up button,** answer the worry: "No card needed", "Cancel anytime", "You won't be
  charged yet".
- **Sections** explain something or prove something. If one does neither, remove it. Use one pattern (heading,
  short text, picture, button) and swap sides for rhythm. One or two strong quotes, shown big, beat a wall of
  them.
- **One signature element** that only this product could have. Keep the same care all the way to the bottom.
- **Pricing:** the headline sells the idea ("Start free. Upgrade when you need more."). Each plan has a name,
  price, who it's for, a button and what it adds ("Everything in Pro, plus…"). One plan stands out: filled
  button, accent border.
- **Words:** if a sentence fits any company, rewrite it. Short sentences, one idea per heading. Buttons say
  what happens: "Start listening".

---

## Check

Take screenshots without opening a window on the user's screen: 1280px and 390px, light and dark. Then use the
page, and go back through the sections above.

- **Search the code for direct colours** (`#`, `rgb`, `hsl`, `oklch`, `white`, `black`). Outside the theme
  file there are none, except in masks.
- **Zoom out:** the main thing still stands out. A first-time user knows what to do next.
- **Keyboard only,** then a 390px touch screen: every task can be done.
- **Slow network:** show all five states of each data screen. Nothing is blank, nothing jumps, and skeletons
  line up.
- **Open and close everything at 10% speed** (DevTools, Animations), and close things while they're still
  opening. Nothing pops or jumps. Then turn on reduced motion: only fades are left.
- **Open panels from every corner,** and a dropdown inside a modal: Escape closes the dropdown first.
- **Type something, then close** with Escape, the backdrop and the close button: each one asks first.
- **Dropdowns** with 3, 8 and 200 options, a very long name, and a search with no match. **Months** that need
  four and six weeks.

---

## Hand back

- **After a design:** what it's for, the main choices, where the screenshots are, and what is still open.
- **After a review:** the problems, worst first, each with its fix.
