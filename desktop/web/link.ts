import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { GOOGLE_KEY } from '../../src/core/google/auth'
import { listWorkspaces } from '../../src/core/workspace/registry'
import { keyWorkspace, wsKey } from '../../src/core/workspace/scope'
import { github, makeLink } from '../../src/background/link'

/*
 * The desktop app's side of the link with the Chrome extension. The app renews the GitHub sign-in for both, and keeps
 * its own in a file, for an extension that starts while the app isn't running (see src-tauri/src/link.rs).
 */
const answers: Parameters<typeof makeLink>[1] = { github }
const link = makeLink('app', answers, items => { void invoke('link_publish', { state: { type: 'state', items } }).catch(e => console.warn('link:', e)) })

/** What the extension did while the app was closed. Before anything here uses a token. */
export async function catchUp() {
  const kept = await invoke('link_waiting', { done: false })
  if (kept) {
    await link.offline(kept)
    await invoke('link_waiting', { done: true })
  }
  await link.announce()
}

/** The extension, whenever Chrome runs it. `more`: what the worker answers it, once that runs. */
export async function startLink(more: typeof answers) {
  Object.assign(answers!, more)
  const peers = new Map<number, ReturnType<typeof link.attach>>()
  await listen<{ conn: number; kind: 'open' | 'message' | 'close'; message: any }>('link', ({ payload: { conn, kind, message } }) => {
    if (kind === 'open') {
      // One after the other, so they arrive in order.
      let sending: Promise<unknown> = Promise.resolve()
      peers.set(conn, link.attach(m => { sending = sending.then(() => invoke('link_send', { conn, message: m })).catch(() => {}) }))
    }
    else if (kind === 'message') void peers.get(conn)?.receive(message)
    else { peers.get(conn)?.close(); peers.delete(conn) }
  })
  await invoke('link_listen')
}

/** Google turned off, here or in the extension: the token that renews it goes back to Google too. */
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return
  for (const [key, change] of Object.entries(changes)) {
    const before = keyWorkspace(key, GOOGLE_KEY) !== null ? (change.oldValue as { email?: string } | null)?.email : undefined
    if (!before || (change.newValue as { email?: string } | null)?.email === before) continue
    void (async () => {
      const keys = (await listWorkspaces()).map(w => wsKey(GOOGLE_KEY, w.id))
      const now = Object.values(await chrome.storage.local.get(keys)) as ({ email?: string } | null)[]
      if (!now.some(a => a?.email === before)) await invoke('google_forget', { email: before })
    })()
  }
})
