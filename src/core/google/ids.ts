import { db, getKV } from '../../database/db'
import { emitChange } from '../events'
import { gitBlobSha } from '../sync/files'
import { getGoogle } from './auth'

/*
 * What DevFlow made in a person's Google account: its calendar and its Drive folders. Their ids go into the
 * backup (google.json), so every computer uses the same ones instead of making its own. An id means something
 * only in the Google account it came from, so they are kept per account, under a hash rather than the address.
 */

export interface GoogleIds { calendar?: string; folders?: Record<string, string> }
type Shared = Record<string, GoogleIds>

export const IDS_PATH = 'google.json'
const KEY = 'google:ids'
/** Where ids were kept before they were backed up. */
const OLD_CALENDAR = 'google:deadlineCalendar', OLD_FOLDER = 'google:folder:'

/** A short stand-in for a text, for places that limit the length or shouldn't hold the text itself. */
export const shortHash = async (text: string) => (await gitBlobSha(text)).slice(0, 16)
const accountKey = async () => {
  const a = await getGoogle()
  return a ? shortHash(a.email.trim().toLowerCase()) : null
}

/** The ids of the Google account connected here. */
export async function googleIds(): Promise<GoogleIds> {
  const account = await accountKey()
  return account ? (await getKV<Shared>(KEY, {}))[account] ?? {} : {}
}

/** Remember something DevFlow made, here and in the backup. */
export async function rememberGoogleId(what: { calendar: string } | { folder: string; id: string }) {
  const account = await accountKey()
  if (!account) return
  const changed = await db.transaction('rw', db.kv, async () => {
    const all = await getKV<Shared>(KEY, {})
    const mine = all[account] ?? {}
    const next: GoogleIds = 'calendar' in what ? { ...mine, calendar: what.calendar } : { ...mine, folders: { ...mine.folders, [what.folder]: what.id } }
    if (write({ a: next }) === write({ a: mine })) return false
    await db.kv.put({ key: KEY, value: { ...all, [account]: next } })
    return true
  })
  if (changed) emitChange('googleIds')
}

/** Ids from before they were backed up move to the account connected here. */
export async function adoptOldIds() {
  const account = await accountKey()
  if (!account) return
  await db.transaction('rw', db.kv, async () => {
    const old = await db.kv.where('key').startsWith(OLD_FOLDER).toArray()
    const calendar = await db.kv.get(OLD_CALENDAR)
    if (!old.length && !calendar) return
    const all = await getKV<Shared>(KEY, {})
    const mine = all[account] ?? {}
    const folders = Object.fromEntries(old.filter(r => typeof r.value === 'string').map(r => [r.key.slice(OLD_FOLDER.length), r.value as string]))
    const had = typeof calendar?.value === 'string' ? calendar.value : undefined
    await db.kv.put({ key: KEY, value: { ...all, [account]: { ...(had ? { calendar: had } : {}), ...mine, folders: { ...folders, ...mine.folders } } } })
    await db.kv.bulkDelete([OLD_CALENDAR, ...old.map(r => r.key)])
  })
}

/* ── In the backup ── */

const sorted = (o: Record<string, string>) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
/** The same ids always give the same text, so computers never take turns rewriting the file. */
function write(all: Shared) {
  const out: Shared = {}
  for (const account of Object.keys(all).sort()) {
    const { calendar, folders = {} } = all[account]
    if (calendar || Object.keys(folders).length) out[account] = { ...(calendar ? { calendar } : {}), ...(Object.keys(folders).length ? { folders: sorted(folders) } : {}) }
  }
  return Object.keys(out).length ? `${JSON.stringify(out, null, 2)}\n` : null
}
function read(text: string | undefined): Shared {
  const object = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {})
  let raw: unknown
  try { raw = JSON.parse(text || '{}') } catch { raw = {} }
  return Object.fromEntries(Object.entries(object(raw)).map(([account, v]) => {
    const { calendar, folders } = object(v)
    return [account, {
      ...(typeof calendar === 'string' && calendar ? { calendar } : {}),
      folders: Object.fromEntries(Object.entries(object(folders)).filter((e): e is [string, string] => typeof e[1] === 'string' && !!e[1])),
    }]
  }))
}

/** The file for the backup, or null while DevFlow has made nothing in Google. */
export const idsFile = async () => write(await getKV<Shared>(KEY, {}))

/**
 * Take in the ids from the backup. Two computers that made the same thing settle on the one backed up first;
 * an id made here since (the old one was deleted in Google) stays.
 */
export async function takeIds(text: string, baseText: string | undefined) {
  const here = await getKV<Shared>(KEY, {}), there = read(text), base = read(baseText)
  const pick = (mine?: string, theirs?: string, before?: string) => (!theirs || (mine && theirs === before) ? mine : theirs)
  const out: Shared = {}
  for (const account of new Set([...Object.keys(here), ...Object.keys(there)])) {
    const m = here[account] ?? {}, t = there[account] ?? {}, b = base[account] ?? {}
    const calendar = pick(m.calendar, t.calendar, b.calendar)
    const folders: Record<string, string> = {}
    for (const name of new Set([...Object.keys(m.folders ?? {}), ...Object.keys(t.folders ?? {})])) folders[name] = pick(m.folders?.[name], t.folders?.[name], b.folders?.[name])!
    out[account] = { ...(calendar ? { calendar } : {}), folders }
  }
  await db.kv.put({ key: KEY, value: out })
}
