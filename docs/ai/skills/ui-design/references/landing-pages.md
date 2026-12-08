# Websites and landing pages

A landing page has seconds to answer "is this for me?". It succeeds with a specific promise, proof, and
one obvious next step — not with decoration.

## Before designing

- Who is the visitor, what problem do they have, and what do competitors not offer? Talk to users and read
  competitors' pages; collect the questions people actually ask.
- Study how strong real pages build the same sections (hero, pricing) and note what the good ones do
  differently, before writing copy or layout.
- Plan content and structure first: headings, paragraphs, images, how many cards. Then design, then code.

## Leaving the generic (AI) look

A page built from defaults blends in. These are the defaults, and what replaces each:

| Default | Decision |
|---|---|
| Inter (or the tool's font) for everything | A display face with personality for headlines, a readable body face, a mono for code/data — chosen for the product's character |
| Everything centred | Left-aligned hero (headline, paragraph, buttons on one axis), visual on the right |
| Indigo-to-purple gradient wash, glows, rainbow accents | Greyscale plus one accent used only where it earns it (the main button) |
| Vague headline ("Ship your X faster than ever") | One specific statement of what it does ("Spacing that never breaks.") |
| Three feature cards with an emoji in a rounded square | A bento of tiles that each show a real piece of the product working, or real content |
| A row of grey fake logos, big made-up stats | Real proof: real customers, real integrations ("Exports to Tailwind, CSS variables, SwiftUI…"), a snippet of real output |
| Abstract 3D art or an illustration in the hero | The product itself, working: a live demo, real UI, the actual alert on a phone |
| "Powered by AI ✨" badge | Say what it does |

The order to fix them: **type, layout, colour, content, signature, craft**.

## The hero

- **Headline:** answers the visitor's problem, not "about us". Either an offer competitors don't have
  ("No ads, no privacy risks", "Unlimited downloads") or a direct answer to the common question. The
  headline sets the angle; the subhead (2–3 sentences, or one) explains exactly what it is.
- **One media item** beside it: the product working, a demo, a real screen — the centerpiece has to
  demonstrate the product. Interactive is better (a slider that re-spaces a card live).
- **Call to action** right after the explanation: one primary ("Start free →"), one secondary ("Read the
  docs"). For products with two buyers, split the CTAs (self-serve vs sales).
- **Friction killer under the button:** "Free 30-day trial. No credit card required." / "Cancel anytime" /
  "No card needed". Some put the email field in the hero so sign-up starts on first scroll.
- **Proof above the fold:** a star rating, user counts, real logos under the CTA.
- **Eyebrow** (optional): a small uppercase label above the headline naming the category ("DESIGN TOKENS
  AS AN API"), not a buzzword.
- Short supporting points under the buttons (· Works with your stack · Zero config · Open source).
- Two columns (text left, visual right) stacked on phones (image, heading, text, button) work everywhere;
  a one-column hero only if it holds on every screen.

## Sections

- Ask of every section: what is it for? Explain in as few words as possible, or show off something true
  about the product. A section that does neither goes.
- A fixed section pattern repeated down the page: heading (offer or answer), short text, media, a button;
  main sections bigger type, secondary sections smaller. Build one, copy it, change the content; reverse
  the columns (`flex-direction: row-reverse`) for rhythm.
- Inside a content block: heading, then details, then media.
- Features as real demonstrations (a tile showing the thing moving), not icon + three words.
- **Testimonials:** one or two strong ones, big: a big happy face, the quote in a heading size, a review
  that hints at the unique selling point. One at a time beats a wall.
- A large closing line and a final CTA.
- **Signature element:** one thing that's only this product (a record player that recolours the page from
  the album art; a live scale generator). Let it drive the page's colour or motion.
- **Craft:** carry the polish down the whole page, not just the hero. Every section shows something true;
  motion has a job (pulses when a value changes), never decoration for its own sake.

## Pricing

- The headline sells the upgrade logic, not the word "Pricing": "Start free. Upgrade when you need more."
- Each plan: name, price, who it's for (before the features: "Best for power users who automate at
  scale"), a button, and what's included — features as deltas ("Everything in Pro, plus…"), with checks
  and crosses where comparing matters. Be transparent.
- One plan is the obvious choice: an accent border, a filled button, a lighter shade (and/or a badge); the
  others plain. The decision is half made before reading.
- Prices and buttons aligned across cards (subgrid), even with different amounts of text.
- A reassurance line under the button ("Cancel anytime").

## Copy

- Replace sloppy copy with specific statements: a template headline could be anyone; a product headline
  says exactly what it does.
- Short sentences; one idea per heading; no filler ("Everything your X needs").
- Specific button labels ("Start listening", "Create invoice").
- Answer worries where they arise (fees, cancelling, data, card required).

## Visual system for a website

- Colours: dark and light neutrals for text and background, plus one accent (two at most); accents on
  buttons, borders, the odd gradient. A darker shade of the accent for hover.
- One font family (or display + body), weight and size for hierarchy; a type scale from a ratio.
- Everything on a 4px / 0.25rem scale; one gap reused everywhere.
- Images: few, strong, optimised (WebP), copyright-free; SVG icons that recolour on hover.
- Content width capped (1080–1280px), centred; generous space between sections.
- Responsive from the start: flex with wrap, auto-fit grids, `clamp()` headlines, test on a phone.
