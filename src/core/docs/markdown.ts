import { placesFrom } from '../erd/block'
import { erdHtml } from '../erd/svg'
import { Marked, type Tokens } from 'marked'
import createDOMPurify from 'dompurify'
import { diagramHtml, roadmapHtml, taskTableHtml, type LiveData } from './render'
import { escapeHtml as esc } from './format'
import { embedOf, heightOf, widthOf } from './embed'
import type { Doc } from '../model/schemas'
import { keptIn, storeOf, type Store } from '../model/store'

/**
 * Doc Markdown: GitHub's flavour plus the blocks the loadbearing reader has, written the same way:
 *   > [!NOTE] / [!TIP] / [!IMPORTANT] / [!WARNING] / [!CAUTION]   a callout
 *   :::steps (### per step)   ::::tabs + :::tab{title="…"}   :::accordion{title="…"}   ::::cards + :::card{title="…" href="…"}
 *   ```mermaid   a diagram        ```ts title="file.ts"   a titled code block
 *   ::roadmap   ::tasks{show="all" milestone="…"}   live from the project
 *   ![caption](file:<doc id>)   an image attached to the project; ::image{src="…" alt="…" width="60"} one at a set width
 *   ::embed{src="https://…" width="80" height="420"}   a page or player (YouTube, Figma, Google Docs …)
 *   ::video{src="file:<doc id>" width="80"}   a video attached to the project, or one at an https address
 * Raw HTML is shown as text. A container closes on a line with the same number of colons it opened with.
 */

export interface TocItem { id: string; text: string; depth: number }
export interface RenderedDoc { html: string; toc: TocItem[] }

