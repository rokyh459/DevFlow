import type { z } from 'zod'
import { API_URL } from './account'
import { contract, errorSchema, type Endpoint, type SentChange } from './contract'

/** The server said no (`status`), or couldn't be reached (0). */
export class ApiError extends Error { constructor(message: string, readonly status: number) { super(message) } }

type Answer<K extends keyof typeof contract> = (typeof contract)[K] extends { answer: infer S extends z.ZodType } ? z.infer<S> : void
type Ask = typeof fetch
let ask: Ask = (...a) => fetch(...a)
/** Tests: another server. */
export const setApiFetch = (f: Ask) => { ask = f }

async function send(e: Endpoint, token: string | null, o: { in?: Record<string, string>; query?: Record<string, string | null>; body?: unknown; bytes?: Uint8Array<ArrayBuffer> } = {}) {
  const path = e.path.replace(/\{(\w+)\}/g, (_, k: string) => encodeURIComponent(o.in![k]))
  const query = new URLSearchParams(Object.entries(o.query ?? {}).flatMap(([k, v]) => (v === null ? [] : [[k, v]])))
  const r = await ask(`${API_URL}${path}${query.size ? `?${query}` : ''}`, {
    method: e.method, credentials: 'omit',
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(o.body !== undefined ? { 'Content-Type': 'application/json' } : o.bytes ? { 'Content-Type': 'application/octet-stream' } : {}) },
    body: o.bytes ?? (o.body !== undefined ? JSON.stringify(o.body) : undefined),
  }).catch(() => { throw new ApiError('Can’t reach the server. Check your connection.', 0) })
  if (!r.ok) {
    const said = errorSchema.safeParse(await r.json().catch(() => null))
    throw new ApiError(r.status === 401 ? 'You’re signed out. Sign in again.' : said.success ? said.data.error : `The server has trouble (${r.status}).`, r.status)
  }
  return r
}
async function call<K extends keyof typeof contract>(name: K, token: string | null, o?: Parameters<typeof send>[2]): Promise<Answer<K>> {
  const e: Endpoint = contract[name], r = await send(e, token, o)
  if (!e.answer) return undefined as Answer<K>
  const read = e.answer.safeParse(await r.json().catch(() => null))
  if (!read.success) throw new ApiError('The server’s answer couldn’t be read. DevFlow may need an update.', r.status)
  return read.data as Answer<K>
}

export const requestCode = (email: string) => call('code', null, { body: { email } })
export const signIn = (email: string, code: string, device: string) => call('signIn', null, { body: { email, code, device } })
export const signOut = (token: string) => call('signOut', token)

export const api = (token: string) => ({
  workspaces: () => call('workspaces', token),
  addWorkspace: (body: { id: string; name: string; emoji: string | null; color: string | null }) => call('addWorkspace', token, { body }),
  renameWorkspace: (workspace: string, name: string) => call('renameWorkspace', token, { in: { workspace }, body: { name } }),
  pull: (workspace: string, cursor: string | null, limit: number) => call('pull', token, { in: { workspace }, query: { cursor, limit: String(limit) } }),
  push: (workspace: string, changes: SentChange[]) => call('push', token, { in: { workspace }, body: { changes } }),
  putFile: (workspace: string, id: string, bytes: Uint8Array<ArrayBuffer>) => call('putFile', token, { in: { workspace, id }, bytes }),
  getFile: async (workspace: string, id: string) => new Uint8Array(await (await send(contract.getFile, token, { in: { workspace, id } })).arrayBuffer()),
  versions: (workspace: string, type: string, id: string) => call('versions', token, { in: { workspace, type, id } }),
  version: (workspace: string, type: string, id: string, rev: string) => call('version', token, { in: { workspace, type, id, rev } }),
})
export type Api = ReturnType<typeof api>
