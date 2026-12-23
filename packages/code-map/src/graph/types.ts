/*
 * The map of a codebase as data: what a scan writes, and what the pages and agents read. Paths, names, line numbers and
 * counts; never source. From wiremap's graph contract (see UPSTREAM.md), with Rust and DevFlow's `declare` edges added.
 */
export const GRAPH_VERSION = 1 as const

export const GRAPH_LANGUAGES = ['typescript', 'javascript', 'php', 'rust'] as const
/** `other`: a route an OpenAPI file declares in a project with no framework that is known here. */
export const GRAPH_FRAMEWORKS = ['nextjs', 'tanstack-start', 'nestjs', 'laravel', 'laravel-rust', 'react', 'other'] as const
export const FILE_ROLES = ['controller', 'resolver', 'gateway', 'service', 'repository', 'entity', 'dto', 'module', 'guard', 'interceptor', 'pipe', 'filter', 'middleware', 'model',
  'page', 'layout', 'route', 'api', 'component', 'hook', 'job', 'event', 'policy', 'request', 'migration', 'view', 'utility', 'test', 'types', 'config', 'source'] as const
/**
 * `import`: a reference to a module. `inject`: a constructor's dependency that a container resolves. `api`: a frontend's
 * call to a backend route's handler. `declare`: Rust's `mod x;`, which says a file is part of the crate and not that it is
 * used, so it counts for what is reached and never for cycles. `render`: a handler and the page it shows.
 */
export const EDGE_KINDS = ['import', 'inject', 'api', 'declare', 'render'] as const
/** `PAGE`: a page a framework serves by where its file is. No call matches it, and it is never an open API route. */
export const HTTP_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS', 'HEAD', 'ANY', 'PAGE'] as const

export type GraphLanguage = (typeof GRAPH_LANGUAGES)[number]
export type GraphFramework = (typeof GRAPH_FRAMEWORKS)[number]
export type FileRole = (typeof FILE_ROLES)[number]
export type EdgeKind = (typeof EDGE_KINDS)[number]
export type HttpMethod = (typeof HTTP_METHODS)[number]

export interface GraphFile { path: string; repository: string; language: GraphLanguage; role: FileRole; loc: number; exports: string[] }
export interface GraphEdge {
  from: string; to: string; kind: EdgeKind
  /** False when the target was inferred: a URL with variables in it, a guessed alias. */
  certain: boolean
  /** Not needed for the file to load: only types, `import()`, or a path in a string. Such a tie makes no cycle. */
  lazy?: boolean | undefined
  /** The names imported, `*` for all of them. */
  names?: string[] | undefined
}
export interface GraphRoute {
  /** `METHOD path`, once in the document. */
  id: string
  method: HttpMethod; path: string; file: string; line: number; framework: GraphFramework
  /** What checks who is asking. Empty: nothing that could be read. */
  guards: string[]
  source: 'static' | 'openapi'
}
export interface GraphCall { file: string; line: number; method: HttpMethod; /** A template's placeholders are `:param`. */ url: string; route: string | null; certain: boolean }
export interface GraphDocument {
  version: typeof GRAPH_VERSION
  meta: { analyzer: string; generatedAt: string; repositories: { name: string; commit: string | null; branch: string | null }[]; timings: { totalMs: number } }
  languages: { id: GraphLanguage; files: number }[]
  frameworks: { id: GraphFramework; repository: string }[]
  files: GraphFile[]
  edges: GraphEdge[]
  unresolved: { from: string; specifier: string }[]
  /** Imports that point inside the project, and how many of them led to a file. */
  coverage: { resolved: number; total: number }
  routes: GraphRoute[]
  /** Places where a route is declared in a way that can't be read. */
  unreadRoutes: { file: string; line: number }[]
  calls: GraphCall[]
  insights: {
    mostDepended: { path: string; dependents: number }[]
    cycles: string[][]
    unusedFiles: string[]
    unusedExports: { path: string; name: string }[]
    unguardedRoutes: string[]
  }
}
