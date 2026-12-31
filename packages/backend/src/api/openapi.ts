import { z } from 'zod'
import { contract, CORS, errorSchema, helloSchema, LIVE, newsSchema, PERSONAL_FIELDS, RECORDS, scopeOf, SYNC_TYPES, type Endpoint } from './contract'

/** The contract as an OpenAPI file. Not part of the app: `npm run contract` writes it. */
export function openapi() {
  const schema = (s: z.ZodType) => { const { $schema: _, ...rest } = z.toJSONSchema(s, { io: 'output', unrepresentable: 'any' }) as Record<string, unknown>; return rest }
  const paths: Record<string, Record<string, unknown>> = {}
  for (const [name, e] of Object.entries(contract) as [string, Endpoint][]) {
    const inPath = [...e.path.matchAll(/\{(\w+)\}/g)].map(m => ({ name: m[1], in: 'path', required: true, schema: { type: 'string' } }))
    const raw = { 'application/octet-stream': { schema: { type: 'string', format: 'binary' } } }
    ;(paths[e.path] ??= {})[e.method.toLowerCase()] = {
      operationId: name, summary: e.about,
      ...(e.path.startsWith('/v1/auth') && e.method === 'POST' ? { security: [] } : {}),
      ...(inPath.length || e.query ? { parameters: [...inPath, ...(e.query ?? []).map(q => ({ name: q, in: 'query', required: false, schema: { type: q === 'limit' ? 'integer' : 'string' } }))] } : {}),
      ...(e.body ? { requestBody: { required: true, content: { 'application/json': { schema: schema(e.body) } } } } : e.bytes === 'up' ? { requestBody: { required: true, content: raw } } : {}),
      responses: {
        ...(e.answer ? { 200: { description: 'Done', content: { 'application/json': { schema: schema(e.answer) } } } } : e.bytes === 'down' ? { 200: { description: 'The contents', content: raw } } : { 204: { description: 'Done' } }),
        default: { description: 'It didn’t work', content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } },
      },
    }
  }
  // OpenAPI has no words for a WebSocket: how it opens is said here, and what goes over it in x-websocket.
  paths[LIVE] = { get: {
    operationId: 'live', security: [],
    summary: 'A WebSocket that says where something changed, so a device syncs at once. The device sends its token first, as LiveHello; a wrong one closes the line. Then LiveNews, for each change by another device in a workspace the account is in.',
    responses: { 101: { description: 'It is a WebSocket from here on' } },
    'x-websocket': { fromDevice: { $ref: '#/components/schemas/LiveHello' }, fromServer: { $ref: '#/components/schemas/LiveNews' } },
  } }
  const name = (t: string) => t[0].toUpperCase() + t.slice(1)
  return {
    openapi: '3.1.0',
    info: { title: 'DevFlow', version: '1', description: 'Made from packages/backend/src/api/contract.ts by `npm run contract`. Don’t edit it here. In `x-devflow` each record says whether it is `personal` (one person’s own in a shared workspace) or `shared`, and which of its fields are personal. `x-cors` are the headers of every answer, errors and OPTIONS included; OPTIONS asks for no token.' },
    'x-cors': CORS,
    security: [{ token: [] }],
    paths,
    components: {
      securitySchemes: { token: { type: 'http', scheme: 'bearer' } },
      schemas: {
        ...Object.fromEntries(SYNC_TYPES.map(t => {
          const s = schema(RECORDS[t]), own = PERSONAL_FIELDS.filter(f => f in ((s.properties ?? {}) as object))
          return [name(t), { ...s, 'x-devflow': { type: t, scope: scopeOf(t), ...(own.length ? { personalFields: own } : {}) } }]
        })),
        Error: schema(errorSchema), LiveHello: schema(helloSchema), LiveNews: schema(newsSchema),
      },
    },
  }
}
export const openapiFile = () => `${JSON.stringify(openapi(), null, 2)}\n`
