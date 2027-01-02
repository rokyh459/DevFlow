import { ActionError, execute } from '@devflow/core/actions/registry'
import { db, getKV, setKV } from '@devflow/core/database/db'
import { newRing, openRing, replaceRings, WrongPassword, type Keys, type Known, type Made, type Opener } from '@devflow/core/secrets/ring'
import { liveRings, type Ring } from '@devflow/core/secrets/rings'
import { getRings } from '@devflow/core/secrets/store'
import { masterProblem } from '@devflow/core/secrets/strength'
import { resealed } from './entries'
import { keysNow, lock, open } from './lock'

/* The master password and the recovery key: setting, using and changing them. */

const TRIES_KEY = 'local:secrets:tries'
const FREE = 5, FIRST_WAIT = 30_000, LONGEST_WAIT = 15 * 60_000
interface Tries { wrong: number; until: number }
/** When the next try may be, or 0. It slows down who sits at this computer; who has the file is slowed down by Argon2. */
export const waitUntil = async () => { const { until } = await getKV<Tries>(TRIES_KEY, { wrong: 0, until: 0 }); return until > Date.now() ? until : 0 }
async function wrong() {
  const n = (await getKV<Tries>(TRIES_KEY, { wrong: 0, until: 0 })).wrong + 1
  await setKV(TRIES_KEY, { wrong: n, until: n < FREE ? 0 : Date.now() + Math.min(LONGEST_WAIT, FIRST_WAIT * 2 ** (n - FREE)) } satisfies Tries)
}

interface Fits { id: string; ring: Ring; keys: Keys; known: Known }
/** The rings that this opens, at least one. With several (two devices each set a password), only the first it fits, or `every` one: both may have the same. `only`: just this one. `except`: opened already. */
async function find(by: Opener, { every = false, only, except = [] }: { every?: boolean; only?: string; except?: string[] } = {}): Promise<Fits[]> {
  if (await waitUntil()) throw new WrongPassword('Too many wrong tries. Wait a moment.')
  const fits: Fits[] = []
  let last: unknown = new ActionError('No master password is set here yet.')
  for (const { id, ring } of liveRings(await getRings())) {
    if ((only && id !== only) || except.includes(id)) continue
    const known: Known = {}
    try {
      fits.push({ id, ring, keys: await openRing(id, ring, by, known), known })
      if (!every) break
    } catch (e) { last = e; if (!(e instanceof WrongPassword)) throw e }
  }
  if (fits.length) { await db.kv.delete(TRIES_KEY); return fits }
  if (last instanceof WrongPassword) await wrong()
  throw last
}

export const unlock = async (by: Opener) => { open((await find(by))[0].keys) }
/** Asked again before something that can't be taken back, while it is open: the one it was opened with, not another device's. */
export const confirmMaster = async (password: string) => { await find({ password }, { only: keysNow()?.ring }) }

async function check(password: string) {
  const problem = await masterProblem(password)
  if (problem) throw new ActionError(problem)
}

/** The first one. `keep` writes it: the recovery key is shown before, and nothing is there until it was written down. */
export async function prepare(password: string): Promise<{ recovery: string; keep(): Promise<void> }> {
  await check(password)
  const made = await newRing(password)
  return { recovery: made.recovery, keep: () => write(made, []) }
}

async function write(made: Made, replaces: string[]) {
  for (let n = 1; ; n++) {
    const entries = replaces.length ? (await Promise.all((await db.secrets.toArray()).map(r => resealed(made.keys, replaces, r)))).filter(e => e !== null) : []
    try {
      await execute('passwords.keys', { id: made.id, ring: made.ring, replaces, entries })
      return open(made.keys)
    } catch (e) { if (!(e instanceof ActionError && e.code === 'conflict') || n === 3) throw e }
  }
}

/**
 * A new password, with a new key and a new recovery key. Every entry is encrypted again. `others`: the passwords of the
 * other rings there are, whose entries come along.
 */
export async function change(by: Opener, password: string, others: Opener[] = []): Promise<{ recovery: string; keep(): Promise<void> }> {
  await check(password)
  const rings = liveRings(await getRings()), given: { id: string; ring: Ring; by: Opener; known: Known }[] = []
  // Each try is slow on purpose, so none is made twice: not of a ring that is open, nor with what was typed before.
  const typed = [...new Map([by, ...others].map(o => [JSON.stringify(o), o])).values()]
  for (const opener of typed) {
    if (given.length === rings.length) break
    for (const { id, ring, known } of await find(opener, { every: true, except: given.map(g => g.id) })) given.push({ id, ring, by: opener, known })
  }
  if (given.length < rings.length) throw new ActionError('Another device set a master password of its own. Enter that one too, or what it saved would be lost.', 'invalid')
  const made = await replaceRings(given, password)
  return { recovery: made.recovery, keep: () => write(made, given.map(g => g.id)) }
}

/** Neither the password nor the recovery key is known any more. */
export async function startAgain() { await lock(); await execute('passwords.forget', {}); await db.kv.delete(TRIES_KEY) }
