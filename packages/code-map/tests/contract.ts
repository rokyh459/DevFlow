import { z } from 'zod'
import { EDGE_KINDS, FILE_ROLES, GRAPH_FRAMEWORKS, GRAPH_LANGUAGES, HTTP_METHODS } from '../src/graph/index.js'

/** What a scan must write, checked in the tests: the types alone can't tell a wrong line number from a right one. */
const path = z.string().min(1).max(1024), line = z.number().int().positive()
export const GraphContract = {
  document: z.object({
    version: z.literal(1),
    meta: z.object({ analyzer: z.string(), generatedAt: z.iso.datetime(), repositories: z.array(z.object({ name: z.string().min(1), commit: z.string().nullable(), branch: z.string().nullable() })).min(1), timings: z.object({ totalMs: z.number().nonnegative() }) }),
    languages: z.array(z.object({ id: z.enum(GRAPH_LANGUAGES), files: z.number().int().nonnegative() })),
    frameworks: z.array(z.object({ id: z.enum(GRAPH_FRAMEWORKS), repository: z.string() })),
    files: z.array(z.object({ path, repository: z.string(), language: z.enum(GRAPH_LANGUAGES), role: z.enum(FILE_ROLES), loc: z.number().int().nonnegative(), exports: z.array(z.string()) })),
    edges: z.array(z.object({ from: path, to: path, kind: z.enum(EDGE_KINDS), certain: z.boolean(), lazy: z.boolean().optional(), names: z.array(z.string()).optional() })),
    unresolved: z.array(z.object({ from: path, specifier: z.string() })),
    coverage: z.object({ resolved: z.number().int().nonnegative(), total: z.number().int().nonnegative() }),
    routes: z.array(z.object({ id: z.string(), method: z.enum(HTTP_METHODS), path: z.string(), file: path, line, framework: z.enum(GRAPH_FRAMEWORKS), guards: z.array(z.string()), source: z.enum(['static', 'openapi']) })),
    unreadRoutes: z.array(z.object({ file: path, line })),
    calls: z.array(z.object({ file: path, line, method: z.enum(HTTP_METHODS), url: z.string(), route: z.string().nullable(), certain: z.boolean() })),
    insights: z.object({ mostDepended: z.array(z.object({ path, dependents: z.number() })), cycles: z.array(z.array(path).min(1)), unusedFiles: z.array(path), unusedExports: z.array(z.object({ path, name: z.string() })), unguardedRoutes: z.array(z.string()) }),
  }),
}
