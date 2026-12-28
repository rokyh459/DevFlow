import { describe, expect, it } from 'vitest'
import { foldersOf, shortNames, type GraphDocument } from '../packages/code-map/src/graph'
import { allOpen, mixOf, affectedBy, codeMap, glowOf, modelOf, opened, openFor, settle } from '../src/features/local/map/model'

const doc = (files: string[], edges: [string, string][]): GraphDocument => ({
  version: 1, meta: { analyzer: '1', generatedAt: '2026-01-01T00:00:00.000Z', repositories: [{ name: 'shop', commit: null, branch: null }], timings: { totalMs: 1 } }, languages: [], frameworks: [],
  files: files.map(path => ({ path, repository: 'shop', language: 'typescript', role: path.endsWith('.tsx') ? 'component' : 'source', loc: 1, exports: [] })),
  edges: edges.map(([from, to]) => ({ from, to, kind: 'import', certain: true })), unresolved: [], coverage: { resolved: 0, total: 0 }, routes: [], unreadRoutes: [], calls: [],
  insights: { mostDepended: [], cycles: [], unusedFiles: [], unusedExports: [], unguardedRoutes: [] },
})
const FILES = ['index.ts', 'src/ui/Button.tsx', 'src/ui/Card.tsx', 'src/core/db.ts', 'src/core/api.ts', 'src/pages/Home.tsx']
const TIES: [string, string][] = [['src/pages/Home.tsx', 'src/ui/Button.tsx'], ['src/pages/Home.tsx', 'src/ui/Card.tsx'], ['src/ui/Card.tsx', 'src/ui/Button.tsx'], ['src/ui/Card.tsx', 'src/core/api.ts'], ['src/core/api.ts', 'src/core/db.ts']]

describe('the code map as a diagram', () => {
  it('opens every folder, and those a big one comes apart into', () => {
    const many = Array.from({ length: 60 }, (_, i) => Array.from({ length: 20 }, (_, n) => `src/a${i}/b${n % 2}/f${n}.ts`)).flat()
    const map = codeMap(doc(many, [])), all = allOpen(map), now = opened(map, all)
    expect(now.folders.length).toBeGreaterThan(map.folders.length)
    expect(now.folders.every(f => all.has(f.dir))).toBe(true)
    expect(modelOf(now, all, null, 'x').cards.every(c => c.fold === 'open' && c.shown.length > 0)).toBe(true)
    expect(modelOf(map, new Set(), null, 'x').cards.every(c => c.fold === 'shut')).toBe(true)
    expect(mixOf(map, many)).toEqual([['other', many.length]])
  })
  it('takes big folders apart and keeps to the most that show', () => {
    const many = Array.from({ length: 400 }, (_, i) => `src/a${i % 20}/b${i % 7}/f${i}.ts`)
    const got = foldersOf([...many, 'docs/x.ts', 'docs/deep/y.ts'], 36)
    expect(got.length).toBeLessThanOrEqual(36)
    expect(got.flatMap(f => f.files).length).toBe(402)
    expect(got.find(f => f.dir === 'docs')?.files).toEqual(['docs/x.ts', 'docs/deep/y.ts'])
    expect(foldersOf([])).toEqual([])
    // One that had no room to be taken apart is, once it is opened.
    const big = got.find(f => f.deep)!
    expect(big.files.length).toBeGreaterThan(14)
    const more = foldersOf([...many, 'docs/x.ts', 'docs/deep/y.ts'], 36, new Set([big.dir]))
    expect(more.length).toBeGreaterThan(got.length); expect(more.flatMap(f => f.files).length).toBe(402)
  })
  it('names a folder by what tells it from the others', () => {
    expect([...shortNames(['src/a/ui', 'lib/a/ui', 'src/core/db', 'app']).values()]).toEqual(['src/a/ui', 'lib/a/ui', 'core/db', 'app'])
  })
  it('leaves out an import of a file that isn’t on the map, like a JSON file', () => {
    const map = codeMap(doc(FILES, [...TIES, ['src/core/api.ts', 'contracts/openapi.json']])), without = codeMap(doc(FILES, TIES))
    for (const kind of [null, 'screen'] as const) expect(modelOf(map, allOpen(map), kind, 'shop')).toEqual(modelOf(without, allOpen(without), kind, 'shop'))
    expect(glowOf(map, modelOf(map, new Set(), null, 'shop'), new Set(), 'src/core/api.ts', false)).not.toBeNull()
  })
  it('counts the imports between two folders in one line, and splits it by file once a folder is open', () => {
    const map = codeMap(doc([...FILES, 'src/ui/a.tsx', 'src/ui/b.tsx'], TIES)), closed = modelOf(map, new Set(), null, 'shop')
    const line = (m: typeof closed) => m.ties.map(t => `${m.cards[t.to].id}/${t.column} > ${m.cards[t.from].id}/${t.target} ${t.arrow}`).sort()
    expect(line(closed)).toEqual(['src/pages/ > src/ui/ 2', 'src/ui/ > src/core/ 1'])
    expect(line(modelOf(map, new Set(['src/ui']), null, 'shop'))).toEqual(['src/pages/ > src/ui/Button.tsx 1', 'src/pages/ > src/ui/Card.tsx 1', 'src/ui/Card.tsx > src/core/ 1'])
    expect(modelOf(map, new Set(), 'screen', 'shop').cards.map(c => c.id)).toEqual(['src/pages', 'src/ui'])
  })
  it('moves what is under an opened folder down, and back', () => {
    const map = codeMap(doc([...FILES, 'src/ui/a.tsx', 'src/ui/b.tsx'], TIES)), home = { '': [600, 0], 'src/ui': [0, 0], 'src/core': [0, 80], 'src/pages': [300, 80] } as Record<string, [number, number]>
    const open = modelOf(map, new Set(['src/ui']), null, 'shop'), at = settle(open, home)
    expect(at['src/core'][1]).toBeGreaterThan(open.cards.find(c => c.id === 'src/ui')!.h)
    expect(at['src/pages']).toEqual([300, 80])
    expect(settle(modelOf(map, new Set(), null, 'shop'), home)).toEqual(home)
  })
  it('opens each big folder around a file, so that it shows', () => {
    const map = codeMap(doc(Array.from({ length: 40 }, (_, a) => Array.from({ length: 12 }, (_, b) => Array.from({ length: 2 }, (_, c) => `src/a${a}/b${b}/f${c}.ts`))).flat(2), []))
    const path = 'src/a3/b4/f1.ts', open = openFor(map, new Set(), path), now = opened(map, open)
    expect(now.folderOf.get(path)).toBe('src/a3/b4'); expect(open.has('src/a3/b4')).toBe(true)
    expect(modelOf(now, open, null, 'x').cards.find(c => c.id === 'src/a3/b4')!.shown.map(f => f.name)).toEqual(['f0.ts', 'f1.ts'])
  })
  it('lights what a change reaches', () => {
    const map = codeMap(doc([...FILES, 'src/ui/a.tsx', 'src/ui/b.tsx'], TIES)), model = modelOf(map, new Set(), null, 'shop')
    const reached = affectedBy(map, 'src/core/api.ts')
    expect(reached).toEqual([{ path: 'src/ui/Card.tsx', depth: 1 }, { path: 'src/pages/Home.tsx', depth: 2 }])
    const glow = glowOf(map, model, new Set(reached.map(r => r.path)), 'src/core/api.ts', true)!
    expect([...glow.cards].map(i => model.cards[i].id).sort()).toEqual(['src/core', 'src/pages', 'src/ui'])
    expect(glow.ties.size).toBe(2)
  })
})
