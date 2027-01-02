import { expect, it } from 'vitest'
import { ENVS } from '../src/model/environments'
import { entryOf, type EntryInput } from '../src/secrets/entry'
import { envIdsOf, EVERYWHERE, joinEnvs, placesOf } from '../src/secrets/envs'

const value = { value: 'x' }, EVERY = ['development', 'staging', 'production']
const places = (list: Record<string, EntryInput>) =>
  Object.fromEntries([...placesOf(Object.entries(list).map(([id, e]) => ({ id, entry: entryOf(e) })), ENVS)].map(([id, envs]) => [id, envs.map(e => e.id)]))

it('a key is where it has a value, anything else where it was put', () => {
  expect(places({
    key: { kind: 'key', envs: { staging: value, production: { value: '' } } }, empty: { kind: 'key' },
    one: { kind: 'server', fields: { environment: 'production' } }, two: { kind: 'login', fields: { environment: 'production,development' } },
    every: { kind: 'service', fields: { environment: EVERYWHERE } }, unsaid: { kind: 'domain' },
  })).toEqual({ key: ['staging'], empty: EVERY, one: ['production'], two: ['development', 'production'], every: EVERY, unsaid: EVERY })
})

it('a service that says nothing is where its credentials are, and a key without a value where its service is', () => {
  const stripe = { kind: 'service' } as const, here = { kind: 'service', fields: { environment: 'development' } } as const
  expect(places({ stripe, a: { kind: 'key', service: 'stripe', envs: { development: value } }, b: { kind: 'key', service: 'stripe' } }))
    .toEqual({ stripe: ['development'], a: ['development'], b: EVERY })
  expect(places({ stripe, a: { kind: 'key', service: 'stripe', envs: { development: value } }, login: { kind: 'login', service: 'stripe' } }).stripe).toEqual(EVERY)
  expect(places({ here, a: { kind: 'key', service: 'here' }, b: { kind: 'key', service: 'here', envs: { production: value } } }))
    .toEqual({ here: ['development'], a: ['development'], b: ['production'] })
  expect(places({ stripe, a: { kind: 'key', service: 'stripe' } }).stripe).toEqual(EVERY)
})

it('what is only of an environment that is gone is in all of them, so that it can be found', () => {
  expect(places({ key: { kind: 'key', envs: { old: value } }, box: { kind: 'server', fields: { environment: 'old' } } })).toEqual({ key: EVERY, box: EVERY })
  expect(envIdsOf(entryOf({ kind: 'server', fields: { environment: 'old,staging' } }))).toEqual(['old', 'staging'])
})

it('all of them chosen is everywhere, also in one that is added later', () => {
  expect(joinEnvs(EVERY, ENVS)).toBe(EVERYWHERE)
  expect(joinEnvs(['staging', 'production'], ENVS)).toBe('staging,production')
})
