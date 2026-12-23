/**
 * The phone's `chrome`: the part of the extension APIs DevFlow uses, on top of Android (Bridge.kt and what it calls).
 * As in the desktop app (desktop/web/chrome.ts), the app's code is the extension's and only this file knows where it runs.
 *
 * Two web views run it: the page, and a hidden one that plays the service worker and also runs with the app closed
 * (Background.kt). Both have the same origin, so the same database and the same BroadcastChannel.
 */
import { event, fetchSignInWith, reportErrors, runtimeMessages, sendLinksOut } from '../../src/platform/parts'
import { call, hear } from './native'

declare const __APP_VERSION__: string

export const isBackground = location.pathname === '/background.html'
const ID = 'devflow-mobile'

/* ── storage: values travel as JSON text, so Kotlin keeps them as they are ── */

type Area = 'local' | 'session'
type Changes = Record<string, { oldValue?: unknown; newValue?: unknown }>
type RawChanges = Record<string, { oldValue?: string; newValue?: string }>
const storageChanged = event<(changes: Changes, area: string) => void>()
const areas = { local: event<(changes: Changes) => void>(), session: event<(changes: Changes) => void>() }
const parsed = (raw: Record<string, string>) => Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, JSON.parse(v)]))

hear<{ area: Area; changes: RawChanges }>('storage-changed', ({ area, changes }) => {
  const read = Object.fromEntries(Object.entries(changes).map(([k, c]) => [k, parsed(c as Record<string, string>)])) as Changes
  areas[area].fire(read)
  storageChanged.fire(read, area)
})

function storageArea(area: Area) {
  return {
    async get(keys?: string | string[] | Record<string, unknown> | null) {
      const names = keys == null ? null : typeof keys === 'string' ? [keys] : Array.isArray(keys) ? keys : Object.keys(keys)
      const got = parsed(await call<Record<string, string>>('storage_get', { area, keys: names }))
      return keys && typeof keys === 'object' && !Array.isArray(keys) ? { ...keys, ...got } : got
    },
    set: (items: Record<string, unknown>) => call('storage_set', { area, items: Object.fromEntries(Object.entries(items).filter(([, v]) => v !== undefined).map(([k, v]) => [k, JSON.stringify(v)])) }),
    remove: (keys: string | string[]) => call('storage_remove', { area, keys: typeof keys === 'string' ? [keys] : keys }),
    clear: () => call('storage_clear', { area }),
    onChanged: areas[area],
  }
}

/* ── runtime messages: the background may start after the page ── */

const { sendMessage, onMessage, up } = runtimeMessages({ id: ID, label: isBackground ? 'background' : 'page', background: isBackground, late: true })
/** The background's listeners are in place. */
export const backgroundUp = up

/* ── pages: DevFlow's own open in the app, the rest in the person's browser ── */

