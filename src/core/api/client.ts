import { ulid } from 'ulid'
import { secretKey, send } from '../databases/client'
import { seal, unseal } from '../databases/vault'
import type { RequestDraft, WireRequest } from './request'
import type { Variable } from './variables'

/** What came back. `text`, or `base64` when it isn't text. `cut`: only the first part of it, and why. */
export interface ApiAnswer {
  status: number; statusText: string; headers: [string, string][]; size: number; ms: number; first: number; url: string; redirects: { status: number; url: string }[]
  cut: 'size' | 'time' | 'broken' | null; text?: string; base64?: string
}
/** Sent by the helper on this computer (its local/http.js), so a server's CORS rules don't matter. */
export const sendRequest = (wire: WireRequest) => send<ApiAnswer>({ op: 'local.http', ...wire })

/* ── Environments and history: on this computer only, sealed like database passwords ── */

export interface Environment { id: string; name: string; vars: Variable[] }
/** `shared`: variables of every environment. An environment's own win. */
export interface ApiSettings { shared: Variable[]; environments: Environment[]; active: string | null }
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
export const forgetApi = () => chrome.storage.local.remove([SETTINGS_KEY, HISTORY_KEY])
export const variablesOf = (s: ApiSettings): Variable[] => {
  const own = s.environments.find(e => e.id === s.active)?.vars ?? []
  return [...own, ...s.shared.filter(v => !own.some(o => o.name === v.name))]
}
export const newEnvironment = (name: string, vars: Variable[] = []): Environment => ({ id: ulid(), name, vars })

export const loadHistory = () => read<Sent[]>(HISTORY_KEY, [])
export const addSent = (s: Omit<Sent, 'id' | 'at'>) => alone(HISTORY_KEY, async () => {
  const body = s.request.body.length > MAX_BODY ? s.request.body.slice(0, MAX_BODY) : s.request.body
  await write(HISTORY_KEY, [{ ...s, request: { ...s.request, body }, id: ulid(), at: new Date().toISOString() }, ...await loadHistory()].slice(0, KEEP))
})
export const clearHistory = () => chrome.storage.local.remove(HISTORY_KEY)
