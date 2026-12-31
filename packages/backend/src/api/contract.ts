import { z } from 'zod'
import { activitySchema, ENTITY_SCHEMAS, ENTITY_TYPES, type EntityType } from '@devflow/core/model/schemas'
import { MODULE, ownersOf, parentOf } from '@devflow/core/modules/catalog'

/*
 * What DevFlow and its server say to each other. The client reads answers with these, the tests' server requests, and
 * contracts/openapi.json is made from them (openapi.ts, `npm run contract`), so the real server's types can be too.
 */

/** Everything that is synced: DevFlow's records, the log, the person's settings, and the contents of attached files. */
export const SYNC_TYPES = [...ENTITY_TYPES, 'activity', 'setting', 'file'] as const
export type SyncType = typeof SYNC_TYPES[number]
export const isEntity = (type: string): type is EntityType => (ENTITY_TYPES as readonly string[]).includes(type)

/** One person's own in a workspace several share, or the same for all. Said by the module a kind of record belongs to. */
export function scopeOf(type: SyncType): 'personal' | 'shared' {
  if (type === 'setting') return 'personal'
  if (type === 'day' || type === 'journal' || type === 'routine' || type === 'habit' || type === 'template') return MODULE.get('routine')!.scope!
  const owner = isEntity(type) ? ownersOf('records', type)[0] : undefined
  return (owner && (MODULE.get(owner)?.scope ?? MODULE.get(parentOf(owner) ?? '')?.scope)) || 'shared'
}
/** In records everybody has the same of: these fields are each person's own. A link to someone's mail opens only for them. */
export const PERSONAL_FIELDS = ['google'] as const

const rev = z.string().describe('The version of a thing on the server. Opaque, and another one after every change')
const iso = z.string().describe('ISO-8601 timestamp')

/** A setting is a file of text, by its name in the backup (`notifications.json`, `sounds/<id>.mp3`, that one as base64). */
export const settingSchema = z.object({ text: z.string() })
/** The contents themselves go through /files. */
export const fileSchema = z.object({ size: z.number().int().nonnegative(), sha: z.string().describe('SHA-1 of the contents as git counts it (a blob)') })
export const RECORDS: Record<SyncType, z.ZodType> = { ...ENTITY_SCHEMAS, activity: activitySchema, setting: settingSchema, file: fileSchema }

export const accountSchema = z.object({ id: z.string(), email: z.string(), name: z.string().nullable(), avatarUrl: z.string().nullable() })
export const workspaceSchema = z.object({ id: z.string(), name: z.string(), emoji: z.string().nullable(), color: z.string().nullable(), role: z.enum(['owner', 'member', 'viewer']) })

export const changeSchema = z.object({
  id: z.string().describe('ULID. The same change sent again has the same id and counts once'),
  type: z.enum(SYNC_TYPES), recordId: z.string(),
  baseRev: rev.nullable().describe('The version it was made on; null for something new'),
  record: z.unknown().describe('The whole record after the change, or null when it is gone for good'),
})
export const resultSchema = z.discriminatedUnion('status', [
  z.object({ id: z.string(), status: z.literal('ok'), rev }),
  z.object({ id: z.string(), status: z.literal('conflict'), rev, record: z.unknown().describe('What the server has now, or null when it is gone') }).describe('Changed on the server since baseRev. Nothing was written: the device merges, and sends again'),
  z.object({ id: z.string(), status: z.literal('rejected'), reason: z.string(), rev: rev.nullable(), record: z.unknown().describe('What the server keeps instead, or null') }).describe('Not allowed. The device goes back to what the server has'),
])
export const pulledSchema = z.object({ type: z.string(), recordId: z.string(), rev, record: z.unknown() })

