import { random, type Bytes } from './crypto'

/* 160 random bits, as eight groups of four. Without the letters that look like others (I, L, O, U). */
const LETTERS = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
const LENGTH = 32

export const newRecoveryKey = () => groups([...random(LENGTH)].map(b => LETTERS[b & 31]).join(''))
export const groups = (key: string) => key.match(/.{1,4}/g)!.join('-')
/** As it was typed: small letters, spaces and look-alikes are fine. Null when it can't be one. */
export function readRecoveryKey(typed: string): string | null {
  const key = typed.toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1')
  return key.length === LENGTH && [...key].every(c => LETTERS.includes(c)) ? key : null
}
export const recoveryBytes = (key: string): Bytes => new TextEncoder().encode(key)
