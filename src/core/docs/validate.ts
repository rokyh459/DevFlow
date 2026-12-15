import { ActionError } from '../actions/registry'
import { isElement, parseDoc } from './format'
import { TEMPLATES, type Template } from './templates'

const norm = (s: string) => s.trim().toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

/** Markdown headings of level 2, ignoring code blocks. */
export function markdownSections(source: string) {
  const out: string[] = []
  let fence: string | null = null
  for (const line of source.split('\n')) {
    const mark = /^\s*(```+|~~~+)/.exec(line)?.[1]
    if (mark) { if (!fence) fence = mark; else if (mark.startsWith(fence)) fence = null; continue }
    const heading = !fence && /^##\s+(.+?)\s*#*$/.exec(line)
    if (heading) out.push(heading[1])
  }
  return out
}

/** Everything that keeps a doc from matching its template and DevFlow's format. Empty: it's fine. */
export function docProblems(doc: { format: string; template: Template; body: string }): string[] {
  if (doc.format === 'file') return []
  const problems: string[] = []
  let sections: string[]
  if (doc.format === 'html') {
    const parsed = parseDoc(doc.body)
    problems.push(...parsed.problems)
    const top = parsed.nodes.filter(isElement)
    const heroes = top.filter(n => n.tag === 'df-hero').length
    if (heroes !== 1 || top[0]?.tag !== 'df-hero') problems.push('The doc has to start with exactly one <df-hero title="…">.')
    if (doc.template !== 'blank' && top[1]?.tag !== 'df-summary') problems.push('After <df-hero> comes <df-summary>: the whole doc in two or three sentences.')
    sections = top.filter(n => n.tag === 'df-section').map(n => n.attrs.title ?? '')
  } else sections = markdownSections(doc.body)

  const wanted = TEMPLATES[doc.template].sections.map(s => s.title)
  const have = sections.map(norm)
  const missing = wanted.filter(w => !have.includes(norm(w)))
  if (missing.length) problems.push(`A ${TEMPLATES[doc.template].label} needs these sections: ${missing.join(', ')}.`)
  else {
    const order = wanted.map(w => have.indexOf(norm(w)))
    if (order.some((n, i) => i > 0 && n < order[i - 1])) problems.push(`The sections have to be in this order: ${wanted.join(', ')}.`)
  }
  return problems
}

export function checkDoc(doc: { format?: string; template?: Template; body?: string }) {
  const problems = docProblems({ format: doc.format ?? 'md', template: doc.template ?? 'blank', body: doc.body ?? '' })
  if (problems.length) throw new ActionError(`The doc doesn’t match DevFlow’s format:\n- ${problems.join('\n- ')}`)
}
