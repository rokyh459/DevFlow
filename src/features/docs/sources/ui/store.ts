import { useEffect } from 'react'
import { create } from 'zustand'
import { everyOf, isDue, sources, type SourceLink } from '../../../../core/local/sources'
import type { Doc, Folder } from '../../../../core/model/schemas'
import { check, recordOf, type Checked } from '../check'

/** How the last look went. `error`: the file or folder can't be read, and why. Both null: it wasn't looked at yet. */
export interface Looked { link: SourceLink; found: Checked | null; error: string | null }
interface State { /** Undefined until the helper answered, and while it isn't there. */ looked?: ReadonlyMap<string, Looked>; /** When each was last looked at. Apart, so a look that finds nothing new draws nothing again. */ times: ReadonlyMap<string, number> }
export const useLooked = create<State>(() => ({ times: new Map() }))

/** Without the helper it is asked for this often. With it, a file linked on another page is seen this late at most. */
const NO_HELPER = 5_000, LONGEST = 30_000
/** The projects whose docs are on a page now; '' is every one. */
const watching = new Map<symbol, string>()
let timer: ReturnType<typeof setTimeout> | undefined
let now: Promise<void> | null = null, again = false
/** Looked at next, however short ago the last time was. */
const asked = new Set<string>()

/** What a page shows of it, to tell whether that is another now. */
const shown = ({ link, found, error }: Looked) => JSON.stringify([link, error, found && [found.record.updatedAt, found.big, found.changes.map(c => [c.path, c.side, c.disk, c.app, c.doc?.updatedAt])]])

/** Looks at what is due, and answers in how many milliseconds the next one is. */
async function look(): Promise<number> {
  const links = await sources.links().catch(() => null)
  if (!links) { useLooked.setState({ looked: undefined }); return NO_HELPER }
  const { looked: before, times } = useLooked.getState(), wanted = new Set(watching.values())
  const out = new Map<string, Looked>(), at = new Map<string, number>()
  let next = LONGEST
  for (const link of links) {
    const record = await recordOf(link.link)
    if (!record) continue
    const old = before?.get(link.link), last = old && times.get(link.link), mine = wanted.has('') || wanted.has(record.projectId ?? '')
    if (asked.delete(link.link) || (mine && isDue(link, last))) {
      const found = await check(link, links).then(found => ({ found, error: null }), (e: Error) => ({ found: null, error: e.message }))
      out.set(link.link, { link, ...found })
      at.set(link.link, Date.now())
    } else {
      out.set(link.link, old ? { ...old, link } : { link, found: null, error: null })
      if (last !== undefined) at.set(link.link, last)
    }
    const done = at.get(link.link)
    if (mine && everyOf(link) && done !== undefined) next = Math.min(next, done + everyOf(link) * 1000 - Date.now())
  }
  const same = before?.size === out.size && [...out].every(([id, o]) => { const old = before.get(id); return old && shown(old) === shown(o) })
  useLooked.setState(same ? { times: at } : { looked: out, times: at })
  return Math.max(next, 250)
}
/**
 * Looks at what is due now, and at `link` in any case. While one look goes on, the next waits for it, so what is shown is
 * never older than what was asked for.
 */
export function lookNow(link?: string): Promise<void> {
  if (link) asked.add(link)
  clearTimeout(timer)
  if (now) { again = true; return now }
  let next = NO_HELPER
  now = (async () => { do { again = false; next = await look() } while (again) })().catch(e => console.warn('[DevFlow] sources:', (e as Error).message)).finally(() => {
    now = null
    if (watching.size) timer = setTimeout(() => void (document.visibilityState === 'visible' ? lookNow() : undefined), next)
  })
  return now
}
const back = () => { if (document.visibilityState === 'visible') void lookNow() }

/** Keeps looking at what the docs of a project listen to (null: every project's) while the page is open. */
export function useSources(projectId: string | null) {
  useEffect(() => {
    const me = Symbol()
    watching.set(me, projectId ?? '')
    if (watching.size === 1) document.addEventListener('visibilitychange', back)
    void lookNow()
    return () => { watching.delete(me); if (!watching.size) { clearTimeout(timer); document.removeEventListener('visibilitychange', back) } }
  }, [projectId])
  return useLooked(s => s.looked)
}

/** What a doc listens by: its own file, or a folder it is in. `file` is its path in that folder. */
export function listeningOf(doc: Doc, looked: ReadonlyMap<string, Looked> | undefined): { at: Looked; file: string } | null {
  const own = looked?.get(doc.id)
  if (own) return { at: own, file: '' }
  const folder = doc.source?.folder ? looked?.get(doc.source.folder) : undefined
  return folder ? { at: folder, file: doc.source!.path } : null
}
/** The folder that listens: this one, or one it is in (`path`: from the top down to it). */
export const listeningAbove = (path: Folder[], looked: ReadonlyMap<string, Looked> | undefined) => [...path].reverse().map(f => looked?.get(f.id)).find(Boolean) ?? null
/** Only what is about one doc, where that is what is open. */
export const onlyOf = (at: Looked, file: string): Looked => (file && at.found ? { ...at, found: { ...at.found, changes: at.found.changes.filter(c => c.path === file) } } : at)
