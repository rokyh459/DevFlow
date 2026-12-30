import { afterEach, expect, it, vi } from 'vitest'
import { GitHub } from '@devflow/core/github/client'

afterEach(() => vi.restoreAllMocks())

it('gives up on a request that gets no answer, and gives a big file longer', async () => {
  const waits: number[] = [], stop = new AbortController()
  vi.spyOn(AbortSignal, 'timeout').mockImplementation(ms => { waits.push(ms); return stop.signal })
  // A server that never answers: only the signal ends it.
  const quiet = ((_url: string, init: RequestInit) => new Promise((_ok, no) => init.signal!.addEventListener('abort', () => no(init.signal!.reason)))) as unknown as typeof fetch
  const gh = new GitHub('t', quiet)
  const small = gh.call('GET', '/user'), big = gh.call('POST', '/x', { content: 'a'.repeat(5_000_000) })
  stop.abort()
  await expect(small).rejects.toThrow('took too long')
  await expect(big).rejects.toThrow('took too long')
  expect(waits[0]).toBe(60_000)
  expect(waits[1]).toBeGreaterThan(150_000)
})
