# Writing web-page docs (`format: "page"`)

A page doc is a whole HTML page with its own CSS and JavaScript, run in DevFlow's sandbox. Use one only for what
Markdown can't do: an interactive demo, a chart drawn from data, a diagram you click through. Everything else is a
Markdown doc (`references/docs.md`).

Every page uses **the DevFlow kit**, so it looks exactly like a Markdown doc: the same reader (title, description,
the text, "On this page"), the same callouts, steps, tabs, cards and code blocks, light and dark. You write content
and behaviour; the kit supplies the look.

## The rules

1. Put `<meta name="devflow-kit">` in `<head>`. DevFlow adds its stylesheet, fonts and a small script there (and
   again whenever the page is saved or published, so the file stands alone).
2. Lay the page out as the reader (skeleton below), with the text in `.prose`. Use the reader's blocks for
   everything a Markdown doc would have; add your own markup only for the interactive part.
3. Your own `<style>` is only for what the page adds (a chart's layout, a diagram's arrows), and it uses the kit's
   variables: never your own colours, fonts, radii or shadows.
4. Quiet by default: greys, one accent (`--primary`), status colours only for meaning. No gradients, glows,
   big number tiles, emoji or decorative icons.
5. No web fonts or CSS frameworks. Libraries from a CDN are fine for behaviour (charts, maps); make them use the
   kit's variables (`getComputedStyle(document.documentElement).getPropertyValue('--primary')`).
6. Real content only. Facts and numbers must be true.
7. It must read well in light and dark without a media query of your own.

## Skeleton

```html
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="devflow-kit">
  <title>Title</title>
  <style>/* only what this page adds */</style>
</head>
<body>
  <div class="reader-wrap"><div class="reader has-toc">
    <article class="reader-main">
      <header class="reader-header">
        <h1 class="reader-title">Title</h1>
        <p class="reader-desc">One sentence: what this page is for.</p>
      </header>
      <div class="prose">
        <p>The point of the page, in a paragraph.</p>
        <h2 id="first">First section</h2>
        …
      </div>
    </article>
    <aside class="reader-aside"><nav class="toc" aria-label="On this page">
      <p class="toc-title">On this page</p>
      <ul><li data-depth="0"><a href="#first">First section</a></li></ul>
    </nav></aside>
  </div></div>
  <script>…</script>
</body>
</html>
```

Leave out `has-toc` and the `aside` for a short page. Every `h2` (and `h3`) the contents list points at needs an `id`.
The kit's script marks the section being read, makes tabs work and puts a copy button on code blocks.

## Blocks (inside `.prose`)

| Block | Markup |
|---|---|
| Callout | `<div class="callout callout-info|success|important|warning|danger"><p>…</p></div>` |
| Steps | `<div class="steps"><h3 id="…">Step</h3><p>…</p>…</div>` |
| Tabs | `<div class="tabs"><div class="tabs-panel"><p class="tabs-title">npm</p>…</div>…</div>` |
| Accordion | `<details class="accordion"><summary class="accordion-summary">Title</summary><p>…</p></details>` |
| Cards | `<div class="cards"><a class="card" href="…"><span class="card-title">…</span><span class="card-desc">…</span></a></div>` |
| Code | `<figure class="code-block"><figcaption class="code-title">file.ts</figcaption><pre><code>…</code></pre></figure>` |
| Table, lists, quotes | plain HTML |

## For the interactive part

| Part | Markup |
|---|---|
| Box for a demo or figure | `<figure class="frame">…<figcaption>…</figcaption></figure>` |
| Buttons | `<button>` inside `.prose`; `.primary` for the one main action |
| A choice | `<div class="seg"><button aria-pressed="true">…</button>…</div>` |
| Status | `<span class="badge success|warning|danger|info">…</span>` |
| Clickable SVG diagram | `<svg class="chart">` with `rect.zone` + `text.zone-label`, `g.node` (`rect`, `text`, `text.sub`), `path.edge`; add `.on` / `.lit` to highlight; give arrows a `<marker>` whose path has `class="arrow"` |
| Layout | `.row` (wrapping flex), `.spacer`, `.muted`, `.faint` |

## Variables

`--bg`, `--surface`, `--muted`, `--hover`, `--fg`, `--fg-muted`, `--fg-faint`, `--border`, `--border-strong`,
`--primary`, `--primary-soft`, `--on-primary`, `--success`, `--warning`, `--danger`; `--ff`, `--ff-mono`;
`--r-sm`, `--r-md`, `--r-lg`; `--dur`, `--ease`. The kit turns motion off for people who ask for less.
