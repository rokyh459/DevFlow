/*
 * What a tool answers stays in the agent's context and is paid for again on every later step. These say the same in
 * fewer tokens, for every tool at once: nothing here leaves out something an agent could need.
 */

const plain = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const says = (v: unknown) => v !== null && v !== undefined && v !== '' && !(Array.isArray(v) && !v.length)

/** Without what says nothing: null, '' and empty lists, at every depth. */
export const lean = (v: unknown): unknown => Array.isArray(v) ? v.map(lean) : plain(v)
  ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, lean(x)]).filter(([, x]) => says(x))) : v

/** Moments DevFlow and GitHub noted: the minute is enough. Never applied to what a person wrote. */
const MOMENTS = new Set(['at', 'date', 'readAt', 'updatedAt', 'createdAt', 'closedAt', 'mergedAt', 'completedAt', 'doneAt', 'expiresAt', 'modified'])
const MOMENT = /^(\d{4}-\d\d-\d\dT\d\d:\d\d):\d\d(\.\d+)?Z$/

/**
 * A list of things with the same fields says their names once: `{ cols: [...], rows: [[...], ...] }`, null for a field one
 * doesn't have. Only when that is clearly shorter.
 */
export function compact(v: unknown): unknown {
  if (Array.isArray(v)) {
    const list: unknown[] = v.map(compact)
    if (list.length < 3 || !list.every(plain)) return list
    const cols = [...new Set(list.flatMap(x => Object.keys(x)))]
    const rows = list.map(x => {
      const row = cols.map(c => x[c] ?? null)
      while (row.length && row[row.length - 1] === null) row.pop()
      return row
    })
    const table = { cols, rows }
    return JSON.stringify(table).length < JSON.stringify(list).length * 0.9 ? table : list
  }
  if (!plain(v)) return v
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, typeof x === 'string' && MOMENTS.has(k) ? x.replace(MOMENT, '$1Z') : compact(x)]))
}

/** An answer as text. An empty list right in it stays: "no issues" is an answer. */
export function answerText(result: unknown): string {
  if (typeof result === 'string') return result
  const top = plain(result) ? Object.fromEntries(Object.entries(result).filter(([, v]) => v !== null && v !== undefined && v !== '').map(([k, v]) => [k, lean(v)])) : lean(result)
  return JSON.stringify(compact(top) ?? null)
}

/** Paths by folder, so that a folder's name is said once. */
export function byFolder(paths: string[]): Record<string, string[]> {
  const out: Record<string, string[]> = {}
  for (const p of paths) { const at = p.lastIndexOf('/'); (out[at < 0 ? '.' : p.slice(0, at)] ??= []).push(p.slice(at + 1)) }
  return out
}

/** A log of GitHub Actions without the time before every line and the codes for colours. */
export const cleanLog = (text: string) => text.replace(/^\uFEFF?\d{4}-\d\d-\d\dT[\d:.]+Z ?/gm, '').replace(/\u001b\[[\d;]*[A-Za-z]/g, '')

/** Files nobody reads line by line: lock files, builds, source maps, snapshots. */
const MADE = /(^|\/)(package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?|Cargo\.lock|poetry\.lock|uv\.lock|Pipfile\.lock|Gemfile\.lock|composer\.lock|go\.sum)$|(^|\/)dist(-[\w-]+)?\/|\.min\.(js|css)$|\.(js|css)\.map$|\.snap$/
export const isMade = (path: string) => MADE.test(path)

/** The other way: such a list written out again, wherever it is in what an agent sends. A field left empty wasn't there. */
export function unpacked(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(unpacked)
  if (!plain(v)) return v
  if (Array.isArray(v.cols) && Array.isArray(v.rows) && Object.keys(v).length === 2) {
    const cols = v.cols as string[], rows = v.rows as unknown[][]
    return rows.map(r => Object.fromEntries(cols.flatMap((c, i) => (r[i] === null || r[i] === undefined ? [] : [[c, unpacked(r[i])]]))))
  }
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, unpacked(x)]))
}
