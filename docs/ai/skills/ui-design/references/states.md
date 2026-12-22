# States: loading, empty, error, overflow, loaded

Every screen that shows data has five versions, and users meet all five: **loading, empty, error,
overflow (messy real data) and loaded**. A design that only has the loaded one, with neat short names and
complete records, is a third of a design. Design loading first: it's the one everyone sees.

## Loading and refreshing

- **Keep the shell.** The sidebar, page title, search bar and labels stay where they are; only the box
  whose data is coming swaps to its loading version. Never a full-screen spinner over a page you already
  know the shape of.
- **Delay the spinner 500 ms.** A response in ~300 ms shows no spinner at all (a flash reads as a glitch).
- **Once shown, hold it ≥ 200 ms,** so a response at 550 ms doesn't blink the spinner on and off.
- **Long waits show progress:** what is happening and how far along ("Syncing your accounts… 3 of 5",
  "Reconciling 214 of 340 transactions") with a determinate bar, not an unlabelled spinner. Silence makes
  three seconds feel long.
- **Skeletons are 1:1 with the UI.** Every skeleton is the loaded component with its data swapped for
  grey blocks: the same component, padding, gaps, radius, card sizes, row heights, column widths, number
  of rows, avatar and image sizes, and line count and length of each text (a block per line, as tall as
  that line's line height). Build it from the real component (or render the real one with a `loading`
  flag), never as a separate approximate drawing. Lay the skeleton over a screenshot of the loaded state:
  every block sits exactly on what replaces it. Only the unknown parts are grey: titles, labels, column
  headers and the sidebar are already known and render as themselves.
- **Optimistic updates for safe toggles only.** Low-risk changes (ticking a bill as paid, starring,
  reordering) update at once, save in the background, and roll back with a notice if the save fails.
  Never for payments, deletes or anything that moves money or can't be undone: those wait for the server.
- **Refresh keeps the old data.** Re-fetching fades the rows already on screen (and may show a small
  spinner in the header); it never collapses back to a skeleton.
