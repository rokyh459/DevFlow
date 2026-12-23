/** A text taken apart: what Word and plain text are written from, whatever it came from. */

export interface Picture { data: Uint8Array; ext: 'png' | 'jpeg' | 'gif'; /** In CSS pixels, as it is shown. */ width: number; height: number }
export interface Run { text: string; bold?: boolean; italic?: boolean; strike?: boolean; code?: boolean; href?: string; picture?: Picture }
export type Block =
  | { is: 'heading'; level: number; runs: Run[] }
  /** `indent`: how many lists it is inside of. `quote`: set off from the text around it. */
  | { is: 'text'; runs: Run[]; indent: number; quote?: boolean; small?: boolean }
  /** `list` tells one numbered list from the next; `n` is the number it shows. */
  | { is: 'item'; runs: Run[]; indent: number; mark: 'dot' | 'number' | 'open' | 'done'; list: number; n: number; quote?: boolean }
  | { is: 'code'; text: string; indent: number }
  | { is: 'table'; head: boolean; rows: Run[][][] }
  | { is: 'line' }
  /** What follows starts on a new page. */
  | { is: 'page' }

const BLOCK = new Set(['P', 'DIV', 'SECTION', 'ARTICLE', 'HEADER', 'FOOTER', 'MAIN', 'ASIDE', 'NAV', 'FIGURE', 'FIGCAPTION', 'BLOCKQUOTE', 'UL', 'OL', 'LI', 'DL', 'DT', 'DD', 'DETAILS', 'SUMMARY', 'TABLE', 'PRE', 'HR', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'ADDRESS', 'FORM', 'FIELDSET', 'CENTER'])
const SKIP = new Set(['SCRIPT', 'STYLE', 'TEMPLATE', 'NOSCRIPT', 'HEAD', 'TITLE', 'BUTTON', 'SELECT', 'TEXTAREA'])

/** Joins what was set the same way, takes out doubled spaces, and trims the ends. */
export function tidy(runs: Run[]): Run[] {
  const out: Run[] = []
  for (const r of runs) {
    const last = out.at(-1)
    let text = r.picture ? '' : r.text
    if (!r.picture && (!last || (!last.picture && /[ \n]$/.test(last.text)))) text = text.replace(/^ +/, '')
    if (!r.picture && !text) continue
    if (last && !last.picture && !r.picture && last.bold === r.bold && last.italic === r.italic && last.strike === r.strike && last.code === r.code && last.href === r.href) last.text += text
    else out.push({ ...r, text })
  }
  while (out.length && !out.at(-1)!.picture) { const last = out.at(-1)!; last.text = last.text.replace(/\s+$/, ''); if (last.text) break; out.pop() }
  while (out.length && !out[0].picture) { out[0].text = out[0].text.replace(/^\s+/, ''); if (out[0].text) break; out.shift() }
  return out
}

