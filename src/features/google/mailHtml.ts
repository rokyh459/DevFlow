import DOMPurify from 'dompurify'

/*
 * What other people wrote (mail, event descriptions), made safe to show. Two ways: for reading, as plain
 * structure in DevFlow's own type, with nothing loaded from anywhere; or as it was sent, for the sandbox page.
 */

const NOT_HERE = ['style', 'form', 'input', 'button', 'textarea', 'select', 'svg', 'math', 'iframe', 'object', 'embed', 'audio', 'video', 'link', 'meta', 'base', 'title']
const KEEP = new Set(['href', 'target', 'rel', 'colspan', 'rowspan', 'alt', 'start', 'open'])
const OURS = new Set(['mail-data', 'mail-picture', 'mail-button', 'mail-strong', 'mail-big', 'mail-small'])
const QUOTE = '.gmail_quote, .gmail_quote_container, blockquote[type="cite"], .yahoo_quoted, #divRplyFwdMsg, .moz-cite-prefix + blockquote'

/** Only the words, links, lists and real tables. Pictures from the web are left out: loading them tells the sender it was read. */
export function readingHtml(html: string): { html: string; pictures: number } {
  const root = DOMPurify.sanitize(html, { FORBID_TAGS: NOT_HERE, RETURN_DOM_FRAGMENT: true, ALLOW_DATA_ATTR: false }) as unknown as DocumentFragment
  const doc = root.ownerDocument
  let pictures = 0
  for (const img of root.querySelectorAll('img')) {
    const tiny = Number(img.getAttribute('width') ?? 99) <= 2 || Number(img.getAttribute('height') ?? 99) <= 2 || /display:\s*none/.test(img.getAttribute('style') ?? '')
    if (!tiny) pictures++
    const alt = img.getAttribute('alt')?.trim()
    if (alt && !tiny) { const s = doc.createElement('span'); s.className = 'mail-picture'; s.textContent = alt; img.replaceWith(s) } else img.remove()
  }
  // Text hidden for previews ("preheader") isn't part of the message.
  for (const el of root.querySelectorAll<HTMLElement>('[style]')) if (/display:\s*none|max-height:\s*0|font-size:\s*0|mso-hide:\s*all/i.test(el.getAttribute('style')!) && !el.querySelector(QUOTE)) el.remove()
  // The earlier messages at the end fold away, like everywhere else. Only the outermost one: it holds the rest.
  const quote = root.querySelector(QUOTE)
  if (quote && quote.textContent?.trim() && quote.parentNode) {
    const fold = doc.createElement('details')
    const label = doc.createElement('summary')
    label.textContent = 'Earlier in this conversation'
    quote.replaceWith(fold)
    fold.append(label, quote)
  }
  for (const table of root.querySelectorAll('table')) {
    // Mail is laid out with tables. One with headings is data and stays a table; the rest are read as text, top to bottom.
    table.className = table.querySelector(':scope > * > tr > th') && !table.querySelector('table') ? 'mail-data' : ''
  }
  // What the sender's styles meant, kept as a few classes of DevFlow's own before the styles go: buttons, emphasis, headings, fine print.
  for (const el of root.querySelectorAll<HTMLElement>('[style], [bgcolor], b, strong, h1, h2, h3, h4')) {
    const style = (el.getAttribute('style') ?? '').toLowerCase()
    const size = Number(/font-size:\s*([\d.]+)px/.exec(style)?.[1] ?? 0) || Number(/font-size:\s*([\d.]+)pt/.exec(style)?.[1] ?? 0) * 1.333
    if (/font-weight:\s*(bold|[6-9]00)/.test(style)) el.classList.add('mail-strong')
    if (size >= 20 && el.textContent!.trim().length < 160) el.classList.add('mail-big')
    else if (size && size <= 12) el.classList.add('mail-small')
  }
  for (const link of root.querySelectorAll<HTMLElement>('a[href]')) {
    const text = link.textContent!.trim()
    if (!text || text.length > 40) continue
    // A button is a short link with a fill, on itself or on the cell that holds only it.
    const cell = link.closest('td')
    const holder = cell && cell.textContent!.trim() === text ? cell : null
    const filled = (el: Element | null) => !!el && (el.hasAttribute('bgcolor') || /background(-color)?:\s*(?!transparent|none|#fff\b|#ffffff|white)[#a-z]/i.test(el.getAttribute('style') ?? ''))
    if (filled(link) || filled(holder) || /border-radius|padding:\s*\d{2}/i.test(link.getAttribute('style') ?? '')) link.classList.add('mail-button')
  }
  for (const el of root.querySelectorAll('*')) {
    const mine = [...el.classList].filter(c => OURS.has(c))
    for (const a of [...el.attributes]) if (!KEEP.has(a.name)) el.removeAttribute(a.name)
    if (mine.length) el.className = mine.join(' ')
    if (el.hasAttribute('href')) { el.setAttribute('target', '_blank'); el.setAttribute('rel', 'noreferrer noopener') }
  }
  // Layout leaves boxes with nothing in them; without the sender's sizes they only make gaps.
  for (const el of [...root.querySelectorAll('div, p, span, td, th, tr, tbody, table, center, font, a, b, strong')].reverse()) {
    if (!el.querySelector('br, hr, .mail-picture, img') && !el.textContent!.replace(/[\s\u00a0\u200b-\u200d\u034f\ufeff]/g, '')) el.remove()
  }
  for (const br of root.querySelectorAll('br + br + br')) br.remove()
  const box = doc.createElement('div')
  box.append(root)
  return { html: box.innerHTML, pictures }
}

/** Mail made with a design (a newsletter, a notice from a service) rather than written: it reads best as it was sent. */
export function isDesigned(html: string) {
  return /<table[\s\S]*<table/i.test(html) || /bgcolor=|background(-color)?:\s*#|<img[^>]+src=["']?https?:/i.test(html) && (html.match(/style=/gi)?.length ?? 0) > 12
}

/**
 * The message as its sender designed it, on white like they saw it. Its scripts are gone; links open in a new tab.
 * Pictures load only when asked: loading them tells the sender it was opened (and when, and roughly where).
 */
export const originalHtml = (html: string, pictures = false) =>
  `<!doctype html><html><head><meta name="color-scheme" content="light"><base target="_blank"><meta name="referrer" content="no-referrer">${pictures ? '' : '<meta http-equiv="Content-Security-Policy" content="img-src data:">'}<style>html{background:#fff;color:#1f2328;font:14px/1.5 system-ui,sans-serif}body{margin:0;padding:16px;overflow-wrap:anywhere}img{max-width:100%}table{max-width:100%}</style></head><body>${
    noPictures(DOMPurify.sanitize(html, { FORBID_TAGS: ['form', 'input', 'button', 'textarea', 'select', 'iframe', 'object', 'embed', 'base', 'meta', 'link'], ADD_TAGS: ['style'], FORCE_BODY: true }), pictures)}</body></html>`

/** Without pictures, a picture keeps its size and words but asks for nothing (the page's rule above stops the rest, like backgrounds). */
const noPictures = (html: string, pictures: boolean) => (pictures ? html
  : html.replace(/(<img\b[^>]*?)\s(src|srcset)=("[^"]*"|'[^']*'|[^\s>]+)/gi, (all, head: string, attr: string, value: string) => (/^["']?data:/i.test(value) ? all : `${head} data-${attr}=${value}`))
    .replace(/(<img\b[^>]*?)\s(src|srcset)=("[^"]*"|'[^']*'|[^\s>]+)/gi, (all, head: string, attr: string, value: string) => (/^["']?data:/i.test(value) ? all : `${head} data-${attr}=${value}`)))

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`)
/** A plain-text message: links can be clicked, and the quoted end folds away. */
export function textHtml(text: string): string {
  const linked = (s: string) => escapeHtml(s).replace(/https?:\/\/[^\s<>]+?(?=[.,;:!?)\]]*(?:\s|$|&#(?:60|62|34|39);))/g, u => `<a href="${u}" target="_blank" rel="noreferrer noopener">${u}</a>`)
  const at = text.search(/^(On .{6,200}wrote:|-{2,}\s*(Original|Forwarded) message\s*-{2,}|>.*(\r?\n>.*){2,})\s*$/m)
  const [now, before] = at > 0 ? [text.slice(0, at), text.slice(at)] : [text, '']
  return `<div class="mail-plain">${linked(now.trim())}</div>${before.trim() ? `<details><summary>Earlier in this conversation</summary><div class="mail-plain">${linked(before.trim())}</div></details>` : ''}`
}
