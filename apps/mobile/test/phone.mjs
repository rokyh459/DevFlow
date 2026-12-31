/** A phone or emulator with a debug build on it, by adb and the web views' debugger. The scripts here take its serial as their argument. */
import { execFileSync } from 'node:child_process'

export const APP = 'app.devflow.mobile', PORT = 9333
const serial = process.argv[2] ? ['-s', process.argv[2]] : []
export const adb = (...a) => execFileSync('adb', [...serial, ...a], { encoding: 'utf8' }).trim()
export const sleep = ms => new Promise(r => setTimeout(r, ms))
export const pid = () => { try { return adb('shell', 'pidof', APP) } catch { return '' } }
export let failed = 0
export const check = (name, ok, more = '') => { if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${more ? `  (${more})` : ''}`) }
export async function until(what, fn, ms = 30_000) {
  const end = Date.now() + ms
  let error
  while (Date.now() < end) { try { const r = await fn(); if (r) return r } catch (e) { error = e } await sleep(400) }
  throw new Error(`${what}: not in ${ms / 1000} s${error ? ` (${error.message})` : ''}`)
}

/** The web views Chrome's debugger sees in the app's process. */
async function views() {
  const p = pid()
  if (!p) return []
  adb('forward', `tcp:${PORT}`, `localabstract:webview_devtools_remote_${p}`)
  return (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()).filter(v => v.url.startsWith('https://tauri.localhost'))
}
/** One of them, once its own code runs in it. */
export const view = background => until(background ? 'the background' : 'the page', async () => {
  const v = (await views()).find(v => v.url.includes('/background.html') === background)
  return v && await run(v, `return !!globalThis.chrome?.storage`) && v
})
export async function run(v, code) {
  const ws = new WebSocket(v.webSocketDebuggerUrl)
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = () => no(new Error('no debugger')) })
  try {
    const answer = new Promise((ok, no) => { ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id === 1) ok(m.result) }; setTimeout(() => no(new Error('no answer')), 15_000) })
    ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: `(async () => { ${code} })()`, awaitPromise: true, returnByValue: true } }))
    const r = await answer
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text)
    return r.result.value
  } finally { ws.close() }
}
