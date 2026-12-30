import { erdFence, type Places } from '@devflow/core/erd/block'
import { heightOf, widthOf } from '@devflow/core/docs/embed'
import type { Node, Mark } from './read'
import { plain } from './plain'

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
