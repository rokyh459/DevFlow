import { describe, expect, it } from 'vitest'
import { undoRun } from '@devflow/core/actions/registry'
import type { ApiRequest, Collection } from '@devflow/core/model/schemas'
import { adoptGroups, allIn, childrenOf, createTree, draftOfFolder } from '@devflow/modules/api/ui/tree'
import { fromPostman } from '@devflow/core/api/postman'
import { db, execute, project } from '../../../tests/support/helpers'

const live = async () => { const alive = <T extends { deletedAt: string | null }>(l: T[]) => l.filter(x => !x.deletedAt); return { folders: alive(await db.collections.toArray()), requests: alive(await db.requests.toArray()) } }
const make = async (type: 'collection' | 'request', input: object) => (await execute(`${type}.create`, input)).result as Collection & ApiRequest

describe('collections', () => {
  it('list folders and requests in one order, and go to Trash with all in them', async () => {
    const top = await make('collection', { title: 'Shop' }), first = await make('request', { title: 'Sign in', collectionId: top.id }), inner = await make('collection', { title: 'Orders', parentId: top.id }), list = await make('request', { title: 'List', collectionId: inner.id }), last = await make('request', { title: 'Sign out', collectionId: top.id })
    let now = await live()
    expect(childrenOf(top.id, now.folders, now.requests).map(i => i.at.title)).toEqual(['Sign in', 'Orders', 'Sign out']); expect(allIn(top.id, now.folders, now.requests).map(r => r.id)).toEqual([first.id, list.id, last.id])
    await expect(execute('collection.update', { id: top.id, parentId: inner.id })).rejects.toThrow(/inside itself/)
    await expect(make('request', { title: 'X', collectionId: 'nope' })).rejects.toThrow()
    const gone = await execute('collection.delete', { id: top.id })
    now = await live(); expect([now.folders.length, now.requests.length]).toEqual([0, 0])
    await undoRun(gone.runId!)
    now = await live(); expect([now.folders.length, now.requests.length]).toEqual([2, 3])
  })
  it('go to Trash with their project', async () => {
    const p = await project(), c = await make('collection', { title: 'A', projectId: p.id })
    await execute('project.delete', { id: p.id })
    expect((await db.collections.get(c.id))!.deletedAt).not.toBeNull()
  })
  it('are saved whole from a file, and read back the same', async () => {
    const { folder } = fromPostman({ info: { name: 'S' }, item: [{ name: 'A', request: { url: 'http://a.test' } }, { name: 'F', item: [{ name: 'B', request: { url: 'http://b.test' } }] }, { name: 'C', request: { url: 'http://c.test' } }] })
    const id = await createTree(folder, null), now = await live()
    expect(allIn(id!, now.folders, now.requests).map(r => r.title)).toEqual(['A', 'B', 'C'])
    expect(draftOfFolder(now.folders.find(f => f.id === id)!, now.folders, now.requests)).toMatchObject({ title: 'S', folders: [{ title: 'F', order: 2, requests: [{ title: 'B' }] }], requests: [{ title: 'A', order: 1 }, { title: 'C', order: 3 }] })
  })
  it('take the place of the groups there were before, once', async () => {
    for (const title of ['One', 'Two']) await make('request', { title, group: 'Old API' })
    const before = await live()
    await Promise.all([adoptGroups(before.requests, before.folders), adoptGroups(before.requests, before.folders)])
    const now = await live()
    expect(now.folders.map(f => f.title)).toEqual(['Old API']); expect(now.requests.every(r => r.collectionId === now.folders[0].id && !r.group)).toBe(true)
  })
})
