import { encodeTime, monotonicFactory } from 'ulid'

const next = monotonicFactory()

/** New record id. ULIDs sort by creation time and never collide across devices. */
export const newId = (time?: number) => next(time)

const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
/** An id made from what a record is for, not by chance: two devices that each make it make the same one. */
export function idFor(what: string, time: number): string {
  let tail = '', h = 0x811c9dc5
  for (let n = 0; n < 16; n++) {
    for (const c of `${n}${what}`) h = Math.imul(h ^ c.charCodeAt(0), 0x01000193)
    h ^= h >>> 15
    tail += CROCKFORD[(h >>> 7) & 31]
  }
  return encodeTime(time, 10) + tail
}

export const nowIso = () => new Date().toISOString()

/** A project key from its name: "Dev Flow" -> "DF", "personal" -> "PER". */
export const keyFromName = (name: string) => {
  const words = name.trim().toUpperCase().replace(/[^A-Z0-9 -]/g, '').split(/[\s-]+/).filter(Boolean)
  if (!words.length) return 'PRJ'
  const key = words.length > 1 ? words.map(w => w[0]).join('') : words[0].slice(0, 3)
  return (/^[A-Z]/.test(key) ? key : `P${key}`).slice(0, 5)
}

/** The first free key: DF, DF2, DF3… */
export const uniqueKey = (wanted: string, taken: Iterable<string>) => {
  const used = new Set(taken)
  if (!used.has(wanted)) return wanted
  for (let n = 2; ; n++) {
    const key = `${wanted.slice(0, 5 - String(n).length)}${n}`
    if (!used.has(key)) return key
  }
}

/** A branch name for a task: "df-12-fix-login". The key in it is what links the branch back. */
export const branchName = (taskKey: string, title: string) => {
  const slug = title.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/, '')
  return `${taskKey.toLowerCase()}${slug ? `-${slug}` : ''}`
}
