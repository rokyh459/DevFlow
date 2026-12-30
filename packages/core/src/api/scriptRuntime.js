/*
 * Runs a request's script, with Postman's `pm`. This file is text to the app: it is run in a worker inside the sandbox page
 * (packages/app/public/sandbox.js), which has no part of DevFlow, and talks to script.ts in messages. No imports, no build step.
 */
(() => {
  const say = m => self.postMessage(m)
  const show = v => { if (typeof v === 'string') return v; if (v instanceof Error) return `${v.name}: ${v.message}`; try { const t = JSON.stringify(v, null, 2); return t === undefined ? String(v) : t } catch { return String(v) } }
  const short = v => { const t = typeof v === 'string' ? `'${v}'` : show(v); return t.length > 120 ? `${t.slice(0, 117)}...` : t.replace(/\s*\n\s*/g, ' ') }

  /* ── expect ── */
  const typeOf = v => (v === null ? 'null' : Array.isArray(v) ? 'array' : v instanceof Date ? 'date' : v instanceof RegExp ? 'regexp' : typeof v)
  const same = (a, b) => {
    if (Object.is(a, b)) return true
    if (typeof a !== 'object' || typeof b !== 'object' || !a || !b || typeOf(a) !== typeOf(b)) return false
    if (a instanceof Date) return +a === +b
    const x = Object.keys(a), y = Object.keys(b)
    return x.length === y.length && x.every(k => Object.prototype.hasOwnProperty.call(b, k) && same(a[k], b[k]))
  }
  class AssertionError extends Error { constructor(m) { super(m); this.name = 'AssertionError' } }
  const dig = (v, path) => path.replace(/\[(\w+)\]/g, '.$1').split('.').filter(Boolean).reduce((o, k) => (o == null ? undefined : o[k]), v)
  function expect(value, message) {
    const chain = (v, no, deep, nested, wantsLength) => {
      const check = (ok, text, notText) => { if (ok === no) throw new AssertionError(`${message ? `${message}: ` : ''}expected ${short(v)} ${no ? notText || text.replace(/^to /, 'to not ') : text}`); return self_ }
      const eq = (a, b) => (deep ? same(a, b) : Object.is(a, b) || a === b), size = () => (wantsLength ? v.length ?? v.size : v)
      const number = (word, test) => n => check(test(size(), n), `to ${wantsLength ? 'have a length' : 'be'} ${word} ${short(n)}`)
      const has = x => (typeof v === 'string' ? v.includes(x) : Array.isArray(v) ? v.some(i => eq(i, x)) : v instanceof Set || v instanceof Map ? v.has(x) : v && typeof v === 'object' && typeof x === 'object' ? Object.keys(x).every(k => eq(v[k], x[k])) : false)
      const property = (...a) => {
        const [name, want] = a, there = v != null && (nested ? dig(v, String(name)) !== undefined : name in Object(v)), got = v == null ? undefined : nested ? dig(v, String(name)) : v[name]
        check(there && (a.length < 2 || eq(got, want)), `to have property '${name}'${a.length > 1 ? ` of ${short(want)}, but got ${short(got)}` : ''}`)
        return a.length > 1 || no ? self_ : chain(got, no, deep, nested)
      }
      const include = x => check(has(x), `to include ${short(x)}`)
      const kind = t => check(typeOf(v) === String(t).toLowerCase(), `to be ${/^[aeiou]/.test(t) ? 'an' : 'a'} ${t}`)
      const equal = x => check(deep ? same(v, x) : v === x, `to ${deep ? 'deeply ' : ''}equal ${short(x)}`), eql = x => check(same(v, x), `to deeply equal ${short(x)}`)
      const above = number('above', (a, b) => a > b), least = number('at least', (a, b) => a >= b), below = number('below', (a, b) => a < b), most = number('at most', (a, b) => a <= b)
      const within = (a, b) => check(size() >= a && size() <= b, `to be within ${a}..${b}`)
      const lengthOf = n => check((v?.length ?? v?.size) === n, `to have a length of ${n}, but it has ${v?.length ?? v?.size}`)
      const keys = (...k) => { const want = k.flat().map(String), got = Object.keys(v ?? {}); return check(want.every(x => got.includes(x)) && want.length === got.length, `to have the keys ${want.join(', ')}`) }
      const members = list => check(Array.isArray(v) && v.length === list.length && list.every(x => v.some(i => eq(i, x))), `to have the members ${short(list)}`)
      const throws = want => { let e = null; try { v() } catch (x) { e = x } return check(!!e && (want === undefined || (typeof want === 'function' ? e instanceof want : want instanceof RegExp ? want.test(e.message) : String(e.message).includes(want))), 'to throw') }
      const lengthWord = Object.assign(n => lengthOf(n), {})
      const self_ = {}
      const get = (names, f) => { for (const n of names.split(' ')) Object.defineProperty(self_, n, { get: f, enumerable: true }) }
      const put = (names, f) => { for (const n of names.split(' ')) self_[n] = f }
      get('to be been is that which and has have with at of same but does still also', () => self_)
      get('not', () => chain(v, !no, deep, nested, wantsLength)); get('deep', () => chain(v, no, true, nested, wantsLength)); get('nested', () => chain(v, no, deep, true, wantsLength)); get('own any all', () => self_)
      get('length', () => new Proxy(lengthWord, { get: (_, k) => chain(v, no, deep, nested, true)[k] }))
      get('a an', () => new Proxy(kind, { get: (f, k) => (k in self_ ? self_[k] : f[k]) }))
      get('ok', () => check(!!v, 'to be truthy')); get('true', () => check(v === true, 'to be true')); get('false', () => check(v === false, 'to be false')); get('null', () => check(v === null, 'to be null'))
      get('undefined', () => check(v === undefined, 'to be undefined')); get('NaN', () => check(Number.isNaN(v), 'to be NaN')); get('exist', () => check(v != null, 'to exist'))
      get('empty', () => check((v?.length ?? v?.size ?? Object.keys(v ?? {}).length) === 0, 'to be empty'))
      put('equal equals eq', equal); put('eql eqls', eql); put('above gt greaterThan', above); put('least gte', least); put('below lt lessThan', below); put('most lte', most); put('within', within)
      put('property haveOwnProperty ownProperty', property); put('lengthOf', lengthOf); put('include includes contain contains', include); put('match matches', re => check(re.test(v), `to match ${re}`)); put('string', x => check(String(v).includes(x), `to contain ${short(x)}`))
      put('keys key', keys); put('members', members); put('oneOf', list => check(list.some(x => eq(v, x)), `to be one of ${short(list)}`)); put('throw throws', throws); put('satisfy', f => check(!!f(v), 'to satisfy the function'))
      put('closeTo approximately', (n, d) => check(Math.abs(v - n) <= d, `to be close to ${n} ± ${d}`)); put('instanceof instanceOf', C => check(v instanceof C, `to be an instance of ${C.name}`))
      return self_
    }
    return chain(value, false, false, false)
  }
  expect.fail = m => { throw new AssertionError(m || 'expect.fail()') }

  /* ── pm ── */
  const headerList = list => ({
    get: n => list.find(([k]) => k.toLowerCase() === String(n).toLowerCase())?.[1], has: n => list.some(([k]) => k.toLowerCase() === String(n).toLowerCase()),
    add: h => { list.push([String(h.key), String(h.value ?? '')]) }, upsert: h => { const at = list.findIndex(([k]) => k.toLowerCase() === String(h.key).toLowerCase()); if (at < 0) list.push([String(h.key), String(h.value ?? '')]); else list[at] = [list[at][0], String(h.value ?? '')] },
    remove: n => { for (let i = list.length - 1; i >= 0; i--) if (list[i][0].toLowerCase() === String(n).toLowerCase()) list.splice(i, 1) },
    each: f => list.forEach(([key, value]) => f({ key, value })), all: () => list.map(([key, value]) => ({ key, value })), toObject: () => Object.fromEntries(list), count: () => list.length,
  })
  function responseOf(a) {
    const headers = headerList(a.headers), text = () => a.text ?? '', json = () => { try { return JSON.parse(text()) } catch (e) { throw new Error(`The answer isn’t JSON: ${e.message}`) } }
    const r = { code: a.status, status: a.statusText, headers, responseTime: a.ms, responseSize: a.size, text, json, reason: () => a.statusText }
    const to = no => {
      const check = (ok, text) => { if (ok === no) throw new AssertionError(`expected the answer ${no ? 'not ' : ''}${text}`) }, is = {}, have = {}
      const flag = (n, ok, text) => Object.defineProperty(is, n, { get: () => check(ok(), text) })
      flag('ok', () => a.status === 200, `to be 200, but it is ${a.status}`); flag('success', () => a.status >= 200 && a.status < 300, `to succeed, but it is ${a.status}`); flag('redirection', () => a.status >= 300 && a.status < 400, `to redirect, but it is ${a.status}`)
      flag('clientError', () => a.status >= 400 && a.status < 500, `to be a 4xx, but it is ${a.status}`); flag('serverError', () => a.status >= 500, `to be a 5xx, but it is ${a.status}`); flag('error', () => a.status >= 400, `to be an error, but it is ${a.status}`)
      for (const [n, c] of Object.entries({ accepted: 202, badRequest: 400, unauthorized: 401, forbidden: 403, notFound: 404, rateLimited: 429 })) flag(n, () => a.status === c, `to be ${c}, but it is ${a.status}`)
      flag('json', () => { try { json(); return true } catch { return false } }, 'to be JSON'); flag('withBody', () => !!text(), 'to have a body')
      have.status = s => check(typeof s === 'number' ? a.status === s : a.statusText === s, `to have status ${typeof s === 'number' ? s : `'${s}'`}, but it has ${a.status} ${a.statusText}`)
      have.header = (n, v) => check(headers.has(n) && (v === undefined || headers.get(n) === v), `to have the header ${n}${v === undefined ? '' : ` with ${short(v)}, but it has ${short(headers.get(n))}`}`)
      have.body = b => check(b === undefined ? !!text() : b instanceof RegExp ? b.test(text()) : text() === b, 'to have that body')
      have.jsonBody = (p, v) => { const got = p === undefined ? json() : typeof p === 'object' ? json() : dig(json(), p); check(typeof p === 'object' ? same(got, p) : v === undefined ? got !== undefined : same(got, v), `to have ${typeof p === 'string' ? `'${p}'` : 'that JSON'} in its body`) }
      return { be: is, have, ...(no ? {} : { not: to(true) }) }
    }
    r.to = to(false)
    return r
  }

  async function run({ code, about, vars, request, response, cookies }) {
    const tests = [], changes = [], waiting = new Set(), asked = new Map(), local = {}
    let next, serial = 0
    const hold = p => { waiting.add(p); const done = () => waiting.delete(p); p.then(done, done); return p }
    const log = level => (...a) => { if (level === 'log' || a.length) say({ type: 'log', level, text: a.map(show).join(' ').slice(0, 20000) }) }
    const console = { log: log('log'), info: log('log'), debug: log('log'), warn: log('warn'), error: log('error') }
    const timer = self.setTimeout.bind(self), setTimeout = (f, ms, ...a) => { hold(new Promise((ok, no) => timer(() => { try { ok(f(...a)) } catch (e) { no(e) } }, ms))).catch(fail) }
    let broke = null
    const fail = e => { broke = broke || e }
    const scope = (name, all, label) => {
      const list = { ...all }
      return {
        name: label, get: k => list[k], has: k => k in list, toObject: () => ({ ...list }), set: (k, v) => { const t = typeof v === 'string' ? v : show(v); list[k] = t; changes.push({ scope: name, name: String(k), value: t }) },
        unset: k => { delete list[k]; changes.push({ scope: name, name: String(k), value: null }) }, clear: () => { for (const k of Object.keys(list)) { delete list[k]; changes.push({ scope: name, name: k, value: null }) } }, replaceIn: t => replaceIn(t),
      }
    }
    const environment = scope('environment', vars.environment, vars.environmentName), globals = scope('globals', vars.globals), collectionVariables = scope('collection', vars.collection), data = vars.data || {}
    const lookup = k => [local, data, environment.toObject(), collectionVariables.toObject(), globals.toObject()].find(l => k in l)?.[k]
    const made = { $guid: () => crypto.randomUUID(), $timestamp: () => String(Math.floor(Date.now() / 1000)), $isoTimestamp: () => new Date().toISOString(), $randomInt: () => String(Math.floor(Math.random() * 1001)) }
    const replaceIn = (t, depth = 0) => String(t).replace(/\{\{\s*(\$?[\w.-]+)\s*\}\}/g, (all, k) => { const v = lookup(k); return v !== undefined && depth < 6 ? replaceIn(v, depth + 1) : made[k] ? made[k]() : all })
    const send = (what, done) => {
      const id = ++serial, q = typeof what === 'string' ? { url: what } : what, h = q.header ?? q.headers ?? []
      const list = Array.isArray(h) ? h.map(x => (typeof x === 'string' ? x.split(/:\s*(.*)/s).slice(0, 2) : [x.key, String(x.value)])) : typeof h === 'string' ? h.split('\n').filter(Boolean).map(l => l.split(/:\s*(.*)/s).slice(0, 2)) : Object.entries(h).map(([k, v]) => [k, String(v)])
      const b = q.body, form = b && b.mode === 'urlencoded' && b.urlencoded, body = b == null ? undefined : typeof b === 'string' ? b : form ? new URLSearchParams(Array.isArray(form) ? form.map(p => [p.key, String(p.value)]) : form).toString() : typeof b.raw === 'string' ? b.raw : JSON.stringify(b.mode === 'graphql' ? b.graphql : b)
      if (form && !list.some(([k]) => /^content-type$/i.test(k))) list.push(['Content-Type', 'application/x-www-form-urlencoded'])
      const p = hold(new Promise((ok, no) => { asked.set(id, { ok, no }); say({ type: 'send', id, request: { method: String(q.method || 'GET').toUpperCase(), url: replaceIn(typeof q.url === 'object' ? q.url.raw ?? q.url : q.url), headers: list.map(([k, v]) => [k, replaceIn(v)]), ...(body === undefined ? {} : { body: replaceIn(body) }) } }) }).then(responseOf))
      if (done) { hold(p.then(r => done(null, r), e => done(e)).catch(fail)); return undefined }
      return p
    }
    self.onmessage = e => { const { id, answer, error } = e.data; const w = asked.get(id); asked.delete(id); if (w) error ? w.no(new Error(error)) : w.ok(answer) }
    const test = (name, f) => {
      const t = { name: String(name), ok: true, error: null, skipped: !f }
      tests.push(t)
      const bad = e => { t.ok = false; t.error = e && e.message ? e.message : String(e) }
      try { const p = f && (f.length ? new Promise((ok, no) => f(e => (e ? no(e) : ok()))) : f()); if (p && typeof p.then === 'function') hold(p.then(() => {}, bad)) } catch (e) { bad(e) }
      return pm
    }
    test.skip = name => { tests.push({ name: String(name), ok: true, error: null, skipped: true }) }
    const url = { toString: () => request.url, getPath: () => { try { return new URL(replaceIn(request.url)).pathname } catch { return '' } }, getHost: () => { try { return new URL(replaceIn(request.url)).host } catch { return '' } }, getQueryString: () => request.url.split('#')[0].split('?')[1] || '', update: u => { request.url = String(u) } }
    const asks = { method: request.method, headers: headerList(request.headers), body: { get raw() { return request.body }, set raw(v) { request.body = String(v) }, toString: () => request.body, update: b => { request.body = typeof b === 'string' ? b : b.raw ?? show(b) } } }
    Object.defineProperty(asks, 'url', { get: () => url, set: u => { request.url = String(u) }, enumerable: true })
    const skip = to => { next = to }
    const pm = {
      test, expect, environment, globals, collectionVariables, sendRequest: send, request: asks, info: about, execution: { setNextRequest: skip, skipRequest: () => { throw Object.assign(new Error('skipped'), { skip: true }) } },
      variables: { get: lookup, has: k => lookup(k) !== undefined, set: (k, v) => { local[k] = typeof v === 'string' ? v : show(v) }, unset: k => { delete local[k] }, replaceIn, toObject: () => ({ ...globals.toObject(), ...collectionVariables.toObject(), ...environment.toObject(), ...data, ...local }) },
      iterationData: { get: k => data[k], has: k => k in data, toObject: () => ({ ...data }) }, cookies: { get: n => cookies[n], has: n => n in cookies, toObject: () => ({ ...cookies }) },
      ...(response ? { response: responseOf(response) } : {}),
    }
    Object.assign(local, vars.local)
    const postman = { setEnvironmentVariable: environment.set, getEnvironmentVariable: environment.get, clearEnvironmentVariable: environment.unset, setGlobalVariable: globals.set, getGlobalVariable: globals.get, clearGlobalVariable: globals.unset, setNextRequest: skip }
    const old = {}, need = n => { throw new Error(`require('${n}') isn’t available here. pm, expect, atob and crypto.subtle are.`) }
    let skipped = false, error = null
    try {
      const f = Object.getPrototypeOf(async function () {}).constructor
      await new f('pm', 'postman', 'tests', 'console', 'setTimeout', 'require', 'expect', 'responseBody', 'responseCode', code)(pm, postman, old, console, setTimeout, need, expect, response ? response.text ?? '' : undefined, response ? { code: response.status, name: response.statusText } : undefined)
      while (waiting.size) await Promise.allSettled([...waiting])
      if (broke) throw broke
    } catch (e) { if (e && e.skip) skipped = true; else error = show(e) }
    for (const [name, ok] of Object.entries(old)) tests.push({ name, ok: !!ok, error: ok ? null : 'It is false.', skipped: false })
    say({ type: 'done', tests, changes, local, next, skipped, error, request: { url: request.url, headers: request.headers, body: request.body } })
  }
  self.onmessage = e => { run(e.data).catch(x => say({ type: 'done', tests: [], changes: [], local: {}, error: show(x), request: e.data.request })) }
})()
