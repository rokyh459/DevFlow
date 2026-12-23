import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { askCodeMap, answer, codeMapInput } from '../src/core/agent/codeMap'
import { GraphIndex, type GraphDocument } from '../packages/code-map/src/graph'

const file = (path: string, more = {}) => ({ path, repository: 'shop', language: 'typescript' as const, role: 'source' as const, loc: 3, exports: ['x'], ...more })
const doc: GraphDocument = {
  version: 1, meta: { analyzer: '1', generatedAt: '2026-01-01T00:00:00.000Z', repositories: [], timings: { totalMs: 1 } }, languages: [{ id: 'typescript', files: 4 }], frameworks: [],
  files: ['src/a.ts', 'src/b.ts', 'src/c.ts', 'lib/c.ts'].map(p => file(p)),
  edges: [['src/a.ts', 'src/b.ts'], ['src/b.ts', 'src/c.ts']].map(([from, to]) => ({ from, to, kind: 'import' as const, certain: true })), unresolved: [], coverage: { resolved: 2, total: 2 },
  routes: [{ id: 'GET /x', method: 'GET', path: '/x', file: 'src/b.ts', line: 2, framework: 'nextjs', guards: [], source: 'static' }, { id: 'GET /y', method: 'GET', path: '/y', file: 'src/b.ts', line: 9, framework: 'nextjs', guards: ['auth'], source: 'static' }],
  unreadRoutes: [], calls: [{ file: 'src/a.ts', line: 1, method: 'GET', url: '/x', route: 'GET /x', certain: true }],
  insights: { mostDepended: [], cycles: [], unusedFiles: ['lib/c.ts'], unusedExports: [], unguardedRoutes: ['GET /x'] },
}
const ask = (input: object) => answer({ doc, index: GraphIndex.from(doc) }, codeMapInput.parse({ projectId: 'SH', ...input }))

beforeEach(() => { vi.stubGlobal('chrome', { storage: { local: { get: async () => ({ devflow_folders: { p1: '/code/shop' } }) } } }) })
afterEach(() => vi.unstubAllGlobals())

it('says what a change reaches, how one file needs another, and what is open', () => {
  expect(ask({ ask: 'affects', file: 'src/c.ts' })).toEqual({ path: 'src/c.ts', reaches: 2, cols: ['path', 'steps'], rows: [['src/b.ts', 1], ['src/a.ts', 2]] })
  expect(ask({ ask: 'path', file: 'a.ts', to: 'src/c.ts' })).toEqual({ path: ['src/a.ts', 'src/b.ts', 'src/c.ts'] })
  expect(ask({ ask: 'path', file: 'src/c.ts', to: 'a.ts' }).path).toBeNull()
  expect(ask({ ask: 'routes', open: true })).toMatchObject({ rows: [['GET /x', 'src/b.ts:2', null, ['src/a.ts']]] })
  expect(ask({ ask: 'find', text: 'src', limit: 2 })).toMatchObject({ total: 3 })
})
it('asks for more of a path that could be several', () => {
  expect(() => ask({ ask: 'file', file: 'c.ts' })).toThrow(/src\/c\.ts, lib\/c\.ts/)
  expect(() => ask({ ask: 'file', file: 'gone.ts' })).toThrow(/no gone\.ts/)
})
it('asks the helper only for the map of the linked folder, waits for the first, and says how to link one', async () => {
  const asked: { op: string; folder?: unknown }[] = []
  let n = 0
  const helper = async (r: { op: string } & Record<string, unknown>) => { asked.push(r); const done = ++n > 2; return { scanning: !done && n === 2, stale: !done, error: null, scannedAt: null, stamp: done ? 's' : null, map: done ? doc : null } }
  expect(await askCodeMap(helper, 'p1', codeMapInput.parse({ projectId: 'SH' }))).toMatchObject({ files: 4, routes: 2 })
  expect(asked.map(a => a.op)).toEqual(['local.map', 'local.mapScan', 'local.map']); expect(asked.every(a => a.folder === '/code/shop')).toBe(true)
  await expect(askCodeMap(helper, 'other', codeMapInput.parse({ projectId: 'X' }))).rejects.toThrow(/links one on its Folder tab/)
})
