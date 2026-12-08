# Typography and hierarchy

Type is most of a UI. Hierarchy comes from four things: **size, weight, colour (lightness) and spacing**.
Shape alone doesn't group or rank anything.

## Building hierarchy

1. Strip it: everything the same style and a muted colour, so nothing shouts. Then list what's wrong
   (no focus, no selected state, no grouping).
2. Pick what the user looks for first (usually the title, or the one number) and lift it.
3. Lift with the cheapest tool first:
   - **Lower everything around it.** On a dark background the title at 100% lightness and the rest at
     ~60% already gives a clear focus; white-on-black can't get louder, so the rest gets quieter.
   - **Weight:** bold the one thing.
   - **Colour:** an accent or `--text` vs `--text-muted`.
   - **Size:** last, and only a step.
4. If a bigger size competes with its neighbours, lower its weight: big and bold is harsh.
5. Check zoomed out: the main element still reads first. Check with real and extreme values
   (`$1,633,782.48`, a 40-character name, an empty field).

Patterns seen in well-made UIs:

- **Card on one hue:** surface 10% lightness, title 90%, meta 70% (same hue and saturation). If meta is
  too dark to read, raise it; check the title still stands out.
- **List row:** name bigger and bold; handle and meta smaller and muted on one line separated by `·`; the
  action on the right, its text the size of the meta, in a quieter button.
- **Key-value pairs:** label muted, left; value `--text`, semi-bold, right-aligned. The two or three
  critical values (seat and booking code on a boarding pass) get the accent and sit together; secondary
  pairs go lower.
- **Section and field labels:** small, uppercase, letter-spaced (≈0.05–0.1em), muted. They organise
  without competing.
- **A number that matters:** the biggest, boldest thing in its card, tabular figures; its label small and
  muted above; its context (change, comparison) small below.
- **Drop labels the value explains:** "Email: a@b.co" → "a@b.co"; a logo instead of "Airline:"; city codes
  instead of full names when that's what people scan.

## Sizes

- **Apps:** one base size, 16px (1rem) or 14px (0.875rem) for dense tools, regular weight, full-contrast
  colour for primary text. Three sizes cover most of it: 18, 16 and 14px (1.125 / 1 / 0.875rem). If you
  really need another size, step 2px. Use weight and colour before adding a size.
  A larger scale for app pages: h1 1.5–3rem, h2 1.125–2.25rem, h3 1–1.5rem, body 1rem, small 0.75–0.875rem.
- **Landing pages:** h1 4rem, h2 3rem, h3 2.25rem, h4 1.5rem, big text 1.25rem, body 1rem, small 0.75rem.
- **Or derive a scale** from the body size and a ratio: 1.2 (minor third) for apps and dense pages, 1.25,
  or 1.333 (perfect fourth) for expressive landing pages. With body 18px and 1.333: 5.61 / 4.21 / 3.16 /
  2.37 / 1.78 / 1.33 / 1 / 0.75rem.
- Everything starts at body size; headings get their size; the next most important parts get theirs; the
  least relevant text is the smallest. Most text stays body size.
- Hero headlines scale with the screen and keep a floor: `font-size: clamp(2.25rem, 5vw, 4.5rem)` or
  `max(36px, 4vw)`. Only for display text; body text stays fixed in rem.
- Sizes in **rem** (px ÷ 16): 24px 1.5rem, 20px 1.25rem, 18px 1.125rem, 14px 0.875rem, 12px 0.75rem. Rem
  follows the reader's chosen text size.

## Line height

- Inversely proportional to size: the bigger the text, the tighter the line.
  - Display / h1: 1–1.1. Headings: 1.2. Body: 1.5–1.6. Small text: 1.8–2.
  - UIs: headings 1.2, body 1.6, small 1.8.
- Line height is the space below text: use it instead of margins between text elements. Text with no
  line height set reads noticeably worse.
- `text-box: trim-both cap alphabetic` trims the line box to the letters, so a button's or badge's top
  padding looks equal to its sides.

## Fonts

- One family is enough; the more fonts, the more chances of a mess. Two at most (display + body), three
  only with experience. Hierarchy within one font comes from weight and size.
- **Give each face a job:** a display face for headlines with some personality, a body face you can read
  all day, and a monospace for code, tokens, IDs and data labels.
- **Match the product's character:** a high-contrast serif for something warm and analogue; a grotesk for
  a precise tool; a rounded sans for something friendly. Inter on everything is safe and neutral, which is
  exactly why it says nothing.
- Legibility over aesthetics for body text. Free sources: Google Fonts (DM Sans, Work Sans, Source Sans 3,
  Lexend, Manrope, Space Grotesk, JetBrains Mono, Bodoni Moda…).
- Declare each text style once as a variable with the `font` shorthand, in this order: weight, size /
  line-height, family: `--h1: 700 1.125rem/1.4 var(--ff)`.

## Text rules

- The HTML tag is for document structure; the visual style is chosen separately. An `<h1>` can look like
  body text, and a `<p>` holding a balance can be the biggest thing on screen. Not every h1 has the same
  size and margins.
- Left-align paragraphs and small text. Centre only short headlines in a centred layout.
- Keep text scannable: short paragraphs, headings, lists for key points.
- Underline (or otherwise mark) text that's clickable, and leave plain text plain: "503 ratings", "Size
  chart", a delivery ZIP — little details that tell people where they can click. `text-underline-offset`
  moves the line off the letters.
- Numbers: tabular figures in tables and dashboards (`font-variant-numeric: tabular-nums`), aligned so
  they compare down a column.
- Don't let text run full width on wide screens: cap line length (about 60–75 characters for body copy).
- Check contrast: body text clearly readable on its background (WCAG AA 4.5:1 for body, 3:1 for large text).