/** Reads HTML that is on the page. `pictures`: what each picture and diagram in it looks like, drawn beforehand. */
export function blocksOf(root: ParentNode, pictures: ReadonlyMap<Element, Picture>): Block[] {
  const out: Block[] = []
  let runs: Run[] = [], lists = 0
  type Look = Pick<Run, 'bold' | 'italic' | 'strike' | 'code' | 'href'>
  interface Where { indent: number; quote?: boolean; small?: boolean; /** The list item this is in, until its first line is written. */ item?: { mark: 'dot' | 'number' | 'open' | 'done'; list: number; n: number; used: boolean } }
  const flush = (w: Where) => {
    const now = tidy(runs)
    runs = []
    if (!now.length) return
    if (w.item && !w.item.used) { w.item.used = true; out.push({ is: 'item', runs: now, indent: w.indent - 1, mark: w.item.mark, list: w.item.list, n: w.item.n, quote: w.quote }) }
    else out.push({ is: 'text', runs: now, indent: w.indent, quote: w.quote, small: w.small })
  }
  const inline = (el: Element, look: Look): Run[] => { const keep = runs; runs = []; each(el, look, { indent: 0 }); const got = tidy(runs); runs = keep; return got }
  const each = (el: ParentNode, look: Look, w: Where) => { for (const n of el.childNodes) visit(n, look, w) }

  function table(el: Element) {
    const rows = [...el.querySelectorAll('tr')].filter(r => r.closest('table') === el)
    const cells = rows.map(r => [...r.children].filter(c => c.tagName === 'TD' || c.tagName === 'TH').map(c => {
      const at = out.length
      const got = inline(c, {})
      // A list or several paragraphs in a cell: one under the other in it.
      const more = out.splice(at).flatMap((b, i): Run[] => ('runs' in b ? [...(i || got.length ? [{ text: '\n' }] : []), ...b.runs] : b.is === 'code' ? [{ text: b.text, code: true }] : []))
      return more.length ? [...more, ...(got.length ? [{ text: '\n' }, ...got] : [])] : got
    }))
    const wide = Math.max(0, ...cells.map(r => r.length))
    if (!wide) return
    out.push({ is: 'table', head: rows[0].children.length > 0 && [...rows[0].children].every(c => c.tagName === 'TH'), rows: cells.map(r => [...r, ...Array.from({ length: wide - r.length }, () => [])]) })
  }

  function visit(n: Node, look: Look, w: Where) {
    if (n.nodeType === 3) { const text = (n.nodeValue ?? '').replace(/[\s\u00a0]+/g, ' '); if (text) runs.push({ ...look, text }); return }
    if (n.nodeType !== 1) return
    const el = n as HTMLElement, tag = el.tagName.toUpperCase(), cls = el.classList
    const picture = pictures.get(el)
    if (picture) { runs.push({ text: '', picture, href: look.href }); return }
    if (SKIP.has(tag) || tag === 'SVG' || (el.getAttribute('aria-hidden') === 'true')) return
    if (tag === 'BR') { runs.push({ ...look, text: '\n' }); return }
    if (tag === 'IMG') { const alt = el.getAttribute('alt')?.trim(), src = el.getAttribute('src') ?? ''; if (alt || /^https:/.test(src)) runs.push({ ...look, text: alt || src, ...(/^https:/.test(src) ? { href: src } : {}) }); return }
    if (tag === 'IFRAME' || tag === 'VIDEO' || tag === 'AUDIO') { const src = el.getAttribute('src') ?? '', name = el.getAttribute('title') || (tag === 'VIDEO' ? 'Video' : tag === 'AUDIO' ? 'Sound' : 'Page'); runs.push({ ...look, text: /^https:/.test(src) ? `${name}: ${src}` : name, ...(/^https:/.test(src) ? { href: src } : {}) }); return }
    if (tag === 'INPUT') { if (w.item && !w.item.used && el.getAttribute('type') === 'checkbox') w.item.mark = el.hasAttribute('checked') ? 'done' : 'open'; return }
    if (!BLOCK.has(tag) && !cls.contains('card')) {
      const href = tag === 'A' ? el.getAttribute('href') ?? '' : ''
      const next: Look = { ...look,
        ...(tag === 'B' || tag === 'STRONG' || tag === 'TH' || cls.contains('card-title') ? { bold: true } : {}), ...(tag === 'I' || tag === 'EM' ? { italic: true } : {}),
        ...(tag === 'S' || tag === 'DEL' || tag === 'STRIKE' ? { strike: true } : {}), ...(tag === 'CODE' || tag === 'KBD' || tag === 'SAMP' ? { code: true } : {}), ...(/^(https?:|mailto:)/i.test(href) ? { href } : {}) }
      if (cls.contains('num') || cls.contains('file-chip-size')) runs.push({ text: ' ' })
      each(el, next, w)
      if (cls.contains('card-title')) runs.push({ text: '\n' })
      return
    }
    flush(w)
    if (tag === 'HR') { out.push({ is: 'line' }); return }
    if (tag === 'TABLE') { table(el); return }
    if (tag === 'PRE') { out.push({ is: 'code', text: (el.textContent ?? '').replace(/\n$/, ''), indent: w.indent }); return }
    const level = /^H([1-6])$/.exec(tag)
    if (level) { const got = inline(el, {}); if (got.length) out.push({ is: 'heading', level: Number(level[1]), runs: got }); return }
    if (tag === 'UL' || tag === 'OL') {
      const list = ++lists
      let at = Number(el.getAttribute('start') ?? 1) || 1
      for (const li of el.children) {
        const inside: Where = { ...w, indent: w.indent + 1, item: { mark: tag === 'OL' ? 'number' : 'dot', list, n: at++, used: false } }
        each(li, look, inside)
        flush(inside)
      }
      return
    }
    const inside: Where = tag === 'BLOCKQUOTE' || cls.contains('callout') ? { ...w, quote: true } : tag === 'FIGCAPTION' ? { ...w, small: true } : w
    each(el, tag === 'SUMMARY' || tag === 'DT' || cls.contains('tabs-title') ? { ...look, bold: true } : look, inside)
    flush(inside)
  }
  const top: Where = { indent: 0 }
  each(root, {}, top)
  flush(top)
  return out
}

