import { fromErdDoc } from '../erd/block'
import YAML from 'yaml'
import { isValid as isUlid } from 'ulid'
import { gitBlobSha } from './paths'
import { base64ToBytes } from '../github/bytes'
import { ENTITY_META, ENTITY_SCHEMAS, ENTITY_TYPES, type Doc, type EntityRecord, type EntityType } from '../model/schemas'

/**
 * How records look in the backup repo, one file each:
 *   tasks/<id>.json    JSON, keys in schema order
 *   notes/<id>.md      YAML front matter, then the text (docs in Markdown and snippets too)
 *   docs/<id>.html     a comment with the fields, then the doc, so it opens as a normal file
 *   files/<id>.<ext>   the contents of an attached file; docs/<id>.json describes it
 */

export const FORMAT_VERSION = 3

export const base64Sha = (data: string) => gitBlobSha(base64ToBytes(data))

const extOf = (type: EntityType, record: EntityRecord) => {
  if (type === 'doc') return { md: 'md', page: 'html', file: 'json' }[(record as Doc).format]
  return ENTITY_META[type].text ? 'md' : 'json'
}
export const pathFor = (type: EntityType, record: EntityRecord) => `${ENTITY_META[type].table}/${record.id}.${extOf(type, record)}`

export { filePath, gitBlobSha } from './paths'

export interface ParsedPath { type: EntityType; stem: string; ext: string; canonical: boolean }

/** Which record a path belongs to. Not canonical: a file someone added under a name of their own. */
export function parsePath(path: string): ParsedPath | null {
  const match = /^([\w-]+)\/([^/]+)\.(json|md|html)$/.exec(path)
  if (!match) return null
  const type = ENTITY_TYPES.find(t => ENTITY_META[t].table === match[1])
  if (!type) return null
  const allowed = type === 'doc' ? ['md', 'html', 'json'] : [ENTITY_META[type].text ? 'md' : 'json']
  if (!allowed.includes(match[3])) return null
  return { type, stem: match[2], ext: match[3], canonical: isUlid(match[2]) }
}

export function serializeRecord(type: EntityType, record: EntityRecord): string {
  const data: Record<string, unknown> = {}, from: Record<string, unknown> = { ...record }
  for (const k of Object.keys(ENTITY_SCHEMAS[type].shape)) if (k in from) data[k] = from[k]
  const ext = extOf(type, record)
  if (ext === 'json') return `${JSON.stringify(data, null, 2)}\n`
  const { body, ...front } = data
  // "--" can't appear inside an HTML comment, so it is written as an escape.
  if (ext === 'html') return `<!--devflow\n${JSON.stringify(front, null, 2).replace(/-(?=-)/g, '\\u002d')}\n-->\n\n${body}\n`
  return `---\n${YAML.stringify(front, { lineWidth: 0 })}---\n\n${body}\n`
}

/** Parse a file into a raw object, not yet validated. Throws when it's malformed. */
export function deserializeRecord(text: string, ext: string): Record<string, unknown> {
  const object = (value: unknown) => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('The fields have to be an object')
    return value as Record<string, unknown>
  }
  if (ext === 'json') return object(JSON.parse(text))
  const match = ext === 'html'
    ? /^<!--devflow\r?\n([\s\S]*?)\r?\n-->\r?\n?([\s\S]*)$/.exec(text)
    : /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text)
  if (!match) return { body: text.trim() ? text : '' }
  const front = ext === 'html' ? JSON.parse(match[1]) : YAML.parse(match[1]) ?? {}
  // One blank line before and one newline after the text are framing, so it comes back byte for byte. Only a file that was
  // saved with Windows line ends has them there too; else a text's own last character would go.
  const windows = /^(---|<!--devflow)\r\n/.test(text)
  return fromErdDoc({ ...object(front), body: match[2].replace(windows ? /^\r?\n/ : /^\n/, '').replace(windows ? /\r?\n$/ : /\n$/, '') })
}

/** A file with fields this version doesn't know, which another one wrote: they go back as they were. */
export function withExtra(text: string, ext: string, extra: Record<string, unknown>): string {
  if (ext === 'json') return `${JSON.stringify({ ...JSON.parse(text), ...extra }, null, 2)}\n`
  const end = ext === 'html' ? '\n-->' : '\n---\n', at = text.indexOf(end, ext === 'html' ? 0 : 3)
  if (ext === 'md') return `${text.slice(0, at + 1)}${YAML.stringify(extra, { lineWidth: 0 })}${text.slice(at + 1)}`
  const start = '<!--devflow\n', front = JSON.stringify({ ...JSON.parse(text.slice(start.length, at)), ...extra }, null, 2)
  return `${start}${front.replace(/-(?=-)/g, '\\u002d')}${text.slice(at)}`
}
