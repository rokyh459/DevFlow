import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { folderName, linkFolder, loadFolders, otherRepo, unlinkFolder } from '@devflow/core/local/client'

const asked: string[] = []
beforeEach(() => {
  asked.length = 0
  const kept: Record<string, unknown> = {}
  vi.stubGlobal('chrome', {
    storage: { local: { get: async (key: string) => ({ [key]: kept[key] }), set: async (more: object) => { Object.assign(kept, more) } } },
    runtime: { sendMessage: async (m: any) => { asked.push(`${m.request.op} ${m.request.path ?? m.request.folder}`); return { ok: true, result: { folder: m.request.path, git: false, github: null } } } },
  })
})
afterEach(() => vi.unstubAllGlobals())

describe('a project’s folder', () => {
  it('is kept per project, and the helper forgets it with the last one that has it', async () => {
    await linkFolder('a', '/code/shop'); await linkFolder('b', '/code/shop')
    expect(await loadFolders()).toEqual({ a: '/code/shop', b: '/code/shop' })
    await unlinkFolder('a')
    expect(asked).not.toContain('local.unlink /code/shop')
    await linkFolder('b', '/code/shop2')
    expect(asked).toContain('local.unlink /code/shop')
    expect(await loadFolders()).toEqual({ b: '/code/shop2' })
  })
  it('needs no GitHub repo: only two different ones are pointed out', () => {
    expect(otherRepo(null, { github: 'a/b' })).toBe(false)
    expect(otherRepo('a/b', null)).toBe(false)
    expect(otherRepo('a/b', { github: null })).toBe(false)
    expect(otherRepo('A/b', { github: 'a/B' })).toBe(false)
    expect(otherRepo('a/b', { github: 'a/c' })).toBe(true)
  })
  it('is called by its own name, on every system', () => {
    expect([folderName('/code/shop/'), folderName('C:\\code\\shop'), folderName('/')]).toEqual(['shop', 'shop', '/'])
  })
})
