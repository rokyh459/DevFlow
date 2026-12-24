import type { ApiRequest, Collection } from '../model/schemas'
import type { Cookie } from './client'
import type { RequestFile } from './files'
import { fillPaths } from './params'
import { fill, VARIABLE, type Variable } from './variables'

/** What is written in the form. */
export type RequestDraft = Omit<ApiRequest, 'id' | 'createdAt' | 'updatedAt' | 'deletedAt' | 'createdVia' | 'updatedVia' | 'createdBy' | 'updatedBy' | 'via' | 'order'>
export type Auth = ApiRequest['auth']
export const PLAIN_SETTINGS: ApiRequest['settings'] = { timeout: 30, follow: true, verify: true, cookies: true }
export const blankRequest = (projectId: string | null = null, collectionId: string | null = null): RequestDraft => ({
  title: '', about: '', method: 'GET', url: '', params: [], paths: [], headers: [], auth: { kind: collectionId ? 'inherit' : 'none', user: '', secret: '' },
  bodyKind: 'none', body: '', form: [], graphql: '', file: null, settings: PLAIN_SETTINGS, pre: '', post: '', examples: [], group: '', collectionId, projectId,
})
const FIELDS = Object.keys(blankRequest()) as (keyof RequestDraft)[]
/** From a record or an older history: what it doesn't have yet is empty. */
export const draftOf = (r: Partial<RequestDraft>): RequestDraft => { const blank = blankRequest(); return Object.fromEntries(FIELDS.map(k => [k, r[k] ?? blank[k]])) as RequestDraft }

/** A part of a form with files. `data`, in base64, is read just before it goes out. */
export interface WirePart { name: string; value?: string; file?: RequestFile; type?: string }
export interface WireRequest {
  method: string; url: string; headers: [string, string][]; body?: string; parts?: WirePart[]; file?: RequestFile
  timeout?: number; follow?: false; verify?: false; cookies?: Cookie[]; sign?: Record<string, string>
}

/** The folders a request is in, the nearest first. */
export function foldersOf(id: string | null, all: Collection[]): Collection[] {
  const out: Collection[] = []
  for (let at = id; at; ) { const c = all.find(x => x.id === at); if (!c || out.includes(c)) break; out.push(c); at = c.parentId }
  return out
}
/** Its own sign-in, or that of the nearest folder that has one. */
export const authOf = (auth: Auth, folders: Pick<Collection, 'auth'>[]): Auth => (auth.kind !== 'inherit' ? auth : folders.find(f => f.auth.kind !== 'inherit')?.auth ?? { kind: 'none', user: '', secret: '' })

const base64 = (text: string) => btoa(String.fromCharCode(...new TextEncoder().encode(text)))
export const BODY_TYPE: Record<RequestDraft['bodyKind'], string> = { none: '', json: 'application/json', graphql: 'application/json', text: 'text/plain', xml: 'application/xml', html: 'text/html', form: 'application/x-www-form-urlencoded', multipart: '', file: 'application/octet-stream' }

/**
 * The request as it goes out, and what has no value: variables by name, parts of the path as `:id`. `auth` is the sign-in to use
 * when the request's own is its folder's. OAuth 2 and JWT are a bearer token by now (auth.ts).
 */
