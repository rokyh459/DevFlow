import type { SyncResult } from '../sync/engine'

/** In chrome.storage.session: 'on' while the two are in step, 'old' when one of them has to be updated first. */
export const NOW_KEY = 'devflow_link_now'
/** In chrome.storage.local once the extension and the app have met: signing out then counts for both, and Settings says so. */
export const MET_KEY = 'devflow_link_met'

/*
 * Asking the other side of the link (the desktop app from the extension, and the other way around) for a working
 * token. The background worker has the link; a page asks the worker.
 */
export interface Asks {
  /** The GitHub sign-in, renewed if it had to be. Only the desktop app answers: a refresh token works once, so one side renews. */
  github: { params: { login: string }; answer: Record<string, unknown> }
  /** A Google token with these permissions. Each side renews in its own way, and one may be able to when the other isn't. */
  google: { params: { email: string; scopes: string[] }; answer: { value: string; until: number; scopes: string[] } }
  /** Back up, for both. Only the app answers, and only if it can: then the extension leaves its backups to it. */
  backup: { params: Record<string, never>; answer: SyncResult }
  backupState: { params: Record<string, never>; answer: { running: boolean; waiting: boolean; nextAt: number | null } }
  /** Bring the DevFlow calendar in Google in step. The app's too: two doing it at once would add a date twice. */
  deadlines: { params: Record<string, never>; answer: true }
}
export type Ask = <M extends keyof Asks>(method: M, params: Asks[M]['params'], workspace: string) => Promise<Asks[M]['answer'] | null>

let direct: Ask | null = null
/** The worker's own way: straight to the link. */
export const setAsk = (ask: Ask | null) => { direct = ask }

/** Null when the other side isn't there, or can't help either. */
export const askPeer: Ask = async (method, params, workspace) => {
  if (direct) return direct(method, params, workspace).catch(() => null)
  if (typeof chrome === 'undefined' || !chrome.runtime?.id || typeof window === 'undefined') return null
  const r = await chrome.runtime.sendMessage({ type: 'devflow:link-ask', method, params, workspace }).catch(() => null)
  return r?.ok ? r.answer ?? null : null
}
