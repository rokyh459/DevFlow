import type { NotificationRow } from '../../database/db'
import { getSharedKV, setSharedKV, shared } from '../../database/shared'
import { currentWorkspace, databaseOf, DEFAULT_WORKSPACE } from '../workspace/scope'
import { listWorkspaces } from '../workspace/registry'
import { newId, nowIso } from '../model/ids'
import { kindDef, SOURCE_LABEL } from './catalog'
import { decide } from './gate'
import { kindSound, prefsOf, type NotifyPrefs } from './prefs'
import { playsOwn, soundForPopup } from './sounds'

/*
 * The one way anything is told to the person. Every source (DevFlow itself, GitHub, Google) calls notify(); the
 * gate decides from their settings whether it is listed and whether it pops up, and the same key is never sent
 * twice. Runs in the service worker and in DevFlow's pages alike.
 */

export const POPUP_PREFIX = 'devflow-n:'
/** Two sources telling about the same thing within this long make one popup. */
const SAME_THING_MS = 15 * 60_000
const KEEP_DAYS = 30, KEEP_MAX = 500

export interface NotifyInput {
  kind: string
  title: string
  body?: string
  projectId?: string | null
  route?: string | null
  url?: string | null
  dedupeKey: string
  ref?: string | null
  at?: string
  sticky?: boolean
  /** Up to two, on the popup; what they do is in background/notifications.ts. */
  buttons?: string[]
  /**
   * For an account that several workspaces use: each of them, the one the project is in first. Without it, the
   * workspace being worked in, and the key is its own (two workspaces may both have a `backup:failed:never`).
   */
  workspaceIds?: string[]
  /** The phone has told it already, from an alarm: it is only listed, under the id its popup has. */
  told?: { id: string; popup: boolean }
}

const hasChrome = () => typeof chrome !== 'undefined' && !!chrome.runtime?.id

/** The first workspace keeps the keys it had before there were workspaces. */
export const keyIn = (ws: string, key: string) => (ws === DEFAULT_WORKSPACE ? key : `${ws}|${key}`)

/** Notifications from before workspaces were in the first workspace's database: moved to the shared one, once. */
let moved: Promise<void> | null = null
const MOVED = 'moved:notifications'
export const moveOldNotifications = () => (moved ??= (async () => {
  if (await getSharedKV<boolean>(MOVED, false)) return
  const old = databaseOf(DEFAULT_WORKSPACE)
  const rows = await old.notifications.toArray().catch(() => [] as NotificationRow[])
  if (rows.length) {
    const fresh = rows.map(r => { const { workspaceId: _, ...rest } = r as NotificationRow & { workspaceId?: string }; return { ...rest, workspaceIds: [DEFAULT_WORKSPACE] } })
    await shared.notifications.bulkPut(fresh)
    await old.notifications.clear()
  }
  await setSharedKV(MOVED, true)
})().catch(e => { moved = null; throw e }))
/** Tests: a fresh shared database moves again. */
export const forgetMove = () => { moved = null }

export async function notify(input: NotifyInput): Promise<NotificationRow | null> {
  const def = kindDef(input.kind)
  if (!def) throw new Error(`Unknown notification kind ${input.kind}`)
  await moveOldNotifications()
  const now = new Date()
  const own = !input.workspaceIds?.length
  const ids = own ? [currentWorkspace()] : [...new Set(input.workspaceIds)]
  // Each workspace's own settings: kept for those that want it, raised if one of them wants a popup.
  const verdicts = await Promise.all(ids.map(async ws => {
    const prefs = await prefsOf(ws)
    return { ws, prefs, verdict: decide({ kind: input.kind, source: def.source, projectId: input.projectId ?? null }, prefs, now) }
  }))
  const keep = verdicts.filter(v => v.verdict.store)
  if (!keep.length) return null
  const dedupeKey = own ? keyIn(ids[0], input.dedupeKey) : input.dedupeKey
  const row = await shared.transaction('rw', shared.notifications, async () => {
    if (await shared.notifications.where('dedupeKey').equals(dedupeKey).count()) return null
    let popup = input.told?.popup ?? keep.some(v => v.verdict.popup)
    if (popup && input.ref && !input.told) {
      const since = new Date(now.getTime() - SAME_THING_MS).toISOString()
      if (await shared.notifications.where('ref').equals(input.ref).filter(n => n.popup && n.at >= since).count()) popup = false
    }
    const r: NotificationRow = {
      id: input.told?.id ?? newId(), workspaceIds: keep.map(v => v.ws), source: def.source, kind: input.kind, projectId: input.projectId ?? null,
      title: input.title.slice(0, 200), body: (input.body ?? '').slice(0, 500), route: input.route ?? null, url: input.url ?? null,
      at: input.at ?? nowIso(), dedupeKey, ref: input.ref ?? null, read: 0, priority: def.priority, popup,
      ...(input.sticky ? { sticky: true } : {}),
    }
    await shared.notifications.add(r)
    return r
  })
  if (!row) return null
  if (row.popup && !input.told) await raise(row, (keep.find(v => v.verdict.popup) ?? keep[0]).prefs, input.buttons)
  await updateBadge()
  return row
}

