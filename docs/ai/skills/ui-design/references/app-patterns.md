# App patterns

Apps are tools: people come to do something or to find an answer. The screen succeeds when the answer is
the first thing they see and the next action is obvious.

## Dashboards

**The layout:** sidebar (navigation) · main column (title, key numbers, the chart, tables) · optionally a
right column of filters. The answer (numbers) at the top; each filter beside the chart it changes, not in
a box above the data that pushes the numbers down.

**A key number (KPI card):**
- the label: small, uppercase, letter-spaced, muted ("VISITORS");
- the number: the biggest, boldest thing in the card ("24.8k");
- its context: an arrow and the change, then a muted comparison ("▲ 12.5% vs last week");
- a small trend line (sparkline) without axes, grey or the accent.
A bare "Visitors: 24.8k" can't be judged; the change answers "is that good?". Show good/bad by shade
(full contrast good, dimmer bad) and direction by the arrow, or with green/red when the product already
uses status colours. To make a value stand out, de-emphasise everything around it.

**A chart must answer a question in a second:**
- a scale: a y-axis with a few labels (2k, 4k, 6k) and soft grid lines;
- the exact value on hover: a tooltip card with the date muted and the value bold ("Sunday, Sep 13 —
  4,960 visitors");
- a comparison: the previous period as a dashed grey line;
- a legend inline with the title ("● Unique visitors ○ Previous period");
- the main series in a strong colour with a faint area fill; never a table of raw numbers as the main view.
Pick the right chart instead of offering a chart-type picker.

**Controls:** remove duplicates and the Apply button (update live); the right control per choice (see
`components.md`); everything clickable has a hover state; numbers aligned in tables.

**What a top-tier app has:** a workspace switcher, search with a ⌘K hint, breadcrumbs, a real profile
(photo, name) at the bottom of the sidebar next to Settings, icons in navigation, logos next to referrers,
light and dark modes (light / dark / system switch), notifications.

**Fit one screen:** two short tables side by side rather than stacked.

## Settings and forms

- Group fields into cards by topic, each with a title and a one-line explanation.
- Rows: icon + label left, control right, controls the same height and radius.
- Choices with consequences as option cards (icon, title, one-line description, check), the selected one
  raised.
- Actions at the end, right-aligned: the quiet one first ("Reset defaults", "Cancel"), the primary last
  ("Apply changes", "Save"). Specific labels.
- Validate where the error is: say what's wrong and how to fix it next to the field; shake the field
  briefly on a failed submit; confirm success visibly.
- Don't ask for what you can infer (ZIP from location, country from the card); don't force an account
  before a purchase.

## States: never blank, never silent

- **Empty:** an icon, a heading saying what's missing ("No invoices yet"), one line saying what will
  appear and why it's useful ("Once you send one, it'll show up here with its payment status"), and the
  next actions: a primary ("Create invoice") and a secondary ("Import from CSV").
- **Loading:** name the exact step and show real progress: "Verifying with your bank… Reconciling 214 of
  340 transactions" with a determinate bar, not an unlabelled spinner. Silence makes three seconds feel
  long. For content, skeletons in the shape of what's coming.
- **No results:** never "0 results" alone. Suggest the likely term ("Did you mean 'wire transfer'?") and
  show related or popular items, so people don't retype or leave.
- **Error:** what happened in plain words, whether anything was lost, and the way out (retry, go back,
  contact).
- **Success:** confirm it where the action happened, briefly; for add-to-cart, show the item reaching the
  cart, then update the count.
- **Selected / active:** clearly different (a lighter shade, raised, a check), with its text and icon at
  full contrast.
- **Disabled:** visibly faded and not clickable; say why if it isn't obvious.

## Search

- A search field on every page of a content-heavy product, with a magnifying glass.
- Results with a snippet under each title and breadcrumbs, so people pick the right one first time
  ("API Rate Limits — Default is 100 requests/min per key…").
- Suggestions while typing; typo correction; related items for no results.

## Shops and product pages

- **Header:** logo left, main links, search, login for returning customers, cart.
- **Categories directly on the page** (a row), so the catalogue is two clicks away; no dropdown layers.
- **Listing:** a big image, name, brand, rating, price; filters and sort above or beside.
- **Product page, in the order people decide:** photo carousel (no scrolling to see photos), name and
  price, rating (underlined, clickable), colour and size pickers (with a size chart link), delivery to
  their location with the date (ask for a ZIP if unknown), then the buttons — "Buy now" in the accent,
  "Add to cart" secondary — then the details below.
- **Booking or buy box:** sticky beside a long page; the reassurance line under the button ("You won't be
  charged yet", "All fees included"); one obvious next step.
- Trust signals where a stranger must trust you: reviews, secure payment, guarantees.

## Cards of data (invoices, tickets, passes)

- Header row: the identifier and the counterparty, muted ("Invoice #4471 · Marlowe & Sons").
- The one value people need, big ("$2,140.00").
- Status as a tinted pill ("Due in 3 days").
- Remove shouting (caps, "!!"); let hierarchy do the emphasis.
- For dense records (a boarding pass): the three most important fields on top, lighter; obvious labels
  dropped (a logo, city codes); the critical pair (seat, booking code) emphasised together; status
  colour-coded the way people know it (red delayed, green on time); the rest in separate pockets with
  space between.

## Numbers and counters

- A number shown to people is a designed element: choose its size, weight and colour.
- Format for reading: 24.8k, 2m 48s, $1,633,782.48; tabular figures; units muted next to the value.
- Test layouts with the longest plausible value.
