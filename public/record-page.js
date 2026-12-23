/*
 * While a bug is recorded: runs in the page itself, before its own scripts, and says what goes wrong there. It passes every
 * call on unchanged. Only on the site and for the time the person asked for it (src/background/bug.ts).
 */
(() => {
  const say = (kind, text, at) => { try { window.postMessage({ devflowProblem: { kind, text: String(text).slice(0, 2000), at: at ? String(at).slice(0, 500) : undefined } }, '*') } catch { /* leaving */ } }
  const show = v => {
    if (v instanceof Error) return `${v.name}: ${v.message}`
    if (typeof v === 'string') return v
    try { return JSON.stringify(v)?.slice(0, 500) ?? String(v) } catch { return String(v) }
  }
  const where = e => e instanceof Error && e.stack ? e.stack.split('\n').find(l => /:\d+:\d+/.test(l))?.trim() : undefined

  const { error } = console
  console.error = function (...a) {
    // “%c” and “%s” are for the console: what they stand for comes after.
    say('console', a.map(show).join(' '), a.map(where).find(Boolean))
    return error.apply(this, a)
  }
  addEventListener('error', e => {
    if (e.target && e.target !== window) { const el = e.target, src = el.currentSrc || el.src || el.href; if (src) say('resource', `${src} didn’t load (${String(el.tagName).toLowerCase()})`); return }
    say('error', e.error instanceof Error ? show(e.error) : e.message, where(e.error) || (e.filename && `${e.filename}:${e.lineno}:${e.colno}`))
  }, true)
  addEventListener('unhandledrejection', e => say('error', `Not handled: ${show(e.reason)}`, where(e.reason)))

  const { fetch } = window
  window.fetch = function (...a) {
    const answer = fetch.apply(this, a)
    let method = 'GET', url = ''
    try { const q = a[0]; url = new URL(q instanceof Request ? q.url : String(q), document.baseURI).href; method = (a[1]?.method || (q instanceof Request ? q.method : 'GET')).toUpperCase() } catch { /* the page's own mistake: fetch says so */ }
    // Handed on, not looked at from the side: a failure the page doesn't handle stays unhandled.
    return answer.then(r => { if (r.status >= 400) say('request', `${method} ${url} answered ${r.status} ${r.statusText}`.trim()); return r }, e => { if (e?.name !== 'AbortError') say('request', `${method} ${url} failed: ${show(e)}`); throw e })
  }
  const { open, send } = XMLHttpRequest.prototype, asked = new WeakMap()
  XMLHttpRequest.prototype.open = function (method, url, ...rest) { try { asked.set(this, `${String(method).toUpperCase()} ${new URL(url, document.baseURI).href}`) } catch { /* as above */ } return open.call(this, method, url, ...rest) }
  XMLHttpRequest.prototype.send = function (...a) {
    const what = asked.get(this)
    if (what) {
      this.addEventListener('load', () => { if (this.status >= 400) say('request', `${what} answered ${this.status} ${this.statusText}`.trim()) }, { once: true })
      this.addEventListener('error', () => say('request', `${what} failed`), { once: true })
      this.addEventListener('timeout', () => say('request', `${what} took too long`), { once: true })
    }
    return send.apply(this, a)
  }
})()
