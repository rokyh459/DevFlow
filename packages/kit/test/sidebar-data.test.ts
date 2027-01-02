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

it('Money comes under the routine, wherever that is, and only once', async () => {
  vi.unstubAllGlobals()
  const layout = { version: 16, sections: [{ id: 'mine', name: 'Mine', items: ['home'] }, { id: 'routine', name: 'Day', items: ['routine'] }, { id: 'projects', name: '', items: [] }], labels: {}, hidden: [], folded: [] }
  const { sections } = await open(layout)
  expect(sections.map(g => g.id)).toEqual(['mine', 'routine', 'money', 'projects'])
  expect(sections[2].items).toEqual(['expenses', 'expenses/transactions'])
  expect((await open({ ...layout, sections, version: 17 })).sections.filter(g => g.id === 'money')).toHaveLength(1)
})

describe('Money on fewer pages', () => {
  beforeEach(() => { vi.unstubAllGlobals() })
  const four = ['expenses', 'expenses/plan', 'expenses/goals', 'expenses/transactions']
  const at = async (items: string[], hidden: string[] = [], labels = {}, version = 18) => {
    const layout = await open({ version, sections: [{ id: 'top', name: '', items: ['home'] }, { id: 'money', name: 'Cash', items }], labels, hidden, folded: [] })
    return { ...layout, money: layout.sections.find(g => g.id === 'money')! }
  }
  it('has the names it had, from every version', async () => {
    const six = ['expenses', 'expenses/overview', 'expenses/plan', 'expenses/transactions', 'expenses/goals', 'expenses/reports']
    for (const [items, version] of [[four, 18], [six, 17]] as const) {
      const { money, labels } = await at([...items], [], { expenses: 'Day by day' }, version)
      expect([money.name, money.items, labels]).toEqual(['Cash', ['expenses', 'expenses/transactions'], { expenses: 'Day by day' }])
    }
  })
  it('is hidden only when all of them were', async () => {
    const some = await at(['expenses/plan'], ['expenses', 'expenses/goals', 'expenses/transactions'])
    expect([some.money.items, some.hidden]).toEqual([['expenses'], ['expenses/transactions']])
    const none = await at([], four)
    expect([none.money.items, none.hidden]).toEqual([[], ['expenses', 'expenses/transactions']])
  })
  it('has Transactions under Expenses, wherever that was moved, and hidden with it', async () => {
    expect((await at(['expenses'], [], {}, 19)).money.items).toEqual(['expenses', 'expenses/transactions'])
    const moved = await open({ version: 19, sections: [{ id: 'top', name: '', items: ['expenses', 'home'] }], labels: {}, hidden: [], folded: [] })
    expect(moved.sections[0].items.slice(0, 3)).toEqual(['expenses', 'expenses/transactions', 'home'])
    const gone = await at([], ['expenses'], {}, 19)
    expect([gone.money.items, gone.hidden]).toEqual([[], ['expenses', 'expenses/transactions']])
  })
})
