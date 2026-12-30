import { inEach, later } from '@devflow/core/each'
import { listWorkspaces } from '@devflow/core/workspace/registry'
import { currentWorkspace, databaseOf, keyWorkspace, withWorkspace } from '@devflow/core/workspace/scope'
import type { AppLink, BackendWorker, SyncResult } from '@devflow/core/backend'
import { logBackup, logBackupFailed } from '@devflow/core/log/log'
import { conflictNotice } from '../shared/conflicts'
import { API_KEY, getApiAuth, getState, STATE_KEY, type ApiState } from './account'
import { isLive, keepLive } from './live'
import { anyWaiting } from './outbox'
import { nextAt, SOON_MS } from './schedule'
import { syncOnce } from './sync'

/** Per workspace, while this worker runs. */
interface Going { run: Promise<SyncResult> | null; failures: number; failedAt: number }
const going = new Map<string, Going>()
const mine = (ws = currentWorkspace()) => { let g = going.get(ws); if (!g) going.set(ws, (g = { run: null, failures: 0, failedAt: 0 })); return g }

const canSync = async () => !!(await getApiAuth()) && !!(await getState())
function sync(): Promise<SyncResult> {
  const g = mine()
  return (g.run ??= syncOnce().then(r => {
    g.failures = 0
    void logBackup(r)
    return r
  }, e => {
    g.failures++
    g.failedAt = Date.now()
    void logBackupFailed(e)
    throw e
  }).finally(() => { g.run = null }))
}
async function due() {
  const g = mine(), [auth, state, waiting] = await Promise.all([getApiAuth(), getState(), anyWaiting()])
  return nextAt({ waiting, at: state?.at ? Date.parse(state.at) : null, live: !!auth && isLive(auth.token), failures: g.failures, failedAt: g.failedAt })
}
/** Sync if it is time; else, when that is within the minute, wait for it. A later one is the next minute's. */
async function syncIfDue() {
  if (mine().run || !(await canSync())) return
  const wait = await due() - Date.now()
  if (wait > 0) return void (wait < 60_000 && later('sync', wait, syncIfDue))
  await sync().catch(e => console.warn('[DevFlow] sync:', (e as Error).message))
  // Changed while it ran, or it failed: once more, when that is right.
  if (await anyWaiting()) later('sync', Math.max(SOON_MS, await due() - Date.now()), syncIfDue)
}

/** Another device or person changed something: in the workspace here that is that one there. */
async function news(workspace: string, cursor: string) {
  for (const w of await listWorkspaces()) {
    const state = (await databaseOf(w.id).kv.get(STATE_KEY))?.value as ApiState | undefined
    if (state?.workspace === workspace && state.cursor !== cursor) await withWorkspace(w.id, async () => { if (await canSync()) await sync().catch(() => {}) })
  }
}
async function connect() {
  const tokens = await Promise.all((await listWorkspaces()).map(async w => (await getApiAuth(w.id))?.token))
  keepLive(new Set(tokens.filter((t): t is string => !!t)), (ws, cursor) => { void news(ws, cursor) })
}

/** Both apps on one computer sync with the server, each by itself: there is nothing to link. */
const NO_LINK: AppLink = { answer: () => {}, offline: async () => null, announce: async () => null, attach: () => ({ receive: async () => {}, close: () => {} }) }

export const worker: BackendWorker = {
  canSync,
  sync,
  syncForBoth: sync,
  state: async () => ({ running: !!mine().run, waiting: await anyWaiting(), nextAt: (await canSync()) ? await due() : null }),
  elsewhere: async () => null,
  async catchUp() { if (await canSync()) { await mine().run?.catch(() => {}); await sync().catch(() => {}) } },
  async changed() { later('sync', SOON_MS, syncIfDue) },
  syncIfDue,
  async opened() { if (await canSync()) await sync().catch(() => {}) },
  leaving: () => inEach(async () => { if (await canSync() && await anyWaiting()) await sync().catch(() => {}) }),
  async storageChanged(key) { if (keyWorkspace(key, API_KEY) !== null) await connect() },
  async notices() {
    const state = await getState(), conflict = await conflictNotice()
    return [
      // A lost connection comes back by itself; what doesn't is worth saying, once until it works again.
      ...(state?.error && mine().failures >= 5 ? [{ kind: 'app.backup_failed' as const, dedupeKey: `sync:failed:${state.at ?? 'never'}`, route: 'settings/backup', title: 'Syncing doesn’t work', body: state.error }] : []),
      ...conflict,
    ]
  },
  link: { start: () => {}, connect, appSide: () => NO_LINK },
}
