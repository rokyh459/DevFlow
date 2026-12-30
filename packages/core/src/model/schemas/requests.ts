import { z } from 'zod'
import { record, ref } from './base'

export const REQUEST_METHOD = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'] as const
/** A file a request sends: its name is saved, its bytes stay on this computer (core/api/files.ts). */
const requestFile = z.object({ id: z.string(), name: z.string(), size: z.number(), type: z.string().default('') })
const requestPair = z.object({ name: z.string(), value: z.string(), on: z.boolean().default(true), note: z.string().optional(), file: requestFile.optional() })
export const AUTH_KIND = ['inherit', 'none', 'bearer', 'basic', 'apikey', 'oauth2', 'jwt', 'digest', 'aws'] as const
/** `user` and `secret` are the name and the key of every kind; `more` is what only that kind has. */
const requestAuth = z.object({ kind: z.enum(AUTH_KIND), user: z.string().default(''), secret: z.string().default(''), more: z.record(z.string(), z.string()).optional() })
export const BODY_KIND = ['none', 'json', 'text', 'xml', 'html', 'form', 'multipart', 'graphql', 'file'] as const
/** A collection of the API page, or a folder in one. What it says about sign-in, variables and scripts counts for all in it. */
export const collectionSchema = record({
  title: z.string().trim().min(1).max(200),
  projectId: ref.nullable().default(null),
  parentId: ref.nullable().default(null),
  about: z.string().default(''),
  auth: requestAuth.default({ kind: 'inherit', user: '', secret: '' }),
  vars: z.array(z.object({ name: z.string(), value: z.string() })).default([]),
  pre: z.string().default(''),
  post: z.string().default(''),
  order: z.number().default(0),
})
/** A saved request of the API page. Its secrets are variables, `{{token}}`, whose values never leave the computer (core/api). */
export const requestSchema = record({
  title: z.string().trim().min(1).max(200),
  projectId: ref.nullable().default(null),
  collectionId: ref.nullable().default(null),
  /** From before there were collections: put in one of this name when the API page is opened. */
  group: z.string().trim().max(80).default(''),
  about: z.string().default(''),
  method: z.enum(REQUEST_METHOD).default('GET'),
  url: z.string().default(''),
  /** The query as a table. The address is what counts: this keeps the ones that are off, and the notes (core/api/params.ts). */
  params: z.array(requestPair).default([]),
  /** The values of `/:id` in the address. */
  paths: z.array(requestPair).default([]),
  headers: z.array(requestPair).default([]),
  auth: requestAuth.default({ kind: 'none', user: '', secret: '' }),
  bodyKind: z.enum(BODY_KIND).default('none'),
  /** Text of any kind, or a GraphQL query. */
  body: z.string().default(''),
  form: z.array(requestPair).default([]),
  graphql: z.string().default('').describe('The variables of a GraphQL query, as JSON'),
  file: requestFile.nullable().default(null),
  settings: z.object({ timeout: z.number().min(1).max(600).default(30), follow: z.boolean().default(true), verify: z.boolean().default(true), cookies: z.boolean().default(true) }).default({ timeout: 30, follow: true, verify: true, cookies: true }),
  pre: z.string().default(''),
  post: z.string().default(''),
  examples: z.array(z.object({ name: z.string(), status: z.number(), type: z.string().default(''), body: z.string().default('') })).default([]),
  order: z.number().default(0),
})

export const statusSchema = record({
  title: z.string().trim().min(1).max(40),
  color: z.string().regex(/^#[0-9a-f]{6}$/i, 'Use a colour like #4f6ef7').default('#5c6675'),
  for: z.enum(['task', 'project']).default('task').describe('What it is a status of'),
  base: z.enum(['Backlog', 'Todo', 'In Progress', 'In Review', 'Done', 'Cancelled', 'Idea', 'Active', 'Paused'])
    .describe('The built-in status it works like. For a task: Backlog, Todo, In Progress, In Review, Done or Cancelled; for a project: Idea, Active, Paused or Done'),
  order: z.number().default(0),
})