- **No flicker, no layout shift.** Loading → loaded is a swap in place, never a jump:
  - every box that waits reserves its final size (the 1:1 skeleton, fixed heights for charts and
    images, `aspect-ratio` and `width`/`height` on images, a `min-height` on lists of known length);
  - nothing appears above existing content and pushes it down (banners and notices get their slot
    reserved, or overlay);
  - the screen changes once: no skeleton → spinner → empty → data sequence, no empty state flashed
    before the data arrives (that's what `null` vs `[]` is for), no spinner under 500 ms;
  - content fades in over the skeleton (~150 ms opacity) rather than popping, and fonts don't swap
    sizes (`font-display` with a size-matched fallback, or preload);
  - check it: throttle the network, record or step through the load, and nothing moves; Lighthouse CLS
    is 0 for the region.

```js
// a spinner that never flashes: show after 500 ms, keep for at least 200 ms once shown
const DELAY = 500, MIN = 200;
let shownAt = null;
const timer = setTimeout(() => { shownAt = performance.now(); showSpinner(); }, DELAY);
async function done() {
  clearTimeout(timer);
  if (shownAt !== null) {
    const left = MIN - (performance.now() - shownAt);
    if (left > 0) await new Promise(r => setTimeout(r, left));
    hideSpinner();
  }
}
```

## Empty

A list is empty for one of three reasons, and each has its own design; never one generic "No data":

- **First time (day one):** a 3–4 word headline ("No invoices yet"), one sentence saying what goes here
  and how it gets here ("Once you send an invoice, it shows up here with its payment status"), and **one
  primary button that does exactly that** ("Create invoice"); a quiet secondary only if there's a real
  second way in ("Import from CSV").
- **No search results:** echo what they searched for ("No results for 'wire tranfser'"), a button to
  clear the search or filters, and where possible a likely correction ("Did you mean 'wire transfer'?")
  and related or popular items, so people don't retype or leave. Never "0 results" alone.
- **All done:** everything is finished (inbox zero, all bills paid): say so and let it feel like a reward
  ("All caught up"), not like something is missing.

**Every empty state has its own custom SVG,** drawn for that empty state: an empty invoice list shows
an invoice, no search results a search, all-done a finished checklist; never a generic icon from the set
(an inbox, a cloud, a sad face) reused across them, and never a stock illustration. Inline SVG in the
product's style: the same stroke width and corner radius as its icons, greys from the palette plus the
accent at most once, `currentColor` so it follows light and dark, ~64–120px, `aria-hidden="true"` (the
headline carries the meaning). The three kinds of empty on one screen get three different drawings.

**In code, loading and empty are different values:**
- An async list starts as `null` (still loading → skeleton). `[]` means the server really returned
  nothing (→ empty state).
- **Never set it to `[]` on error:** a failed request then looks like an empty account. Keep an error
  value instead (`{ status: "error", error }`) and show the error state.

```js
// null = loading, [] = genuinely empty, error kept apart
const [bills, setBills] = useState(null);
const [error, setError] = useState(null);
// render: error ? <Error/> : bills === null ? <Skeleton/> : bills.length === 0 ? <Empty/> : <List/>
```

## Errors

- **Plain and specific:** what failed and whose fault it is, so people know it wasn't them ("We couldn't
  reach your bank. This is on our side — your data is safe."). Say whether anything was lost. Never just
  "Something went wrong".
- **Always a way out:** a "Try again" button on every error; go back or contact support when retrying
  can't help.
- **A copyable error ID:** when retrying fails, show the reference with a one-click copy button, so
  nobody retypes a long code into a support chat.
- **Fail per panel.** If one request fails (the price chart), only that box shows its error, with its own
  retry; the healthy boxes beside it stay.
- **Partial failure is explicit.** "4 of 5 accounts synced — Chase couldn't connect" with a **Reconnect**
  button on that account, and a **persistent warning** in the sidebar or header next to it. A toast
  isn't enough: it's gone once closed.
- **Success:** confirm it where the action happened, briefly; for add-to-cart, show the item reaching the
  cart, then update the count.

## Buttons and forms under load

- **No double submits:** while the request runs, the button keeps its width (lock it so it doesn't jump),
  shows the spinner inside itself, and ignores further clicks until the server answers.
- **A failed save keeps the form.** Everything typed stays; the error goes at the top of the form, so
  retrying is one click.
- **Validate on blur, not while typing.** Leave a field alone until the user leaves it (flagging empty
  fields before they've typed is hostile). Show the error next to the field with what's wrong and how to
  fix it, and **clear it the moment it's fixed** (re-validate on input once an error is showing). Shake
  the field briefly on a failed submit.
- **Never colour alone:** every red error has an icon and a text message too (about 1 in 12 men can't
  tell the red apart).

## Overflow and missing data

Break the design with real, messy data before calling it done: the longest name, a domain with no spaces,
a balance in the millions, a missing price, a missing icon, zero, one, many.

- **Missing icon:** fall back to the category's icon (then a generic one), never a broken image or the
  text `undefined`.
- **Missing number:** show "Not set" (muted) in the row, never `NaN` or `$0`; totals sum only the valid
  values (and may say "3 not set").
- **Missing content generally:** "New" instead of 0 ratings; a placeholder image; a sensible empty value.
- **Compact big numbers:** exact below 1,000, abbreviated above ($24.8k, 1.6M), with the exact value in a
  tooltip, so a huge balance doesn't crush the label beside it.
- **Long unspaced strings** (domains, IDs, emails) may break anywhere, clamp at 2 lines, then ellipsis.
- **Ellipsis in flex and grid:** the text's container must be allowed to shrink below its content
  (`min-width: 0` on the flex/grid child), or truncation fails and the text pushes its siblings out.
- **Plurals explicitly:** zero, one and many each get their wording ("No results", "1 result",
  "12 results"); never "1 results".

```css
.name  { min-width: 0; }                               /* the flex/grid child that holds the text */
.one-line { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.two-lines { overflow-wrap: anywhere; display: -webkit-box; -webkit-box-orient: vertical;
             -webkit-line-clamp: 2; line-clamp: 2; overflow: hidden; }
```

```js
const money = (n) => Math.abs(n) < 1000
  ? new Intl.NumberFormat("en", { style: "currency", currency: "USD" }).format(n)
  : new Intl.NumberFormat("en", { style: "currency", currency: "USD", notation: "compact",
                                   maximumFractionDigits: 1 }).format(n);
const results = (n) => n === 0 ? "No results" : n === 1 ? "1 result" : `${n.toLocaleString()} results`;
```

## Other states

- **Selected / active:** clearly different (a lighter shade, raised, a check), its text and icon at full
  contrast.
- **Disabled:** visibly faded and not clickable; say why if it isn't obvious.
- **Hover and focus:** hover on everything clickable (inside `@media (hover: hover)`), a visible focus ring.

## Check

For each data screen, render all five: loading (throttle the network or stub a slow response), empty
(each of the three reasons), error (one panel failing, and all failing), overflow (the messy data above)
and loaded. Each one designed, nothing blank; the skeleton laid over the loaded screenshot lines up 1:1;
the load, recorded on a throttled network, has no flicker and no movement; every empty state shows its
own SVG.
