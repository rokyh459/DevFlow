import { changeApi, loadApi, sendRequest, type Token } from './client'
import type { Auth } from './request'
import { fill, type Variable } from './variables'

/** Sign-ins that are worked out before a request goes: an OAuth 2 token is fetched or renewed, a JWT is signed. Both become a bearer token. */
const url64 = (bytes: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(bytes as ArrayBuffer))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const utf8 = (t: string) => new TextEncoder().encode(t)

export const JWT_ALG = ['HS256', 'HS384', 'HS512', 'RS256', 'RS384', 'RS512', 'ES256', 'ES384'] as const
export async function signJwt(alg: string, secret: string, payload: string, more = ''): Promise<string> {
  let claims: unknown, extra: object = {}
  try { claims = JSON.parse(payload || '{}') } catch { throw new Error('The JWT’s payload isn’t valid JSON.') }
  try { extra = more.trim() ? JSON.parse(more) : {} } catch { throw new Error('The JWT’s headers aren’t valid JSON.') }
  const text = `${url64(utf8(JSON.stringify({ alg, typ: 'JWT', ...extra })))}.${url64(utf8(JSON.stringify(claims)))}`, hash = `SHA-${alg.slice(2)}`
  if (alg.startsWith('HS')) return `${text}.${url64(await crypto.subtle.sign('HMAC', await crypto.subtle.importKey('raw', utf8(secret), { name: 'HMAC', hash }, false, ['sign']), utf8(text)))}`
  if (!/BEGIN PRIVATE KEY/.test(secret)) throw new Error(`${alg} needs a private key in PKCS #8 form: it starts with “BEGIN PRIVATE KEY”.`)
  const der = Uint8Array.from(atob(secret.replace(/-----[^-]+-----|\s/g, '')), c => c.charCodeAt(0)), kind = alg.startsWith('RS') ? { name: 'RSASSA-PKCS1-v1_5', hash } : { name: 'ECDSA', namedCurve: `P-${alg.slice(2)}` }
  const key = await crypto.subtle.importKey('pkcs8', der, kind, false, ['sign']).catch(() => { throw new Error('The JWT’s private key can’t be read.') })
  return `${text}.${url64(await crypto.subtle.sign(alg.startsWith('RS') ? kind.name : { name: 'ECDSA', hash }, key, utf8(text)))}`
}

/* ── OAuth 2 ── */

export const GRANTS = [{ value: 'client_credentials', label: 'Client credentials' }, { value: 'authorization_code', label: 'Authorization code (PKCE)' }, { value: 'password', label: 'Password' }] as const
const FIELDS = ['grant', 'tokenUrl', 'authUrl', 'scope', 'audience', 'username', 'password', 'as'] as const
type Filled = { user: string; secret: string } & Partial<Record<(typeof FIELDS)[number], string>>
const filled = (a: Auth, vars: Variable[]): Filled => ({ user: fill(a.user, vars), secret: fill(a.secret, vars), ...Object.fromEntries(FIELDS.map(k => [k, fill(a.more?.[k] ?? '', vars)])) })
/** Which sign-in a token is of. A hash: the settings are sealed, but a password needn't be a name in them. */
export async function tokenKey(a: Auth, vars: Variable[]) { return url64(await crypto.subtle.digest('SHA-256', utf8(JSON.stringify(filled(a, vars))))) }
export const redirectUrl = () => (typeof chrome !== 'undefined' && chrome.identity?.getRedirectURL ? chrome.identity.getRedirectURL('oauth2') : '')

