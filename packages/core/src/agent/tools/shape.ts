import { z } from 'zod'
import { TERSE } from '../terse'
import type { JsonSchema } from './jsonSchema'

/** Every agent carries these schemas along on every request, so what says nothing to it is left out. Input is still checked in full. */
export const slim = (s: JsonSchema): JsonSchema => {
  if (!s || typeof s !== 'object') return s
  const { $schema: _s, properties, items, anyOf, ...rest } = s, j: JsonSchema = rest
  if (j.additionalProperties && typeof j.additionalProperties === 'object') j.additionalProperties = slim(j.additionalProperties)
  if (j.format || /^Calendar date/.test(j.description ?? '')) delete j.pattern // "format": "email" says what a pattern of 120 characters does
  if (j.maximum === Number.MAX_SAFE_INTEGER) delete j.maximum
  if (j.minimum === Number.MIN_SAFE_INTEGER) delete j.minimum
  if (j.additionalProperties === false) delete j.additionalProperties
  // Limits an input that breaks them is answered with. Only a list's most is worth knowing before.
  delete j.minLength; delete j.maxLength
  if (j.minimum === 0 || j.minimum === 1) delete j.minimum
  if (j.pattern && j.description) delete j.pattern
  if (j.propertyNames && Object.keys(j.propertyNames).join() === 'type') delete j.propertyNames // every name is text
  if (j.prefixItems && j.items === undefined) { delete j.minItems; delete j.maxItems }
  if (j.default === null || j.default === '' || j.default === false || (Array.isArray(j.default) && !j.default.length)) delete j.default
  if (j.description === 'Id of another record' || j.description === 'Record id') delete j.description
  if (j.description === 'Calendar date YYYY-MM-DD') j.description = 'YYYY-MM-DD'
  if (properties) j.properties = Object.fromEntries(Object.entries(properties).map(([k, v]) => [k, slim(v)]))
  if (items) j.items = slim(items)
  if (!anyOf) return j
  const real = anyOf.map(slim).filter(x => x.type !== 'null')
  // "This or nothing" in one type instead of a choice of two.
  if (j.description) for (const x of real) delete x.pattern
  return real.length === 1 && real.length < anyOf.length && typeof real[0].type === 'string'
    ? { ...real[0], type: [real[0].type, 'null'], ...(real[0].enum ? { enum: [...real[0].enum, null] } : {}), ...j } : { ...j, anyOf: anyOf.map(slim) }
}
export const toSchema = (s: z.ZodType) => slim(z.toJSONSchema(s, { io: 'input', unrepresentable: 'any' }) as JsonSchema)
/**
 * One action of a write tool as a line: `issue.close(number:int, reason?=completed|not_planned)`. Dozens of JSON schemas
 * side by side cost an agent thousands of tokens on every request; these say the same in a few words each.
 */
export const typeOf = (j: JsonSchema, told?: Set<string>): string => {
  if (j.const !== undefined) return JSON.stringify(j.const)
  if (j.enum) return j.enum.map(String).join('|')
  if (j.anyOf) return [...new Set(j.anyOf.map(x => typeOf(x, told)))].join('|')
  if (Array.isArray(j.type)) return j.type.map(type => typeOf({ ...j, type }, told)).join('|')
  if (j.type === 'array') { const of = typeOf(j.items ?? {}, told); return `${/[|]/.test(of) ? `(${of})` : of}[]` }
  if (j.type === 'object') return j.properties ? `{${fieldsOf(j, [], told)}}` : 'object'
  return { integer: 'int', number: 'number', boolean: 'bool', null: 'null', string: j.format === 'date-time' ? 'datetime' : j.format ?? 'text' }[j.type ?? ''] ?? 'any'
}
export const fieldsOf = (j: JsonSchema, skip: string[] = [], told?: Set<string>): string => Object.entries(j.properties ?? {}).filter(([k]) => !skip.includes(k)).map(([k, v]) => {
  const type = typeOf(v, told), said = v.default !== undefined && v.default !== '' && v.default !== false && !(typeof v.default === 'object') ? `=${v.default}` : ''
  return `${k}${j.required?.includes(k) ? '' : '?'}${type === 'text' ? '' : `:${type}`}${said}${v.description && !told?.has(v.description) ? ` /*${v.description}*/` : ''}`
}).join(', ')
/** Still taken, but not worth telling every agent: `reorder` sets the order, and where a copy came from is DevFlow's to say. */
export const UNSAID = ['order', 'from', 'embed']
export const REF = '{kind: mail|event|file, id: threadId, eventId or fileId, title, calendarId? (of an event)}'
export const SHORT: Record<string, string> = { google: `Each ${REF}`, links: 'GitHub, each {kind: issue|pr|branch|commit, repo: owner/name, ref: number, name or sha}' }
/** The schema of an action that makes or changes a record, for the list. Leaving a field out of a new one is the same as null. */
export const recordSchema = (input: z.ZodType, fresh: boolean) => {
  const schema = toSchema(input), fields = schema.properties ?? {}
  for (const [k, v] of Object.entries(fields)) {
    if (UNSAID.includes(k)) { delete fields[k]; continue }
    if (SHORT[k] && v.type === 'array') fields[k] = { type: 'array', items: { type: 'object' }, description: SHORT[k] }
    if (v.description && /; null: /.test(v.description) && fresh) v.description = v.description.replace(/; null: .*$/, '')
    if (fresh && Array.isArray(v.type)) { v.type = v.type.find(t => t !== 'null'); if (v.enum) v.enum = v.enum.filter(x => x !== null) }
    if (/^null: /.test(v.description ?? '')) delete v.description // the tool's own description says it
  }
  return schema
}
export const signature = (d: { name: string; input: z.ZodType }, skip: string[] = []) => `${d.name}(${fieldsOf(toSchema(d.input), skip)})`
/** The actions of a write tool, a line each. What a field means is said the first time, and what an action does only when its name doesn't say it. */
export const lines = (defs: { name: string; description: string; input: z.ZodType }[], skip: string[]) => {
  const told = new Set<string>()
  const remember = (j?: JsonSchema) => { for (const [k, v] of Object.entries(j?.properties ?? {})) { if (v.description) told.add(v.description); remember(v.items ?? v) } }
  return defs.map(d => {
    const schema = toSchema(d.input), about = TERSE[d.name] ?? d.description.replace(/ Always asks\.$/, ''), line = `${d.name}(${fieldsOf(schema, skip, told)})`
    remember(schema)
    return about ? `${line}: ${about}` : line
  }).join('\n')
}

export const READ = { readOnlyHint: true }
