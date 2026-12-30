/**
 * What the stand-ins for `chrome` share: the desktop app's (apps/desktop/web/chrome.ts), the phone's (apps/mobile/web/chrome.ts)
 * and the website's (apps/web/web/chrome.ts).
 * Nothing here knows which of them it runs in.
 */

type Fn = (...args: never[]) => unknown
/** chrome's `event` objects: addListener, removeListener, hasListener, and a way for us to fire them. */
export function event<L extends Fn>() {
  const listeners = new Set<L>()
  return {
    addListener: (fn: L) => { listeners.add(fn) },
    removeListener: (fn: L) => { listeners.delete(fn) },
    hasListener: (fn: L) => listeners.has(fn),
    fire: (...args: Parameters<L>) => [...listeners].map(fn => { try { return fn(...args as never[]) } catch (e) { console.error(e); return undefined } }),
  }
}

/** chrome.alarms on timers: as long as what made them runs. */
export function timerAlarms() {
  const onAlarm = event<(a: { name: string }) => void>(), timers = new Map<string, () => void>()
  return {
    create: (name: string, o: { periodInMinutes?: number; delayInMinutes?: number; when?: number }) => {
      timers.get(name)?.()
      const fire = () => onAlarm.fire({ name })
      const first = o.when ? Math.max(0, o.when - Date.now()) : (o.delayInMinutes ?? o.periodInMinutes ?? 0) * 60_000
      let every: ReturnType<typeof setInterval> | undefined
      const once = setTimeout(() => { fire(); if (o.periodInMinutes) every = setInterval(fire, o.periodInMinutes * 60_000) }, first)
      timers.set(name, () => { clearTimeout(once); clearInterval(every) })
      return Promise.resolve()
    },
    clear: (name: string) => { timers.get(name)?.(); return Promise.resolve(timers.delete(name)) },
    onAlarm,
  }
}

interface Envelope { kind: 'message' | 'answer' | 'none' | 'up'; id: string; from: string; message?: unknown; answer?: unknown }

/**
 * Runtime messages between this app's web views, over a BroadcastChannel. One of them is the background, which stands for
 * the service worker. With `late`, the background may start after a page has sent something: it hears nothing until `up()`,
 * and pages then send again what still waits, so each message is taken once.
 */
export function runtimeMessages(o: { id: string; label: string; background: boolean; late?: boolean }) {
  const channel = new BroadcastChannel('devflow-runtime')
  const onMessage = event<(message: unknown, sender: { id: string; url: string }, reply: (a: unknown) => void) => boolean | void>()
  const waiting = new Map<string, { done: (a: unknown) => void; envelope: Envelope }>()
  let up = !o.late || !o.background

  channel.onmessage = ({ data }: MessageEvent<Envelope>) => {
    if (data.kind === 'up') { for (const w of waiting.values()) channel.postMessage(w.envelope); return }
    if (data.kind !== 'message') {
      const w = waiting.get(data.id)
      if (w) { waiting.delete(data.id); w.done(data.kind === 'answer' ? data.answer : undefined) }
      return
    }
    if (!up) return
    let answered = false
    const reply = (answer: unknown) => {
      if (answered) return
      answered = true
      channel.postMessage({ kind: 'answer', id: data.id, from: o.label, answer } satisfies Envelope)
    }
    const kept = onMessage.fire(data.message, { id: o.id, url: location.href }, reply).some(r => r === true)
    // When the background has nothing to say, the sender stops waiting, as Chrome resolves with nothing when no
    // listener keeps the channel open.
    if (!kept && !answered && o.background) channel.postMessage({ kind: 'none', id: data.id, from: o.label } satisfies Envelope)
  }

  function sendMessage(message: unknown): Promise<unknown> {
    const id = crypto.randomUUID()
    return new Promise(resolve => {
      const envelope: Envelope = { kind: 'message', id, from: o.label, message: JSON.parse(JSON.stringify(message ?? null)) }
      waiting.set(id, { done: resolve, envelope })
      channel.postMessage(envelope)
      // The background is always there, or comes; if a page isn't, nobody would ever answer.
      if (o.background) setTimeout(() => { if (waiting.delete(id)) resolve(undefined) }, 60_000)
    })
  }
  return { sendMessage, onMessage, up: () => { up = true; channel.postMessage({ kind: 'up', id: '', from: o.label } satisfies Envelope) } }
}

/**
 * New tabs: a web view opens none. window.open and links that leave the page (target=_blank, or another site) go to
 * `openUrl`. Downloads (blob: and data:) and same-page links stay.
 */
export function sendLinksOut(openUrl: (url: string) => unknown) {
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
}

/** github.com's sign-in endpoints don't answer pages from other sites (no CORS): those go another way. */
export function fetchSignInWith(outside: typeof fetch, web = 'https://github.com') {
  const pageFetch = globalThis.fetch.bind(globalThis)
  globalThis.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
    return url.startsWith(`${web}/login/`) ? outside(input, init) : pageFetch(input, init)
  }
}

/** Errors and warnings go to `log` as well as the console. */
export function reportErrors(log: (level: string, message: string) => unknown) {
  const send = (level: string, args: unknown[]) => {
    const message = args.map(a => (a instanceof Error ? `${a.message}\n${a.stack ?? ''}` : typeof a === 'string' ? a : (() => { try { return JSON.stringify(a) } catch { return String(a) } })())).join(' ')
    // Kept for the desktop tests too (apps/desktop/e2e), which read them after each screen.
    ;((globalThis as unknown as { __devflowErrors?: string[] }).__devflowErrors ??= []).push(`${level}: ${message.slice(0, 1000)}`)
    log(level, message.slice(0, 4000))
  }
  for (const level of ['error', 'warn'] as const) {
    const original = console[level].bind(console)
    console[level] = (...args: unknown[]) => { original(...args); send(level, args) }
  }
  addEventListener('error', e => send('uncaught', [e.error ?? e.message]))
  addEventListener('unhandledrejection', e => send('unhandled', [e.reason]))
}