async function ask(f: Filled, fields: Record<string, string>): Promise<Token> {
  if (!f.tokenUrl) throw new Error('OAuth 2 needs the address that gives tokens.')
  const basic = f.as === 'basic'
  const form = new URLSearchParams({ ...fields, ...(basic ? {} : { client_id: f.user ?? '', ...(f.secret ? { client_secret: f.secret } : {}) }) })
  const answer = await sendRequest({ method: 'POST', url: f.tokenUrl, headers: [['Content-Type', 'application/x-www-form-urlencoded'], ['Accept', 'application/json'], ...(basic ? [['Authorization', `Basic ${btoa(`${encodeURIComponent(f.user)}:${encodeURIComponent(f.secret)}`)}`] as [string, string]] : [])], body: form.toString() })
  let got: Record<string, unknown> = {}
  try { got = JSON.parse(answer.text ?? '') } catch { got = Object.fromEntries(new URLSearchParams(answer.text ?? '')) }
  if (!got.access_token) throw new Error(`No token came: ${got.error_description ?? got.error ?? `the server answered ${answer.status} ${answer.statusText}`}.`)
  const seconds = Number(got.expires_in)
  return { access: String(got.access_token), ...(got.refresh_token ? { refresh: String(got.refresh_token) } : {}), ...(got.token_type ? { kind: String(got.token_type) } : {}), expires: seconds > 0 ? Date.now() + seconds * 1000 : null }
}
async function signIn(f: Filled): Promise<Token> {
  const back = redirectUrl()
  if (!back || back.startsWith('http://')) throw new Error('A sign-in window can only be opened from the browser extension. Get a token there, or use another way to sign in.')
  if (!f.authUrl) throw new Error('OAuth 2 needs the address where people sign in.')
  const verifier = url64(crypto.getRandomValues(new Uint8Array(32))), state = url64(crypto.getRandomValues(new Uint8Array(16)))
  const url = new URL(f.authUrl)
  for (const [k, v] of Object.entries({ response_type: 'code', client_id: f.user, redirect_uri: back, state, code_challenge: url64(await crypto.subtle.digest('SHA-256', utf8(verifier))), code_challenge_method: 'S256', scope: f.scope ?? '', audience: f.audience ?? '' })) if (v) url.searchParams.set(k, v)
  const end = await chrome.identity.launchWebAuthFlow({ url: url.href, interactive: true }).catch((e: Error) => { throw new Error(/not approve|cancel|closed/i.test(e.message) ? 'The sign-in window was closed.' : `The sign-in window couldn’t be opened: ${e.message}`) })
  const said = new URL(end ?? back).searchParams
  if (said.get('error')) throw new Error(`The sign-in was refused: ${said.get('error_description') ?? said.get('error')}.`)
  if (said.get('state') !== state || !said.get('code')) throw new Error('The answer to the sign-in isn’t the one that was asked for.')
  return ask(f, { grant_type: 'authorization_code', code: said.get('code')!, redirect_uri: back, code_verifier: verifier })
}

/** A token that still works: the one there is, a renewed one, or a new one. `fresh`: a new one anyway. */
export async function tokenOf(a: Auth, vars: Variable[], fresh = false): Promise<Token> {
  const f = filled(a, vars), key = await tokenKey(a, vars), old = (await loadApi()).tokens?.[key]
  if (!fresh && old && (old.expires === null || old.expires > Date.now() + 15_000)) return old
  let next: Token | null = null
  if (!fresh && old?.refresh) next = await ask(f, { grant_type: 'refresh_token', refresh_token: old.refresh }).then(t => ({ refresh: old.refresh, ...t }), () => null)
  const also: Record<string, string> = { ...(f.scope ? { scope: f.scope } : {}), ...(f.audience ? { audience: f.audience } : {}) }
  next ??= f.grant === 'authorization_code' ? await signIn(f) : f.grant === 'password' ? await ask(f, { grant_type: 'password', username: f.username ?? '', password: f.password ?? '', ...also }) : await ask(f, { grant_type: 'client_credentials', ...also })
  await changeApi(s => ({ ...s, tokens: { ...Object.fromEntries(Object.entries(s.tokens ?? {}).filter(([, t]) => t.refresh || t.expires === null || t.expires > Date.now())), [key]: next! } }))
  return next
}
export const forgetToken = async (a: Auth, vars: Variable[]) => { const key = await tokenKey(a, vars); await changeApi(s => ({ ...s, tokens: Object.fromEntries(Object.entries(s.tokens ?? {}).filter(([k]) => k !== key)) })) }

/** The sign-in as toWire can put it in. */
export async function readyAuth(a: Auth, vars: Variable[]): Promise<Auth> {
  if (a.kind === 'oauth2' || a.kind === 'jwt') {
    const missing = new Set<string>()
    for (const t of [a.user, a.secret, ...Object.values(a.more ?? {})]) fill(t, vars, missing)
    if (missing.size) throw new Error(`The sign-in needs ${[...missing].join(', ')}, which ${missing.size === 1 ? 'has' : 'have'} no value.`)
  }
  if (a.kind === 'oauth2') return { kind: 'bearer', user: '', secret: (await tokenOf(a, vars)).access }
  if (a.kind === 'jwt') return { kind: 'bearer', user: '', secret: await signJwt(a.more?.alg || 'HS256', fill(a.secret, vars), fill(a.more?.payload ?? '', vars), fill(a.more?.headers ?? '', vars)), more: { prefix: a.more?.prefix ?? '' } }
  return a
}
