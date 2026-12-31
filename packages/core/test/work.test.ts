import { describe, expect, it } from 'vitest'
import type { LocalScript, LocalService } from '@devflow/core/local/client'
import { allUp, notReady, workScript, workScripts } from '@devflow/core/local/work'

const script = (name: string, dir = ''): LocalScript => ({ name, dir, package: null, command: '', manager: 'npm', run: null })
const service = (over: Partial<LocalService> = {}): LocalService => ({ service: 'db', container: 'shop-db-1', image: null, running: true, health: null, startedAt: null, code: null, ports: [], ...over })
const names = (list: LocalScript[]) => list.map(s => `${s.dir}:${s.name}`)

describe('Start work', () => {
  it('runs dev of the project itself first, then of its packages, and what only looks like a server last', () => {
    expect(names(workScripts([script('watch'), script('build'), script('dev', 'apps/web'), script('start'), script('dev'), script('dev:api')]))).toEqual([':dev', ':start', 'apps/web:dev', ':watch', ':dev:api'])
    expect(workScript([script('build'), script('test')], null)).toBeNull()
  })
  it('runs the one that was chosen, while it is there', () => {
    const all = [script('dev'), script('dev', 'apps/web')]
    expect(workScript(all, 'apps/web:dev')).toBe(all[1])
    expect(workScript(all, 'gone:dev')).toBe(all[0])
  })
  it('takes a container that did its work for one that is up, but not one that failed or was never made', () => {
    const done = service({ service: 'migrate', running: false, code: 0 })
    expect(allUp({ services: [service(), done] })).toBe(true)
    expect(allUp({ services: [done] })).toBe(false)
    expect(allUp({ services: [service(), { ...done, code: 1 }] })).toBe(false)
    expect(allUp({ services: [service(), { ...done, container: null, code: null }] })).toBe(false)
  })
  it('waits for health checks, and says which container went wrong', () => {
    expect(notReady({ services: [service(), service({ health: 'healthy' })] })).toBeNull()
    expect(notReady({ services: [service({ health: 'starting' })] })).toEqual({ wait: ['db'] })
    expect(notReady({ services: [service({ health: 'unhealthy' })] })).toEqual({ error: 'db runs, but its health check fails.' })
    expect(notReady({ services: [service({ health: 'starting' }), service({ service: 'api', running: false, code: 3 })] })).toEqual({ error: 'api stopped (3).' })
  })
})
