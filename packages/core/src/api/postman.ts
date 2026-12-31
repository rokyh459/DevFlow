import type { Collection } from '../model/schemas'
import { newEnvironment, type Environment } from './client'
import { paramsOf, type Pair } from './params'
import { blankRequest, type Auth, type RequestDraft } from './request'
import type { PostmanAuth, PostmanBody, PostmanEnvironment, PostmanFile, PostmanItem, PostmanPair, PostmanRequest, PostmanUrl } from './postman/file'
import type { Variable } from './variables'

/** Postman's files: collections (2.0 and 2.1) both ways, and environments. */
export interface FolderDraft extends Pick<Collection, 'title' | 'about' | 'auth' | 'vars' | 'pre' | 'post'> {
  /** Its place among the folders and requests beside it. */
  order?: number; folders: FolderDraft[]; requests: (RequestDraft & { order?: number })[]
}
export const blankFolder = (title: string): FolderDraft => ({ title, about: '', auth: { kind: 'inherit', user: '', secret: '' }, vars: [], pre: '', post: '', folders: [], requests: [] })
export const countRequests = (f: FolderDraft): number => f.requests.length + f.folders.reduce((n, x) => n + countRequests(x), 0)

const text = (v: unknown): string => (typeof v === 'string' ? v : v == null ? '' : typeof v === 'object' ? String((v as { content?: unknown }).content ?? '') : String(v))
const pairs = (list: string | PostmanPair[] | null | undefined): Pair[] => (Array.isArray(list) ? list : []).filter(p => p && p.key != null).map(p => ({ name: String(p.key), value: text(p.value), on: !p.disabled, ...(text(p.description) ? { note: text(p.description) } : {}) }))
const scripts = (item: PostmanItem, when: string) => (Array.isArray(item.event) ? item.event : []).filter(e => e.listen === when && !e.disabled).map(e => (Array.isArray(e.script?.exec) ? e.script.exec.join('\n') : text(e.script?.exec))).filter(Boolean).join('\n')

const KINDS: Record<string, Auth['kind']> = { noauth: 'none', bearer: 'bearer', basic: 'basic', apikey: 'apikey', oauth2: 'oauth2', jwt: 'jwt', digest: 'digest', awsv4: 'aws' }
function authFrom(a: PostmanAuth | null | undefined, left: Set<string>): Auth {
  if (!a) return { kind: 'inherit', user: '', secret: '' }
  const kind = KINDS[a.type]
  if (!kind) { left.add(`${a.type} sign-ins`); return { kind: 'none', user: '', secret: '' } }
  // 2.1 has a list of keys and values, 2.0 an object.
  const own = a[a.type] as PostmanPair[] | Record<string, unknown> | undefined
  const v: Record<string, unknown> = Array.isArray(own) ? Object.fromEntries(own.map(x => [x.key, x.value])) : own ?? {}, t = (k: string) => text(v[k])
  switch (kind) {
    case 'bearer': return { kind, user: '', secret: t('token') }
    case 'basic': case 'digest': return { kind, user: t('username'), secret: t('password') }
    case 'apikey': return { kind, user: t('key'), secret: t('value'), more: { in: t('in') === 'query' ? 'query' : 'header' } }
    case 'jwt': return { kind, user: '', secret: t('secret') || t('privateKey'), more: { alg: t('algorithm') || 'HS256', payload: typeof v.payload === 'object' ? JSON.stringify(v.payload, null, 2) : t('payload') } }
    case 'aws': return { kind, user: t('accessKey'), secret: t('secretKey'), more: { region: t('region'), service: t('service'), session: t('sessionToken') } }
    case 'oauth2': {
      if (!t('accessTokenUrl') && t('accessToken')) return { kind: 'bearer', user: '', secret: t('accessToken') }
      const grant = /password/.test(t('grant_type')) ? 'password' : /client/.test(t('grant_type')) ? 'client_credentials' : 'authorization_code'
      return { kind, user: t('clientId'), secret: t('clientSecret'), more: { grant, tokenUrl: t('accessTokenUrl'), authUrl: t('authUrl'), scope: t('scope'), username: t('username'), password: t('password'), as: t('client_authentication') === 'header' ? 'basic' : 'body' } }
    }
    default: return { kind, user: '', secret: '' }
  }
}
const urlFrom = (u?: string | PostmanUrl): string => {
  if (typeof u === 'string') return u
  if (!u) return ''
  if (u.raw) return String(u.raw)
  const host = Array.isArray(u.host) ? u.host.join('.') : text(u.host), path = Array.isArray(u.path) ? u.path.map(p => (typeof p === 'string' ? p : p?.value ?? '')).join('/') : text(u.path)
  return `${u.protocol ? `${u.protocol}://` : ''}${host}${u.port ? `:${u.port}` : ''}${path ? `/${path.replace(/^\//, '')}` : ''}`
}

