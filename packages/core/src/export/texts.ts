import { escapeHtml as esc } from '../docs/format'
import type { TocItem } from '../docs/markdown'

/** A text of DevFlow's in the format it is wanted in. */

export interface Written {
  /** What its file is called, without an ending. */
  name: string
  /** Its heading; none for a note that has no title. */
  title?: string
  description?: string
  /** Markdown, or with `page` a web page's HTML. */
  body: string
  page?: boolean
  /** Sent by someone else (mail): pictures from the web stay out, as loading them tells the sender. */
  sent?: boolean
  projectId: string | null
}
export type TextFormat = 'md' | 'docx' | 'html' | 'txt'
export const TEXT_TYPE: Record<TextFormat, string> = { md: 'text/markdown', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', html: 'text/html', txt: 'text/plain' }

export const markdownOf = (w: Written) => `${w.title ? `# ${w.title}\n\n` : ''}${w.description ? `${w.description}\n\n` : ''}${w.body}`.trimEnd()

/** Its body as safe HTML, with the pictures in it. */
async function bodyOf(w: Written): Promise<{ html: string; toc: TocItem[] }> {
  if (w.page) {
    const { default: purify } = await import('dompurify'), page = new DOMParser().parseFromString(w.body, 'text/html')
    if (w.sent) for (const img of page.querySelectorAll('img')) { const alt = img.getAttribute('alt')?.trim(); if (!/^data:/.test(img.getAttribute('src') ?? '')) img.replaceWith(alt ? `[${alt}]` : '') }
    return { html: purify.sanitize(page.body.innerHTML, { FORBID_TAGS: ['style', 'form', 'script', 'iframe', ...(w.sent ? ['video', 'audio', 'picture', 'source'] : [])], FORBID_ATTR: ['style', ...(w.sent ? ['background', 'srcset'] : [])] }), toc: [] }
  }
  const [{ renderDocMarkdown }, { liveData }, { highlightHtml }, { embeddedFiles }] = await Promise.all([import('../docs/markdown'), import('../docs/load'), import('../docs/highlight'), import('../docs/embedded')])
  const { html, toc } = renderDocMarkdown(w.body, await liveData(w.projectId, embeddedFiles([w])), { inline: true })
  return { html: await highlightHtml(html), toc }
}

/** One page that stands alone, in the reader's look: a text, or several one after the other with a list of them. */
export async function toHtml(list: Written[], title: string): Promise<string> {
  const [{ readerHtml }, { readerHead }, { standalone }] = await Promise.all([import('../docs/markdown'), import('../docs/readerAssets'), import('../docs/render')])
  if (list.length === 1) {
    const [w] = list, { html, toc } = await bodyOf(w)
    return standalone(w.title || title, readerHtml({ title: w.title || title, description: w.description, body: html, toc }), await readerHead())
  }
  const parts: string[] = []
  for (const [i, w] of list.entries()) parts.push(`<section class="part"><h1 class="reader-title" id="part-${i + 1}">${esc(w.title || w.name)}</h1>${w.description ? `<p class="reader-desc">${esc(w.description)}</p>` : ''}${(await bodyOf(w)).html}</section>`)
  const css = '<style>.part + .part { margin-top: 3.5rem; padding-top: 2.5rem; border-top: 1px solid var(--border); } .part > .reader-title { margin: 0 0 1rem; } @media print { .part { break-before: page; } .part + .part { margin: 0; padding: 0; border: 0; } }</style>'
  return standalone(title, readerHtml({ title, body: parts.join('\n'), toc: list.map((w, i) => ({ id: `part-${i + 1}`, text: esc(w.title || w.name), depth: 2 })) }), await readerHead() + css)
}

/** Lays the text out where nobody sees it, to read what is in it and draw its pictures. */
async function takeApart(w: Written, pictures: boolean) {
  const [{ blocksOf }, { picturesIn }, { readerCss }, { html }] = await Promise.all([import('./blocks'), import('./pictures'), import('../docs/readerAssets'), bodyOf(w)])
  const host = document.createElement('div')
  // The file has DevFlow's own colours, whatever colour theme the app is in.
  for (const [name, own] of [['hue', '255'], ['accent-hue', '257'], ['grey-c', '1'], ['accent-c', '1']]) host.style.setProperty(`--df-${name}`, own)
  host.dataset.theme = 'light'; host.inert = true
  host.setAttribute('aria-hidden', 'true')
  host.style.cssText = 'position:fixed;left:-20000px;top:0;width:720px;pointer-events:none'
  const root = host.attachShadow({ mode: 'open' })
  root.innerHTML = `<style>${readerCss}</style><div class="prose">${html}</div>`
  document.body.append(host)
  try {
    const prose = root.querySelector('.prose')!
    return blocksOf(prose, pictures ? await picturesIn(prose) : new Map())
  } finally { host.remove() }
}

/** One file with one text, or with several. */
export async function writeTexts(list: Written[], as: TextFormat, title = list[0].title || list[0].name): Promise<string | Uint8Array> {
  if (as === 'md') return `${list.map(markdownOf).join('\n\n---\n\n')}\n`
  if (as === 'html') return toHtml(list, title)
  const { toPlain } = await import('./blocks'), blocks: import('./blocks').Block[] = []
  for (const w of list) {
    if (blocks.length) blocks.push({ is: 'page' })
    const head = w.title || (list.length > 1 ? w.name : '')
    if (head) blocks.push({ is: 'heading', level: 1, runs: [{ text: head }] })
    if (w.description) blocks.push({ is: 'text', runs: [{ text: w.description }], indent: 0 })
    blocks.push(...await takeApart(w, as === 'docx'))
  }
  if (as === 'txt') return toPlain(blocks)
  return (await import('./docx')).toDocx(blocks, title)
}
