import YAML from 'yaml'
import { isValid as isUlid } from 'ulid'
import { ENTITY_META, ENTITY_SCHEMAS, ENTITY_TYPES, type EntityRecord, type EntityType } from '../model/schemas'

/**
 * How records look in the data repo: one file per record.
 *   tasks/<id>.json          JSON, keys in schema order
 *   notes/<id>.md            YAML front-matter + Markdown body (the `content` field)
 * workspaceId is implied by the repo and never written.
 */

export const FORMAT_VERSION = 1

const encoder = new TextEncoder()

/** The same id git gives a file, so local content can be compared with the remote tree without downloading it. */
export async function gitBlobSha(content: string): Promise<string> {
  const body = encoder.encode(content)
  const header = encoder.encode(`blob ${body.byteLength}\0`)
  const bytes = new Uint8Array(header.byteLength + body.byteLength)
  bytes.set(header)
  bytes.set(body, header.byteLength)
  const digest = await crypto.subtle.digest('SHA-1', bytes)
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('')
}

export const pathFor = (type: EntityType, id: string) =>
  `${ENTITY_META[type].folder}/${id}.${ENTITY_META[type].markdown ? 'md' : 'json'}`

/** Which record type a path belongs to, and the id its filename implies. */
export function parsePath(path: string): { type: EntityType; stem: string; canonical: boolean } | null {
  const match = /^([\w-]+)\/([^/]+)\.(json|md)$/.exec(path)
  if (!match) return null
  const type = ENTITY_TYPES.find(t => ENTITY_META[t].folder === match[1])
  if (!type) return null
  const ext = ENTITY_META[type].markdown ? 'md' : 'json'
  return { type, stem: match[2], canonical: match[3] === ext && isUlid(match[2]) }
}

const ordered = (type: EntityType, record: Record<string, unknown>) => {
  const keys = Object.keys((ENTITY_SCHEMAS[type] as any).shape) as string[]
  const out: Record<string, unknown> = {}
  for (const k of keys) if (k !== 'workspaceId' && k in record) out[k] = record[k]
  return out
}

export function serializeRecord(type: EntityType, record: EntityRecord): string {
  const data = ordered(type, record as Record<string, unknown>)
  if (!ENTITY_META[type].markdown) return `${JSON.stringify(data, null, 2)}\n`
  const { content, ...front } = data
  const body = String(content ?? '')
  return `---\n${YAML.stringify(front, { lineWidth: 0 })}---\n\n${body}\n`
}

/** Parse a repo file into a raw object (not yet validated). Throws on malformed files. */
export function deserializeRecord(type: EntityType, text: string): Record<string, unknown> {
  if (!ENTITY_META[type].markdown) {
    const value = JSON.parse(text)
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('File must contain a JSON object')
    return value
  }
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text)
  if (!match) return { content: text.trim() ? text : '' } // plain Markdown with no front-matter
  const front = YAML.parse(match[1]) ?? {}
  if (typeof front !== 'object' || Array.isArray(front)) throw new Error('Front-matter must be a YAML mapping')
  // Exactly one blank line before and one newline after the body are framing, so the body round-trips byte for byte.
  const body = match[2].replace(/^\r?\n/, '').replace(/\r?\n$/, '')
  return { ...front, content: body }
}
