import { beforeEach, describe, expect, it, vi } from 'vitest'

/** The sidebar saved by an older version, as this one opens it. */
async function open(saved: object) {
  const kept = new Map([['devflow-nav', JSON.stringify(saved)]])
  vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, v) }, removeItem: (k: string) => { kept.delete(k) } })
  vi.resetModules()
  const { useNavLayout } = await import('../src/app/sidebar')
  return useNavLayout.getState()
}
const old = (name: string, items: string[], hidden: string[] = []) => ({ version: 10, sections: [{ id: 'top', name: '', items: ['home', 'projects', 'snippets'] }, { id: 'projects', name: 'Your projects', items: [] }, { id: 'tools', name, items }], labels: {}, hidden, folded: [] })
const ENGINES = ['databases', 'databases/mysql', 'databases/postgresql', 'databases/mongodb', 'databases/sqlite']

describe('the Data group in a sidebar from when each engine had a page', () => {
  beforeEach(() => { vi.unstubAllGlobals() })
  it('has one page for databases, one for caches and one for object storage', async () => {
    const group = (await open(old('Database', ENGINES))).sections.find(g => g.id === 'tools')!
    expect(group).toMatchObject({ name: 'Data', items: ['databases', 'caches', 'storage'] })
  })
  it('keeps a name of the person’s own', async () => {
    expect((await open(old('My servers', ENGINES))).sections.find(g => g.id === 'tools')!.name).toBe('My servers')
  })
  it('forgets engine pages that were hidden', async () => {
    const layout = await open(old('Database', ['databases'], ENGINES.slice(1)))
    expect(layout.hidden).toEqual([])
    expect(layout.sections.find(g => g.id === 'tools')!.items).toEqual(['databases', 'caches', 'storage'])
  })
})
