/** What a request sent. `body`: '' for nothing, null when it can't be shown: a file, too long, or secret. */
export interface Sent { headers: [name: string, value: string][]; body: string | null }
export interface Got { type: string; body: string | null }

const WORDS = new Set([
  'password', 'passwd', 'pwd', 'pass', 'passcode', 'passphrase', 'token', 'secret', 'auth', 'authorization', 'jwt', 'otp',
  'pin', 'credential', 'credentials', 'csrf', 'xsrf', 'cookie', 'cvv', 'cvc', 'signature',
])
const JOINED = /password|passwd|secret|token$|apikey|accesskey|privatekey|sessionid|cardnumber/
/** Does this name hold what signs somebody in? “author” and “max_tokens” don't. */
export function isSecret(name: string): boolean {
  const words = name.replace(/([a-z\d])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z\d]+/).filter(Boolean)
  return words.some(w => WORDS.has(w)) || JOINED.test(words.join(''))
}
/** In its place: a variable, as saved requests have them, so one that is opened there asks for the value. */
export const variable = (name: string) => `{{${name.replace(/[^\w.-]/g, '') || 'secret'}}}`

const JWT = /\beyJ[\w-]{8,}\.[\w-]+\.[\w-]*/g
const inText = (text: string) => text.replace(JWT, variable('token'))
function walk(v: unknown, name = '', depth = 0): unknown {
  if (depth > 40) return '…'
  if (Array.isArray(v)) return v.map(x => walk(x, name, depth + 1))
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x, k, depth + 1)]))
  if (v !== null && v !== '' && typeof v !== 'boolean' && isSecret(name)) return variable(name)
  return typeof v === 'string' ? inText(v) : v
}
/** A message, not data: only what is surely a secret goes. “Unexpected token: }” has none. */
export const hideWords = (text: string) => inText(text)
  .replace(/\b(bearer|basic) [\w.~+/=-]{6,}/gi, '$1 {{token}}')
  .replace(/(?:\b([\w-]+)=|"([\w-]+)"\s*:\s*)("[^"]*"|[^\s"',;&)}]+)/g, (all, a?: string, b?: string, value = '') => {
    const name = a ?? b ?? ''
    return isSecret(name) ? all.slice(0, all.length - value.length) + variable(name) : all
  })
const FORM = /^[^\s=&]+=[^\s&]*(&[^\s=&]+=[^\s&]*)*$/

/** A body without its secrets. JSON comes back laid out; what can't be read, and may have one, is left out whole. */
export function hideIn(text: string): string | null {
  if (!text.trim()) return ''
  try { return JSON.stringify(walk(JSON.parse(text)), null, 2) } catch { /* another kind of text */ }
  if (FORM.test(text)) return text.split('&').map(p => { const [k] = p.split('='); return isSecret(decode(k)) ? `${k}=${variable(decode(k))}` : inText(p) }).join('&')
  return /passw|secret|token|api_?key|authorization/i.test(text) ? null : inText(text)
}
const decode = (t: string) => { try { return decodeURIComponent(t) } catch { return t } }

const MAX_SENT = 20_000, MAX_GOT = 50_000
const pairs = (raw: unknown): [string, string][] => (Array.isArray(raw) ? raw : []).slice(0, 60)
  .filter((h): h is [string, string] => Array.isArray(h) && typeof h[0] === 'string' && typeof h[1] === 'string' && /^[\w-]{1,80}$/.test(h[0]))
/** “Bearer {{token}}” keeps how it signs in. */
const header = ([name, value]: [string, string]): [string, string] => {
  const kind = /^authorization$/i.test(name) && /^(bearer|basic|token) /i.exec(value)?.[1]
  return [name, kind ? `${kind} {{token}}` : isSecret(name) ? variable(name) : inText(value.slice(0, 1000))]
}
export function sentOf(raw: unknown): Sent | undefined {
  const s = raw as { headers?: unknown; body?: unknown } | null | undefined
  if (!s || typeof s !== 'object') return undefined
  return { headers: pairs(s.headers).map(header), body: typeof s.body === 'string' && s.body.length <= MAX_SENT ? hideIn(s.body) : null }
}
export function gotOf(raw: unknown): Got | undefined {
  const g = raw as { type?: unknown; body?: unknown } | null | undefined
  if (!g || typeof g !== 'object' || typeof g.type !== 'string') return undefined
  return { type: g.type.slice(0, 100), body: typeof g.body === 'string' && g.body.length <= MAX_GOT ? hideIn(g.body) : null }
}
