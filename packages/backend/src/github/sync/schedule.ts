import { getLocal, setLocal } from '@devflow/core/session'
import { currentWorkspace, wsKey } from '@devflow/core/workspace/scope'

/*
 * When the backup runs. Changes made here are sent together, once per period; with none, the backup repo is only
 * looked at once per period, for changes from other computers. Opening and closing Chrome, the Sync button and
 * agents don't wait for the period (background/index.ts).
 */

const MIN = 60_000
/** 0: after every change. */
export const SYNC_CHOICES = [0, 5, 15, 30, 60, 180, 360, 1440] as const
export const DEFAULT_SYNC_MINUTES = 15
/** Per workspace (`wsKey`): each workspace backs up on its own timer. */
export const SYNC_KEY = 'devflow_sync_minutes'
export const getSyncMinutes = async () => {
  const m = await getLocal<number>(wsKey(SYNC_KEY), DEFAULT_SYNC_MINUTES)
  return (SYNC_CHOICES as readonly number[]).includes(m) ? m : DEFAULT_SYNC_MINUTES
}
export const setSyncMinutes = (minutes: number) => setLocal(wsKey(SYNC_KEY), minutes)

/** Each change starts this again, so a few in a row go as one commit. */
export const COUNTDOWN_MS = 10_000
/** Changes that never stop can't hold a backup back for longer than this. */
export const COUNTDOWN_MOST_MS = 2 * MIN
const RETRY_MS = 5 * MIN
/** How often other computers' changes are looked for when every change is sent at once. */
const LOOK_MIN = 15

/** Changes made here that aren't in the backup yet: when the first and the last of them were made. */
export interface Waiting { first: number; last: number }
export interface SyncState { waiting: Waiting | null; failedAt: number | null }

/** The moment the next backup is due; one that has passed means now. */
export function nextSyncAt(s: SyncState & { minutes: number; pushedAt: number | null; syncedAt: number | null }): number {
  const period = s.minutes * MIN
  // Counted from the last time something was sent: having looked at the repo doesn't hold up a change made after it.
  const send = s.waiting
    ? Math.max(Math.min(s.waiting.last + COUNTDOWN_MS, s.waiting.first + COUNTDOWN_MOST_MS), (s.pushedAt ?? 0) + period)
    : Infinity
  const look = s.syncedAt === null ? 0 : s.syncedAt + (period || LOOK_MIN * MIN)
  // While changes are counting down, a look would send them too early.
  const at = s.waiting && send - s.waiting.last <= COUNTDOWN_MS ? send : Math.min(send, look)
  return s.failedAt === null ? at : Math.max(at, s.failedAt + Math.min(RETRY_MS, period || RETRY_MS))
}

/* ── What waits, kept through a restart of the worker and of Chrome. Only the service worker writes it. ── */

export const STATE_KEY = 'devflow_sync_state'
const NONE: SyncState = { waiting: null, failedAt: null }
/** Per workspace: what is held, and a count that goes up with every change, so a backup can tell whether one came in while it ran. */
const books = new Map<string, { held: Promise<SyncState> | null; changes: number }>()
const book = (ws = currentWorkspace()) => {
  let b = books.get(ws)
  if (!b) books.set(ws, (b = { held: null, changes: 0 }))
  return b
}
export const syncState = (ws = currentWorkspace()) => {
  const b = book(ws)
  return (b.held ??= getLocal<SyncState>(wsKey(STATE_KEY, ws), NONE))
}
const keep = (change: (s: SyncState) => SyncState, ws = currentWorkspace()) => {
  const next = syncState(ws).then(change)
  book(ws).held = next
  return next.then(s => setLocal(wsKey(STATE_KEY, ws), s))
}
/** Tests: read again what was stored, as a restarted worker does. */
export const forgetSyncState = () => { books.clear() }

export function noteChange(now = Date.now(), ws = currentWorkspace()) {
  book(ws).changes++
  return keep(s => ({ ...s, waiting: { first: s.waiting?.first ?? now, last: now } }), ws)
}

/** The desktop app backed up for both. `run` says whether everything here is in it. */
export async function backedElsewhere(run: () => Promise<boolean>) {
  const ws = currentWorkspace()
  const before = book(ws).changes
  if (await run()) await keep(s => (book(ws).changes === before ? NONE : s), ws)
}

/** Run a backup and keep the books: what waited is sent, unless it failed or something changed meanwhile. */
export async function tracked<T>(run: () => Promise<T>): Promise<T> {
  const ws = currentWorkspace()
  const before = book(ws).changes
  try {
    const result = await run()
    await keep(s => ({ failedAt: null, waiting: book(ws).changes === before || !s.waiting ? null : { first: s.waiting.last, last: s.waiting.last } }), ws)
    return result
  } catch (error) {
    const at = Date.now()
    await keep(s => ({ ...s, failedAt: at }), ws)
    throw error
  }
}