const ALERTS: Record<string, string> = { NOTE: 'info', IMPORTANT: 'important', TIP: 'success', WARNING: 'warning', CAUTION: 'danger' }
const ALERT = /^\[!(NOTE|IMPORTANT|TIP|WARNING|CAUTION)\][ \t]*\n?/
const slugify = (s: string) => s.toLowerCase().replace(/<[^>]+>/g, '').replace(/&[a-z#0-9]+;/g, '').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'section'
const attrsOf = (s = '') => Object.fromEntries([...s.matchAll(/([\w-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'}]+))/g)].map(m => [m[1], m[2] ?? m[3] ?? m[4] ?? '']))
const safeLink = (href: string) => /^(https?:\/\/|mailto:|#)/i.test(href.trim())

interface DirectiveToken extends Tokens.Generic { name: string; attrs: Record<string, string>; tokens: Tokens.Generic[] }

function build() {
  let slugs = new Map<string, number>()
  let toc: TocItem[] = []
  let diagrams: string[] = []
  const marked = new Marked({ gfm: true, breaks: false, async: false })
  marked.use({
    hooks: { preprocess: (src: string) => { slugs = new Map(); toc = []; diagrams = []; return src } },
    extensions: [
      {
        name: 'container', level: 'block',
        start: (src: string) => src.match(/^:{3,}[a-z]/m)?.index,
        tokenizer(src: string) {
          const open = /^(:{3,})([a-z]+)(?:\{([^}\n]*)\})?[ \t]*\n/.exec(src)
          if (!open) return undefined
          const fence = open[1]
          const lines = src.slice(open[0].length).split('\n')
          let end = -1
          for (let i = 0; i < lines.length; i++) if (lines[i].trim() === fence) { end = i; break }
          if (end < 0) return undefined
          const inner = lines.slice(0, end).join('\n')
          const raw = open[0] + lines.slice(0, end + 1).join('\n') + (end + 1 < lines.length ? '\n' : '')
          const token: DirectiveToken = { type: 'container', raw, name: open[2], attrs: attrsOf(open[3]), tokens: [] }
          this.lexer.blockTokens(inner, token.tokens)
          return token
        },
        renderer(token) {
          const t = token as DirectiveToken
          const inner = () => this.parser.parse(t.tokens)
          const title = esc(t.attrs.title ?? '')
          switch (t.name) {
            case 'steps': return `<div class="steps">${inner()}</div>`
            case 'tabs': return `<div class="tabs">${inner()}</div>`
            case 'tab': return `<div class="tabs-panel"><p class="tabs-title">${title}</p>${inner()}</div>`
            case 'accordion': return `<details class="accordion"><summary class="accordion-summary">${title}</summary>${inner()}</details>`
            case 'cards': return `<div class="cards">${inner()}</div>`
            case 'card': {
              const text = t.tokens.flatMap(c => (c.type === 'paragraph' ? [this.parser.parseInline((c as Tokens.Paragraph).tokens)] : [])).join(' ')
              const body = `<span class="card-title">${title}</span>${text ? `<span class="card-desc">${text}</span>` : ''}`
              const href = t.attrs.href ?? ''
              return safeLink(href) ? `<a class="card" href="${esc(href)}">${body}</a>` : `<div class="card">${body}</div>`
            }
            // Unknown: shown as typed, so a typo is visible.
            default: return `<p>${esc(t.raw.split('\n')[0])}</p>${inner()}`
          }
        },
      },
      {
        name: 'live', level: 'block',
        start: (src: string) => src.match(/^::(roadmap|tasks|embed|video|image)\b/m)?.index,
        tokenizer(src: string) {
          const m = /^::(roadmap|tasks|embed|video|image)(?:\{([^}\n]*)\})?[ \t]*(?:\n|$)/.exec(src)
          return m ? { type: 'live', raw: m[0], name: m[1], attrs: attrsOf(m[2]) } : undefined
        },
        // Filled in after sanitising (fillLive): what it shows is DevFlow's own HTML.
        renderer(token) {
          return `<div class="live" data-live="${token.name}" data-attrs="${encodeURIComponent(JSON.stringify(token.attrs))}"></div>`
        },
      },
    ],
    renderer: {
      html: ({ text }) => esc(text),
      heading({ tokens, depth }) {
        const text = this.parser.parseInline(tokens)
        const base = slugify(text)
        const n = slugs.get(base) ?? 0
        slugs.set(base, n + 1)
        const id = n ? `${base}-${n}` : base
        if (depth === 2 || depth === 3) toc.push({ id, text: text.replace(/<[^>]+>/g, ''), depth })
        return `<h${depth} id="${id}">${text}</h${depth}>`
      },
      blockquote({ tokens, text }) {
        const m = ALERT.exec(text)
        if (!m) return `<blockquote>${this.parser.parse(tokens)}</blockquote>`
        const body = marked.lexer(text.slice(m[0].length))
        return `<div class="callout callout-${ALERTS[m[1]]}" role="note">${this.parser.parse(body)}</div>`
      },
      code({ text, lang }) {
        const info = (lang ?? '').trim()
        const language = info.split(/\s+/)[0] ?? ''
        // Drawn after sanitising (DevFlow's own SVG), held by a placeholder until then.
        if (language === 'mermaid') return `<p>DFDIAGRAM${diagrams.push(diagramHtml(text, attrsOf(info).title)) - 1}X</p>`
        if (language === 'erd') { const i = attrsOf(info); return `<p>DFDIAGRAM${diagrams.push(erdHtml({ text, places: placesFrom(i.places), title: i.title })) - 1}X</p>` }
        const title = attrsOf(info.slice(language.length)).title
        const cls = language ? ` class="language-${esc(language)}"` : ''
        return `<figure class="code-block">${title ? `<figcaption class="code-title">${esc(title)}</figcaption>` : ''}<pre><code${cls}>${esc(text)}</code></pre></figure>`
      },
      image({ href, title, text }) {
        const file = /^file:([\w-]+)$/.exec(href ?? '')
        if (!file && !/^(https?:\/\/|data:image\/(png|jpeg|gif|webp|avif);)/i.test(href ?? '')) return esc(text)
        const img = file ? `<img data-file="${esc(file[1])}" alt="${esc(text)}">` : `<img src="${esc(href ?? '')}" alt="${esc(text)}"${title ? ` title="${esc(title)}"` : ''}>`
        return text && file ? `<figure>${img}<figcaption>${esc(text)}</figcaption></figure>` : img
      },
      link({ href, title, tokens }) {
        const text = this.parser.parseInline(tokens)
        // A file of the project in the text: filled in as a chip after sanitising.
        const file = /^file:([\w-]+)$/.exec(href ?? '')
        if (file) return `<a data-file-link="${esc(file[1])}">${text}</a>`
        if (!safeLink(href)) return text
        const out = !href.startsWith('#')
        return `<a href="${esc(href)}"${title ? ` title="${esc(title)}"` : ''}${out ? ' target="_blank" rel="noreferrer noopener"' : ''}>${text}</a>`
      },
    },
  })
  return { marked, toc: () => toc, diagrams: () => diagrams }
}

const engine = build()
/** A doc's Markdown as tokens, with DevFlow's blocks (`container`, `live`) among GitHub's. The editor builds on them. */
export const lexDoc = (source: string) => engine.marked.lexer(source)
let purifier: ReturnType<typeof createDOMPurify> | null = null
// The renderer already writes only safe HTML (raw HTML is escaped, links and images checked); DOMPurify is the
// second line. Without a DOM (the service worker, tests) the first line stands alone.
const purify = (html: string) => {
  if (typeof window === 'undefined') return html
  purifier ??= createDOMPurify(window)
  return purifier.sanitize(html, { FORBID_TAGS: ['style', 'form', 'script', 'iframe'], FORBID_ATTR: ['style'], ADD_ATTR: ['target'] })
}

/** An attached file's contents, to show: a blob address in the app, the bytes themselves in a page that stands alone. */
function fileUrl(file: { doc: { file: { mime: string } | null }; data: string }, inline: boolean) {
  const mime = file.doc.file!.mime
  if (inline || typeof URL.createObjectURL !== 'function' || typeof atob !== 'function') return `data:${mime};base64,${file.data}`
  const key = `${mime}:${file.data.length}:${file.data.slice(0, 64)}:${file.data.slice(-64)}`
  let url = blobs.get(key)
  if (!url) {
    const bin = atob(file.data), bytes = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
    url = URL.createObjectURL(new Blob([bytes], { type: mime }))
    blobs.set(key, url)
  }
  return url
}
const blobs = new Map<string, string>()
const sizeOf = (bytes: number) => (bytes < 1024 ? `${bytes} B` : bytes < 1024 * 1024 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`)

/** Where an attached file is kept, as a tiny marker. Left out of a page that stands alone: its files are in it. */
const storeMark = (doc: Pick<Doc, 'file'>, inline: boolean) => (inline ? '' : `<span class="store-mark" role="img" aria-label="${esc(keptIn(doc))}" title="${esc(keptIn(doc))}">${svg(STORE_PATHS[storeOf(doc)])}</span>`)

/** A drawing (an SVG saved from the drawing editor) is drawn dark on light: in the dark theme it is turned round. */
const drawingClass = (file: { name: string; mime: string } | null) => (file && file.mime === 'image/svg+xml' && /\.excalidraw\.svg$/i.test(file.name) ? ' class="drawing"' : '')

const sized = (width: unknown) => { const w = widthOf(width); return w ? ` style="width:${w}%"` : '' }

/** A picture, video or embedded page, as the reader shows it. */
function mediaHtml(name: string, a: Record<string, string>, live: LiveData | null, inline: boolean): string {
  const file = /^file:([\w-]+)$/.exec(a.src ?? '')?.[1]
  const found = file ? live?.files.get(file) : undefined
  if (name === 'embed') {
    const e = embedOf(a.src ?? '')
    if (!e) return `<p class="missing">Only https links can be embedded.</p>`
    const h = heightOf(a.height)
    return `<figure class="embed"${sized(a.width)}><iframe src="${esc(e.src)}" title="${esc(e.provider)}" style="${h ? `height:${h}px` : `aspect-ratio:${e.ratio.toFixed(4)}`}" loading="lazy" allowfullscreen referrerpolicy="strict-origin-when-cross-origin" sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-presentation allow-forms"></iframe></figure>`
  }
  if (name === 'video') {
    if (file && !found?.doc.file) return `<p class="missing">This video isn’t on this device yet. Open the doc in DevFlow to fetch it.</p>`
    const src = found ? fileUrl(found, inline) : /^https:\/\//.test(a.src ?? '') ? a.src : ''
    if (!src) return ''
    return `<figure class="media"${sized(a.width)}><video src="${esc(src)}" controls preload="metadata"></video>${found ? storeMark(found.doc, inline) : ''}</figure>`
  }
  // image
  if (file && !found?.doc.file) return `<span class="missing">The attached file ${esc(file)} isn’t here any more.</span>`
  const src = found ? (/^image\//.test(found.doc.file!.mime) ? fileUrl(found, true) : '') : /^(https:\/\/|data:image\/(png|jpeg|gif|webp|avif);)/i.test(a.src ?? '') ? a.src : ''
  if (!src) return ''
  const img = `<img src="${esc(src)}" alt="${esc(a.alt ?? '')}"${found ? drawingClass(found.doc.file) : ''}>`
  return `<figure class="media"${sized(a.width)}>${img}${found ? storeMark(found.doc, inline) : ''}${a.alt ? `<figcaption>${esc(a.alt)}</figcaption>` : ''}</figure>`
}

/** Fill the live blocks and attached images from the project, after sanitising: this HTML is DevFlow's own. */
function fillLive(html: string, live: LiveData | null, diagrams: string[], inline = false) {
  return html
    .replace(/<p>DFDIAGRAM(\d+)X<\/p>/g, (_, n) => diagrams[Number(n)] ?? '')
    .replace(/<div class="live" data-live="(roadmap|tasks|embed|video|image)" data-attrs="([^"]*)"><\/div>/g, (_, name: string, raw: string) => {
      let a: Record<string, string> = {}
      try { a = JSON.parse(decodeURIComponent(raw)) } catch { /* shown without its settings */ }
      if (name === 'roadmap' || name === 'tasks') return `<div class="live">${!live ? '' : name === 'roadmap' ? roadmapHtml(live) : taskTableHtml(live, { show: a.show ?? '', milestone: a.milestone ?? '' })}</div>`
      return mediaHtml(name, a, live, inline)
    })
    .replace(/<a data-file-link="([\w-]+)">([\s\S]*?)<\/a>/g, (_, id: string, text: string) => {
      const file = live?.files.get(id)
      const icon = `<span class="file-chip-icon" aria-hidden="true">${svg(FILE)}</span>`
      if (!file?.doc.file) return `<span class="file-chip missing">${icon}<span>${text}</span></span>`
      const size = file.doc.file.size ? `<span class="file-chip-size">${esc(sizeOf(file.doc.file.size))}</span>` : ''
      return `<a class="file-chip" href="${esc(fileUrl(file, inline))}" download="${esc(file.doc.file.name)}" title="Download ${esc(file.doc.file.name)}">${icon}<span>${text}</span>${size}${storeMark(file.doc, inline)}</a>`
    })
    .replace(/<img data-file="([\w-]+)" alt="([^"]*)">/g, (_, id, alt) => {
      const file = live?.files.get(id)
      if (!file?.doc.file) return `<span class="missing">The attached file ${esc(id)} isn’t here any more.</span>`
      // SVG can carry scripts; as an <img> it never runs them.
      const img = `<img src="data:${file.doc.file.mime};base64,${file.data}" alt="${alt}"${drawingClass(file.doc.file)}>`, mark = storeMark(file.doc, inline)
      return /^image\/(png|jpeg|gif|webp|avif|svg\+xml)$/.test(file.doc.file.mime) ? (mark ? `<span class="kept-media">${img}${mark}</span>` : img) : `<span class="missing">${esc(file.doc.title)}</span>`
    })
}

