import { placesFrom } from '@devflow/core/erd/block'
import type { JSONContent } from '@tiptap/core'
import type { Token, Tokens } from 'marked'
import { lexDoc } from '@devflow/core/docs/markdown'
import { heightOf, widthOf } from '@devflow/core/docs/embed'
import { plain } from './plain'

export type Node = JSONContent
export type Mark = { type: string; attrs?: Record<string, unknown> }

export const CALLOUTS = ['NOTE', 'TIP', 'IMPORTANT', 'WARNING', 'CAUTION'] as const
export type CalloutKind = (typeof CALLOUTS)[number]

const ALERT = /^\[!(NOTE|IMPORTANT|TIP|WARNING|CAUTION)\][ \t]*\n?/
const attrsOf = (s = '') => Object.fromEntries([...s.matchAll(/([\w-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'}]+))/g)].map(m => [m[1], m[2] ?? m[3] ?? m[4] ?? '']))
const text = (t: string, marks: Mark[] = []): Node => ({ type: 'text', text: t, ...(marks.length ? { marks } : {}) })
export const para = (content: Node[] = []): Node => ({ type: 'paragraph', ...(content.length ? { content } : {}) })

/* ═══════════════ Markdown → editor ═══════════════ */

export function markdownToDoc(source: string): Node {
  const content = linesToWrite(blocks(lexDoc(source.replace(/\r\n?/g, '\n'))))
  return { type: 'doc', content: content.length ? content : [para()] }
}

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
export function blocks(tokens: Token[]): Node[] {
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
