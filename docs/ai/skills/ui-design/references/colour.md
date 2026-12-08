# Colour

Colour is the easiest part of a UI; the hard part is knowing when to stop. **Grey first, then add colour
only where it means something.** Greyscale plus one colour you chose beats a rainbow every time.

## The palette

- **Neutrals by lightness.** Backgrounds, surfaces, borders and text are greys that differ only in
  lightness (saturation 0, or a faint tint of the brand hue, e.g. slightly blue greys). No hue choice is
  needed for a neutral palette.
- **Roles, darkest to lightest surfaces:** `bg-dark` (the page) < `bg` (cards, surfaces) < `bg-light`
  (raised and interactive things). Text: `text` (headings, the important) and `text-muted` (the rest,
  still legible, not in your face). Plus `border`, `border-muted`, and a `highlight` (a lighter top edge).
- **Starting values, dark theme** (lightness): page 0–10%, surface 5–15%, raised 10–20%; text 95%, muted
  70%; borders 30–40%, highlight 50–60%. In OKLCH: `bg-dark 0.10, bg 0.15, bg-light 0.20, text 0.96,
  text-muted 0.76, border 0.40, border-muted 0.30, highlight 0.50` with chroma ~0.015 for tinted greys.
- **Light theme:** start from 100 − each dark lightness, then tune by eye: `bg-dark 0.92, bg 0.96, bg-light
  1.0, text 0.15, text-muted 0.40, border 0.60, border-muted 0.70, highlight 1.0`. The lightest surface is
  still the closest one: in light mode raised cards are white on a light grey page.
- Use the lightest shades only for important or raised elements. 100% white for body text on dark is too
  harsh: keep headings sharp and the rest muted.

## The accent

- **One accent colour, maybe two.** It goes on the main button, the selected or active item, links, the
  chart's main series, a switched-on toggle — places where it carries meaning. Buttons, tabs and page
  numbers that aren't primary stay grey.
- When everything is coloured, colour means nothing. A yellow title on top of everything else is
  overdone.
- **The primary action needs the most contrast,** which isn't always the accent: on a dark UI the primary
  button can be the inverted colour (near-white with dark text), on a light UI near-black; a tinted accent
  button also works. The secondary action is quiet: outlined, or the surface colour with a border.
- Hover: a slightly lighter (dark UI) or darker (light UI) step of the same colour — change lightness only.
- The accent comes from the product: from the brand, or from its signature element (album art that
  recolours the page).
- **Light hues disappear on white.** Yellow that works on dark needs a different accent (blue) or a much
  darker step in light mode. Check every accent in both themes.

## Status and meaning

- Use colours people already know: red for errors, delays and danger; green for success and "on time";
  amber for warnings and due soon; blue for information.
- **Status pills:** the status colour as text on a faint tint of the same colour (≈15% opacity background):
  "Due in 3 days" amber on dark amber. Readable without shouting.
- **Good or bad without red and green:** keep one hue; show direction with an arrow (▲ ▼) and good/bad with
  shade (a bad change is dimmer/greyer, a good one full contrast). Keeps a dashboard calm.
- Semantic colours are toned down in UI (OKLCH chroma ~0.05–0.12), not neon.

## Colour formats

- **Never hex or RGB to build a palette.** In HSL the code matches the shade: `hsl(0 0% 5%)` vs `hsl(0 0% 10%)`.
  Make shades by changing only lightness; a lighter hover is a higher L.
- **OKLCH for coloured steps** (`oklch(L C H)`, L 0–1, chroma 0–0.2, hue 0–360): steps look even and keep
  their colour at the dark and light ends, where HSL steps go grey. For UI rarely more than chroma 0.15–0.2.
  Five steps per hue at lightness 0.1, 0.3, 0.5, 0.7, 0.9 cover most needs.
- **Rebrand by changing the hue** and keeping every lightness. Tune hue and saturation last; then check
  light mode, especially the primary and secondary colours on buttons and hovers.
- Define every colour once as a CSS variable; set backgrounds and text only through them. The theme then
  swaps by changing values.

## Themes

- Put one theme in `:root` and the other in a class or attribute (`body.light`, `[data-theme="light"]`), or
  in `@media (prefers-color-scheme: light)` to follow the system; best is following the system with a
  manual toggle (light / dark / system). The toggle takes minutes once colours are variables.
- Set the saved theme before the page first paints, or it flashes the other theme.
- Most users use light mode: never ship dark only.

## Contrast

- The most important elements have the highest contrast; secondary text is lower but still readable.
- Body text at least 4.5:1 against its background, large text 3:1 (black on white is 21:1). Check muted
  text and accent-on-surface in both themes.
- A thin coloured line on dark has poor contrast: make the main data series a light, strong colour
  (yellow on dark, blue on light), the comparison series grey.

## Gradients

- A subtle top-to-bottom gradient on a surface (`linear-gradient(0deg, var(--bg) 95%, var(--bg-light))`)
  adds light from above; reveal the full gradient on hover. That's the useful gradient.
- Gradient text, gradient borders and animated gradient buttons are seasoning: one place at most. A
  purple-to-pink wash behind the hero is the most common sign of an AI-made page.