export const contract = {
  code: { method: 'POST', path: '/v1/auth/code', about: 'Email a sign-in code. Says the same whether or not there is an account.', body: z.object({ email: z.string() }), answer: z.object({ expiresIn: z.number().int() }) },
  signIn: { method: 'POST', path: '/v1/auth/token', about: 'Trade the code for this device’s token. Makes the account if there is none.', body: z.object({ email: z.string(), code: z.string(), device: z.string() }), answer: z.object({ token: z.string(), account: accountSchema }) },
  signOut: { method: 'DELETE', path: '/v1/auth/token', about: 'End this device’s token.' },
  workspaces: { method: 'GET', path: '/v1/workspaces', about: 'The workspaces the account is in.', answer: z.object({ account: accountSchema, workspaces: z.array(workspaceSchema) }) },
  addWorkspace: { method: 'POST', path: '/v1/workspaces', about: 'A new workspace. Asked again with the same id it answers with the one there is.', body: z.object({ id: z.string().describe('ULID, chosen by the device'), name: z.string(), emoji: z.string().nullable(), color: z.string().nullable() }), answer: workspaceSchema },
  renameWorkspace: { method: 'PATCH', path: '/v1/workspaces/{workspace}', about: 'Another name.', body: z.object({ name: z.string() }), answer: workspaceSchema },
  pull: { method: 'GET', path: '/v1/workspaces/{workspace}/changes', about: 'What changed after a cursor, each thing once, as it is now. Without a cursor everything there is; with one, what this device sent itself is left out. Another person’s personal things always are.', query: ['cursor', 'limit'], answer: z.object({ changes: z.array(pulledSchema), cursor: z.string(), more: z.boolean() }) },
  push: { method: 'POST', path: '/v1/workspaces/{workspace}/changes', about: 'Changes made on a device, each answered by itself.', body: z.object({ changes: z.array(changeSchema) }), answer: z.object({ results: z.array(resultSchema) }) },
  putFile: { method: 'PUT', path: '/v1/workspaces/{workspace}/files/{id}', about: 'The contents of an attached file, as they are. Then it is in /changes too, as type `file`.', bytes: 'up', answer: z.object({ rev }) },
  getFile: { method: 'GET', path: '/v1/workspaces/{workspace}/files/{id}', about: 'The contents of an attached file.', bytes: 'down' },
  versions: { method: 'GET', path: '/v1/workspaces/{workspace}/records/{type}/{id}/versions', about: 'Earlier versions of a doc or a note, the newest first.', answer: z.object({ versions: z.array(z.object({ rev, at: iso })) }) },
  version: { method: 'GET', path: '/v1/workspaces/{workspace}/records/{type}/{id}/versions/{rev}', about: 'One of them.', answer: z.object({ record: z.unknown() }) },
} as const satisfies Record<string, Endpoint>
export interface Endpoint { method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE'; path: string; about: string; body?: z.ZodType; answer?: z.ZodType; query?: readonly string[]; bytes?: 'up' | 'down' }
export const errorSchema = z.object({ error: z.string().describe('For a person to read') })

/**
 * What a browser has to be told before the apps may read an answer (CORS), errors and the OPTIONS question included. Any origin, as each app has
 * another one: chrome-extension://… (extension), the site's address, tauri://localhost and http://tauri.localhost (desktop), https://tauri.localhost
 * (Android). That is safe: the token goes in a header, never in a cookie, so another site can't ask in someone's name.
 */
export const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PATCH, PUT, DELETE',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type',
  'Access-Control-Max-Age': '86400',
} as const

/** A WebSocket, from any origin too. The device says hello with its token first; the server then only says where something changed. */
export const LIVE = '/v1/live'
export const helloSchema = z.object({ type: z.literal('hello'), token: z.string() })
export const newsSchema = z.object({ type: z.literal('changed'), workspace: z.string(), cursor: z.string() })

export type ApiAccount = z.infer<typeof accountSchema>
export type ApiWorkspace = z.infer<typeof workspaceSchema>
export type SentChange = z.infer<typeof changeSchema>
export type SentResult = z.infer<typeof resultSchema>
export type Pulled = z.infer<typeof pulledSchema>
