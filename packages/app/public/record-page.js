/*
 * While a bug is recorded or a page is inspected: runs in the page itself, before its own scripts, and says what goes wrong
 * there and which requests it makes. It passes every call on unchanged. Only on the site and for the time the person asked for
 * it (modules/capture/bug.ts, modules/inspect/ui/watch.ts). record-bar.js and inspect-relay.js each pass on their part.
 */
(() => {
  // Both may put it in the same page: every request is said once.
  const here = Symbol.for('devflow.recorder')
  if (window[here]) return
  Object.defineProperty(window, here, { value: true })
  const say = (kind, text, at) => {
    const problem = { kind, text: String(text).slice(0, 12000), at: at ? String(at).slice(0, 500) : undefined }
    try { window.postMessage({ devflowProblem: problem }, '*') } catch { /* leaving */ }
  }
  /** A request that was answered, or wasn't: `start` is performance.now() when it was made. */
  const tell = (start, call) => { try { window.postMessage({ devflowCall: { ...call, at: performance.timeOrigin + start } }, '*') } catch { /* leaving */ } }
  const called = (start, call) => tell(start, { ...call, ms: performance.now() - start })
  // What went out and came back is only read while the page is inspected. Either script may be here first.
  let details = false, made = 0
  document.addEventListener('devflow:details', () => { details = true })
  document.dispatchEvent(new Event('devflow:recorder'))
  /** null: a file or a form, which isn't read. */
  const textOf = b => (b === undefined || b === null ? '' : typeof b === 'string' ? b.slice(0, 20001) : b instanceof URLSearchParams ? String(b) : null)
  const isJson = type => /[/+]json\b/i.test(type ?? '')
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
    const start = performance.now(), call = { n: ++made, method: 'GET', url: '' }
    let copy, told = false
    try {
      const [q, init] = a, whole = q instanceof Request
      call.url = new URL(whole ? q.url : String(q), document.baseURI).href
      call.method = (init?.method || (whole ? q.method : 'GET')).toUpperCase()
      if (details) {
        const own = whole && init?.body === undefined && q.body
        call.sent = { headers: [...new Headers(init?.headers ?? (whole ? q.headers : undefined))], body: own ? null : textOf(init?.body) }
        if (own) copy = q.clone()
      }
    } catch { /* the page's own mistake: fetch says so */ }
    const answer = fetch.apply(this, a), { method, url } = call
    // Goes with the answer, or after it when it took longer to read.
    copy?.text().then(body => { call.sent = { ...call.sent, body: textOf(body) }; if (told) tell(start, { ...call, more: true }) }, () => {})
    // Handed on, not looked at from the side: a failure the page doesn't handle stays unhandled.
    return answer.then(r => {
      told = true
      called(start, { ...call, status: r.status })
      const type = details ? r.headers.get('content-type') : null
      if (isJson(type)) r.clone().text().then(body => tell(start, { ...call, sent: undefined, more: true, status: r.status, got: { type, body: body.slice(0, 50001) } }), () => {})
      if (r.status >= 400) say('request', `${method} ${url} answered ${r.status} ${r.statusText}`.trim())
      return r
    }, e => {
      told = true
      const gone = e?.name === 'AbortError'
      called(start, { ...call, ...(gone ? {} : { error: show(e) }) })
      if (!gone) say('request', `${method} ${url} failed: ${show(e)}`)
      throw e
    })
  }
  const { open, send, setRequestHeader } = XMLHttpRequest.prototype, asked = new WeakMap()
  XMLHttpRequest.prototype.open = function (method, url, ...rest) {
    try { asked.set(this, { method: String(method).toUpperCase(), url: new URL(url, document.baseURI).href, headers: [] }) } catch { /* as above */ }
    return open.call(this, method, url, ...rest)
  }
  XMLHttpRequest.prototype.setRequestHeader = function (name, value) { asked.get(this)?.headers.push([String(name), String(value)]); return setRequestHeader.call(this, name, value) }
  /** Its JSON, however the page asked for it. */
  const answerOf = x => {
    const type = x.getResponseHeader('content-type')
    if (!details || !isJson(type)) return {}
    const body = x.responseType === '' || x.responseType === 'text' ? x.responseText : x.responseType === 'json' ? JSON.stringify(x.response) : null
    return body === null ? {} : { got: { type, body: body.slice(0, 50001) } }
  }
  XMLHttpRequest.prototype.send = function (...a) {
    const mine = asked.get(this)
    if (mine) {
      const { headers, method, url } = mine, what = `${method} ${url}`, start = performance.now()
      const call = { n: ++made, method, url, ...(details ? { sent: { headers, body: textOf(a[0]) } } : {}) }
      let error
      this.addEventListener('loadend', () => called(start, { ...call, ...(this.status ? { status: this.status, ...answerOf(this) } : {}), ...(error ? { error } : {}) }), { once: true })
      this.addEventListener('load', () => { if (this.status >= 400) say('request', `${what} answered ${this.status} ${this.statusText}`.trim()) }, { once: true })
      this.addEventListener('error', () => { error = 'Failed'; say('request', `${what} failed`) }, { once: true })
      this.addEventListener('timeout', () => { error = 'Took too long'; say('request', `${what} took too long`) }, { once: true })
    }
    return send.apply(this, a)
  }
})()
