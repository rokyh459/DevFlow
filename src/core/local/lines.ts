/** What a script says, as lines. `first`: how many went away before them, so each line keeps its number. */
export interface Lines { first: number; list: string[] }
/** More than this and the page itself gets slow. */
export const MAX_LINES = 5000

/** What came after it: the last line may not have been whole yet. A bar that draws itself again leaves only its last look. */
export function addText(l: Lines | null, text: string): Lines {
  const all = `${l?.list.at(-1) ?? ''}${text}`.split('\n').map((s, i, a) => { const t = i < a.length - 1 ? s.replace(/\r+$/, '') : s; return t.slice(t.lastIndexOf('\r', t.length - 2) + 1) })
  const list = [...(l?.list.slice(0, -1) ?? []), ...all], over = Math.max(0, list.length - MAX_LINES)
  return { first: (l?.first ?? 0) + over, list: over ? list.slice(over) : list }
}

export type Kind = 'error' | 'warning' | 'command' | undefined
/** By its words: a log says no more than that. “0 errors” is good news. */
export function kindOf(line: string): Kind {
  const t = line.replace(/\b(?:0|no) (?:errors?|warnings?|failed|failures?|problems?)\b/gi, '')
  if (/^\s*(?:>|\$) \S/.test(t)) return 'command'
  if (/\b(?:\w*error|err!|fatal|panic|uncaught|unhandled|exception|failed|EADDRINUSE|ENOENT)\b|ERR!|^\s*[✗✘✖×] /i.test(t)) return 'error'
  return /\b(?:warn(?:ing)?|deprecat(?:ed|ion))\b|^\s*⚠/i.test(t) ? 'warning' : undefined
}

export interface Piece { text: string; href?: string; time?: true }
const TIME = /^(?:\[?\d{4}-\d\d-\d\d[T ]\d\d:\d\d:\d\d(?:[.,]\d+)?(?:Z|[+-]\d\d:?\d\d)?\]?|\[?\d{1,2}:\d\d:\d\d(?:[.,]\d+)?(?: ?[AP]M)?\]?)(?=\s)/
/** A line in parts: the time it starts with, and the addresses in it. */
export function piecesOf(line: string): Piece[] {
  const out: Piece[] = [], time = TIME.exec(line)?.[0] ?? ''
  if (time) out.push({ text: time, time: true })
  let at = time.length
  for (const m of line.matchAll(/https?:\/\/[^\s"'`<>\\]+/g)) {
    // A full stop or a bracket after it isn't part of it.
    const url = m[0].replace(/[.,;:!?)\]}]+$/, '')
    if (!/^https?:\/\/[^/]/.test(url) || m.index < at) continue
    if (m.index > at) out.push({ text: line.slice(at, m.index) })
    // “Every address of this computer” isn't one a browser opens.
    out.push({ text: url, href: url.replace(/^(https?:\/\/)(?:0\.0\.0\.0|\[::\])(?=[:/]|$)/, '$1localhost') }); at = m.index + url.length
  }
  if (at < line.length) out.push({ text: line.slice(at) })
  return out
}