/** Several at once, in order; a failure in one doesn't stop the rest. */
export async function notifyAll(inputs: NotifyInput[]) {
  const out: NotificationRow[] = []
  for (const i of inputs) {
    const r = await notify(i).catch(e => { console.warn('[DevFlow] notify:', (e as Error).message); return null })
    if (r) out.push(r)
  }
  return out
}

/** On the phone Android plays its own sound: there is no page to play DevFlow's from when a popup comes. */
let playsSounds = true
export const setPlaysSounds = (on: boolean) => { playsSounds = on }

async function raise(row: NotificationRow, prefs: NotifyPrefs, buttons?: string[]) {
  if (!hasChrome() || !chrome.notifications) return
  // This kind's sound, else the main one: the system's own, or DevFlow's chosen one in its place.
  const sound = kindSound(prefs, row.kind)
  const own = !!sound && playsSounds && await playsOwn(sound)
  await chrome.notifications.create(POPUP_PREFIX + row.id, {
    type: 'basic', iconUrl: chrome.runtime.getURL('images/logo-128.png'),
    title: row.title, message: row.body || ' ', contextMessage: await fromOf(row),
    priority: row.priority === 'high' ? 2 : 0, silent: !sound || own, requireInteraction: !!row.sticky, ...(buttons?.length ? { buttons: buttons.map(title => ({ title })) } : {}),
  }).catch(() => {})
  if (own) await soundForPopup(sound!)
}

/** Where it comes from; with more than one workspace, also which one it is for. */
export async function fromOf(row: Pick<NotificationRow, 'workspaceIds' | 'source'>) {
  const list = await listWorkspaces()
  const names = list.length > 1 ? row.workspaceIds.map(id => list.find(w => w.id === id)?.name).filter(Boolean) : []
  return [names.join(', '), SOURCE_LABEL[row.source]].filter(Boolean).join(' · ')
}

const clearPopups = (ids: string[]) => { if (hasChrome() && chrome.notifications) for (const id of ids) chrome.notifications.clear(POPUP_PREFIX + id).catch(() => {}) }

export async function markRead(ids: string[], read = true) {
  await shared.notifications.bulkUpdate(ids.map(id => ({ key: id, changes: { read: read ? 1 : 0 } as Partial<NotificationRow> })))
  if (read) clearPopups(ids)
  await updateBadge()
}

export async function markAllRead(filter?: (n: NotificationRow) => boolean) {
  const ids = (await shared.notifications.where('read').equals(0).toArray()).filter(n => !filter || filter(n)).map(n => n.id)
  if (ids.length) await markRead(ids)
  return ids.length
}

/** Off the list. The row stays a while, hidden, so the same thing isn't sent again. */
export async function dismiss(ids: string[]) {
  await shared.notifications.bulkUpdate(ids.map(id => ({ key: id, changes: { read: 1, hidden: true } as Partial<NotificationRow> })))
  clearPopups(ids)
  await updateBadge()
}

/** Older than a month, or past the 500 newest, go. */
export async function prune() {
  const before = new Date(Date.now() - KEEP_DAYS * 86_400_000).toISOString()
  await shared.notifications.where('at').below(before).delete()
  const extra = (await shared.notifications.count()) - KEEP_MAX
  if (extra > 0) await shared.notifications.orderBy('at').limit(extra).delete()
}

/** The number on the toolbar icon, for every workspace: approvals that wait, and what each workspace chose to count. */
export async function updateBadge() {
  if (!hasChrome() || !chrome.action) return
  const list = await listWorkspaces()
  const prefs = new Map(await Promise.all(list.map(async w => [w.id, await prefsOf(w.id)] as const)))
  if ([...prefs.values()].every(p => p.badge === 'off')) return chrome.action.setBadgeText({ text: '' })
  const now = Date.now()
  let waiting = 0
  for (const w of list) {
    if (prefs.get(w.id)!.badge === 'off') continue
    waiting += (await databaseOf(w.id).approvals.where('status').equals('waiting').toArray().catch(() => [])).filter(a => Date.parse(a.expiresAt) > now).length
  }
  const counts = (n: NotificationRow) => n.workspaceIds.some(id => {
    const p = prefs.get(id)
    return !!p && p.enabled && p.badge !== 'off' && (p.badge === 'all' || n.priority === 'high')
  })
  const unread = await shared.notifications.where('read').equals(0).filter(n => !n.hidden && n.kind !== 'app.approval' && counts(n)).count()
  const n = waiting + unread
  await chrome.action.setBadgeBackgroundColor({ color: '#6d5ce7' })
  await chrome.action.setBadgeText({ text: n ? (n > 99 ? '99+' : String(n)) : '' })
}
