import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { every, moduleCommands, modulePages, moduleSettings, moduleWindows, registerModules } from '@devflow/kit/registry/registry'
import { PARTS } from '@devflow/modules/system/ui'

it('modules give nothing until the app says which there are, and all of it after', () => {
  expect([modulePages, moduleCommands, moduleWindows, moduleSettings].map(x => Object.keys(x).length)).toEqual([0, 0, 0, 0])
  expect(every('search')).toEqual([])
  registerModules(PARTS)
  for (const p of PARTS) {
    for (const [given, all] of [[p.pages, modulePages], [p.commands, moduleCommands], [p.windows, moduleWindows], [p.settings, moduleSettings]] as const)
      for (const name of Object.keys(given ?? {})) expect(all).toHaveProperty([name])
  }
  expect(Object.keys(modulePages).length).toBeGreaterThan(5)
})

it('the app says so before it starts anything else', () => {
  const code = readFileSync('packages/app/src/shell/mount.tsx', 'utf8'), body = code.slice(code.indexOf('export function mountApp'))
  const at = body.indexOf('registerModules(PARTS)')
  expect(at).toBeGreaterThan(0)
  for (const later of ['restoreWindows', 'createRoot', 'windowCode()']) if (body.includes(later)) expect(body.indexOf(later), later).toBeGreaterThan(at)
})

it('the two lines that pick a backend pick the same one', () => {
  const picked = (file: string) => /^export \* from '\.\/(\w+)/m.exec(readFileSync(file, 'utf8'))?.[1]
  const logic = picked('packages/backend/src/index.ts')
  expect(logic).toBeTruthy()
  expect(picked('packages/app/src/backend/index.ts')).toBe(logic)
})
