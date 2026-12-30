/*
 * While a page is inspected: passes the requests and errors record-page.js tells of on to the Inspect panel (modules/inspect/ui/watch.ts),
 * and adds what the browser itself knows: how large each was, and those from before it was there.
 */
(() => {
  // Put in the same page again: says so, and starts over if it had stopped.
  if (globalThis.devflowRelay) return globalThis.devflowRelay()
  const ask = what => chrome.runtime.sendMessage({ type: 'devflow:inspect', ...what }).catch(() => null)
  const doc = Math.round(performance.timeOrigin).toString(36), KINDS = ['fetch', 'xmlhttprequest', 'beacon']
  let on = false, alones = 0, queue = [], broke = [], timer, open = [], lone = [], seen
  // Then what was sent and answered is told too. record-page.js may be here before or after this.
  const want = () => document.dispatchEvent(new Event('devflow:details'))
  document.addEventListener('devflow:recorder', want)
  want()
  const plain = url => url.split('#')[0]

  const send = async () => {
    timer = undefined
    const calls = queue.splice(0, 100), problems = broke.splice(0, 100)
    if (!(await ask({ what: 'calls', calls, problems }))) return stop()
    if ((queue.length || broke.length) && !timer) timer = setTimeout(send, 150)
  }
  const add = call => { if (!on || queue.length > 5000) return; queue.push(call); timer ??= setTimeout(send, 150) }

  /*
   * The browser and the page each tell of a request, in either order: `open` waits for the browser's entry, `lone` for the page's
   * word. Whichever is second goes by the name the first gave it, so it is counted once.
   */
  const other = (list, url, at) => {
    let best = -1
    list.forEach((c, i) => { if (c.url === url && Math.abs(c.at - at) < 100 && (best < 0 || Math.abs(c.at - at) < Math.abs(list[best].at - at))) best = i })
    return best < 0 ? null : list.splice(best, 1)[0]
  }
  const keep = (list, c) => { list.push({ id: c.id, url: c.url, at: c.at }); if (list.length > 300) list.shift() }
  /** What the page calls it, and the name it goes by. */
  let names = new Map(), early = []
  const fromBrowser = e => {
    const url = plain(e.name), at = performance.timeOrigin + e.startTime, was = other(open, url, at)
    // Another site that doesn't say how much it sent gives 0 for everything; from the cache only the transfer is 0.
    const c = { id: was?.id ?? `${doc}-b${++alones}`, url, at, ms: e.duration, size: e.transferSize || (e.decodedBodySize ? 0 : null) }
    if (was) return add(c)
    keep(lone, c)
    add({ ...c, ...(e.responseStatus ? { status: e.responseStatus } : {}), ...(e.initiatorType === 'beacon' ? { method: 'POST' } : {}) })
  }
  const fromPage = call => {
    const url = plain(call.url)
    let id = names.get(call.n)
    if (!id) {
      const was = other(lone, url, call.at)
      id = was?.id ?? `${doc}-${call.n}`
      names.set(call.n, id)
      if (names.size > 2000) names.delete(names.keys().next().value)
      if (!was) keep(open, { id, url, at: call.at })
    }
    add({ ...call, url, id })
  }

  window.addEventListener('message', e => {
    const problem = e.source === window && e.data?.devflowProblem
    if (!problem || typeof problem !== 'object' || broke.length >= 300) return
    broke.push({ kind: problem.kind, text: problem.text, at: problem.at, last: Date.now() })
    if (on) timer ??= setTimeout(send, 150)
  })
  window.addEventListener('message', e => {
    const call = e.source === window && e.data?.devflowCall
    if (!call || typeof call.url !== 'string' || !Number.isInteger(call.n)) return
    // Until the panel has answered, they wait.
    if (on) fromPage(call); else if (early.length < 300) early.push(call)
  })
  const stop = () => { on = false; seen?.disconnect(); queue = []; broke = []; open = []; lone = []; early = [] }
  const start = async () => {
    if (!(await ask({ what: 'hello', doc }))) return stop()
    if (on) return
    on = true
    early.splice(0).forEach(fromPage)
    if (broke.length) timer ??= setTimeout(send, 150)
    seen = new PerformanceObserver(list => {
      for (const e of list.getEntries()) if (KINDS.includes(e.initiatorType) && /^https?:/.test(e.name)) fromBrowser(e)
    })
    seen.observe({ type: 'resource', buffered: true })
  }
  globalThis.devflowRelay = start
  void start()
})()
