import { erdFence, placesFrom, type Places } from '../../../core/erd/block'
import type { JSONContent } from '@tiptap/core'
import { Marked, type Token, type Tokens } from 'marked'
import { lexDoc } from '../../../core/docs/markdown'
import { heightOf, widthOf } from '../../../core/docs/embed'

/**
 * A doc's Markdown and the editor's document, both ways. The Markdown stays what DevFlow keeps, backs up and gives agents
 * (DevFlow's blocks included, see core/docs/markdown.ts); the editor only ever holds it while you write.
 * Whatever the editor can't show as itself comes back as text, so nothing is lost on the way.
 */

type Node = JSONContent
type Mark = { type: string; attrs?: Record<string, unknown> }

export const CALLOUTS = ['NOTE', 'TIP', 'IMPORTANT', 'WARNING', 'CAUTION'] as const
export type CalloutKind = (typeof CALLOUTS)[number]

const ALERT = /^\[!(NOTE|IMPORTANT|TIP|WARNING|CAUTION)\][ \t]*\n?/
const attrsOf = (s = '') => Object.fromEntries([...s.matchAll(/([\w-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'}]+))/g)].map(m => [m[1], m[2] ?? m[3] ?? m[4] ?? '']))
const text = (t: string, marks: Mark[] = []): Node => ({ type: 'text', text: t, ...(marks.length ? { marks } : {}) })
const para = (content: Node[] = []): Node => ({ type: 'paragraph', ...(content.length ? { content } : {}) })

/* ═══════════════ Markdown → editor ═══════════════ */

export function markdownToDoc(source: string): Node {
  const content = linesToWrite(blocks(lexDoc(source.replace(/\r\n?/g, '\n'))))
  return { type: 'doc', content: content.length ? content : [para()] }
}

/**
 * A note's text is GitHub's Markdown alone: DevFlow's blocks, callouts and pictures in it stay the text they are, and a new
 * line is a new line. Set only while one is read or written, which happens at once.
 */
let plain = false
const asNote = <T>(fn: () => T): T => { plain = true; try { return fn() } finally { plain = false } }
const noteMarked = new Marked({ gfm: true, breaks: true })
export const noteToDoc = (source: string): Node => asNote(() => {
  const content = blocks(noteMarked.lexer(source.replace(/\r\n?/g, '\n')))
  return { type: 'doc', content: content.length ? content : [para()] }
})
export const docToNote = (doc: Node): string => asNote(() => docToMarkdown(doc).trim())

/** Whether anything has been written in it: a table's first row (its column names) doesn't count. */
const written = (n: Node): boolean => n.type === 'text' ? !!n.text?.trim()
  : n.type === 'table' ? (n.content ?? []).slice(1).some(written)
  : (n.content ?? []).some(written)
/** Blocks that show something by themselves. */
const SHOWS = new Set(['liveBlock', 'image', 'video', 'embed', 'codeBlock', 'erd', 'horizontalRule'])

/**
 * A section with nothing written in it yet starts with an empty line under its heading, to write in and to show what
 * goes there. Markdown keeps no empty lines, so this changes nothing that is saved.
 */
function linesToWrite(nodes: Node[]): Node[] {
  const out: Node[] = []
  nodes.forEach((n, i) => {
    out.push(n)
    if (n.type !== 'heading') return
    const section: Node[] = []
    for (let j = i + 1; j < nodes.length && nodes[j].type !== 'heading'; j++) section.push(nodes[j])
    // A paragraph or a callout first is already a place to write.
    if (section[0]?.type === 'paragraph' || section[0]?.type === 'callout' || section.some(b => written(b) || SHOWS.has(b.type!))) return
    out.push(para())
  })
  return out
}

/** A table's column widths, kept in a comment just above it (Markdown has none): `<!-- columns: 180 - 240 -->`. */
const COLUMNS = /^<!--\s*columns:\s*([\d\s-]*?)\s*-->\s*$/
function blocks(tokens: Token[]): Node[] {
  const out: Node[] = []
  tokens.forEach((t, i) => {
    const widths = t.type === 'html' && COLUMNS.exec((t as Tokens.HTML).text.trim())
    if (widths && tokens.slice(i + 1).find(n => n.type !== 'space')?.type === 'table') { pending = widths[1].split(/\s+/).map(w => Number(w) || null); return }
    out.push(...block(t))
    if (t.type === 'table') pending = null
  })
  return out
}
let pending: (number | null)[] | null = null

function block(t: Token): Node[] {
  switch (t.type) {
    case 'space': case 'def': return []
    case 'heading': return [{ type: 'heading', attrs: { level: Math.min(4, (t as Tokens.Heading).depth) }, content: inline((t as Tokens.Heading).tokens) }]
    case 'paragraph': {
      // A list of one empty item ("-" or "1." alone) is read by Markdown as text: it is the list it was.
      const bare = /^\s*(?:([-*+])|(\d+)[.)])\s*$/.exec(t.raw)
      if (bare) return [{ type: bare[1] ? 'bulletList' : 'orderedList', ...(bare[2] && bare[2] !== '1' ? { attrs: { start: Number(bare[2]) } } : {}), content: [{ type: 'listItem', content: [{ type: 'paragraph' }] }] }]
      return paragraph((t as Tokens.Paragraph).tokens)
    }
    case 'text': return paragraph((t as Tokens.Text).tokens ?? [{ type: 'text', raw: t.raw, text: (t as Tokens.Text).text } as Token])
    case 'hr': return [{ type: 'horizontalRule' }]
    case 'code': {
      const c = t as Tokens.Code, info = (c.lang ?? '').trim(), language = info.split(/\s+/)[0] ?? ''
      if (language === 'erd' && !plain) { const i = attrsOf(info); return [{ type: 'erd', attrs: { text: c.text, places: placesFrom(i.places), title: i.title || null } }] }
      const title = attrsOf(info.slice(language.length)).title ?? ''
      return [{ type: 'codeBlock', attrs: { language: language || null, title: title || null }, ...(c.text ? { content: [text(c.text)] } : {}) }]
    }
    case 'blockquote': {
      const q = t as Tokens.Blockquote, alert = !plain && ALERT.exec(q.text)
      if (alert) {
        const inner = blocks(lexDoc(q.text.slice(alert[0].length)))
        return [{ type: 'callout', attrs: { kind: alert[1] }, content: inner.length ? inner : [para()] }]
      }
      const inner = blocks(q.tokens)
      return [{ type: 'blockquote', content: inner.length ? inner : [para()] }]
    }
    case 'list': return [list(t as Tokens.List)]
    case 'table': {
      const tb = t as Tokens.Table
      const widths = pending; pending = null
      const attrsAt = (i: number) => { const a: Record<string, unknown> = {}; if (tb.align[i]) a.align = tb.align[i]; if (widths?.[i]) a.colwidth = [widths[i]]; return Object.keys(a).length ? { attrs: a } : {} }
      const cell = (c: Tokens.TableCell, i: number, header: boolean): Node => ({ type: header ? 'tableHeader' : 'tableCell', ...attrsAt(i), content: [para(inline(c.tokens))] })
      return [{ type: 'table', content: [
        { type: 'tableRow', content: tb.header.map((c, i) => cell(c, i, true)) },
        ...tb.rows.map(r => ({ type: 'tableRow', content: r.map((c, i) => cell(c, i, false)) })),
      ] }]
    }
    case 'html': return [para([text((t as Tokens.HTML).text.trim())])]
    case 'live': {
      const a = (t as Tokens.Generic).attrs as Record<string, string>, name = (t as Tokens.Generic).name
      if (name === 'image') return [{ type: 'image', attrs: { src: a.src ?? '', alt: a.alt ?? '', title: null, width: widthOf(a.width) } }]
      if (name === 'video') return [{ type: 'video', attrs: { src: a.src ?? '', width: widthOf(a.width) } }]
      if (name === 'embed') return [{ type: 'embed', attrs: { src: a.src ?? '', width: widthOf(a.width), height: heightOf(a.height) } }]
      return [{ type: 'liveBlock', attrs: { name, show: a.show ?? '', milestone: a.milestone ?? '' } }]
    }
    case 'container': return container(t as Tokens.Generic)
    default: return t.raw?.trim() ? [para([text(t.raw.trim())])] : []
  }
}

/** A paragraph, with each picture in it as a block of its own: pictures stand between paragraphs in the editor. */
function paragraph(tokens: Token[] = []): Node[] {
  const out: Node[] = []
  let run: Token[] = []
  const flush = () => { const c = inline(run); if (c.length) out.push(para(trimEnds(c))); run = [] }
  for (const t of tokens) {
    if (t.type === 'image' && (!plain || /^(file:|https:\/\/)/.test((t as Tokens.Image).href))) { flush(); out.push({ type: 'image', attrs: { src: (t as Tokens.Image).href, alt: (t as Tokens.Image).text || '', title: (t as Tokens.Image).title || null } }) }
    else run.push(t)
  }
  flush()
  return out.length ? out : [para()]
}

const trimEnds = (c: Node[]) => {
  const out = [...c]
  if (out[0]?.type === 'text') out[0] = { ...out[0], text: out[0].text!.replace(/^\s+/, '') }
  const last = out.length - 1
  if (out[last]?.type === 'text') out[last] = { ...out[last], text: out[last].text!.replace(/\s+$/, '') }
  return out.filter(n => n.type !== 'text' || n.text)
}

function list(l: Tokens.List): Node {
  const task = l.items.some(i => i.task)
  const items = l.items.map(item => {
    let content = blocks(item.tokens)
    if (content[0]?.type !== 'paragraph') content = [para(), ...content]
    return task ? { type: 'taskItem', attrs: { checked: !!item.checked }, content } : { type: 'listItem', content }
  })
  if (task) return { type: 'taskList', content: items }
  return l.ordered ? { type: 'orderedList', attrs: { start: Number(l.start) || 1 }, content: items } : { type: 'bulletList', content: items }
}

function container(t: Tokens.Generic): Node[] {
  const name = t.name as string, attrs = t.attrs as Record<string, string>
  const inner = () => { const b = blocks(t.tokens ?? []); return b.length ? b : [para()] }
  const only = (type: string) => (t.tokens ?? []).filter((c: Token) => c.type === 'container' && (c as Tokens.Generic).name === type).flatMap((c: Token) => container(c as Tokens.Generic))
  switch (name) {
    case 'steps': return [{ type: 'steps', content: inner() }]
    case 'accordion': return [{ type: 'accordion', attrs: { title: attrs.title ?? '' }, content: inner() }]
    case 'tab': return [{ type: 'tab', attrs: { title: attrs.title ?? '' }, content: inner() }]
    case 'tabs': { const tabs = only('tab'); return [{ type: 'tabs', content: tabs.length ? tabs : [{ type: 'tab', attrs: { title: 'Tab' }, content: [para()] }] }] }
    case 'card': {
      const paras = inner().filter(n => n.type === 'paragraph')
      return [{ type: 'card', attrs: { title: attrs.title ?? '', href: attrs.href ?? '' }, content: paras.length ? paras : [para()] }]
    }
    case 'cards': { const cards = only('card'); return [{ type: 'cards', content: cards.length ? cards : [{ type: 'card', attrs: { title: 'Card', href: '' }, content: [para()] }] }] }
    // Not a block DevFlow knows: kept as typed, so it is saved as it came.
    default: return [para([text(t.raw.split('\n')[0])]), ...inner(), para([text(t.raw.trimEnd().split('\n').pop()!)])]
  }
}

function inline(tokens: Token[] = [], marks: Mark[] = []): Node[] {
  const out: Node[] = []
  for (const t of tokens) {
    switch (t.type) {
      case 'text': {
        const tt = t as Tokens.Text
        if (tt.tokens?.length) out.push(...inline(tt.tokens, marks))
        else if (tt.text) out.push(text(tt.text.replace(/\n/g, ' '), marks))
        break
      }
      case 'escape': out.push(text((t as Tokens.Escape).text, marks)); break
      case 'strong': out.push(...inline((t as Tokens.Strong).tokens, [...marks, { type: 'bold' }])); break
      case 'em': out.push(...inline((t as Tokens.Em).tokens, [...marks, { type: 'italic' }])); break
      case 'del': out.push(...inline((t as Tokens.Del).tokens, [...marks, { type: 'strike' }])); break
      case 'codespan': out.push(text((t as Tokens.Codespan).text, [...marks, { type: 'code' }])); break
      case 'link': {
        const l = t as Tokens.Link
        // A file of the project in the text: its chip.
        if (/^file:[\w-]+$/.test(l.href)) { out.push({ type: 'fileChip', attrs: { src: l.href, name: (l.tokens ?? []).map(x => (x as Tokens.Text).text ?? x.raw).join('') || l.text } }); break }
        out.push(...inline(l.tokens, [...marks, { type: 'link', attrs: { href: l.href } }])); break
      }
      case 'br': out.push({ type: 'hardBreak' }); break
      // A picture among words: its Markdown, as text, until it gets a line of its own.
      case 'image': out.push(text(t.raw, marks)); break
      default: if (t.raw) out.push(text(t.raw, marks))
    }
  }
  return out.filter(n => n.type !== 'text' || n.text)
}

/* ═══════════════ Editor → Markdown ═══════════════ */

export function docToMarkdown(doc: Node): string {
  // Blank lines trimmed, not spaces: an empty item at the end ("- [ ] ") needs its own.
  return joinBlocks(doc.content ?? []).replace(/\n{3,}/g, '\n\n').replace(/^\n+|\n+$/g, '') + '\n'
}

const joinBlocks = (nodes: Node[]) => nodes.map(serializeBlock).filter(s => s !== null).join('\n\n')

/** How many colons a container needs: one more than the deepest container inside it, so each closes where it should. */
function fence(n: Node): string {
  const depth = (x: Node): number => Math.max(0, ...(x.content ?? []).map(c => (CONTAINERS.has(c.type!) ? 1 + depth(c) : depth(c))))
  return ':'.repeat(3 + depth(n))
}
const CONTAINERS = new Set(['steps', 'tabs', 'tab', 'accordion', 'cards', 'card'])
const attr = (name: string, value: unknown) => (value ? ` ${name}="${String(value).replace(/"/g, '\u201D').replace(/[\n}]/g, ' ')}"` : '')

function serializeBlock(n: Node): string | null {
  const a = n.attrs ?? {}
  switch (n.type) {
    case 'paragraph': { const s = serializeInline(n.content ?? []); return s.trim() ? s : null }
    case 'heading': return `${'#'.repeat(Number(a.level) || 2)} ${serializeInline(n.content ?? [])}`
    case 'horizontalRule': return '---'
    case 'codeBlock': {
      const body = (n.content ?? []).map(c => c.text ?? '').join('')
      const ticks = '`'.repeat(Math.max(3, ...[...body.matchAll(/`{3,}/g)].map(m => m[0].length + 1)))
      return `${ticks}${a.language ?? ''}${a.title ? attr('title', a.title) : ''}\n${body}\n${ticks}`
    }
    case 'erd': return erdFence({ text: String(a.text ?? ''), places: (a.places ?? {}) as Places, title: a.title ? String(a.title) : undefined })
    case 'blockquote': return quote(joinBlocks(n.content ?? []))
    case 'callout': return quote(`[!${a.kind ?? 'NOTE'}]\n${joinBlocks(n.content ?? [])}`)
    case 'bulletList': case 'orderedList': case 'taskList': return listOf(n)
    // One at a set width is written as DevFlow's block; any other as GitHub's picture. One not chosen yet isn't written.
    case 'image': return !a.src ? null : widthOf(a.width) && !plain ? `::image{${[attr('src', a.src), attr('alt', a.alt), attr('width', widthOf(a.width))].join('').trim()}}`
      : `![${String(a.alt ?? '').replace(/[[\]]/g, '')}](${a.src}${a.title ? ` "${String(a.title).replace(/"/g, '')}"` : ''})`
    case 'video': return !a.src ? null : `::video{${[attr('src', a.src), attr('width', widthOf(a.width))].join('').trim()}}`
    case 'embed': return !a.src ? null : `::embed{${[attr('src', a.src), attr('width', widthOf(a.width)), attr('height', heightOf(a.height))].join('').trim()}}`
    case 'table': return table(n)
    case 'liveBlock': return `::${a.name === 'tasks' ? 'tasks' : 'roadmap'}${a.name === 'tasks' ? `${a.show || a.milestone ? `{${[attr('show', a.show), attr('milestone', a.milestone)].join('').trim()}}` : ''}` : ''}`
    case 'steps': return `${fence(n)}steps\n${joinBlocks(n.content ?? [])}\n${fence(n)}`
    case 'accordion': return `${fence(n)}accordion{${attr('title', a.title || 'Details').trim()}}\n${joinBlocks(n.content ?? [])}\n${fence(n)}`
    case 'tabs': return `${fence(n)}tabs\n${joinBlocks(n.content ?? [])}\n${fence(n)}`
    case 'tab': return `${fence(n)}tab{${attr('title', a.title || 'Tab').trim()}}\n${joinBlocks(n.content ?? [])}\n${fence(n)}`
    case 'cards': return `${fence(n)}cards\n${joinBlocks(n.content ?? [])}\n${fence(n)}`
    case 'card': return `${fence(n)}card{${[attr('title', a.title || 'Card'), attr('href', a.href)].join('').trim()}}\n${joinBlocks(n.content ?? [])}\n${fence(n)}`
    default: return n.content ? joinBlocks(n.content) : null
  }
}

const quote = (s: string) => s.split('\n').map(l => (l ? `> ${l}` : '>')).join('\n')
const indent = (s: string, by: string) => s.split('\n').map((l, i) => (i === 0 || !l ? l : by + l)).join('\n')

function listOf(n: Node): string {
  const start = Number(n.attrs?.start) || 1
  return (n.content ?? []).map((item, i) => {
    const marker = n.type === 'orderedList' ? `${start + i}. ` : n.type === 'taskList' ? `- [${item.attrs?.checked ? 'x' : ' '}] ` : '- '
    const pad = ' '.repeat(n.type === 'taskList' ? 2 : marker.length)
    const [first, ...rest] = item.content ?? []
    const head = first?.type === 'paragraph' ? serializeInline(first.content ?? []) : first ? serializeBlock(first) ?? '' : ''
    // A list right under the line stays tight; anything else gets its blank line.
    const tail = rest.map(c => { const s = serializeBlock(c); return s === null ? '' : `${/List$/.test(c.type!) ? '\n' : '\n\n'}${s}` }).join('')
    return marker + indent(head + tail, pad)
  }).join('\n')
}

/** The line under a table's first row says how each column is aligned. */
const RULE = { left: ':---', center: ':---:', right: '---:' }
function table(n: Node): string {
  const rows = (n.content ?? []).map(r => (r.content ?? []).map(c => serializeInline((c.content ?? []).flatMap(p => (p.type === 'paragraph' ? [...(p.content ?? []), { type: 'text', text: ' ' }] : []))).trim().replace(/\|/g, '\\|').replace(/\n/g, ' ')))
  if (!rows.length) return ''
  const width = Math.max(...rows.map(r => r.length))
  const line = (r: string[]) => `| ${Array.from({ length: width }, (_, i) => r[i] ?? '').join(' | ')} |`
  const set = Array.from({ length: width }, (_, i) => (n.content?.[0].content?.[i]?.attrs?.colwidth as number[] | null | undefined)?.[0] ?? null)
  const columns = set.some(Boolean) ? `<!-- columns: ${set.map(w => (w ? Math.round(w) : '-')).join(' ')} -->\n` : ''
  return columns + [line(rows[0]), line(Array.from({ length: width }, (_, i) => RULE[n.content?.[0].content?.[i]?.attrs?.align as keyof typeof RULE] ?? '---')), ...rows.slice(1).map(line)].join('\n')
}

/** A file chip as Markdown: a link to the file, named as the file is. */
const chip = (n: Node) => `[${String(n.attrs?.name || 'File').replace(/[\\[\]]/g, '\\$&').replace(/\n/g, ' ')}](${String(n.attrs?.src ?? '')})`

/* Inline text: marks open and close around runs of text, never against a space, so the Markdown reads back the same. */

const ORDER = ['link', 'bold', 'italic', 'strike', 'code']
const OPEN: Record<string, (m: Mark) => string> = { link: () => '[', bold: () => '**', italic: () => '_', strike: () => '~~', code: m => String(m.attrs?.open ?? '`') }
const CLOSE: Record<string, (m: Mark) => string> = { link: m => `](${String(m.attrs?.href ?? '').replace(/[()\s]/g, c => encodeURIComponent(c))})`, bold: () => '**', italic: () => '_', strike: () => '~~', code: m => String(m.attrs?.close ?? '`') }
const sameMark = (a: Mark, b: Mark) => a.type === b.type && (a.type !== 'link' || a.attrs?.href === b.attrs?.href)

/** What a note keeps as it was written, since its editor has no block for it: a picture, GitHub's “[!NOTE]”, a footnote's mark. */
const KEEP = /(!\[[^\]\n]*\]\([^()\s]+\)|\[!\w+\]|\[\^[\w-]+\])/
function escapeText(s: string, lineStart: boolean): string {
  if (plain && KEEP.test(s)) return s.split(KEEP).map((part, i) => (i % 2 ? part : escapeRun(part, lineStart && !i))).join('')
  return escapeRun(s, lineStart)
}
function escapeRun(s: string, lineStart: boolean) {
  let out = s.replace(/[\\`*[\]~]/g, '\\$&')
    // An underscore only matters at the edge of a word.
    .replace(/(^|[^\p{L}\p{N}])_|_(?=[^\p{L}\p{N}]|$)/gu, m => m.replace('_', '\\_'))
  if (lineStart) out = out.replace(plain ? /^(#{1,6}\s|>|[-+]\s|(\d+)[.)]\s)/ : /^(#{1,6}\s|>|[-+]\s|(\d+)[.)]\s|:{2,})/, m => `\\${m}`)
  return out
}

export function serializeInline(nodes: Node[]): string {
  // Runs of text with their marks; a hard break is a run of its own.
  type Run = { text: string; marks: Mark[]; br?: boolean; raw?: boolean }
  const runs: Run[] = nodes.map(n => (n.type === 'hardBreak' ? { text: '', marks: [], br: true }
    : n.type === 'fileChip' ? { text: chip(n), marks: [], raw: true }
    : { text: n.text ?? '', marks: (n.marks ?? []).filter(m => OPEN[m.type!]) as Mark[] }))
  // Spaces at the edge of a marked run go outside it.
  const pieces: Run[] = []
  runs.forEach((r, i) => {
    if (r.br || r.raw || !r.marks.length) { pieces.push(r); return }
    const lead = /^\s*/.exec(r.text)![0], trail = r.text.length > lead.length ? /\s*$/.exec(r.text)![0] : ''
    const core = r.text.slice(lead.length, r.text.length - trail.length)
    const shared = (o?: Run) => (o && !o.br ? r.marks.filter(m => o.marks.some(x => sameMark(m, x))) : [])
    if (lead) pieces.push({ text: lead, marks: shared(runs[i - 1]) })
    if (core) pieces.push({ text: core, marks: r.marks })
    if (trail) pieces.push({ text: trail, marks: shared(runs[i + 1]) })
  })
  let out = '', open: Mark[] = []
  const close = (to: number) => { while (open.length > to) out += CLOSE[open[open.length - 1].type](open.pop()!) }
  for (const p of pieces) {
    if (p.br) { close(0); out += plain ? '\n' : '\\\n'; continue }
    if (p.raw) { close(0); out += p.text; continue }
    const want = [...p.marks].sort((a, b) => ORDER.indexOf(a.type) - ORDER.indexOf(b.type))
    let keep = 0
    while (keep < open.length && open[keep] && want.some(m => sameMark(m, open[keep])) && !(open[keep].type === 'code')) keep++
    // Code can't hold other marks: anything opened inside it closes with it.
    close(keep)
    for (let m of want) {
      if (open.some(o => sameMark(o, m))) continue
      // Code with backticks in it is fenced with more of them, and a space inside.
      if (m.type === 'code' && p.text.includes('`')) { const run = '`'.repeat(Math.max(...[...p.text.matchAll(/`+/g)].map(x => x[0].length)) + 1); m = { type: 'code', attrs: { open: `${run} `, close: ` ${run}` } } }
      out += OPEN[m.type](m); open.push(m)
    }
    const inCode = open.some(m => m.type === 'code')
    out += inCode ? p.text : escapeText(p.text, out === '' || out.endsWith('\n'))
  }
  close(0)
  // An address that is its own text is written bare, as it was typed.
  return plain ? out.replace(/\[((?:https?:\/\/|[\w.+-]+@)[^\]\s]+)\]\((?:mailto:)?\1\)(?=$|[\s.,;:!?)])/g, '$1') : out
}
