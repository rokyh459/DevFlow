import { beforeEach, describe, expect, it, vi } from 'vitest'

/** The sidebar saved by an older version, as this one opens it. */
async function open(saved: object) {
  const kept = new Map([['devflow-nav', JSON.stringify(saved)]])
  vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, v) }, removeItem: (k: string) => { kept.delete(k) } })
  vi.resetModules()
  const { useNavLayout } = await import('@devflow/kit/routing/useNavLayout')
  return useNavLayout.getState()
}
const old = (name: string, items: string[], hidden: string[] = []) => ({ version: 10, sections: [{ id: 'top', name: '', items: ['home', 'projects', 'snippets'] }, { id: 'projects', name: 'Your projects', items: [] }, { id: 'tools', name, items }], labels: {}, hidden, folded: [] })
const ENGINES = ['databases', 'databases/mysql', 'databases/postgresql', 'databases/mongodb', 'databases/sqlite']

describe('the Data group in a sidebar from when each engine had a page', () => {
  beforeEach(() => { vi.unstubAllGlobals() })
  it('has one page for databases, one for caches and one for object storage', async () => {
    const group = (await open(old('Database', ENGINES))).sections.find(g => g.id === 'tools')!
    expect(group).toMatchObject({ name: 'Data', items: ['databases', 'caches', 'storage', 'api'] })
  })
  it('keeps a name of the person’s own', async () => {
    expect((await open(old('My servers', ENGINES))).sections.find(g => g.id === 'tools')!.name).toBe('My servers')
  })
  it('forgets engine pages that were hidden', async () => {
    const layout = await open(old('Database', ['databases'], ENGINES.slice(1)))
    expect(layout.hidden).toEqual([])
    expect(layout.sections.find(g => g.id === 'tools')!.items).toEqual(['databases', 'caches', 'storage', 'api'])
  })
})

describe('the Routine group', () => {
  beforeEach(() => { vi.unstubAllGlobals() })
  it('comes right under the first group in a sidebar from before it', async () => {
    const { sections } = await open({ ...old('Data', ['databases', 'caches', 'storage']), version: 11 })
    expect(sections[1]).toMatchObject({ id: 'routine', name: 'Routine', items: ['routine', 'routine/routines', 'routine/insights', 'routine/journal'] })
  })
  it('gets Today above Routines, wherever that was put', async () => {
    const { sections } = await open({ version: 12, sections: [{ id: 'top', name: '', items: ['home', 'routine/routines'] }, { id: 'routine', name: 'Routine', items: [] }], labels: {}, hidden: [], folded: [] })
    expect(sections[0].items.slice(0, 3)).toEqual(['home', 'routine', 'routine/routines'])
  })
  it('gets Insights and Journal under Routines, once', async () => {
    const { sections } = await open({ version: 13, sections: [{ id: 'routine', name: 'Routine', items: ['routine/routines', 'routine'] }], labels: {}, hidden: [], folded: [] })
    expect(sections[0].items.slice(0, 4)).toEqual(['routine/routines', 'routine/insights', 'routine/journal', 'routine'])
    expect(sections.flatMap(g => g.items).filter(p => p === 'routine/journal')).toHaveLength(1)
  })
})

describe('Skills', () => {
  beforeEach(() => { vi.unstubAllGlobals() })
  it('comes under Snippets, wherever that was put, once', async () => {
    const { sections } = await open({ version: 14, sections: [{ id: 'top', name: '', items: ['home'] }, { id: 'mine', name: 'Mine', items: ['snippets', 'projects'] }], labels: {}, hidden: [], folded: [] })
    expect(sections.find(g => g.id === 'mine')!.items.slice(0, 4)).toEqual(['snippets', 'skills', 'approvals', 'projects'])
    expect(sections.flatMap(g => g.items).filter(p => p === 'skills')).toHaveLength(1)
  })
})

describe('Approvals', () => {
  beforeEach(() => { vi.unstubAllGlobals() })
  const at = (items: string[], hidden: string[] = [], version = 15) => open({ version, sections: [{ id: 'top', name: '', items }], labels: {}, hidden, folded: [] })
  it('keeps the place it was drawn at: under Skills, or Snippets where Skills is hidden', async () => {
    expect((await at(['skills', 'snippets', 'home'])).sections[0].items.slice(0, 3)).toEqual(['skills', 'approvals', 'snippets'])
    expect((await at(['snippets', 'home'], ['skills'])).sections[0].items.slice(0, 3)).toEqual(['snippets', 'approvals', 'home'])
  })
  it('stays where it was moved, and can’t be hidden', async () => {
    expect((await at(['approvals', 'home', 'skills'], [], 16)).sections[0].items.slice(0, 3)).toEqual(['approvals', 'home', 'skills'])
    const layout = await at(['home'], ['approvals'], 16)
    expect(layout.hidden).toEqual([])
    expect(layout.sections[0].items).toContain('approvals')
  })
})

describe('pinned projects', () => {
  beforeEach(() => { vi.unstubAllGlobals() })
  const [A, B, C] = ['projects/a', 'projects/b', 'projects/c']
  const layout = { version: 15, sections: [{ id: 'top', name: '', items: ['home'] }, { id: 'projects', name: 'Your projects', items: [A, B, C] }], labels: {}, hidden: [], folded: [] }
  const load = async (pins: string[]) => {
    await open(layout)
    const { useNavLayout } = await import('@devflow/kit/routing/useNavLayout')
    useNavLayout.getState().setProjects([A, B, C], pins)
    return { get: useNavLayout.getState, projects: () => useNavLayout.getState().sections.find(g => g.id === 'projects')!.items }
  }
  it('come first in their group', async () => {
    expect((await load([C])).projects()).toEqual([C, A, B])
  })
  it('stay above the others wherever something is dropped', async () => {
    const { get, projects } = await load([C])
    get().dropItem(B, 'projects', null)
    expect(projects()).toEqual([C, B, A])
    get().dropItem(C, 'projects', A)
    expect(projects()).toEqual([C, B, A])
  })
  it('are stepped over by the keyboard: the first of the others goes on to the group above', async () => {
    const { get, projects } = await load([C])
    get().nudgeItem(A, -1)
    expect(projects()).toEqual([C, B])
    expect(get().sections[0].items.at(-1)).toBe(A)
  })
  it('groups are dropped after another, or first', async () => {
    const { get } = await load([])
    get().dropSection('projects', null)
    expect(get().sections.map(g => g.id).slice(0, 2)).toEqual(['projects', 'top'])
    get().dropSection('projects', 'top')
    expect(get().sections.map(g => g.id).slice(0, 2)).toEqual(['top', 'projects'])
  })
})
