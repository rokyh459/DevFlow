import { requestBackup } from '../core/sync/backup'
import { plural } from './format'
import { useUi } from './state'
import { currentWorkspace } from '../core/workspace/scope'

/** Sync from a click, and say how it went. The one way every Sync button does it. */
export async function syncNow() {
  const r = await requestBackup().catch((e: Error) => ({ ok: false as const, error: e.message }))
  useUi.getState().toast(!r.ok ? { text: r.error, tone: 'error' }
    : { text: r.result.pushed || r.result.pulled ? `Synced: ${plural(r.result.pushed, 'file')} sent, ${r.result.pulled.toLocaleString()} received` : 'Everything is already in sync' })
}

/** "now", "in 8 min", "in 3 h" */
export const inTime = (at: number, now = Date.now()) => {
  const min = Math.ceil((at - now) / 60_000)
  return min <= 0 ? 'now' : min < 60 ? `in ${min} min` : `in ${Math.round(min / 60)} h`
}

/** The time left as a clock: "12:04", "1h 05m" from an hour on, "now" when it is due. */
export const clockTo = (at: number, now = Date.now()) => {
  const s = Math.ceil((at - now) / 1000)
  if (s <= 0) return 'now'
  const two = (n: number) => String(n).padStart(2, '0')
  return s < 3600 ? `${Math.floor(s / 60)}:${two(s % 60)}` : `${Math.floor(s / 3600)}h ${two(Math.floor((s % 3600) / 60))}m`
}

/** Tell the background when this page goes away: with the last one gone, what waits is sent. */
export function syncOnLeave() {
  if (typeof chrome === 'undefined' || !chrome.runtime?.id) return
  addEventListener('pagehide', () => { chrome.runtime.sendMessage({ type: 'devflow:leaving', workspace: currentWorkspace() }).catch(() => {}) })
}
