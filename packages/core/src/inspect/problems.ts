import { problemOf, type Problem } from '../bug/report'
import { hideWords } from './hide'

/** Something that broke in the page. `last`: when it last did, in ms. */
export interface Broke extends Problem { id: string; last: number }
export const KIND: Record<Problem['kind'], string> = { error: 'Errors', console: 'Console', request: 'Requests', resource: 'Files' }
const MOST = 200

/** From the script in the page, so nothing in it is taken for granted. */
export function brokeOf(raw: unknown): Broke | null {
  const p = problemOf(raw), last = (raw as { last?: unknown } | null)?.last
  if (!p || typeof last !== 'number' || !Number.isFinite(last)) return null
  const text = hideWords(p.text)
  return { ...p, text, id: [p.kind, text, p.at].join('\n'), last }
}
/** The newest first. The same one again is counted, and comes back to the top; when there are too many, the oldest go. */
export function addBroke(list: readonly Broke[], more: readonly Broke[]): Broke[] {
  const all = new Map(list.map(b => [b.id, b]))
  for (const b of more) { const was = all.get(b.id); all.set(b.id, was ? { ...was, count: was.count + b.count, last: Math.max(was.last, b.last) } : b) }
  return [...all.values()].sort((a, b) => b.last - a.last).slice(0, MOST)
}

/** “app.js:20:5”: the file and line of “at pay (https://shop.test/js/app.js?v=1:20:5)”. */
export function placeOf(at: string | undefined): string | null {
  const [, file, line = ''] = /([^/\s()?#:]*)(?:\?[^\s)]*?)?(:\d+(?::\d+)?)\)?\s*$/.exec(at ?? '') ?? []
  return line ? (file || '/') + line : null
}
export const firstLine = (text: string, most = 120) => { const line = text.trim().split('\n')[0]; return line.length > most ? `${line.slice(0, most - 1)}…` : line }