export const plainOf = (runs: Run[]) => runs.map(r => r.text).join('')

/** As a .txt: headings underlined, lists and tables lined up, and the address behind each link. */
export function toPlain(blocks: Block[]): string {
  const say = (runs: Run[]) => runs.map(r => (r.picture ? '[picture]' : r.href && r.text.trim() !== r.href && `mailto:${r.text.trim()}` !== r.href ? `${r.text} (${r.href.replace(/^mailto:/, '')})` : r.text)).join('')
  const pad = (n: number) => '  '.repeat(n), hang = (text: string, by: string) => text.replaceAll('\n', `\n${by}`)
  const out: string[] = []
  blocks.forEach((b, i) => {
    const near = blocks[i - 1]
    if (i && !(b.is === 'item' && near.is === 'item') && b.is !== 'page' && near.is !== 'page') out.push('')
    if (b.is === 'heading') { const t = say(b.runs); out.push(t); if (b.level < 3) out.push((b.level === 1 ? '=' : '-').repeat(Math.min(72, [...t.split('\n').at(-1)!].length))) }
    else if (b.is === 'text') { const by = `${pad(b.indent)}${b.quote ? '> ' : ''}`; out.push(by + hang(say(b.runs), by)) }
    else if (b.is === 'item') {
      const by = `${b.quote ? '> ' : ''}${pad(b.indent)}`, mark = b.mark === 'number' ? `${b.n}. ` : b.mark === 'dot' ? '- ' : `[${b.mark === 'done' ? 'x' : ' '}] `
      out.push(by + mark + hang(say(b.runs), by + ' '.repeat(mark.length)))
    } else if (b.is === 'code') { const by = `${pad(b.indent)}    `; out.push(by + hang(b.text, by)) }
    else if (b.is === 'line') out.push('-'.repeat(40))
    else if (b.is === 'page') out.push('', '-'.repeat(72), '')
    else {
      const cells = b.rows.map(r => r.map(c => say(c).replaceAll('\n', ' '))), size = (s: string) => [...s].length
      const wide = cells[0].map((_, c) => Math.max(...cells.map(r => size(r[c]))))
      const row = (r: string[]) => r.map((c, n) => c + ' '.repeat(wide[n] - size(c))).join('  ').trimEnd()
      cells.forEach((r, n) => { out.push(row(r)); if (!n && b.head) out.push(wide.map(w => '-'.repeat(Math.max(1, w))).join('  ')) })
    }
  })
  return `${out.join('\n').trim()}\n`
}
