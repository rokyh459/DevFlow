import { freshAuth } from '../core/github/client'
import { ownGoogleToken } from '../core/google/auth'
import { setAsk } from '../core/link/ask'
import { createLink, type Answers, type State } from '../core/link/link'
import { createRecords, type RecordsEnv } from '../core/link/records'
import { NOW_KEY } from '../core/link/ask'
import { adoptBackup, settleIfNeeded } from '../core/sync/engine'
import { isBackingUp } from '../core/sync/backup'
import { backedElsewhere } from '../core/sync/schedule'
import { getAuth } from '../core/session'
import { withWorkspace } from '../core/workspace/scope'
import { getWorkspace } from '../core/workspace/registry'

/**
 * This side of the link with the desktop app (core/link). In the extension it goes through a native-messaging port to
 * the app's own program ("com.devflow.desktop", registered by the app when it starts), which Chrome runs as a relay.
 * The relay stays when the app isn't open: it keeps what changes here for it, and says when it opens.
 */
const HOST_NAME = 'com.devflow.desktop'

const google: Answers['google'] = async ({ email, scopes }, ws) =>
  (await getWorkspace(ws)) ? withWorkspace(ws, () => ownGoogleToken(email, scopes)) : null
/** Only the desktop app renews for both (see desktop/web/link.ts). */
export const github: Answers['github'] = async ({ login }, ws) => {
  if (!(await getWorkspace(ws))) return null
  return withWorkspace(ws, async () => ((await getAuth())?.login === login ? { ...await freshAuth() } : null))
}

/** Told what came over the link, after it was written. Set by the worker (background/index.ts). */
let onTook: (workspace: string, tables: string[]) => void = () => {}
export const whenTaken = (fn: typeof onTook) => { onTook = fn }

export function makeLink(role: RecordsEnv['role'], answers: Answers = {}, publish?: (items: State) => void) {
  const records = createRecords({
    role,
    took(ws, tables) {
      if (tables.includes('workspaces')) void link.again()
      if (ws) onTook(ws, tables)
    },
    ...(role === 'app' ? { settle: (ws: string) => withWorkspace(ws, settleIfNeeded) } : {
      backed(ws, config, shas) {
        void withWorkspace(ws, async () => { if (!isBackingUp()) await backedElsewhere(() => adoptBackup(config, shas)) }).catch(e => console.warn('[DevFlow] link:', (e as Error).message))
      },
    }),
    state(now) { void (now ? chrome.storage.session.set({ [NOW_KEY]: now }) : chrome.storage.session.remove(NOW_KEY)) },
  })
  const link = createLink(Object.assign(answers, { google }), publish, records)
  void chrome.storage.session.remove(NOW_KEY)
  chrome.storage.onChanged.addListener((changes, area) => { if (area === 'local') link.changed(Object.keys(changes)) })
  setAsk(link.ask)
  return link
}

/** At once, not when it connects: a change that wakes the worker is told only to listeners that are there from the start. */
const link = typeof chrome.runtime.connectNative === 'function' ? makeLink('extension') : null
let port: chrome.runtime.Port | null = null
let settle = () => {}
/** The app's sign-ins are in, or there is no app to hear from: before that, a token here may be one it has renewed since. */
const settled = new Promise<void>(ok => { settle = ok; setTimeout(ok, 1500) })

/** Connect to the desktop app if it is installed, and wait until the two agree. Safe to call often. */
export function connectLink(): Promise<void> {
  if (port) return settled
  // In the desktop app itself: desktop/web/link.ts is its side.
  if (!link) { settle(); return settled }
  let p: chrome.runtime.Port
  try { p = chrome.runtime.connectNative(HOST_NAME) } catch { settle(); return settled }
  port = p
  const peer = link.attach(m => { if (port === p) p.postMessage(m) }, false)
  p.onMessage.addListener(m => {
    if (m?.type === 'app') peer.setLive(!!m.up)
    else void peer.receive(m).then(() => { if (m?.type === 'state') settle() })
  })
  p.onDisconnect.addListener(() => {
    void chrome.runtime.lastError // the app isn't installed: nothing to say
    if (port === p) port = null
    peer.close()
    settle()
  })
  return settled
}