function requestFrom(item: PostmanItem, left: Set<string>): RequestDraft {
  const q: PostmanRequest = typeof item.request === 'string' ? { url: item.request } : item.request ?? {}, r = blankRequest(null, 'x')
  r.collectionId = null
  r.title = String(item.name || 'Request').slice(0, 200); r.about = text(q.description)
  const method = String(q.method || 'GET').toUpperCase()
  if (['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'].includes(method)) r.method = method as RequestDraft['method']; else left.add(`the method ${method}`)
  r.url = urlFrom(q.url)
  const address = typeof q.url === 'object' ? q.url : undefined, query = pairs(address?.query)
  r.params = paramsOf(r.url, query)
  r.paths = pairs(address?.variable)
  r.headers = typeof q.header === 'string' ? q.header.split('\n').filter(Boolean).map(l => { const at = l.indexOf(':'); return { name: l.slice(0, at).trim(), value: l.slice(at + 1).trim(), on: true } }) : pairs(q.header)
  r.auth = authFrom(q.auth, left)
  const b: PostmanBody = q.body ?? {}
  if (b.mode === 'raw' && b.raw) { const l = b.options?.raw?.language, type = r.headers.find(h => /^content-type$/i.test(h.name))?.value ?? ''; r.body = text(b.raw); r.bodyKind = l === 'json' || l === 'xml' || l === 'html' ? l : /json/i.test(type) || (!l && /^\s*[[{]/.test(r.body)) ? 'json' : /xml/i.test(type) ? 'xml' : 'text' }
  else if (b.mode === 'urlencoded') { r.bodyKind = 'form'; r.form = pairs(b.urlencoded) }
  else if (b.mode === 'formdata') { r.bodyKind = 'multipart'; r.form = pairs(b.formdata); if ((b.formdata ?? []).some(p => p.type === 'file')) left.add('files to send (choose them again)') }
  else if (b.mode === 'graphql') { r.bodyKind = 'graphql'; r.body = text(b.graphql?.query); r.graphql = typeof b.graphql?.variables === 'object' ? JSON.stringify(b.graphql.variables, null, 2) : text(b.graphql?.variables) }
  else if (b.mode === 'file') { r.bodyKind = 'file'; left.add('files to send (choose them again)') }
  const p: NonNullable<PostmanItem['protocolProfileBehavior']> = item.protocolProfileBehavior ?? {}
  r.settings = { ...r.settings, follow: p.followRedirects !== false, verify: p.strictSSL !== false, cookies: p.disableCookies !== true }
  r.pre = scripts(item, 'prerequest'); r.post = scripts(item, 'test')
  r.examples = (Array.isArray(item.response) ? item.response : []).slice(0, 20).map(x => ({ name: String(x.name || 'Example').slice(0, 200), status: Number(x.code) || 200, type: pairs(x.header).find(h => /^content-type$/i.test(h.name))?.value ?? '', body: text(x.body).slice(0, 100_000) }))
  return r
}

export const isPostman = (doc: PostmanFile) => Array.isArray(doc?.item) && !!doc.info || (Array.isArray(doc?.collection?.item))
export const isEnvironment = (doc: PostmanFile | PostmanEnvironment): doc is PostmanEnvironment => Array.isArray(doc?.values) && (typeof doc.name === 'string') && !('item' in doc && doc.item)
/** `left`: what couldn't be taken over, in words. */
export function fromPostman(doc: PostmanFile): { folder: FolderDraft; left: string[] } {
  const c: PostmanItem = doc.collection ?? doc, left = new Set<string>()
  const walk = (item: PostmanItem, title: string): FolderDraft => { const inside: PostmanItem[] = Array.isArray(item.item) ? item.item : [], order = (x: PostmanItem) => inside.indexOf(x) + 1; return ({
    title: title.slice(0, 200) || 'Folder', about: text(item.description ?? item.info?.description), auth: authFrom(item.auth, left), pre: scripts(item, 'prerequest'), post: scripts(item, 'test'),
    vars: (Array.isArray(item.variable) ? item.variable : []).filter(v => v.key ?? v.id).map(v => ({ name: String(v.key ?? v.id), value: text(v.value) })),
    folders: inside.filter(x => Array.isArray(x.item)).map(x => ({ ...walk(x, String(x.name ?? '')), order: order(x) })), requests: inside.filter(x => !Array.isArray(x.item) && x.request).map(x => ({ ...requestFrom(x, left), order: order(x) })),
  }) }
  return { folder: walk(c, String(c.info?.name ?? 'Collection')), left: [...left] }
}
export const fromPostmanEnvironment = (doc: PostmanEnvironment): Environment => newEnvironment(String(doc.name).slice(0, 80) || 'Environment', doc.values.filter(v => v.key && v.enabled !== false).map((v): Variable => ({ name: String(v.key), value: text(v.value), ...(v.type === 'secret' ? { secret: true } : {}) })))

/* ── To Postman ── */

const list = (o: Record<string, string | undefined>) => Object.entries(o).filter(([, v]) => v !== undefined).map(([key, value]) => ({ key, value, type: 'string' }))
function authTo(a: Auth): PostmanAuth | undefined {
  const m = a.more ?? {}
  switch (a.kind) {
    case 'inherit': return undefined
    case 'none': return { type: 'noauth' }
    case 'bearer': return { type: 'bearer', bearer: list({ token: a.secret }) }
    case 'basic': case 'digest': return { type: a.kind, [a.kind]: list({ username: a.user, password: a.secret }) }
    case 'apikey': return { type: 'apikey', apikey: list({ key: a.user, value: a.secret, in: m.in === 'query' ? 'query' : 'header' }) }
    case 'jwt': return { type: 'jwt', jwt: list({ algorithm: m.alg || 'HS256', secret: a.secret, payload: m.payload || '{}' }) }
    case 'aws': return { type: 'awsv4', awsv4: list({ accessKey: a.user, secretKey: a.secret, region: m.region, service: m.service, sessionToken: m.session }) }
    case 'oauth2': return { type: 'oauth2', oauth2: list({ grant_type: m.grant === 'authorization_code' ? 'authorization_code_with_pkce' : m.grant === 'password' ? 'password_credentials' : 'client_credentials', accessTokenUrl: m.tokenUrl, authUrl: m.authUrl, clientId: a.user, clientSecret: a.secret, scope: m.scope, username: m.username, password: m.password, client_authentication: m.as === 'basic' ? 'header' : 'body' }) }
  }
}
const pairTo = (p: Pair) => ({ key: p.name, value: p.value, ...(p.on ? {} : { disabled: true }), ...(p.note ? { description: p.note } : {}) })
const eventsTo = (x: { pre: string; post: string }) => { const e = [['prerequest', x.pre], ['test', x.post]].filter(([, code]) => code.trim()).map(([listen, code]) => ({ listen, script: { type: 'text/javascript', exec: code.split('\n') } })); return e.length ? { event: e } : {} }
function requestTo(r: RequestDraft): PostmanItem {
  const [, protocol, rest = ''] = /^(?:([a-z][a-z\d+.-]*):\/\/)?([^?#]*)/i.exec(r.url) ?? [], [host, ...path] = rest.split('/'), port = /:(\d+)$/.exec(host)?.[1], params = paramsOf(r.url, r.params)
  const lang = r.bodyKind === 'json' || r.bodyKind === 'xml' || r.bodyKind === 'html' ? r.bodyKind : 'text'
  const body = { none: undefined, form: { mode: 'urlencoded', urlencoded: r.form.map(pairTo) }, multipart: { mode: 'formdata', formdata: r.form.map(p => (p.file ? { key: p.name, type: 'file', src: p.file.name, ...(p.on ? {} : { disabled: true }) } : { ...pairTo(p), type: 'text' })) },
    graphql: { mode: 'graphql', graphql: { query: r.body, variables: r.graphql } }, file: { mode: 'file', file: { src: r.file?.name ?? '' } } }[r.bodyKind as 'none'] ?? (r.bodyKind === 'none' ? undefined : { mode: 'raw', raw: r.body, options: { raw: { language: lang } } })
  const s = r.settings, behaviour = { ...(s.follow ? {} : { followRedirects: false }), ...(s.verify ? {} : { strictSSL: false }), ...(s.cookies ? {} : { disableCookies: true }) }, auth = authTo(r.auth)
  return {
    name: r.title, ...eventsTo(r), ...(Object.keys(behaviour).length ? { protocolProfileBehavior: behaviour } : {}),
    request: {
      method: r.method, header: r.headers.filter(h => h.name).map(pairTo), ...(auth ? { auth } : {}), ...(body ? { body } : {}), ...(r.about ? { description: r.about } : {}),
      url: { raw: r.url, ...(protocol ? { protocol } : {}), host: (port ? host.slice(0, -port.length - 1) : host).split('.'), ...(port ? { port } : {}), ...(path.length ? { path } : {}), ...(params.length ? { query: params.filter(p => p.name || p.value).map(pairTo) } : {}), ...(r.paths.length ? { variable: r.paths.map(p => ({ key: p.name, value: p.value })) } : {}) },
    },
    response: r.examples.map(x => ({ name: x.name, code: x.status, header: x.type ? [{ key: 'Content-Type', value: x.type }] : [], body: x.body })),
  }
}
export function toPostman(f: FolderDraft): PostmanItem & { item: PostmanItem[] } {
  const inside = (x: FolderDraft): PostmanItem & { item: PostmanItem[] } => { const auth = authTo(x.auth); return { ...eventsTo(x), ...(auth ? { auth } : {}), ...(x.vars.length ? { variable: x.vars.map(v => ({ key: v.name, value: v.value })) } : {}), item: [...x.folders.map(y => ({ at: y.order ?? 0, json: { name: y.title, ...(y.about ? { description: y.about } : {}), ...inside(y) } })), ...x.requests.map(q => ({ at: q.order ?? 0, json: requestTo(q) }))].sort((a, b) => a.at - b.at).map(i => i.json) } }
  return { info: { name: f.title, ...(f.about ? { description: f.about } : {}), schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json' }, ...inside(f) }
}
/** Secrets are left out unless they are asked for: the file is for others. */
export const toPostmanEnvironment = (e: Pick<Environment, 'name' | 'vars'>, secrets = false): PostmanEnvironment => ({ name: e.name, _postman_variable_scope: 'environment', values: e.vars.map(v => ({ key: v.name, value: v.secret && !secrets ? '' : v.value, type: v.secret ? 'secret' : 'default', enabled: true })) })
