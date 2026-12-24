import { ulid } from 'ulid'
import { base64, secretKey, send } from '../databases/client'
import { seal, unseal } from '../databases/vault'
import type { Collection } from '../model/schemas'
import { MAX_FILES, readFile } from './files'
import type { RequestDraft, WireRequest } from './request'
import { layered, type Variable } from './variables'

/** What came back. `text`, or `base64` when it isn't text. `cut`: only the first part of it, and why. */
export interface Cookie { name: string; value: string; domain: string; path: string; expires: number | null; secure: boolean; httpOnly: boolean; hostOnly: boolean }
/** Milliseconds from the start until each was done; null for what wasn't needed. */
export interface Timing { dns: number | null; connect: number | null; tls: number | null; first: number; end: number }
export interface ApiAnswer {
  status: number; statusText: string; headers: [string, string][]; size: number; ms: number; first: number; url: string; redirects: { status: number; url: string }[]
  cut: 'size' | 'time' | 'broken' | null; text?: string; base64?: string
  /** Not from an older helper. */
  timing?: Timing; cookies?: Cookie[]
}
/** Sent by the helper on this computer (its local/http.js), so a server's CORS rules don't matter. */
export async function sendRequest({ file, parts, ...wire }: WireRequest): Promise<ApiAnswer> {
  const size = [file, ...(parts ?? []).map(p => p.file)].reduce((n, f) => n + (f?.size ?? 0), 0)
  if (size > MAX_FILES) throw new Error('These files are too large together. A request can send up to 30 MB.')
  const answer = await send<ApiAnswer>({
    op: 'local.http', ...wire,
    ...(file ? { data: await base64(await readFile(file)) } : {}),
    ...(parts ? { parts: await Promise.all(parts.map(async p => (p.file ? { name: p.name, file: p.file.name, type: p.type, data: await base64(await readFile(p.file)) } : p))) } : {}),
  })
  // An older helper sends it without what it doesn't know.
  if (!answer.timing && (file || parts || wire.sign || wire.follow === false || wire.verify === false)) throw new Error('The helper on this computer is older than DevFlow and left out a part of this request. Restart the browser, or run its installer again.')
  return answer
}

/* ── Environments and history: on this computer only, sealed like database passwords ── */

export interface Environment { id: string; name: string; vars: Variable[] }
/** Those that go with a request to this address. */
export const cookiesFor = (url: string, jar: Cookie[] = []) => { try { const h = new URL(url).hostname; return jar.filter(c => (c.expires === null || c.expires > Date.now()) && (h === c.domain || (!c.hostOnly && h.endsWith(`.${c.domain}`)))) } catch { return [] } }

/** `shared`: variables of every environment. An environment's own win. */
export interface Token { access: string; refresh?: string; kind?: string; expires: number | null }
export interface ApiSettings {
  shared: Variable[]; environments: Environment[]; active: string | null
  /** What scripts gave a collection's variables: here only, over the values saved with it. */
  folders?: Record<string, Variable[]>
  cookies?: Cookie[]
  /** OAuth 2, by the sign-in they are of (auth.ts). */
  tokens?: Record<string, Token>
}
export interface Sent { id: string; at: string; request: RequestDraft; requestId: string | null; status: number | null; ms: number | null; error: string | null }

export const SETTINGS_KEY = 'devflow_api', HISTORY_KEY = 'devflow_api_history'
const KEEP = 100, MAX_BODY = 20_000
const alone = <T>(key: string, work: () => Promise<T>): Promise<T> => (typeof navigator !== 'undefined' && navigator.locks ? navigator.locks.request(key, work) as Promise<T> : work())

async function read<T>(key: string, empty: T): Promise<T> {
  const sealed = (await chrome.storage.local.get(key))[key] as string | undefined
  return sealed ? JSON.parse(await unseal(await secretKey(), key, sealed)) as T : empty
}
const write = async (key: string, value: unknown) => chrome.storage.local.set({ [key]: await seal(await secretKey(), key, JSON.stringify(value)) })

const NOTHING: ApiSettings = { shared: [], environments: [], active: null }
export const loadApi = () => read(SETTINGS_KEY, NOTHING)
export const changeApi = (change: (s: ApiSettings) => ApiSettings) => alone(SETTINGS_KEY, async () => { const next = change(await loadApi()); await write(SETTINGS_KEY, next); return next })
/** What can't be opened any more is given up, so the page works again. */
export const forgetApi = () => chrome.storage.local.remove([SETTINGS_KEY, HISTORY_KEY, OPEN_KEY])
/** The environment's win, then those of the folders it is in, the nearest first, then those of every environment. */
export const variablesOf = (s: ApiSettings, folders: Pick<Collection, 'id' | 'vars'>[] = []): Variable[] =>
  layered(s.environments.find(e => e.id === s.active)?.vars ?? [], ...folders.map(f => [...(s.folders?.[f.id] ?? []), ...f.vars]), s.shared)
export const newEnvironment = (name: string, vars: Variable[] = []): Environment => ({ id: ulid(), name, vars })

export const loadHistory = () => read<Sent[]>(HISTORY_KEY, [])
export const addSent = (s: Omit<Sent, 'id' | 'at'>) => alone(HISTORY_KEY, async () => {
  const body = s.request.body.length > MAX_BODY ? s.request.body.slice(0, MAX_BODY) : s.request.body
  await write(HISTORY_KEY, [{ ...s, request: { ...s.request, body }, id: ulid(), at: new Date().toISOString() }, ...await loadHistory()].slice(0, KEEP))
})
export const clearHistory = () => chrome.storage.local.remove(HISTORY_KEY)

/** The requests that are open side by side, with what isn't saved yet: sealed too, since a token can be typed in one. */
export const OPEN_KEY = 'devflow_api_open'
export interface OpenRequests { tabs: string[]; drafts: Record<string, RequestDraft> }
export const loadOpen = () => read<OpenRequests>(OPEN_KEY, { tabs: [], drafts: {} })
export const saveOpen = (o: OpenRequests) => alone(OPEN_KEY, () => write(OPEN_KEY, o))