const appUrl = (path: string) => new URL(path.replace(/^\//, ''), `${location.origin}/`).toString()
const openUrl = (url = appUrl('index.html')) => {
  const u = new URL(url, location.href)
  return u.origin === location.origin ? call('open_page', { hash: u.hash }) : call('open_url', { url: u.toString() })
}
const TAB = { id: 1 }
const tabs = {
  create: ({ url }: { url?: string }) => openUrl(url).then(() => TAB),
  update: (_id: number, { url }: { url?: string }) => openUrl(url).then(() => TAB),
  get: () => Promise.resolve(TAB),
  remove: () => Promise.resolve(),
}
const windows = {
  getCurrent: () => Promise.resolve({ id: 1, focused: true }),
  getAll: () => Promise.resolve([{ id: 1 }]),
  update: () => Promise.resolve(),
  onRemoved: event<(id: number) => void>(),
}
if (!isBackground) hear<{ hash: string }>('open-page', ({ hash }) => { if (hash) location.hash = hash })

/* ── notifications: a tap or a button is told to the background, once it is up (background.ts) ── */

const notificationClicked = event<(id: string) => void>()
const notificationButton = event<(id: string, button: number) => void>()
const notificationClosed = event<(id: string, byUser: boolean) => void>()
let before: () => Promise<unknown> = () => Promise.resolve()
/** What has to be there before a tap is handled. */
export const beforeNotification = (fn: () => Promise<unknown>) => { before = fn }
/** Android only lets a tap open the app when it was made to: these buttons are. */
export const popupButtons = (titles: string[]) => titles.map(title => ({ title, opens: title === 'Start' || title === 'Review' }))
if (isBackground) hear<{ id: string; action: 'open' | 'close' | number }>('notification', async ({ id, action }) => {
  await before().catch(e => console.warn('[DevFlow] reminders:', (e as Error).message))
  if (action === 'open') notificationClicked.fire(id)
  else if (action === 'close') notificationClosed.fire(id, true)
  else notificationButton.fire(id, action)
})
const notifications = {
  create: (id: string, o: { title: string; message: string; contextMessage?: string; silent?: boolean; priority?: number; buttons?: { title: string }[] }) =>
    call('notify', { id, title: o.title, body: o.message.trim(), from: o.contextMessage ?? '', silent: !!o.silent, high: (o.priority ?? 0) > 0, buttons: popupButtons((o.buttons ?? []).map(b => b.title)) }).then(() => id),
  clear: (id: string) => call('notify_clear', { id }).then(() => true),
  onClicked: notificationClicked,
  onButtonClicked: notificationButton,
  onClosed: notificationClosed,
}

/* ── alarms: only while this web view runs. What has to ring with the app closed is Android's (Background.kt). ── */

const alarmFired = event<(a: { name: string }) => void>()
const alarmTimers = new Map<string, () => void>()
const alarms = {
  create: (name: string, o: { periodInMinutes?: number; delayInMinutes?: number; when?: number }) => {
    alarmTimers.get(name)?.()
    const fire = () => alarmFired.fire({ name })
    const first = o.when ? Math.max(0, o.when - Date.now()) : (o.delayInMinutes ?? o.periodInMinutes ?? 0) * 60_000
    let every: ReturnType<typeof setInterval> | undefined
    const once = setTimeout(() => { fire(); if (o.periodInMinutes) every = setInterval(fire, o.periodInMinutes * 60_000) }, first)
    alarmTimers.set(name, () => { clearTimeout(once); clearInterval(every) })
    return Promise.resolve()
  },
  clear: (name: string) => { alarmTimers.get(name)?.(); return Promise.resolve(alarmTimers.delete(name)) },
  onAlarm: alarmFired,
}

const noop = () => Promise.resolve()
const shim = {
  runtime: {
    id: ID,
    lastError: undefined,
    getURL: appUrl,
    getManifest: () => ({ version: __APP_VERSION__, name: 'DevFlow', manifest_version: 3 }),
    getContexts: () => Promise.resolve([]),
    ContextType: { TAB: 'TAB', SIDE_PANEL: 'SIDE_PANEL', POPUP: 'POPUP', BACKGROUND: 'BACKGROUND', OFFSCREEN_DOCUMENT: 'OFFSCREEN_DOCUMENT' },
    sendMessage,
    onMessage,
    onStartup: event<() => void>(),
    onInstalled: event<(d: { reason: string }) => void>(),
    reload: () => { location.reload() },
  },
  storage: { local: storageArea('local'), session: storageArea('session'), onChanged: storageChanged },
  tabs,
  windows,
  notifications,
  // A phone has no toolbar icon; its launcher shows a dot for waiting notifications by itself.
  action: { setBadgeText: noop, setBadgeBackgroundColor: noop, openPopup: noop },
  alarms,
  identity: {
    getRedirectURL: () => 'https://tauri.localhost/google',
    launchWebAuthFlow: () => Promise.reject(new Error('Google isn’t connected on the phone yet.')),
  },
  commands: { onCommand: event<(command: string) => void>() },
  permissions: { request: () => Promise.resolve(true), contains: () => Promise.resolve(true), remove: () => Promise.resolve(true) },
  contextMenus: { create: noop, removeAll: noop, onClicked: event() },
  sidePanel: { setPanelBehavior: noop, open: noop },
}
;(globalThis as unknown as { chrome: typeof shim }).chrome = shim

document.documentElement.dataset.platform = 'mobile'
sendLinksOut(openUrl)
fetchSignInWith(async (input, init) => {
  const r = await call<{ status: number; body: string }>('sign_in_request', { url: String(input), body: String(init?.body ?? '') })
  return new Response(r.body, { status: r.status, headers: { 'Content-Type': 'application/json' } })
})
reportErrors((level, message) => void call('log', { level, message }).catch(() => {}))

// Tells Kotlin this web view listens; it then sends what waited.
void call('hello', { background: isBackground })
