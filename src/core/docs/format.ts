/**
 * DevFlow's HTML doc format: a small, fixed set of blocks. Docs are parsed into a tree here (no DOM, so it also
 * runs in the service worker), and only what this file knows can ever be in one: no scripts, styles or classes.
 */

export interface Element { tag: string; attrs: Record<string, string>; children: Node[] }
export type Node = Element | string
export const isElement = (n: Node): n is Element => typeof n !== 'string'

interface TagRule {
  /** Allowed attributes; a list means one of these values, true means any text. "!" at the end of a name: required. */
  attrs?: Record<string, true | string[]>
  /** Tags it has to sit directly inside. */
  inside?: string[]
  /** Tags it may directly contain (nothing else but whitespace). */
  only?: string[]
  /** Contains plain text, kept exactly (code, diagrams). */
  raw?: boolean
  /** Has no contents. */
  empty?: boolean
  /** Only at the top level of the doc. */
  top?: boolean
}

const STATE = ['done', 'active', 'upcoming']

export const BLOCKS: Record<string, TagRule> = {
  'df-hero': { attrs: { 'title!': true, subtitle: true, status: true, date: true }, empty: true, top: true },
  'df-summary': { top: true },
  'df-section': { attrs: { 'title!': true }, top: true },
  'df-callout': { attrs: { kind: ['info', 'tip', 'warning', 'danger', 'decision'], title: true } },
  'df-stats': { only: ['df-stat'] },
  'df-stat': { attrs: { 'value!': true, 'label!': true, note: true }, inside: ['df-stats'], empty: true },
  'df-timeline': { only: ['df-event'] },
  'df-event': { attrs: { 'title!': true, date: true, state: STATE }, inside: ['df-timeline'] },
  'df-steps': { only: ['df-step'] },
  'df-step': { attrs: { 'title!': true }, inside: ['df-steps'] },
  'df-compare': { only: ['df-option'] },
  'df-option': { attrs: { 'title!': true, verdict: ['chosen', 'rejected', 'open'] }, inside: ['df-compare'] },
  'df-checklist': { only: ['df-item'] },
  'df-item': { attrs: { done: ['true', 'false', ''] }, inside: ['df-checklist'] },
  'df-diagram': { attrs: { title: true }, raw: true },
  'df-code': { attrs: { lang: true, title: true }, raw: true },
  'df-figure': { attrs: { 'file!': true, caption: true }, empty: true },
  'df-roadmap': { empty: true },
  'df-tasks': { attrs: { milestone: true, show: ['open', 'all'] }, empty: true },
}

