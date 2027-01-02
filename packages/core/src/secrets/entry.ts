import { z } from 'zod'

/*
 * What is in one sealed entry. All of it is encrypted, also its name and what kind it is. A category and a project's
 * environments are entries as well. What each kind has: kinds.ts.
 */
export const KINDS = [
  'login', 'apiKey', 'card', 'bank', 'identity', 'note', 'wifi', 'ssh', 'licence', 'codes',
  'service', 'key', 'server', 'database', 'domain', 'oauth', 'webhook', 'signing',
] as const
export type Kind = (typeof KINDS)[number]

/** What an agent can be allowed. `read` is the values; with any of them it knows what there is. */
export const AGENTS_MAY = ['read', 'add', 'change', 'delete'] as const
export type AgentMay = (typeof AGENTS_MAY)[number]

const text = z.string().max(20_000)
const at = z.string()
/** One of its own fields, beside those its kind has. */
const own = z.object({ label: z.string().max(100), type: z.enum(['text', 'hidden', 'date', 'link']).default('text'), value: text.default(''), order: z.number().default(0) })
export type OwnField = z.infer<typeof own>

export const FACTORS = ['totp', 'codes', 'key', 'message', 'app'] as const
/** One way to prove it is you, beside the password. */
const factor = z.object({
  type: z.enum(FACTORS), label: z.string().max(200).default(''), order: z.number().default(0),
  /** totp: empty when only where it is was written down. */
  secret: z.string().max(500).default(''), digits: z.number().int().min(4).max(10).default(6), period: z.number().int().min(5).max(300).default(30),
  algorithm: z.enum(['SHA-1', 'SHA-256', 'SHA-512']).default('SHA-1'),
  /** Which phone, app or place has it; for a message, the number or address. */
  where: z.string().max(300).default(''),
  spare: z.boolean().default(false),
  codes: z.array(z.object({ code: z.string().max(100), used: z.boolean().default(false) })).max(100).default([]),
})
export type Factor = z.infer<typeof factor>

/** What a key is in one environment. `before` still works until `until`. */
const value = z.object({ value: text.default(''), before: text.default(''), until: z.string().nullable().default(null) })
export type EnvValue = z.infer<typeof value>

const past = z.object({ field: z.string(), value: text, at })
export type Past = z.infer<typeof past>

export const entrySchema = z.object({
  type: z.enum(['entry', 'category', 'environments']).default('entry'),
  kind: z.enum(KINDS).default('login'),
  title: z.string().trim().max(200).default(''),
  category: z.string().nullable().default(null),
  /** Of a category. */
  icon: z.string().max(40).default(''), color: z.string().max(40).default(''), order: z.number().default(0),
  tags: z.array(z.string().trim().min(1).max(60)).max(30).default([]),
  favorite: z.boolean().default(false),
  sites: z.array(z.string().max(2000)).max(30).default([]),
  notes: text.default(''),
  /** By the ids in kinds.ts. */
  fields: z.record(z.string(), text).default({}),
  own: z.record(z.string(), own).default({}),
  factors: z.record(z.string(), factor).default({}),
  /** A key's values by environment; for the project's environments, their names in order. */
  envs: z.record(z.string(), value).default({}),
  names: z.array(z.object({ id: z.string(), name: z.string().trim().min(1).max(40) })).max(12).default([]),
  /** Of a project's environments: what agents may do with its credentials. Sealed with the rest, so only who has the master password can say it. */
  agentsMay: z.array(z.enum(AGENTS_MAY)).default([]),
  /** The service it belongs to, or the login in Passwords it stands for. */
  service: z.string().nullable().default(null), login: z.string().nullable().default(null),
  /** Values it had. The newest first. */
  past: z.array(past).max(60).default([]),
  /** When each part was last changed, so that two changed copies can be put together. */
  stamps: z.record(z.string(), at).default({}),
})
export type Entry = z.infer<typeof entrySchema>
export type EntryInput = z.input<typeof entrySchema>
export const entryOf = (raw: EntryInput = {}): Entry => entrySchema.parse(raw)
