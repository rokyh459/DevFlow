import type { ApiRequest } from '../model/schemas'
import { fill, VARIABLE, type Variable } from './variables'

/** What is written in the form. */
export type RequestDraft = Pick<ApiRequest, 'title' | 'method' | 'url' | 'headers' | 'auth' | 'bodyKind' | 'body' | 'form' | 'group' | 'projectId'>
export const blankRequest = (projectId: string | null = null): RequestDraft => ({ title: '', method: 'GET', url: '', headers: [], auth: { kind: 'none', user: '', secret: '' }, bodyKind: 'none', body: '', form: [], group: '', projectId })
export interface WireRequest { method: string; url: string; headers: [string, string][]; body?: string }

const base64 = (text: string) => btoa(String.fromCharCode(...new TextEncoder().encode(text)))
/** The request as it goes out, and the variables that have no value. */
export function toWire(r: RequestDraft, vars: Variable[]): { wire: WireRequest; missing: string[] } {
  const missing = new Set<string>(), f = (t: string) => fill(t, vars, missing)
  let url = f(r.url.trim())
  // As typed in an address bar: a server on this computer has no certificate.
  if (url && !/^[a-z][a-z\d+.-]*:\/\//i.test(url) && !url.startsWith('{{')) url = `${/^(localhost|127\.|0\.0\.0\.0|\[::1\])/i.test(url) ? 'http' : 'https'}://${url}`
  const headers = r.headers.filter(h => h.on && h.name.trim()).map(h => [f(h.name.trim()), f(h.value)] as [string, string])
  const has = (name: string) => headers.some(([k]) => k.toLowerCase() === name)
  if (!has('authorization')) {
    if (r.auth.kind === 'bearer' && r.auth.secret) headers.push(['Authorization', `Bearer ${f(r.auth.secret)}`])
    if (r.auth.kind === 'basic') headers.push(['Authorization', `Basic ${base64(`${f(r.auth.user)}:${f(r.auth.secret)}`)}`])
  }
  const sends = r.method !== 'GET' && r.method !== 'HEAD'
  let body: string | undefined
  if (sends && r.bodyKind === 'form') body = new URLSearchParams(r.form.filter(p => p.on && p.name).map(p => [f(p.name), f(p.value)])).toString()
  else if (sends && r.bodyKind !== 'none') body = f(r.body)
  const type = { none: '', json: 'application/json', text: 'text/plain', form: 'application/x-www-form-urlencoded' }[r.bodyKind]
  if (body !== undefined && type && !has('content-type')) headers.push(['Content-Type', type])
  return { wire: { method: r.method, url, headers, ...(body !== undefined ? { body } : {}) }, missing: [...missing] }
}

/* ── Secrets stay out of what is saved ── */

const SECRET = /^(authorization|proxy-authorization|cookie|password|passwd|pwd|auth|sig|signature)$|token|secret|api[-_]?key|access[-_]?key|private[-_]?key|session/i
const onlyVariables = (text: string) => !text.replace(VARIABLE, '').trim()
const slug = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'value'

/**
 * A saved request is in the backup, so what looks like a password or a key goes into a secret variable, which stays on this
 * computer, and the request keeps only its name. `taken`: the variables there are already; one with the same value is used again.
 */
export function hideSecrets(r: RequestDraft, taken: Variable[]): { request: RequestDraft; secrets: Variable[] } {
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
  const of = slug(r.title || 'request')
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
  return {
    request: { ...r, url, headers: pairs(r.headers), form: pairs(r.form), auth: r.auth.kind !== 'none' && r.auth.secret ? { ...r.auth, secret: hide(r.auth.secret, `${of}_${r.auth.kind === 'basic' ? 'password' : 'token'}`) } : { ...r.auth, secret: '' } },
    secrets,
  }
}

/** The request as a command for a terminal, with its variables still by name. */
export function toCurl(r: RequestDraft, vars: Variable[] = []): string {
  const { wire } = toWire(r, vars), q = (t: string) => `'${t.replace(/'/g, `'\\''`)}'`
  return [`curl ${q(wire.url)}`, ...(wire.method === 'HEAD' ? ['--head'] : wire.method !== (wire.body !== undefined ? 'POST' : 'GET') ? [`-X ${wire.method}`] : []), ...wire.headers.map(([k, v]) => `-H ${q(`${k}: ${v}`)}`), ...(wire.body !== undefined ? [`--data-raw ${q(wire.body)}`] : [])].join(' \\\n  ')
}
