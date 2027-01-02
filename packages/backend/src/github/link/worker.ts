import { freshAuth } from '@devflow/core/github/token'
import { ownGoogleToken } from '@devflow/core/google/auth'
import { setAsk } from '@devflow/core/link/ask'
import type { AppLink } from '@devflow/core/backend'
import { createLink, type Answers, type State } from './link'
import { createRecords } from './records'
import { type RecordsEnv } from './records/types'
import { NOW_KEY } from '@devflow/core/link/ask'
import { adoptBackup } from '../sync/adopt'
import { settleIfNeeded, settlePlacesIfNeeded } from '../../shared/keys'
import { isBackingUp } from '../sync/backup'
import { backedElsewhere } from '../sync/schedule'
import { getAuth } from '@devflow/core/session'
import { withWorkspace } from '@devflow/core/workspace/scope'
import { getWorkspace } from '@devflow/core/workspace/registry'

/**
 * This side of the link with the desktop app (core/link). In the extension it goes through a native-messaging port to
 * the app's own program ("com.devflow.desktop", registered by the app when it starts), which Chrome runs as a relay.
 * The relay stays when the app isn't open: it keeps what changes here for it, and says when it opens.
 */
const HOST_NAME = 'com.devflow.desktop'

const google: Answers['google'] = async ({ email, scopes }, ws) =>
  (await getWorkspace(ws)) ? withWorkspace(ws, () => ownGoogleToken(email, scopes)) : null
/** Only the desktop app renews for both (see apps/desktop/web/link.ts). */
const github: Answers['github'] = async ({ login }, ws) => {
  if (!(await getWorkspace(ws))) return null
  return withWorkspace(ws, async () => ((await getAuth())?.login === login ? { ...await freshAuth() } : null))
}

/** Told what came over the link, after it was written. */
let onTook: (workspace: string, tables: string[]) => void = () => {}

function makeLink(role: RecordsEnv['role'], answers: Answers = {}, publish?: (items: State) => void) {
  const records = createRecords({
    role,
    took(ws, tables) {
      if (tables.includes('workspaces')) void link.again()
      if (ws) onTook(ws, tables)
    },
    ...(role === 'app' ? { settle: (ws, gone) => withWorkspace(ws, () => settleIfNeeded(gone)) } : {
      settle: (ws, gone) => withWorkspace(ws, () => settlePlacesIfNeeded(gone)),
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

let link: ReturnType<typeof makeLink> | null = null
/**
 * Called as the worker starts, not when the link connects: a change that wakes the worker is told only to listeners
 * that are there from the start.
 */
export function startLink(took: typeof onTook) {
  onTook = took
  if (!link && typeof chrome.runtime.connectNative === 'function') link = makeLink('extension')
}
/** The desktop app's side (apps/desktop/web/link.ts), which carries the messages itself. */
export function appSide(publish: (items: State) => void): AppLink {
  const answers: Answers = { github }
  return { ...makeLink('app', answers, publish), answer: more => { Object.assign(answers, more) } }
}

let port: chrome.runtime.Port | null = null
let settle = () => {}
/** The app's sign-ins are in, or there is no app to hear from: before that, a token here may be one it has renewed since. */
const settled = new Promise<void>(ok => { settle = ok; setTimeout(ok, 1500) })

/** Connect to the desktop app if it is installed, and wait until the two agree. Safe to call often. */
export function connectLink(): Promise<void> {
  if (port) return settled
  // In the desktop app itself: apps/desktop/web/link.ts is its side.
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