const PLAIN: Record<string, TagRule> = {
  p: {}, h3: {}, h4: {}, strong: {}, em: {}, code: {}, kbd: {}, del: {}, sub: {}, sup: {}, blockquote: {},
  a: { attrs: { 'href!': true } },
  ul: { only: ['li'] }, ol: { only: ['li'] }, li: { inside: ['ul', 'ol'] },
  table: { only: ['thead', 'tbody', 'tr'] }, thead: { only: ['tr'], inside: ['table'] }, tbody: { only: ['tr'], inside: ['table'] },
  tr: { only: ['th', 'td'], inside: ['table', 'thead', 'tbody'] },
  th: { attrs: { align: ['left', 'center', 'right'] }, inside: ['tr'] },
  td: { attrs: { align: ['left', 'center', 'right'] }, inside: ['tr'] },
}
const VOID: Record<string, TagRule> = { br: { empty: true }, hr: { empty: true } }
const RULES: Record<string, TagRule> = { ...BLOCKS, ...PLAIN, ...VOID }
/** Tags people reach for out of habit, and what to use here. */
const INSTEAD: Record<string, string> = {
  h1: 'df-hero', h2: 'df-section', section: 'df-section', header: 'df-hero', pre: 'df-code', img: 'df-figure', b: 'strong', i: 'em',
  div: 'a df- block or p', span: 'plain text', svg: 'df-diagram', style: 'nothing: DevFlow styles the doc', script: 'nothing: docs can’t run code',
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', mdash: '—', ndash: '–', hellip: '…', rarr: '→', larr: '←', times: '×', middot: '·', bull: '•', copy: '©', check: '✓' }
const decode = (s: string) => s.replace(/&(#x?[0-9a-f]+|\w+);/gi, (all, name: string) => {
  if (name[0] !== '#') return ENTITIES[name] ?? all
  const code = /^#x/i.test(name) ? parseInt(name.slice(2), 16) : Number(name.slice(1))
  try { return String.fromCodePoint(code) } catch { return all }
})
export const escapeHtml = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

export const safeHref = (href: string) => /^(https?:\/\/|mailto:|#)/i.test(href.trim())

export interface Parsed { nodes: Node[]; problems: string[] }

/** Parse and check a doc. Problems say what to change, with the line. */
export function parseDoc(source: string): Parsed {
  const problems: string[] = []
  const root: Element = { tag: '', attrs: {}, children: [] }
  const stack: Element[] = [root]
  const lineAt = (i: number) => source.slice(0, i).split('\n').length
  const problem = (i: number, text: string) => { if (problems.length < 25) problems.push(`Line ${lineAt(i)}: ${text}`) }
  const top = () => stack[stack.length - 1]

  const addText = (i: number, raw: string) => {
    if (!raw) return
    const parent = top()
    if (raw.trim()) {
      if (parent === root) problem(i, 'text has to be inside a block, e.g. <df-section title="…"><p>…</p></df-section>.')
      else if (RULES[parent.tag]?.only) problem(i, `<${parent.tag}> can only contain ${RULES[parent.tag].only!.map(t => `<${t}>`).join(', ')}.`)
    } else if (parent === root || RULES[parent.tag]?.only) return
    parent.children.push(decode(raw))
  }

  let i = 0
  while (i < source.length) {
    const lt = source.indexOf('<', i)
    if (lt < 0) { addText(i, source.slice(i)); break }
    addText(i, source.slice(i, lt))
    if (source.startsWith('<!--', lt)) {
      const end = source.indexOf('-->', lt)
      i = end < 0 ? source.length : end + 3
      continue
    }
    const close = /^<\/([a-z][\w-]*)\s*>/i.exec(source.slice(lt, lt + 60))
    if (close) {
      const tag = close[1].toLowerCase()
      const at = stack.map(e => e.tag).lastIndexOf(tag)
      if (at > 0) {
        if (at !== stack.length - 1) problem(lt, `<${top().tag}> is not closed before </${tag}>.`)
        stack.length = at
      } else if (RULES[tag] && !RULES[tag].empty) problem(lt, `</${tag}> closes nothing.`)
      i = lt + close[0].length
      continue
    }
    const open = /^<([a-z][\w-]*)((?:\s+[\w:@-]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'>]+))?)*)\s*(\/?)>/i.exec(source.slice(lt))
    if (!open) {
      problem(lt, 'a “<” that isn’t part of a tag has to be written as &lt;.')
      addText(lt, '<')
      i = lt + 1
      continue
    }
    const tag = open[1].toLowerCase()
    const rule = RULES[tag]
    i = lt + open[0].length
    if (!rule) {
      problem(lt, `<${tag}> isn’t allowed.${INSTEAD[tag] ? ` Use ${INSTEAD[tag]}.` : ''}`)
      if (tag === 'script' || tag === 'style') {
        const end = source.toLowerCase().indexOf(`</${tag}`, i)
        i = end < 0 ? source.length : source.indexOf('>', end) + 1 || source.length
      }
      continue
    }
    const attrs: Record<string, string> = {}
    for (const m of open[2].matchAll(/([\w:@-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g)) {
      const name = m[1].toLowerCase()
      const value = decode(m[2] ?? m[3] ?? m[4] ?? '')
      const allowed = rule.attrs?.[name] ?? rule.attrs?.[`${name}!`]
      if (!allowed) problem(lt, name === 'style' || name === 'class' ? `${name} isn’t allowed: DevFlow styles the doc.` : `<${tag}> has no attribute “${name}”.`)
      else if (Array.isArray(allowed) && !allowed.includes(value)) problem(lt, `${name} of <${tag}> has to be one of ${allowed.filter(Boolean).join(', ')}.`)
      else if (tag === 'a' && name === 'href' && !safeHref(value)) problem(lt, 'links have to start with https://, mailto: or #.')
      else attrs[name] = value
    }
    for (const name of Object.keys(rule.attrs ?? {})) {
      if (name.endsWith('!') && !attrs[name.slice(0, -1)]?.trim()) problem(lt, `<${tag}> needs ${name.slice(0, -1)}="…".`)
    }
    const parent = top()
    if (rule.top && parent !== root) problem(lt, `<${tag}> has to be at the top level, not inside <${parent.tag}>.`)
    if (parent === root && !BLOCKS[tag]) problem(lt, `<${tag}> has to be inside a block, e.g. <df-section title="…">.`)
    if (rule.inside && !rule.inside.includes(parent.tag)) problem(lt, `<${tag}> has to be directly inside ${rule.inside.map(t => `<${t}>`).join(' or ')}.`)
    else if (RULES[parent.tag]?.only && !RULES[parent.tag].only!.includes(tag)) problem(lt, `<${parent.tag}> can only contain ${RULES[parent.tag].only!.map(t => `<${t}>`).join(', ')}.`)

    const element: Element = { tag, attrs, children: [] }
    parent.children.push(element)
    if (rule.raw && !open[3]) {
      const end = source.toLowerCase().indexOf(`</${tag}`, i)
      if (end < 0) { problem(lt, `<${tag}> is never closed.`); break }
      element.children.push(decode(source.slice(i, end).replace(/^\r?\n/, '').replace(/\s+$/, '')))
      i = source.indexOf('>', end) + 1 || source.length
    } else if (!rule.empty && !open[3]) stack.push(element)
  }
  if (stack.length > 1) problems.push(`<${top().tag}> is never closed.`)
  return { nodes: root.children, problems }
}

/** The text of a tree, for search and length checks. */
export const textOf = (n: Node): string => (isElement(n) ? n.children.map(textOf).join(' ') : n)
