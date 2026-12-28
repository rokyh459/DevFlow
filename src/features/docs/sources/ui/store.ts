import { useEffect } from 'react'
import { create } from 'zustand'
import { sources, type SourceLink } from '../../../../core/local/sources'
import type { Doc, Folder } from '../../../../core/model/schemas'
import { check, recordOf, type Checked } from '../check'

/** How the last look went. `error`: the file or folder can't be read, and why. */
export interface Looked { link: SourceLink; found: Checked | null; error: string | null; at: string }
interface State { /** Undefined until the helper answered, and while it isn't there. */ looked?: ReadonlyMap<string, Looked> }
export const useLooked = create<State>(() => ({}))

const EVERY = 5_000
/** The projects whose docs are on a page now; '' is every one. */
const watching = new Map<symbol, string>()
let timer: ReturnType<typeof setTimeout> | undefined
let now: Promise<void> | null = null, again = false

async function look() {
  const links = await sources.links().catch(() => null)
  if (!links) return useLooked.setState({ looked: undefined })
  const before = useLooked.getState().looked, wanted = new Set(watching.values()), out = new Map<string, Looked>()
  for (const link of links) {
    const record = await recordOf(link.link)
    if (!record) continue
    const at = new Date().toISOString(), old = before?.get(link.link)
    if (!wanted.has('') && !wanted.has(record.projectId ?? '')) { out.set(link.link, old ?? { link, found: null, error: null, at }); continue }
    try { out.set(link.link, { link, found: await check(link, links), error: null, at }) } catch (e) { out.set(link.link, { link, found: null, error: (e as Error).message, at }) }
  }
  useLooked.setState({ looked: out })
}
/** Looks now. While one look goes on, the next waits for it, so what is shown is never older than what was asked for. */
export function lookNow(): Promise<void> {
  clearTimeout(timer)
  if (now) { again = true; return now }
  now = (async () => { do { again = false; await look() } while (again) })().catch(e => console.warn('[DevFlow] sources:', (e as Error).message)).finally(() => {
    now = null
    if (watching.size) timer = setTimeout(() => void (document.visibilityState === 'visible' ? lookNow() : undefined), EVERY)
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
