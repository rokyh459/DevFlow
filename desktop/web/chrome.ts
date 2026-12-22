/**
 * The desktop app's `chrome`: the part of the extension APIs DevFlow uses, on top of Tauri. The app's code is the
 * extension's, unchanged; only this file knows it runs in a window of its own.
 *
 * - storage.local / storage.session live in the Rust side (one copy for every window, local saved to disk); a change
 *   comes back to every window as `storage-changed`, as chrome.storage.onChanged does.
 * - runtime messages go between this app's windows over a BroadcastChannel: the main window, the quick-capture window
 *   and the hidden background window, which plays the service worker.
 * - tabs, windows, notifications, the badge and sign-in windows are Rust commands.
 */
import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow'
import { fetch as tauriFetch } from '@tauri-apps/plugin-http'

declare const __APP_VERSION__: string

type Fn = (...args: any[]) => any
/** chrome's `event` objects: addListener, removeListener, hasListener, and a way for us to fire them. */
function event<L extends Fn>() {
  const listeners = new Set<L>()
  return {
    addListener: (fn: L) => { listeners.add(fn) },
    removeListener: (fn: L) => { listeners.delete(fn) },
    hasListener: (fn: L) => listeners.has(fn),
    fire: (...args: Parameters<L>) => [...listeners].map(fn => { try { return fn(...args) } catch (e) { console.error(e); return undefined } }),
  }
}

const self = getCurrentWebviewWindow()
const label = self.label
const isBackground = label === 'background'
const ID = 'devflow-desktop'

/* ── storage ── */

type Area = 'local' | 'session'
type Changes = Record<string, { oldValue?: unknown; newValue?: unknown }>
const storageChanged = event<(changes: Changes, area: string) => void>()

function storageArea(area: Area) {
  const areaChanged = event<(changes: Changes) => void>()
  listen<{ area: Area; changes: Changes }>('storage-changed', e => { if (e.payload.area === area) areaChanged.fire(e.payload.changes) })
  return {
    async get(keys?: string | string[] | Record<string, unknown> | null) {
      const names = keys == null ? null : typeof keys === 'string' ? [keys] : Array.isArray(keys) ? keys : Object.keys(keys)
      const got = await invoke<Record<string, unknown>>('storage_get', { area, keys: names })
      if (keys && typeof keys === 'object' && !Array.isArray(keys)) return { ...keys, ...got }
      return got
    },
    set: (items: Record<string, unknown>) => invoke<void>('storage_set', { area, items: JSON.parse(JSON.stringify(items)) }),
    remove: (keys: string | string[]) => invoke<void>('storage_remove', { area, keys: typeof keys === 'string' ? [keys] : keys }),
    clear: () => invoke<void>('storage_clear', { area }),
    onChanged: areaChanged,
  }
}
listen<{ area: Area; changes: Changes }>('storage-changed', e => { storageChanged.fire(e.payload.changes, e.payload.area) })

/* ── runtime messages, between this app's windows ── */

interface Envelope { kind: 'message' | 'answer' | 'none'; id: string; from: string; message?: unknown; answer?: unknown }
const channel = new BroadcastChannel('devflow-runtime')
const onMessage = event<(message: any, sender: { id: string; url: string }, reply: (a: unknown) => void) => boolean | void>()
const waiting = new Map<string, (a: unknown) => void>()

channel.onmessage = ({ data }: MessageEvent<Envelope>) => {
  if (data.kind !== 'message') {
    const done = waiting.get(data.id)
    if (done) { waiting.delete(data.id); done(data.kind === 'answer' ? data.answer : undefined) }
    return
  }
  let answered = false
  const reply = (answer: unknown) => {
    if (answered) return
    answered = true
    channel.postMessage({ kind: 'answer', id: data.id, from: label, answer } satisfies Envelope)
  }
  const kept = onMessage.fire(data.message, { id: ID, url: location.href }, reply).some(r => r === true)
  // The background window stands for the service worker: when it has nothing to say, the sender stops waiting,
  // as Chrome resolves with nothing when no listener keeps the channel open.
  if (!kept && !answered && isBackground) channel.postMessage({ kind: 'none', id: data.id, from: label } satisfies Envelope)
}

