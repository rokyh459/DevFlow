/** The real desktop app on a profile of its own, the fake GitHub, and WebDriver to drive the one against the other. */
import { spawn, type ChildProcess } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { resolve } from 'node:path'
import { afterAll, beforeAll } from 'vitest'
import { FakeGitHub } from '../../../tests/support/fakeGitHub'

/** Shared with a relay that Chromium starts, so both find the same app (DEVFLOW_PROFILE). */
export const PROFILE = `e2e-${Date.now()}`

export const BIN = resolve(__dirname, '../src-tauri/target-e2e/debug/devflow-desktop')
const DRIVER = process.env.TAURI_DRIVER ?? resolve(process.env.HOME!, '.cargo/bin/tauri-driver')
const OUT = resolve(__dirname, '../../../build/desktop-e2e') // not in build/test-results: every Playwright run empties that
const WD = 'http://127.0.0.1:4444'
const PORT = 4599
const ELEMENT = 'element-6066-11e4-a52e-4f735466cecf'

export const github = new FakeGitHub()
let server: Server
let driver: ChildProcess
let session = ''
export const handles: Record<string, string> = {}

/* ── WebDriver, by hand: a few calls is all it takes ── */

async function wd<T = any>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${WD}${path}`, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(30_000) })
    .catch(e => { throw new Error(`${method} ${path} ${JSON.stringify(body ?? '').slice(0, 120)}: ${e.message}`) })
  const json = await res.json() as { value: any }
  if (!res.ok) throw new Error(`${method} ${path}: ${json.value?.message ?? res.status}`)
  return json.value
}
const s = (path: string) => `/session/${session}${path}`
export const run = <T = any>(script: string, ...args: unknown[]) => wd<T>('POST', s('/execute/sync'), { script, args })
export const runAsync = <T = any>(script: string, ...args: unknown[]) => wd<T>('POST', s('/execute/async'), { script, args })
export const sleep = (ms: number) => new Promise(ok => setTimeout(ok, ms))

export async function until<T>(what: string, fn: () => Promise<T>, timeout = 20_000): Promise<NonNullable<T>> {
  const end = Date.now() + timeout
  for (;;) {
    const v = await fn().catch(() => null)
    if (v) return v
    if (Date.now() > end) {
      if (session) await shot(`timeout-${what.replace(/\W+/g, '-').slice(0, 40)}`).catch(() => {})
      const said = session ? await run<string[]>('return globalThis.__devflowErrors ?? []').catch(() => []) : []
      throw new Error(`Timed out waiting for ${what}${said.length ? `\nThe page said:\n${said.join('\n')}` : ''}`)
    }
    await sleep(250)
  }
}

/** Into one of the app's windows, by its page. */
export async function into(name: 'main' | 'background' | 'quick') {
  if (!handles[name]) {
    for (const h of await wd<string[]>('GET', s('/window/handles'))) {
      await wd('POST', s('/window'), { handle: h })
      const path = await run<string>('return location.pathname')
      const n = path.includes('background') ? 'background' : path.includes('quick') ? 'quick' : 'main'
      handles[n] ??= h
    }
  }
  if (!handles[name]) throw new Error(`No ${name} window`)
  await wd('POST', s('/window'), { handle: handles[name] })
}

/** A button or link by what it says (its text or its aria-label). */
export const find = (text: string, tag = 'button, a, [role=button]') => until(`"${text}"`, () => run(
  `return [...document.querySelectorAll(arguments[1])].find(e => [e.getAttribute('aria-label'), e.textContent?.trim(), e.innerText?.trim().split('\\n').pop()].includes(arguments[0]) && e.offsetParent !== null) ?? null`, text, tag))
export const click = async (text: string, tag?: string) => wd('POST', s(`/element/${(await find(text, tag))[ELEMENT]}/click`), {})
export const type = async (selector: string, text: string) => {
  const el = await until(selector, () => run(`return document.querySelector(arguments[0])`, selector))
  await wd('POST', s(`/element/${el[ELEMENT]}/value`), { text })
}
export const go = async (path: string) => { await run(`location.hash = '#/' + arguments[0]`, path); await sleep(900) }
/** A picture of the window, with SHOTS=1. Not otherwise: WebKit stops drawing a window that is covered, and would never answer. */
export const shot = async (name: string) => { if (process.env.SHOTS) writeFileSync(`${OUT}/${name}.png`, Buffer.from(await wd<string>('GET', s('/screenshot')), 'base64')) }

/** The mouse: pressed at the first place, taken over the others, and let go. A single place is a click. Places are in the window. */
export const mouse = (...at: [number, number][]) => wd('POST', s('/actions'), { actions: [{ type: 'pointer', id: 'mouse', parameters: { pointerType: 'mouse' }, actions: [
  { type: 'pointerMove', duration: 0, x: Math.round(at[0][0]), y: Math.round(at[0][1]) }, { type: 'pointerDown', button: 0 },
  ...at.slice(1).map(([x, y]) => ({ type: 'pointerMove', duration: 120, x: Math.round(x), y: Math.round(y) })), { type: 'pointerUp', button: 0 },
] }] })
/** Keys, to whatever has the focus. */
export const keys = (text: string) => wd('POST', s('/actions'), { actions: [{ type: 'key', id: 'keys', actions: [...text].flatMap(value => [{ type: 'keyDown', value }, { type: 'keyUp', value }]) }] })

/** What the windows said since the last look; a few known harmless lines left out. */
export const HARMLESS = [/IPC custom protocol failed/, /github\.com\/.*\.png/, /Failed to load resource/, /non-boolean attribute/]
export async function errors(window: 'main' | 'background' = 'main') {
  await into(window)
  const list = await run<string[]>('const e = globalThis.__devflowErrors ?? []; globalThis.__devflowErrors = []; return e')
  if (window !== 'main') await into('main')
  return list.filter(e => !HARMLESS.some(r => r.test(e)))
}
export const crashed = () => run<string | null>(`return document.querySelector('.crash')?.textContent ?? null`)

/** Starts the app before a file's tests and stops it after them. */
export function withApp() {
beforeAll(async () => {
  mkdirSync(OUT, { recursive: true })
  // The fake GitHub, with the CORS headers a page from another origin needs (the extension has host permissions).
  server = createServer(async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*')
    res.setHeader('Access-Control-Allow-Headers', '*')
    res.setHeader('Access-Control-Allow-Methods', '*')
    res.setHeader('Access-Control-Expose-Headers', '*')
    if (req.method === 'OPTIONS') return res.writeHead(204).end()
    let body = ''
    for await (const chunk of req) body += chunk
    const parsed = !body ? undefined : /json/.test(req.headers['content-type'] ?? '') || body.startsWith('{') ? JSON.parse(body) : Object.fromEntries(new URLSearchParams(body))
    const r = await github.respond(req.method!, req.url!, parsed, String(req.headers.accept ?? ''))
    res.writeHead(r.status, { 'Content-Type': r.text !== undefined ? 'text/html' : 'application/json' })
    res.end(r.status === 204 || r.status === 205 ? undefined : r.text !== undefined ? r.text : JSON.stringify(r.body ?? {}))
  })
  await new Promise<void>(ok => server.listen(PORT, '127.0.0.1', ok))
  driver = spawn(DRIVER, [], { detached: true, stdio: ['ignore', 'inherit', 'inherit'], env: { ...process.env, DEVFLOW_PROFILE: PROFILE } })
  await until('tauri-driver', () => fetch(`${WD}/status`).then(r => r.ok), 15_000)
  session = (await wd<{ sessionId: string }>('POST', '/session', { capabilities: { alwaysMatch: { browserName: 'wry', 'tauri:options': { application: BIN } } } })).sessionId
}, 60_000)

afterAll(async () => {
  if (session) await Promise.race([wd('DELETE', s('')).catch(() => {}), sleep(5000)])
  // With the WebDriver and the app it started: one left over would answer the next run, with the wrong profile.
  try { if (driver?.pid) process.kill(-driver.pid, 'SIGKILL') } catch { /* gone already */ }
  server?.closeAllConnections()
  server?.close()
})
}
