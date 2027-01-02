import { useEffect, useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { ActionError } from '@devflow/core/actions/registry'
import type { Project } from '@devflow/core/model/schemas'
import { liveRings } from '@devflow/core/secrets/rings'
import { sortVersions } from '@devflow/core/secrets/sealed'
import { getRings } from '@devflow/core/secrets/store'
import { getLocal, setLocal } from '@devflow/core/session'
import { wsKey } from '@devflow/core/workspace/scope'
import { useRecords } from '@devflow/kit/data/hooks'
import { useUi } from '@devflow/kit/data/state'
import { openRecords, settle, type Item, type Opened } from '../store/entries'
import { lateDue, setDue } from '../store/due'
import { carryEnvironments, settleEnvironments } from '../store/environments'
import { join, stop, useLock } from '../store/lock'

export type { Item }
const OVER_MS = 1500
export type Gate = 'loading' | 'new' | 'locked' | 'open'
/** Whether there is a master password, and whether it is open. */
export function useGate(): Gate {
  const keys = useLock(s => s.keys), [joined, setJoined] = useState(false)
  const rings = useLiveQuery(async () => liveRings(await getRings()).map(r => r.id), [])
  useEffect(() => { void join().then(() => setJoined(true)) }, [])
  // Another device changed the master password: these keys are over. A page that changes it itself has the new ones in a moment.
  const over = !!keys && !!rings && !rings.includes(keys.ring)
  useEffect(() => {
    if (!over) return
    const t = setTimeout(() => void stop(), OVER_MS)
    return () => clearTimeout(t)
  }, [over])
  // Without a master password no other page can have it open: nothing to wait for.
  return keys ? 'open' : !rings ? 'loading' : !rings.length ? 'new' : joined ? 'locked' : 'loading'
}

/** How many other master passwords there are, set by devices that didn't know of this one yet. */
export function useOthers(): number {
  const mine = useLock(s => s.keys?.ring)
  return useLiveQuery(async () => liveRings(await getRings()).filter(r => r.id !== mine).length, [mine]) ?? 0
}

export interface PasswordData extends Opened { /** The person's own, not a project's. */ own: Item[]; categories: Item[]; byId: Map<string, Item>; projects: ReadonlyMap<string, Project> }
/** Everything, opened. Undefined while it is read, and while it is locked. */
export function usePasswords(): PasswordData | undefined {
  const keys = useLock(s => s.keys), records = useRecords('secret'), projects = useRecords('project'), [opened, setOpened] = useState<Opened>()
  useEffect(() => {
    if (!keys || !records) return setOpened(undefined)
    let live = true
    void openRecords(keys, records).then(o => { if (live) setOpened(o) })
    return () => { live = false }
  }, [keys, records])
  // Two devices changed the same one: made one again, without anyone asking.
  const loose = !!keys && records?.some(r => sortVersions(keys, r.versions).mine.length > 1)
  useEffect(() => { if (keys && loose) settle().catch(() => {}) }, [keys, loose]) // eslint-disable-line react-hooks/exhaustive-deps
  // Once for each time it is opened or changed: the next day to remind of is only known here.
  useEffect(() => {
    if (!keys || !records || !opened || loose) return
    const back = (names: string[]) => { if (names.length) useUi.getState().toast({ text: `${names.join(', ')} ${names.length > 1 ? 'are' : 'is'} back: credentials are still in there` }) }
    carryEnvironments(opened.items).then(settleEnvironments).then(back).catch(e => console.warn('[DevFlow] environments:', (e as Error).message))
    const dates = lateDue(records, opened.items)
    if (dates.length) setDue(dates).catch(e => console.warn('[DevFlow] password reminders:', (e as Error).message))
  }, [opened]) // eslint-disable-line react-hooks/exhaustive-deps
  return useMemo(() => keys && opened && projects ? {
    ...opened, own: opened.items.filter(i => !i.projectId && i.entry.type === 'entry'), categories: opened.items.filter(i => i.entry.type === 'category'),
      byId: new Map(opened.items.map(i => [i.id, i])), projects: new Map(projects.map(p => [p.id, p])),
  } : undefined, [keys, opened, projects])
}

/** Runs what saves, and says it when that failed. */
export async function saving<T>(work: () => Promise<T>): Promise<T | null> {
  try { return await work() } catch (e) {
    useUi.getState().toast({ text: e instanceof ActionError ? e.message : `It wasn’t saved: ${(e as Error).message}`, tone: 'error' })
    return null
  }
}

/** When each was last copied from or opened. Only of this device, and only ids. */
const USED = 'devflow_passwords_used', KEEP_USED = 200
export const getUsed = () => getLocal<Record<string, number>>(wsKey(USED), {})
export async function markUsed(id: string) {
  const used = Object.entries({ ...await getUsed(), [id]: Date.now() }).sort((a, b) => b[1] - a[1]).slice(0, KEEP_USED)
  await setLocal(wsKey(USED), Object.fromEntries(used))
}

export const hostOf = (site: string) => { try { return new URL(/^[a-z][a-z\d+.-]*:/i.test(site) ? site : `https://${site}`).hostname.replace(/^www\./, '') } catch { return site } }
/** Only what a browser may open: a saved “javascript:” must not run here. */
export const linkOf = (site: string) => { try { const u = new URL(/^[a-z][a-z\d+.-]*:/i.test(site) ? site : `https://${site}`); return /^https?:$/.test(u.protocol) ? u.href
  : null } catch { return null } }