function sendMessage(message: unknown): Promise<any> {
  const id = crypto.randomUUID()
  return new Promise(resolve => {
    waiting.set(id, resolve)
    channel.postMessage({ kind: 'message', id, from: label, message: JSON.parse(JSON.stringify(message ?? null)) } satisfies Envelope)
    // The background window is always there; if it isn't yet, nobody would ever answer.
    if (isBackground) setTimeout(() => { if (waiting.delete(id)) resolve(undefined) }, 60_000)
  })
}

/* ── tabs and windows: the main window is DevFlow's one tab ── */

interface Context { contextType: string; documentUrl: string; tabId: number; windowId: number }
const appUrl = (path: string) => new URL(path.replace(/^\//, ''), `${location.origin}/`).toString()
/** One of DevFlow's pages opens in the main window; anything else in the person's browser. */
const openUrl = (url = appUrl('index.html')) => {
  const own = url.startsWith(`${location.origin}/`)
  return invoke<{ id: number }>('open_url', { url, appPath: own ? url.slice(location.origin.length) : null })
}
const tabs = {
  create: ({ url }: { url?: string }) => openUrl(url),
  update: (_id: number, { url }: { url?: string }) => openUrl(url),
  get: (id: number) => invoke<{ id: number } | null>('tab_get', { id }).then(t => t ?? Promise.reject(new Error('No tab with that id.'))),
  remove: (_id: number) => Promise.resolve(),
}
const windowRemoved = event<(id: number) => void>()
listen('app-closing', () => windowRemoved.fire(1))
const windows = {
  getCurrent: () => Promise.resolve({ id: 1, focused: true }),
  getAll: () => invoke<number[]>('open_windows').then(ids => ids.map(id => ({ id }))),
  update: (_id: number, _info: unknown) => invoke('show_main'),
  onRemoved: windowRemoved,
}

/* ── notifications and the badge ── */

const notificationClicked = event<(id: string) => void>()
const notificationClosed = event<(id: string, byUser: boolean) => void>()
listen<string>('notification-clicked', e => notificationClicked.fire(e.payload))
listen<string>('notification-closed', e => notificationClosed.fire(e.payload, true))
const notifications = {
  create: (id: string, o: { title: string; message: string; requireInteraction?: boolean; silent?: boolean }) =>
    invoke<void>('notify', { id, title: o.title, body: o.message, sticky: !!o.requireInteraction }).then(() => id),
  clear: (id: string) => invoke<boolean>('notify_clear', { id }),
  onClicked: notificationClicked,
  onClosed: notificationClosed,
  onButtonClicked: event(),
}
let badgeColor = '#6d5ce7'
const action = {
  setBadgeText: ({ text }: { text: string }) => invoke<void>('set_badge', { text, color: badgeColor }),
  setBadgeBackgroundColor: ({ color }: { color: string }) => { badgeColor = color; return Promise.resolve() },
  openPopup: () => invoke<void>('show_quick'),
}

/* ── alarms: the background window stays, so timers are enough ── */

const alarmFired = event<(a: { name: string }) => void>()
const alarmTimers = new Map<string, ReturnType<typeof setInterval>>()
const alarms = {
  create: (name: string, o: { periodInMinutes?: number; delayInMinutes?: number; when?: number }) => {
    clearInterval(alarmTimers.get(name))
    const fire = () => alarmFired.fire({ name })
    const first = o.when ? Math.max(0, o.when - Date.now()) : (o.delayInMinutes ?? o.periodInMinutes ?? 0) * 60_000
    const t = setTimeout(() => { fire(); if (o.periodInMinutes) alarmTimers.set(name, setInterval(fire, o.periodInMinutes * 60_000)) }, first)
    alarmTimers.set(name, t as unknown as ReturnType<typeof setInterval>)
    return Promise.resolve()
  },
  clear: (name: string) => { clearInterval(alarmTimers.get(name)); clearTimeout(alarmTimers.get(name)); return Promise.resolve(alarmTimers.delete(name)) },
  onAlarm: alarmFired,
}

/* ── sign-in: the system browser, back to this computer (see src-tauri/src/identity.rs) ── */

const identity = {
  getRedirectURL: () => 'http://127.0.0.1/devflow-oauth',
  launchWebAuthFlow: ({ url, interactive }: { url: string; interactive?: boolean }) => invoke<string>('web_auth_flow', { url, interactive: !!interactive }),
}

/* ── started, installed, commands ── */

const onStartup = event<() => void>()
const onInstalled = event<(d: { reason: string }) => void>()
const onCommand = event<(command: string) => void>()
listen<string>('command', e => onCommand.fire(e.payload))

/* ── the helper that reaches databases (src-tauri/src/helper.rs), as a port like chrome.runtime.connectNative's ── */

let lastError: { message: string } | undefined
let helpers = 0
const helperEvents = event<(e: { id: number; kind: 'message' | 'close'; message?: unknown }) => void>()
if (isBackground) listen<{ id: number; kind: 'message' | 'close'; message?: unknown }>('helper', e => { helperEvents.fire(e.payload) })
function connectHelper() {
  const id = ++helpers
  const onMessage = event<(message: any) => void>(), onDisconnect = event<() => void>()
  let open = true
  const closed = (error?: string) => {
    if (!open) return
    open = false
    helperEvents.removeListener(hear)
    // Chrome has the reason in runtime.lastError while it tells.
    lastError = error ? { message: error } : undefined
    onDisconnect.fire()
    lastError = undefined
  }
  const hear = (e: { id: number; kind: string; message?: unknown }) => { if (e.id === id) { if (e.kind === 'close') closed(); else onMessage.fire(e.message) } }
  helperEvents.addListener(hear)
  const ready = invoke<void>('helper_open', { id }).catch(e => { closed(String(e)) })
  return {
    onMessage, onDisconnect,
    postMessage: (message: unknown) => { void ready.then(() => { if (open) void invoke('helper_send', { id, message }) }) },
    disconnect: () => { open = false; helperEvents.removeListener(hear); void ready.then(() => invoke('helper_close', { id })) },
  }
}

const runtime = {
  id: ID,
  get lastError() { return lastError },
  connectHelper,
  getURL: appUrl,
  getManifest: () => ({ version: __APP_VERSION__, name: 'DevFlow', manifest_version: 3 }),
  getContexts: (_filter: unknown) => invoke<Context[]>('contexts').then(list => list.map(c => ({ ...c, documentUrl: appUrl(c.documentUrl) }))),
  ContextType: { TAB: 'TAB', SIDE_PANEL: 'SIDE_PANEL', POPUP: 'POPUP', BACKGROUND: 'BACKGROUND', OFFSCREEN_DOCUMENT: 'OFFSCREEN_DOCUMENT' },
  sendMessage,
  onMessage,
  onStartup,
  onInstalled,
  reload: () => invoke<void>('restart'),
}

const noop = () => Promise.resolve()
const shim = {
  runtime,
  storage: { local: storageArea('local'), session: storageArea('session'), onChanged: storageChanged },
  tabs,
  windows,
  notifications,
  action,
  alarms,
  identity,
  commands: { onCommand },
  // Nothing to ask: the app may reach every host.
  permissions: { request: () => Promise.resolve(true), contains: () => Promise.resolve(true), remove: () => Promise.resolve(true) },
  // No right-click menu or side panel outside Chrome.
  contextMenus: { create: noop, removeAll: (done?: () => void) => { done?.(); return Promise.resolve() }, onClicked: event() },
  sidePanel: { setPanelBehavior: noop, open: noop },
}

;(globalThis as unknown as { chrome: typeof shim }).chrome = shim

// WebKit (the web view on Linux) has no requestIdleCallback: soon after, with a deadline that says "some time left".
if (!('requestIdleCallback' in globalThis)) {
  const g = globalThis as unknown as Record<string, unknown>
  g.requestIdleCallback = (fn: IdleRequestCallback, o?: IdleRequestOptions) => {
    const start = performance.now()
    return setTimeout(() => fn({ didTimeout: false, timeRemaining: () => Math.max(0, 50 - (performance.now() - start)) }), Math.min(o?.timeout ?? 1, 1))
  }
  g.cancelIdleCallback = (id: number) => clearTimeout(id)
}
document.documentElement.dataset.platform = 'desktop'
/*
 * New tabs: a web view opens none. window.open and links that leave the page (target=_blank, or another site) go to the
 * person's browser; DevFlow's own pages to the main window. Downloads (blob: and data:) and same-page links stay.
 */
const leaves = (url: URL) => /^https?:|^mailto:/.test(url.protocol) && url.origin !== location.origin
window.open = ((url?: string | URL) => {
  if (url) void openUrl(new URL(String(url), location.href).toString())
  return null
}) as typeof window.open
document.addEventListener('click', e => {
  if (e.defaultPrevented || e.button !== 0) return
  // Docs are shown in shadow roots: the target is their host there, the path still has the link.
  const a = e.composedPath().find((n): n is HTMLAnchorElement => n instanceof HTMLAnchorElement && n.hasAttribute('href')) ?? null
  if (!a || a.hasAttribute('download')) return
  const url = new URL(a.href, location.href)
  if (url.protocol === 'blob:' || url.protocol === 'data:') return
  if (!leaves(url) && a.target !== '_blank') return
  e.preventDefault()
  void openUrl(url.toString())
})
// The popup closes itself with window.close(); a web view ignores that for a window it didn't open.
if (label === 'quick') window.close = () => { void self.hide() }

/*
 * github.com's sign-in endpoints don't answer pages from other sites (no CORS); the extension may reach them by its
 * host permission. Here they go through the Rust side.
 */
const pageFetch = globalThis.fetch.bind(globalThis)
const NO_CORS = [/^https:\/\/github\.com\/login\//]
globalThis.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
  return NO_CORS.some(r => r.test(url)) ? tauriFetch(input, init) : pageFetch(input, init)
}

/** For the background entry: the events Chrome fires when the worker starts. */
export async function fireStartEvents() {
  const first = !(await invoke<boolean>('storage_has', { area: 'local', key: '__desktop_installed' }))
  if (first) await shim.storage.local.set({ __desktop_installed: true })
  onInstalled.fire({ reason: first ? 'install' : 'update' })
  onStartup.fire()
}

/* Errors and warnings go to the terminal the app runs in as well. */
{
  const send = (level: string, args: unknown[]) => {
    const message = args.map(a => (a instanceof Error ? `${a.message}\n${a.stack ?? ''}` : typeof a === 'string' ? a : (() => { try { return JSON.stringify(a) } catch { return String(a) } })())).join(' ')
    // Kept for the desktop tests too (desktop/e2e), which read them after each screen.
    ;((globalThis as unknown as { __devflowErrors?: string[] }).__devflowErrors ??= []).push(`${level}: ${message.slice(0, 1000)}`)
    void invoke('log', { level, message: message.slice(0, 4000) }).catch(() => {})
  }
  for (const level of ['error', 'warn'] as const) {
    const original = console[level].bind(console)
    console[level] = (...args: unknown[]) => { original(...args); send(level, args) }
  }
  addEventListener('error', e => send('uncaught', [e.error ?? e.message]))
  addEventListener('unhandledrejection', e => send('unhandled', [e.reason]))
}
