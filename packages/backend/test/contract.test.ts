import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { contract, CORS } from '@devflow/backend/api/contract'
import { openapi, openapiFile } from '@devflow/backend/api/openapi'

it('contracts/openapi.json is what the schemas say now (npm run contract)', () => {
  expect(readFileSync('contracts/openapi.json', 'utf8')).toBe(openapiFile())
})
it('says how live updates work, for a server made from the file alone', () => {
  const { paths, components } = openapi(), live = paths['/v1/live'].get as { 'x-websocket': Record<string, { $ref: string }> }
  for (const { $ref } of Object.values(live['x-websocket'])) expect(components.schemas).toHaveProperty($ref.split('/').pop()!)
})
it('lets the apps use every method there is', () => {
  const allowed = CORS['Access-Control-Allow-Methods'].split(', ')
  for (const e of Object.values(contract)) expect(allowed).toContain(e.method)
})
it('says of each record whose it is', () => {
  const all = openapi().components.schemas as Record<string, any>
  expect(all.Day['x-devflow']).toMatchObject({ scope: 'personal' })
  expect(all.Task['x-devflow']).toEqual({ type: 'task', scope: 'shared', personalFields: ['google'] })
})
