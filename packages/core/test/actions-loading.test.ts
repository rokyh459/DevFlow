import 'fake-indexeddb/auto'
import { expect, it, vi } from 'vitest'
import { z } from 'zod'
import { defineAction, execute, loadActions, loadActionsWith } from '@devflow/core/actions/registry'

it('loads the actions at the first change, once, and again after a load that failed', async () => {
  const from = vi.fn(async () => {
    if (from.mock.calls.length === 1) throw new Error('Failed to fetch dynamically imported module')
    defineAction({ name: 'late.one', title: 'Late', description: '', input: z.object({}), run: async () => ({ result: 'here', summary: 'Done' }) })
  })
  loadActionsWith(from)
  await expect(execute('late.one', {}, { actor: null })).rejects.toThrow('Failed to fetch')
  // Two at once, while it loads: neither is told there is no such action.
  const both = await Promise.all([execute('late.one', {}, { actor: null }), execute('late.one', {}, { actor: null })])
  expect(both.map(r => r.result)).toEqual(['here', 'here'])
  await loadActions()
  expect(from).toHaveBeenCalledTimes(2)
  await expect(execute('no.such', {}, { actor: null })).rejects.toThrow('no action called')
})
