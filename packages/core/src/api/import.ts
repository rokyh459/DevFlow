import YAML from 'yaml'
import { REQUEST_METHOD } from '../model/schemas'
import type { ApiDoc, ApiParam, ApiSchema, Ref, Verb } from './import/openapi'
import { pathsOf } from './params'
import { blankRequest, type RequestDraft } from './request'

/** Splits a command as a shell does: quotes, backslashes, lines that go on. */
function words(text: string): string[] {
  const out: string[] = []
  let word: string | null = null
  // Copied for Windows: ^ is its backslash.
  const s = (/\^\r?\n/.test(text) ? text.replace(/\^\r?\n/g, ' ').replace(/\^(.)/g, '$1') : text).replace(/\\\r?\n/g, ' ')
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if (/\s/.test(c)) { if (word !== null) out.push(word); word = null; continue }
    word ??= ''
    if (c === "'" || (c === '$' && s[i + 1] === "'")) {
      const ansi = c === '$'
      if (ansi) i++
      for (i++; i < s.length && s[i] !== "'"; i++) {
        if (ansi && s[i] === '\\') {
          const n = s[++i], hex = /^(?:u([\da-f]{4})|x([\da-f]{2}))/i.exec(s.slice(i, i + 5))
          if (hex) { word += String.fromCharCode(parseInt(hex[1] ?? hex[2], 16)); i += hex[0].length - 1 } else word += ({ n: '\n', r: '\r', t: '\t' } as Record<string, string>)[n] ?? n
        } else word += s[i]
      }
    } else if (c === '"') {
      for (i++; i < s.length && s[i] !== '"'; i++) word += s[i] === '\\' && /["\\$`]/.test(s[i + 1] ?? '') ? s[++i] : s[i]
    } else if (c === '\\') word += s[++i] ?? ''
    else word += c
  }
  if (word !== null) out.push(word)
  return out
}