/** A doc's Markdown as safe HTML, and its "On this page" entries. */
export function renderDocMarkdown(source: string, live: LiveData | null = null, opts: { /** For a page that stands alone: files carried in it. */ inline?: boolean } = {}): RenderedDoc {
  const raw = engine.marked.parse(source) as string
  const toc = engine.toc()
  return { html: fillLive(purify(raw), live, engine.diagrams(), opts.inline), toc }
}

const DOCS_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H19a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1H6.5a1 1 0 0 1 0-5H20"/></svg>'
const svg = (d: string) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`
const FILE = '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/>'
const STORE_PATHS: Record<Store, string> = {
  github: '<path d="M15 22v-4a4.8 4.8 0 0 0-1-3.5c3 0 6-2 6-5.5.08-1.25-.27-2.48-1-3.5.28-1.15.28-2.35 0-3.5 0 0-1 0-3 1.5-2.64-.5-5.36-.5-8 0C6 2 5 2 5 2c-.3 1.15-.3 2.35 0 3.5A5.403 5.403 0 0 0 4 9c0 3.5 3 5.5 6 5.5-.39.49-.68 1.05-.85 1.65-.17.6-.22 1.23-.15 1.85v4"/><path d="M9 18c-4.51 2-5-2-7-2"/>',
  drive: '<path d="M22 12H2M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11zM6 16h.01M10 16h.01"/>',
  photos: '<path d="M18 22H4a2 2 0 0 1-2-2V6"/><path d="m22 13-1.296-1.296a2.41 2.41 0 0 0-3.408 0L11 18"/><circle cx="12" cy="8" r="2"/><rect width="16" height="16" x="6" y="2" rx="2"/>',
}
/** What kind of doc a list entry is, drawn as a small icon. */
export type DocIcon = 'md' | 'page' | 'file' | 'pdf' | 'sheet' | 'image' | 'audio' | 'video'
export const DOC_ICONS: Record<DocIcon, string> = {
  md: svg(FILE + '<path d="M16 13H8M16 17H8M10 9H8"/>'),
  page: svg('<rect x="2" y="4" width="20" height="16" rx="2"/><path d="M2 9h20M6 4v5"/>'),
  file: svg(FILE),
  pdf: svg(FILE + '<path d="M9 15h6M9 18h4"/>'),
  sheet: svg(FILE + '<path d="M8 13h8M8 17h8M12 11v8"/>'),
  image: svg('<rect width="18" height="18" x="3" y="3" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21"/>'),
  audio: svg('<path d="M2 10v3M6 6v11M10 3v18M14 8v7M18 5v13M22 10v3"/>'),
  video: svg('<path d="m16 13 5.2 3.5a.5.5 0 0 0 .8-.4V7.9a.5.5 0 0 0-.8-.4L16 11"/><rect x="2" y="6" width="14" height="12" rx="2"/>'),
}
const CHEVRON = svg('<path d="m6 9 6 6 6-6"/>')
const TOC_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M15 12H3M17 18H3M21 6H3"/></svg>'

export interface ReaderParts {
  title: string
  description?: string | null
  body: string
  toc?: TocItem[]
  actions?: string
  pager?: { prev?: { title: string; href: string }; next?: { title: string; href: string } }
  foot?: string
  /** The other docs, listed down the left with the open one marked. */
  nav?: { title: string; heading: string; items: { title: string; href: string; current?: boolean; icon?: DocIcon }[] }
  /** Who last changed the doc, shown in a card under the contents. */
  meta?: string
}

/** The whole reader: header, article, previous and next, and "On this page" when there are two headings or more. */
export function readerHtml(p: ReaderParts) {
  const toc = p.toc && p.toc.length > 1 ? p.toc : []
  const shallowest = Math.min(...toc.map(t => t.depth))
  const pager = p.pager && (p.pager.prev || p.pager.next)
    ? `<nav class="reader-pager" aria-label="Other docs">${p.pager.prev ? `<a class="prev" href="${esc(p.pager.prev.href)}"><span>Previous</span><strong>${esc(p.pager.prev.title)}</strong></a>` : ''}${p.pager.next ? `<a class="next" href="${esc(p.pager.next.href)}"><span>Next</span><strong>${esc(p.pager.next.title)}</strong></a>` : ''}</nav>`
    : ''
  const nav = p.nav && p.nav.items.length > 1 ? p.nav : null
  const docList = nav ? `<ul>${nav.items.map(i => `<li><a href="${esc(i.href)}"${i.current ? ' aria-current="page"' : ''}>${DOC_ICONS[i.icon ?? 'md']}<span>${esc(i.title)}</span></a></li>`).join('')}</ul>` : ''
  const tocList = `<ul>${toc.map(t => `<li data-depth="${t.depth - shallowest}"><a href="#${t.id}">${t.text}</a></li>`).join('')}</ul>`
  // When the side columns don't fit, the same lists open from a bar above the article.
  const bar = nav || toc.length
    ? `<div class="reader-bar">${nav ? `<details class="reader-pop pop-nav"><summary>${DOCS_ICON}<span>${esc(nav.title)}</span>${CHEVRON}</summary><div class="reader-pop-body doc-nav">${docList}</div></details>` : ''}${toc.length ? `<details class="reader-pop pop-toc"><summary>${TOC_ICON}<span>On this page</span>${CHEVRON}</summary><div class="reader-pop-body toc-inline">${tocList}</div></details>` : ''}</div>`
    : ''
  return `<div class="reader-wrap"><div class="reader${nav ? ' has-nav' : ''}${toc.length ? ' has-toc' : ''}">
${nav ? `<nav class="reader-nav doc-nav" aria-label="${esc(nav.heading)}"><p class="doc-nav-title">${DOCS_ICON}${esc(nav.title)}</p>${docList}</nav>` : ''}
<article class="reader-main">
${bar}<header class="reader-header" id="top"><h1 class="reader-title">${esc(p.title)}</h1>${p.description ? `<p class="reader-desc">${esc(p.description)}</p>` : ''}${p.actions ? `<div class="reader-actions">${p.actions}</div>` : ''}</header>
<div class="prose">${p.body}</div>
${pager}${p.foot ? `<p class="reader-foot">${p.foot}</p>` : ''}
</article>
${toc.length ? `<aside class="reader-aside"><nav class="toc" aria-label="On this page"><p class="toc-title">${TOC_ICON}On this page</p>${tocList}</nav>${p.meta ? `<div class="aside-card"><strong>Last changed</strong>${esc(p.meta)}<br><a href="#top">Back to top ↑</a></div>` : ''}</aside>` : ''}
</div></div>`
}
