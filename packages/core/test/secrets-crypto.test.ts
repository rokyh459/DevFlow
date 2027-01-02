import { expect, it, vi } from 'vitest'
import { argon } from '../src/secrets/argon'
import { baseKey, keyFor, pad, seal, unpad, unseal } from '../src/secrets/crypto'
import { entryOf } from '../src/secrets/entry'
import { stretch } from '../src/secrets/kdf'
import { readRecoveryKey } from '../src/secrets/recoveryKey'
import { newRing, openRing, replaceRings } from '../src/secrets/ring'
import { liveRings, mergeRings, readRings, type Ring } from '../src/secrets/rings'
import { sortVersions, OtherKey, openEntry, sealEntry } from '../src/secrets/sealed'

// Argon2 is slow on purpose, and slower still beside other tests.
vi.setConfig({ testTimeout: 30_000 })

const hex = (b: Uint8Array) => Buffer.from(b).toString('hex')
const bytes = (t: string) => new TextEncoder().encode(t)

it('Argon2id gives what the reference implementation gives', async () => {
  const made = await argon({ password: bytes('password'), salt: bytes('somesalt'), memory: 65_536, passes: 2 })
  expect(hex(made)).toBe('09316115d5cf24ed5a15a31a3ba326e5cf32edc24702987c02b6566f61913cf7')
})

it('weaker settings are refused, wherever they come from', async () => {
  for (const p of [{ memory: 1024, passes: 3 }, { memory: 65_536, passes: 1 }, { memory: 1e9, passes: 3 }, { memory: 65_536.5, passes: 3 }]) {
    await expect(stretch('x', new Uint8Array(16), p)).rejects.toThrow('doesn’t accept')
  }
})

it('what is sealed opens only with its key, for what it was sealed for, and unchanged', async () => {
  const base = await baseKey(crypto.getRandomValues(new Uint8Array(32))), key = await keyFor(base, 'a'), other = await keyFor(base, 'b')
  const sealed = await seal(key, 'one', pad('hush'))
  expect(unpad(await unseal(key, 'one', sealed))).toBe('hush')
  await expect(unseal(other, 'one', sealed)).rejects.toThrow()
  await expect(unseal(key, 'two', sealed)).rejects.toThrow()
  const [iv, body] = sealed.split('.'), at = 10, flipped = body.slice(0, at) + (body[at] === 'A' ? 'B' : 'A') + body.slice(at + 1)
  await expect(unseal(key, 'one', `${iv}.${flipped}`)).rejects.toThrow()
  expect(await seal(key, 'one', pad('hush'))).not.toBe(sealed)
  await expect(crypto.subtle.exportKey('raw', key)).rejects.toThrow()
})

it('the size of what is sealed says little', () => {
  expect(pad('').length).toBe(256)
  expect(pad('x'.repeat(252)).length).toBe(256)
  expect(pad('x'.repeat(253)).length).toBe(512)
  expect(unpad(pad('é🔑'.repeat(200)))).toBe('é🔑'.repeat(200))
})

it('a ring opens with the password and with the recovery key as it was typed, and with nothing else', async () => {
  const { id, ring, recovery, keys } = await newRing('correct horse battery')
  const sealed = await sealEntry(keys, 'R1', entryOf({ title: 'Mail' }))
  for (const by of [{ password: 'correct horse battery' }, { recovery }, { recovery: recovery.toLowerCase().replaceAll('-', ' ') }]) {
    expect((await openEntry(await openRing(id, ring, by), 'R1', [sealed])).title).toBe('Mail')
  }
  await expect(openRing(id, ring, { password: 'correct horse batterx' })).rejects.toThrow('isn’t the master password')
  await expect(openRing(id, ring, { recovery: '0'.repeat(32) })).rejects.toThrow('isn’t the recovery key')
  await expect(openRing(id, ring, { recovery: 'short' })).rejects.toThrow('32')
  // Put under another id, or with another salt: it isn't the same ring any more.
  await expect(openRing('other', ring, { password: 'correct horse battery' })).rejects.toThrow()
  await expect(openRing(id, { ...ring, passes: 4 }, { password: 'correct horse battery' })).rejects.toThrow()
  expect(JSON.stringify(ring)).not.toContain(recovery.replaceAll('-', ''))
  // An entry can't be passed off as another.
  await expect(openEntry(keys, 'R2', [sealed])).rejects.toThrow()
})

it('a new password makes a new key, that still opens what was sealed before', async () => {
  const one = await newRing('first password here'), late = await sealEntry(one.keys, 'R', entryOf({ title: 'Late' }))
  const two = await replaceRings([{ id: one.id, ring: one.ring, by: { password: 'first password here' } }], 'second password here')
  const three = await replaceRings([{ id: two.id, ring: two.ring, by: { recovery: two.recovery } }], 'third password here')
  const keys = await openRing(three.id, three.ring, { password: 'third password here' })
  expect((await openEntry(keys, 'R', [late])).title).toBe('Late')
  expect(sortVersions(keys, [late]).mine).toHaveLength(0)
  await expect(openEntry(one.keys, 'R', [await sealEntry(keys, 'R', entryOf({}))])).rejects.toThrow(OtherKey)
  await expect(openRing(three.id, three.ring, { password: 'first password here' })).rejects.toThrow()
  expect(new Set([one.recovery, two.recovery, three.recovery]).size).toBe(3)
})

it('rings of two devices stay side by side, and a replaced one doesn’t come back', async () => {
  const [a, b] = await Promise.all([newRing('password of one'), newRing('password of two')])
  const both = mergeRings({ [a.id]: a.ring }, { [b.id]: b.ring })
  expect(liveRings(both).map(r => r.id)).toEqual([a.id, b.id].sort())
  const one = await replaceRings([{ id: a.id, ring: a.ring, by: { password: 'password of one' } }, { id: b.id, ring: b.ring, by: { password: 'password of two' } }], 'password of both')
  const sealed = [await sealEntry(a.keys, 'A', entryOf({ title: 'a' })), await sealEntry(b.keys, 'B', entryOf({ title: 'b' }))]
  expect([(await openEntry(one.keys, 'A', [sealed[0]])).title, (await openEntry(one.keys, 'B', [sealed[1]])).title]).toEqual(['a', 'b'])
  const next = mergeRings(both, { [a.id]: 'gone', [b.id]: 'gone', [one.id]: one.ring })
  expect(liveRings(mergeRings(next, both)).map(r => r.id)).toEqual([one.id])
  expect(readRings({ x: { v: 1 }, y: 'gone', z: one.ring as Ring })).toEqual({ y: 'gone', z: one.ring })
})

it('a recovery key is read past small mistakes', () => {
  expect(readRecoveryKey('oil0-1111-2222-3333-4444-5555-6666-7777')).toBe('01101111222233334444555566667777')
  expect(readRecoveryKey('U'.repeat(32))).toBeNull()
})
