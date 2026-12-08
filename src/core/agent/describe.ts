import { z } from 'zod'
import { listActions } from '../actions/registry'

/** JSON Schema for a tool input. Kept apart from api.ts so tools.ts can use it at load time without an import cycle. */
export const toolSchema = (schema: z.ZodType) => z.toJSONSchema(schema, { io: 'input', unrepresentable: 'any' })

export function describeTools() {
  return listActions().map(a => ({
    name: a.name,
    title: a.title,
    description: a.description + (a.destructive ? ' (destructive: may need human approval)' : ''),
    role: a.role,
    destructive: !!a.destructive,
    inputSchema: toolSchema(a.input),
  }))
}