export function toWire(r: RequestDraft, vars: Variable[], auth: Auth = r.auth): { wire: WireRequest; missing: string[] } {
  const missing = new Set<string>(), f = (t: string) => fill(t, vars, missing)
  let url = f(fillPaths(r.url.trim(), r.paths, f, missing))
  // As typed in an address bar: a server on this computer has no certificate.
  if (url && !/^[a-z][a-z\d+.-]*:\/\//i.test(url) && !url.startsWith('{{')) url = `${/^(localhost|127\.|0\.0\.0\.0|\[::1\])/i.test(url) ? 'http' : 'https'}://${url}`
  const headers = r.headers.filter(h => h.on && h.name.trim()).map(h => [f(h.name.trim()), f(h.value)] as [string, string])
  const has = (name: string) => headers.some(([k]) => k.toLowerCase() === name)
  let sign: WireRequest['sign']
  if (auth.kind === 'apikey' && auth.user.trim()) {
    const name = f(auth.user.trim()), value = f(auth.secret)
    if (auth.more?.in === 'query') { const [front, ...hash] = url.split('#'); url = [`${front}${front.includes('?') ? '&' : '?'}${encodeURIComponent(name)}=${encodeURIComponent(value)}`, ...hash].join('#') }
    else if (!has(name.toLowerCase())) headers.push([name, value])
  } else if (!has('authorization')) {
    if (auth.kind === 'bearer' && auth.secret) headers.push(['Authorization', `${auth.more?.prefix || 'Bearer'} ${f(auth.secret)}`])
    if (auth.kind === 'basic') headers.push(['Authorization', `Basic ${base64(`${f(auth.user)}:${f(auth.secret)}`)}`])
    if (auth.kind === 'digest') sign = { kind: 'digest', user: f(auth.user), secret: f(auth.secret) }
    if (auth.kind === 'aws') sign = { kind: 'aws', key: f(auth.user), secret: f(auth.secret), region: f(auth.more?.region || 'us-east-1'), service: f(auth.more?.service || 'execute-api'), session: f(auth.more?.session ?? '') }
  }
  const sends = r.method !== 'GET' && r.method !== 'HEAD', on = r.form.filter(p => p.on && p.name)
  let body: string | undefined, parts: WirePart[] | undefined, file: RequestFile | undefined
  if (sends) {
    if (r.bodyKind === 'form') body = new URLSearchParams(on.map(p => [f(p.name), f(p.value)])).toString()
    else if (r.bodyKind === 'multipart') parts = on.map(p => (p.file ? { name: f(p.name), file: p.file, type: p.file.type } : { name: f(p.name), value: f(p.value) }))
    else if (r.bodyKind === 'file') file = r.file ?? undefined
    else if (r.bodyKind === 'graphql') {
      const text = r.graphql.trim() ? f(r.graphql) : '{}'
      let variables: unknown = text
      try { variables = JSON.parse(text) } catch { /* the form says so */ }
      body = JSON.stringify({ query: f(r.body), variables })
    } else if (r.bodyKind !== 'none' && r.body) body = f(r.body)
  }
  const type = r.bodyKind === 'file' && r.file?.type ? r.file.type : BODY_TYPE[r.bodyKind]
  if ((body !== undefined || file) && type && !has('content-type')) headers.push(['Content-Type', type])
  const s = r.settings
  return {
    wire: {
      method: r.method, url, headers, ...(body !== undefined ? { body } : {}), ...(parts ? { parts } : {}), ...(file ? { file } : {}), ...(sign ? { sign } : {}),
      ...(s.timeout !== 30 ? { timeout: s.timeout * 1000 } : {}), ...(s.follow ? {} : { follow: false as const }), ...(s.verify ? {} : { verify: false as const }),
    },
    missing: [...missing],
  }
}

/* ── Secrets stay out of what is saved ── */

export const SECRET = /^(authorization|proxy-authorization|cookie|password|passwd|pwd|auth|sig|signature)$|token|secret|password|api[-_]?key|access[-_]?key|private[-_]?key|session/i
const onlyVariables = (text: string) => !text.replace(VARIABLE, '').trim()
const slug = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'value'
/** What `more` holds that nobody else should see. */
const SECRET_MORE = ['password', 'session']

function hider(taken: Variable[]) {
  const secrets: Variable[] = []
  const hide = (value: string, name: string) => {
    if (onlyVariables(value)) return value
    const all = [...taken, ...secrets], same = all.find(v => v.secret && v.value === value)
    if (same) return `{{${same.name}}}`
    const base = slug(name)
    let free = base
    for (let n = 2; all.some(v => v.name === free); n++) free = `${base}_${n}`
    secrets.push({ name: free, value, secret: true })
    return `{{${free}}}`
  }
  const auth = (a: Auth, of: string): Auth => {
    if (a.kind === 'none' || a.kind === 'inherit') return { ...a, secret: '' }
    const more = a.more && Object.fromEntries(Object.entries(a.more).map(([k, v]) => [k, v && SECRET_MORE.includes(k) ? hide(v, `${of}_${k}`) : v]))
    return { ...a, secret: a.secret && hide(a.secret, `${of}_${a.kind === 'basic' || a.kind === 'digest' ? 'password' : a.kind === 'bearer' ? 'token' : a.kind === 'apikey' ? 'key' : 'secret'}`), ...(more ? { more } : {}) }
  }
  return { secrets, hide, auth }
}

/**
 * A saved request is in the backup, so what looks like a password or a key goes into a secret variable, which stays on this
 * computer, and the request keeps only its name. `taken`: the variables there are already; one with the same value is used again.
 */
export function hideSecrets(r: RequestDraft, taken: Variable[]): { request: RequestDraft; secrets: Variable[] } {
  const { secrets, hide, auth } = hider(taken), of = slug(r.title || 'request')
  const pairs = <T extends { name: string; value: string }>(list: T[]) => list.map(p => {
    if (!p.value || !SECRET.test(p.name)) return p
    // “Bearer” and “Basic” are no secret, and they say what it is.
    const kind = /^(bearer|basic|token)\s+/i.exec(p.value)?.[0] ?? ''
    return { ...p, value: kind + hide(p.value.slice(kind.length), `${of}_${p.name}`) }
  })
  let url = r.url.replace(/([?&])([^=&#]+)=([^&#]*)/g, (all, sep: string, key: string, value: string) => {
    let plain = value
    try { plain = decodeURIComponent(value) } catch { /* as it is */ }
    return plain && SECRET.test(key) ? `${sep}${key}=${hide(plain, `${of}_${key}`)}` : all
  })
  url = url.replace(/^([a-z][a-z\d+.-]*:\/\/[^/?#@:]*):([^/?#@]+)@/i, (_, before: string, password: string) => `${before}:${hide(password, `${of}_password`)}@`)
  // The address has those that are on; of the table only the others count.
  return { request: { ...r, url, params: pairs(r.params), paths: pairs(r.paths), headers: pairs(r.headers), form: pairs(r.form), auth: auth(r.auth, of) }, secrets }
}
/** The same for what a collection or a folder says. */
export function hideFolderSecrets<T extends Pick<Collection, 'title' | 'auth' | 'vars'>>(c: T, taken: Variable[]): { folder: T; secrets: Variable[] } {
  const { secrets, hide, auth } = hider([...taken, ...c.vars]), of = slug(c.title)
  return { folder: { ...c, auth: auth(c.auth, of), vars: c.vars.map(v => (v.value && SECRET.test(v.name) ? { ...v, value: hide(v.value, `${of}_${v.name}`) } : v)) }, secrets }
}

/** The request as a command for a terminal, with its variables still by name. */
export function toCurl(r: RequestDraft, vars: Variable[] = [], auth?: Auth): string {
  const { wire } = toWire(r, vars, auth), q = (t: string) => `'${t.replace(/'/g, `'\\''`)}'`
  const sends = wire.body !== undefined || !!wire.parts || !!wire.file
  return [`curl ${q(wire.url)}`, ...(wire.method === 'HEAD' ? ['--head'] : wire.method !== (sends ? 'POST' : 'GET') ? [`-X ${wire.method}`] : []),
    ...(wire.sign?.kind === 'digest' ? ['--digest', `-u ${q(`${wire.sign.user}:${wire.sign.secret}`)}`] : wire.sign ? [`--aws-sigv4 ${q(`aws:amz:${wire.sign.region}:${wire.sign.service}`)}`, `-u ${q(`${wire.sign.key}:${wire.sign.secret}`)}`] : []),
    ...wire.headers.map(([k, v]) => `-H ${q(`${k}: ${v}`)}`),
    ...(wire.body !== undefined ? [`--data-raw ${q(wire.body)}`] : wire.file ? [`--data-binary ${q(`@${wire.file.name}`)}`] : (wire.parts ?? []).map(p => (p.file ? `-F ${q(`${p.name}=@${p.file.name}`)}` : `--form-string ${q(`${p.name}=${p.value}`)}`))),
    ...(wire.verify === false ? ['--insecure'] : []),
  ].join(' \\\n  ')
}
