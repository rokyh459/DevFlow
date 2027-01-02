import { newId, nowIso } from '../model/ids'
import { baseKey, fromText, keyFor, random, seal, toText, unseal, type Bytes } from './crypto'
import { KDF, stretch, type KdfParams } from './kdf'
import { newRecoveryKey, readRecoveryKey, recoveryBytes } from './recoveryKey'
import type { Ring } from './rings'

/*
 * The key everything is sealed with is random. A ring holds it twice: sealed with the master password, and with the
 * recovery key. It is made anew whenever either of the two changes, and then has the key before it too, for what
 * another device still sealed with that one.
 */

/** What an open ring gives: the key for entries, by the id of the ring it is of. No code can read them. */
export interface Keys { ring: string; records: Record<string, CryptoKey> }

const about = (id: string, r: Pick<Ring, 'v' | 'memory' | 'passes' | 'salt'>, by: string) => ['ring', r.v, id, r.memory, r.passes, r.salt, by].join('|')
const byPassword = async (password: string, r: KdfParams & { salt: string }) => keyFor(await baseKey(await stretch(password, fromText(r.salt), r)), 'password')
const byRecovery = async (key: string, r: { salt: string }) => keyFor(await baseKey(recoveryBytes(key)), 'recovery', fromText(r.salt))
const forRecords = async (raw: Bytes) => keyFor(await baseKey(raw), 'records')
const forOld = async (raw: Bytes) => keyFor(await baseKey(raw), 'old keys')
const oldAbout = (ring: string, id: string) => `old|${ring}|${id}`

export class WrongPassword extends Error {
  constructor(what = 'That isn’t the master password.') { super(what) }
}
export type Opener = { password: string } | { recovery: string }

/** `key`: what the password was made into before, as that is slow on purpose. No code can read it. */
export interface Known { key?: CryptoKey }
async function rawKey(id: string, ring: Ring, by: Opener, known: Known = {}): Promise<Bytes> {
  if ('password' in by) {
    const key = known.key ??= await byPassword(by.password, ring)
    return unseal(key, about(id, ring, 'password'), ring.byPassword).catch(() => { throw new WrongPassword() })
  }
  const typed = readRecoveryKey(by.recovery)
  if (!typed) throw new WrongPassword('A recovery key has 32 letters and numbers.')
  return unseal(await byRecovery(typed, ring), about(id, ring, 'recovery'), ring.byRecovery).catch(() => { throw new WrongPassword('That isn’t the recovery key.') })
}
async function oldKeys(id: string, ring: Ring, raw: Bytes): Promise<Record<string, Bytes>> {
  const key = await forOld(raw)
  return Object.fromEntries(await Promise.all(Object.entries(ring.old).map(async ([old, text]) => [old, await unseal(key, oldAbout(id, old), text)] as const)))
}
async function keysOf(id: string, raw: Bytes, old: Record<string, Bytes>): Promise<Keys> {
  const all = await Promise.all(Object.entries({ ...old, [id]: raw }).map(async ([of, key]) => [of, await forRecords(key)] as const))
  return { ring: id, records: Object.fromEntries(all) }
}

export async function openRing(id: string, ring: Ring, by: Opener, known?: Known): Promise<Keys> {
  const raw = await rawKey(id, ring, by, known)
  return keysOf(id, raw, await oldKeys(id, ring, raw))
}

export interface Made { id: string; ring: Ring; keys: Keys; /** Shown once, kept nowhere. */ recovery: string }

async function make(password: string, old: Record<string, Bytes>): Promise<Made> {
  const id = newId(), raw = random(32), recovery = newRecoveryKey()
  const head = { v: 1 as const, at: nowIso(), ...KDF, salt: toText(random(16)) }
  const [mine, spare, forThem] = await Promise.all([byPassword(password, head), byRecovery(readRecoveryKey(recovery)!, head), forOld(raw)])
  const kept = await Promise.all(Object.entries(old).map(async ([of, key]) => [of, await seal(forThem, oldAbout(id, of), key)] as const))
  const ring: Ring = {
    ...head, byPassword: await seal(mine, about(id, head, 'password'), raw), byRecovery: await seal(spare, about(id, head, 'recovery'), raw), old: Object.fromEntries(kept),
  }
  return { id, ring, recovery, keys: await keysOf(id, raw, old) }
}
export const newRing = (password: string) => make(password, {})

/** A new key, password and recovery key, in place of one ring or of several that came from different devices. */
export async function replaceRings(given: { id: string; ring: Ring; by: Opener; known?: Known }[], password: string): Promise<Made> {
  const old: Record<string, Bytes> = {}
  for (const { id, ring, by, known } of given) {
    const raw = await rawKey(id, ring, by, known)
    Object.assign(old, await oldKeys(id, ring, raw), { [id]: raw })
  }
  return make(password, old)
}