const WITH_VALUE = /^(-[XHduAbeoTFmxwcKEyYzCQPrDU]|--(request|header|data|data-raw|data-binary|data-ascii|data-urlencode|json|user|user-agent|cookie|referer|url|output|form|form-string|max-time|connect-timeout|proxy|write-out|cookie-jar|config|cert|key|cacert|resolve|retry|upload-file|range))$/
type Pairs = RequestDraft['headers']
const pair = (name: string, value: string) => ({ name, value, on: true })
const titleOf = (method: string, url: string) => { const path = /^(?:[a-z][a-z\d+.-]*:\/\/)?[^/?#]*([^?#]*)/i.exec(url)?.[1]; return `${method} ${path && path !== '/' ? path : url}`.slice(0, 120) }

/** A `curl` command, as DevTools and API docs give it. Null when it isn't one. */
export function fromCurl(text: string): RequestDraft | null {
  const args = words(text.trim().replace(/^\$\s+/, ''))
  if (!/(^|\/)curl(\.exe)?$/.test(args.shift() ?? '')) return null
  const r = blankRequest(), headers: Pairs = [], data: string[] = [], form: Pairs = []
  let method = '', url = '', get = false, json = false, digest = false
  for (let i = 0; i < args.length; i++) {
    let a = args[i], v: string | undefined
    if (!a.startsWith('-') || a === '-') { url ||= a; continue }
    // -XPOST and --request=POST
    const glued = /^(-[XHduAbeF])(.+)$/s.exec(a), long = /^(--[\w-]+)=(.*)$/s.exec(a)
    if (glued) [, a, v] = glued; else if (long) [, a, v] = long; else if (WITH_VALUE.test(a)) v = args[++i] ?? ''
    if (a === '-X' || a === '--request') method = v!.toUpperCase()
    else if (a === '-H' || a === '--header') { const at = v!.indexOf(':'); if (at > 0) headers.push(pair(v!.slice(0, at).trim(), v!.slice(at + 1).trim())) }
    else if (/^(-d|--data|--data-raw|--data-binary|--data-ascii)$/.test(a)) data.push(v!)
    else if (a === '--data-urlencode') { const at = v!.indexOf('='); data.push(at < 0 ? encodeURIComponent(v!) : `${v!.slice(0, at)}${at ? '=' : ''}${encodeURIComponent(v!.slice(at + 1))}`) }
    else if (a === '--json') { data.push(v!); json = true }
    else if (a === '-F' || a === '--form' || a === '--form-string') { const at = v!.indexOf('='); if (at > 0) form.push(pair(v!.slice(0, at), v!.slice(at + 1))) }
    else if (a === '-u' || a === '--user') { const at = v!.indexOf(':'); r.auth = { kind: 'basic', user: at < 0 ? v! : v!.slice(0, at), secret: at < 0 ? '' : v!.slice(at + 1) } }
    else if (a === '-A' || a === '--user-agent') headers.push(pair('User-Agent', v!))
    else if (a === '-e' || a === '--referer') headers.push(pair('Referer', v!))
    else if (a === '-b' || a === '--cookie') headers.push(pair('Cookie', v!))
    else if (a === '--url') url = v!
    else if (a === '--digest') digest = true
    else if (a === '-k' || a === '--insecure') r.settings = { ...r.settings, verify: false }
    else if (a === '-m' || a === '--max-time') r.settings = { ...r.settings, timeout: Math.min(600, Math.max(1, Math.round(Number(v)) || 30)) }
    else if (a === '-G' || a === '--get') get = true
    else if (a === '-I' || a === '--head') method ||= 'HEAD'
  }
  if (!url) return null
  if (get && data.length) { url += `${url.includes('?') ? '&' : '?'}${data.join('&')}`; data.length = 0 }
  const type = headers.find(h => /^content-type$/i.test(h.name))?.value ?? ''
  if (digest && r.auth.kind === 'basic') r.auth = { ...r.auth, kind: 'digest' }
  // A file it names is on another disk: its field stays, for one to be chosen.
  if (form.length) { r.bodyKind = 'multipart'; r.form = form.map(p => (/^[@<]/.test(p.value) ? { ...p, value: '' } : p)) }
  else if (data.length) {
    const body = data.join('&')
    if (json || /json/i.test(type) || (!type && /^\s*[[{]/.test(body))) { r.bodyKind = 'json'; r.body = pretty(body) }
    else if (!type || /urlencoded/i.test(type)) { r.bodyKind = 'form'; r.form = [...new URLSearchParams(body)].map(([k, v]) => pair(k, v)) }
    else { r.bodyKind = /xml/i.test(type) ? 'xml' : 'text'; r.body = body }
  }
  const bearer = headers.findIndex(h => /^authorization$/i.test(h.name) && /^bearer\s+\S/i.test(h.value))
  if (bearer >= 0 && r.auth.kind === 'none') r.auth = { kind: 'bearer', user: '', secret: headers.splice(bearer, 1)[0].value.replace(/^bearer\s+/i, '') }
  method ||= data.length || form.length ? 'POST' : 'GET'
  r.method = (REQUEST_METHOD as readonly string[]).includes(method) ? method as RequestDraft['method'] : 'GET'
  return { ...r, url, headers, title: titleOf(r.method, url) }
}
const pretty = (text: string) => { try { return JSON.stringify(JSON.parse(text), null, 2) } catch { return text } }

/* ── OpenAPI ── */

const MAX = 500
/** An OpenAPI 3 or Swagger 2 file, JSON or YAML, as requests. Its server becomes `{{base_url}}`. Throws in plain words. */
export function fromOpenApi(text: string): { name: string; baseUrl: string; /** `tag`: the folder the file puts it in, or ''. */ requests: (RequestDraft & { tag: string })[]; more: number } {
  let doc: ApiDoc
  try { doc = /^\s*\{/.test(text) ? JSON.parse(text) : YAML.parse(text) } catch { throw new Error('This isn’t readable JSON or YAML.') }
  if (!doc || typeof doc !== 'object' || !(doc.openapi || doc.swagger) || typeof doc.paths !== 'object') throw new Error('This isn’t an OpenAPI file: it has no “openapi” version or no paths.')
  const at = (ref: string) => ref.replace(/^#\//, '').split('/').reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k.replace(/~1/g, '/').replace(/~0/g, '~')], doc)
  const real = <T extends Ref>(v: T | undefined, depth = 0): T => (v?.$ref && typeof v.$ref === 'string' && depth < 10 ? real(at(v.$ref) as T, depth + 1) : v ?? {} as T)
  const sample = (schema: ApiSchema | undefined, depth = 0): unknown => {
    const s = real(schema)
    if (s.example !== undefined) return s.example
    if (s.default !== undefined) return s.default
    if (Array.isArray(s.enum)) return s.enum[0]
    if (depth > 5) return null
    if (Array.isArray(s.allOf)) return Object.assign({}, ...s.allOf.map(p => sample(p, depth + 1)))
    const either = s.oneOf ?? s.anyOf
    if (either) return sample(either[0], depth + 1)
    const type = Array.isArray(s.type) ? s.type.find(t => t !== 'null') : s.type
    if (type === 'object' || s.properties) return Object.fromEntries(Object.entries(s.properties ?? {}).filter(([, p]) => !real(p).readOnly).map(([k, p]) => [k, sample(p, depth + 1)]))
    if (type === 'array') return [sample(s.items, depth + 1)]
    return type === 'integer' || type === 'number' ? 0 : type === 'boolean' ? false : s.format === 'date-time' ? '2026-01-01T00:00:00Z' : s.format === 'date' ? '2026-01-01' : ''
  }
  const server = doc.servers?.[0], vars = server?.variables ?? {}
  const baseUrl = (doc.swagger ? (doc.host ? `${doc.schemes?.includes('https') || !doc.schemes ? 'https' : doc.schemes[0]}://${doc.host}` : '') + (doc.basePath ?? '') : String(server?.url ?? '').replace(/\{(\w+)\}/g, (_, n) => vars[n]?.default ?? '')).replace(/\/$/, '')
  const schemes = doc.components?.securitySchemes ?? doc.securityDefinitions ?? {}
  const requests: (RequestDraft & { tag: string })[] = []
  let more = 0
  for (const [path, raw] of Object.entries(doc.paths)) {
    const item = real(raw)
    for (const method of REQUEST_METHOD) {
      const op = item[method.toLowerCase() as Verb]
      if (!op || typeof op !== 'object') continue
      if (requests.length >= MAX) { more++; continue }
      const r = blankRequest(), params = new Map<string, ApiParam>()
      for (const p of [...(item.parameters ?? []), ...(op.parameters ?? [])].map(p => real(p))) params.set(`${p.in}:${p.name}`, p)
      const all = [...params.values()], value = (p: ApiParam) => { const v = p.example ?? sample(p.schema ?? p); return v == null || typeof v === 'object' ? '' : String(v) }
      const query = all.filter(p => p.in === 'query' && p.required).map(p => `${encodeURIComponent(p.name)}=${encodeURIComponent(value(p))}`).join('&')
      // A part of the path is filled in in the request's own table; one that isn't a whole part is a variable.
      r.url = `{{base_url}}${path.replace(/\/\{([^}]+)\}(?=\/|$)/g, (_, n: string) => `/:${n.replace(/[^\w-]/g, '_').replace(/^(?=[\d-])/, '_')}`).replace(/\{([^}]+)\}/g, (_, n: string) => `{{${n.replace(/[^\w.-]/g, '_')}}}`)}${query ? `?${query}` : ''}`
      r.method = method
      r.title = String(op.summary || op.operationId || `${method} ${path}`).trim().slice(0, 200)
      r.paths = pathsOf(r.url, all.filter(p => p.in === 'path').map(p => pair(p.name.replace(/[^\w-]/g, '_'), value(p))))
      r.headers = all.filter(p => p.in === 'header' && !/^(accept|content-type|authorization)$/i.test(p.name)).map(p => ({ ...pair(p.name, value(p)), on: !!p.required }))
      const content = real(op.requestBody).content ?? {}, type = Object.keys(content).find(t => /json/i.test(t)) ?? Object.keys(content)[0]
      const body = all.find(p => p.in === 'body')?.schema ?? (type ? content[type].schema : undefined)
      const example = type ? content[type].example ?? Object.values(content[type].examples ?? {})[0]?.value : undefined
      if (type && /form/i.test(type) && !/json/i.test(type)) { r.bodyKind = /multipart/i.test(type) ? 'multipart' : 'form'; r.form = Object.entries((sample(body) ?? {}) as Record<string, unknown>).map(([k, v]) => pair(k, v == null || typeof v === 'object' ? '' : String(v))) }
      else if (all.some(p => p.in === 'formData')) { r.bodyKind = 'form'; r.form = all.filter(p => p.in === 'formData').map(p => pair(p.name, value(p))) }
      else if (body || example !== undefined) { r.bodyKind = 'json'; r.body = JSON.stringify(example ?? sample(body), null, 2) }
      const need = Object.keys((op.security ?? doc.security ?? [])[0] ?? {})[0], scheme = need ? real(schemes[need]) : undefined
      if (scheme && (/^bearer$/i.test(scheme.scheme ?? '') || /oauth2|openIdConnect/.test(scheme.type))) r.auth = { kind: 'bearer', user: '', secret: '{{token}}' }
      else if (scheme && (/^basic$/i.test(scheme.scheme ?? '') || scheme.type === 'basic')) r.auth = { kind: 'basic', user: '{{user}}', secret: '{{password}}' }
      else if (scheme?.type === 'apiKey' && scheme.in !== 'cookie') r.auth = { kind: 'apikey', user: scheme.name ?? '', secret: '{{api_key}}', more: { in: scheme.in ?? '' } }
      requests.push({ ...r, tag: String(op.tags?.[0] ?? '').slice(0, 200) })
    }
  }
  if (!requests.length) throw new Error('This file has no requests in it.')
  return { name: String(doc.info?.title ?? 'API').slice(0, 80), baseUrl, requests, more }
}
